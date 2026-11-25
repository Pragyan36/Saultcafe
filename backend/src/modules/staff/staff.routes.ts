import { Router, type Request } from 'express';
import { z } from 'zod';
import { permit } from '../../middleware/auth.js';
import { parse } from '../../middleware/validate.js';
import { ah, badRequest, conflict, forbidden, notFound } from '../../utils/http.js';
import { escapeRegex, idParams, objectId } from '../../utils/objectId.js';
import { paged, pageQuery, skip } from '../../utils/pagination.js';
import { audit } from '../audit/audit.js';
import { hashPassword, passwordSchema } from '../auth/password.js';
import { RefreshToken, Role, User } from '../users/models.js';

export const staffRouter = Router();

const listQuery = pageQuery.extend({
  q: z.string().trim().max(100).optional(),
  active: z.enum(['true', 'false']).optional(),
});

async function activeOwnerCount(excludeId?: string) {
  const owner = await Role.findOne({ name: 'Owner' }).lean();
  if (!owner) return 0;
  return User.countDocuments({
    role: owner._id,
    isActive: true,
    deletedAt: null,
    ...(excludeId ? { _id: { $ne: excludeId } } : {}),
  });
}

async function isOwnerRole(roleId: unknown) {
  const r = await Role.findById(roleId).lean();
  return r?.name === 'Owner';
}

/** Only someone who can edit roles (Owner by default) may grant or remove the Owner role. */
function assertCanTouchOwner(req: Request) {
  if (!req.user?.permissions.has('roles.write')) throw forbidden('Only an owner can change owner accounts.');
}

staffRouter.get(
  '/',
  permit('staff.read'),
  ah(async (req, res) => {
    const q = parse(listQuery, req.query);
    const filter: Record<string, unknown> = { deletedAt: null };
    if (q.q) {
      const rx = new RegExp(escapeRegex(q.q), 'i');
      filter.$or = [{ name: rx }, { email: rx }];
    }
    if (q.active) filter.isActive = q.active === 'true';
    const [items, total] = await Promise.all([
      User.find(filter).populate('role', 'name').sort({ name: 1 }).skip(skip(q)).limit(q.limit).lean(),
      User.countDocuments(filter),
    ]);
    res.json(
      paged(
        items.map(({ passwordHash: _p, ...u }) => u),
        total,
        q,
      ),
    );
  }),
);

staffRouter.post(
  '/',
  permit('staff.write'),
  ah(async (req, res) => {
    const body = parse(
      z
        .object({
          name: z.string().trim().min(1).max(100),
          email: z.string().trim().toLowerCase().email().max(254),
          roleId: objectId,
          temporaryPassword: passwordSchema,
        })
        .strict(),
      req.body,
    );
    const role = await Role.findById(body.roleId);
    if (!role) throw badRequest('Role not found.', { fields: { roleId: 'Role not found.' } });
    if (role.name === 'Owner') assertCanTouchOwner(req);
    if (await User.exists({ email: body.email })) {
      throw conflict('A staff member with that email already exists.', { fields: { email: 'Already in use.' } });
    }
    const user = await User.create({
      name: body.name,
      email: body.email,
      role: role._id,
      passwordHash: await hashPassword(body.temporaryPassword),
      mustChangePassword: true,
    });
    await audit(req, { action: 'staff.create', entity: 'User', entityId: user._id, after: user });
    res.status(201).json(user.toJSON());
  }),
);

staffRouter.get(
  '/:id',
  permit('staff.read'),
  ah(async (req, res) => {
    const { id } = parse(idParams, req.params);
    const user = await User.findOne({ _id: id, deletedAt: null }).populate('role', 'name').lean();
    if (!user) throw notFound();
    const { passwordHash: _p, ...safe } = user;
    res.json(safe);
  }),
);

staffRouter.patch(
  '/:id',
  permit('staff.write'),
  ah(async (req, res) => {
    const { id } = parse(idParams, req.params);
    const body = parse(
      z
        .object({
          name: z.string().trim().min(1).max(100).optional(),
          roleId: objectId.optional(),
          isActive: z.boolean().optional(),
        })
        .strict(),
      req.body,
    );
    const user = await User.findOne({ _id: id, deletedAt: null });
    if (!user) throw notFound();
    const before = user.toObject();
    const wasOwner = await isOwnerRole(user.role);
    const self = id === req.user!.id;

    if (body.roleId && body.roleId !== String(user.role)) {
      const role = await Role.findById(body.roleId);
      if (!role) throw badRequest('Role not found.', { fields: { roleId: 'Role not found.' } });
      if (wasOwner || role.name === 'Owner') assertCanTouchOwner(req);
      if (self) throw badRequest('You cannot change your own role.');
      if (wasOwner && (await activeOwnerCount(id)) === 0) throw badRequest('There must always be at least one active owner.');
      user.role = role._id;
    }
    if (body.isActive === false) {
      if (self) throw badRequest('You cannot disable your own account.');
      if (wasOwner) {
        assertCanTouchOwner(req);
        if ((await activeOwnerCount(id)) === 0) throw badRequest('There must always be at least one active owner.');
      }
    }
    if (body.isActive !== undefined) user.isActive = body.isActive;
    if (body.name) user.name = body.name;
    await user.save();
    if (body.isActive === false || body.roleId) {
      await RefreshToken.updateMany({ user: user._id, revokedAt: null }, { revokedAt: new Date() });
    }
    await audit(req, { action: 'staff.update', entity: 'User', entityId: user._id, before, after: user });
    res.json(user.toJSON());
  }),
);

staffRouter.post(
  '/:id/temporary-password',
  permit('staff.write'),
  ah(async (req, res) => {
    const { id } = parse(idParams, req.params);
    const body = parse(z.object({ temporaryPassword: passwordSchema }).strict(), req.body);
    const user = await User.findOne({ _id: id, deletedAt: null });
    if (!user) throw notFound();
    if (await isOwnerRole(user.role)) assertCanTouchOwner(req);
    user.passwordHash = await hashPassword(body.temporaryPassword);
    user.mustChangePassword = true;
    user.passwordChangedAt = new Date();
    user.failedLogins = 0;
    user.lockedUntil = undefined;
    await user.save();
    await RefreshToken.updateMany({ user: user._id, revokedAt: null }, { revokedAt: new Date() });
    await audit(req, { action: 'staff.temporary_password', entity: 'User', entityId: user._id });
    res.status(204).end();
  }),
);

staffRouter.delete(
  '/:id',
  permit('staff.write'),
  ah(async (req, res) => {
    const { id } = parse(idParams, req.params);
    if (id === req.user!.id) throw badRequest('You cannot delete your own account.');
    const user = await User.findOne({ _id: id, deletedAt: null });
    if (!user) throw notFound();
    if (await isOwnerRole(user.role)) {
      assertCanTouchOwner(req);
      if ((await activeOwnerCount(id)) === 0) throw badRequest('There must always be at least one active owner.');
    }
    user.deletedAt = new Date();
    user.isActive = false;
    // Free the email for reuse while keeping history.
    user.email = `deleted+${user._id}@invalid.local`;
    await user.save();
    await RefreshToken.updateMany({ user: user._id, revokedAt: null }, { revokedAt: new Date() });
    await audit(req, { action: 'staff.delete', entity: 'User', entityId: user._id });
    res.status(204).end();
  }),
);

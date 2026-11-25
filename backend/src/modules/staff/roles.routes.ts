import { Router } from 'express';
import { z } from 'zod';
import { permit } from '../../middleware/auth.js';
import { parse } from '../../middleware/validate.js';
import { ah, badRequest, conflict, notFound } from '../../utils/http.js';
import { idParams } from '../../utils/objectId.js';
import { audit } from '../audit/audit.js';
import { Permission, Role, User } from '../users/models.js';
import { ALL_PERMISSIONS } from '../users/permissions.js';

export const rolesRouter = Router();

const permissionList = z.array(z.enum(ALL_PERMISSIONS as [string, ...string[]])).max(ALL_PERMISSIONS.length);

rolesRouter.get(
  '/permissions',
  permit('roles.read'),
  ah(async (_req, res) => {
    res.json(await Permission.find().sort({ group: 1, key: 1 }).select('key group description').lean());
  }),
);

rolesRouter.get(
  '/',
  permit('roles.read'),
  ah(async (_req, res) => {
    const roles = await Role.find().sort({ isSystem: -1, name: 1 }).lean();
    const counts = await User.aggregate<{ _id: unknown; n: number }>([
      { $match: { deletedAt: null } },
      { $group: { _id: '$role', n: { $sum: 1 } } },
    ]);
    const byRole = new Map(counts.map((c) => [String(c._id), c.n]));
    res.json(roles.map((r) => ({ ...r, userCount: byRole.get(String(r._id)) ?? 0 })));
  }),
);

rolesRouter.post(
  '/',
  permit('roles.write'),
  ah(async (req, res) => {
    const body = parse(
      z
        .object({
          name: z.string().trim().min(2).max(60),
          description: z.string().trim().max(300).default(''),
          permissions: permissionList,
        })
        .strict(),
      req.body,
    );
    if (await Role.exists({ name: new RegExp(`^${body.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i') })) {
      throw conflict('A role with that name already exists.', { fields: { name: 'Already exists.' } });
    }
    const role = await Role.create({ ...body, permissions: [...new Set(body.permissions)], isSystem: false });
    await audit(req, { action: 'role.create', entity: 'Role', entityId: role._id, after: role });
    res.status(201).json(role);
  }),
);

rolesRouter.patch(
  '/:id',
  permit('roles.write'),
  ah(async (req, res) => {
    const { id } = parse(idParams, req.params);
    const body = parse(
      z
        .object({
          name: z.string().trim().min(2).max(60).optional(),
          description: z.string().trim().max(300).optional(),
          permissions: permissionList.optional(),
        })
        .strict(),
      req.body,
    );
    const role = await Role.findById(id);
    if (!role) throw notFound();
    if (role.name === 'Owner') throw badRequest('The Owner role always has every permission and cannot be edited.');
    const before = role.toObject();
    if (body.name && role.isSystem && body.name !== role.name) throw badRequest('Built-in roles cannot be renamed.');
    if (body.name) role.name = body.name;
    if (body.description !== undefined) role.description = body.description;
    if (body.permissions) role.permissions = [...new Set(body.permissions)] as typeof role.permissions;
    role.version += 1;
    await role.save();
    await audit(req, { action: 'role.update', entity: 'Role', entityId: role._id, before, after: role });
    res.json(role);
  }),
);

rolesRouter.delete(
  '/:id',
  permit('roles.write'),
  ah(async (req, res) => {
    const { id } = parse(idParams, req.params);
    const role = await Role.findById(id);
    if (!role) throw notFound();
    if (role.isSystem) throw badRequest('Built-in roles cannot be deleted.');
    if (await User.exists({ role: role._id, deletedAt: null })) {
      throw badRequest('Move staff off this role before deleting it.');
    }
    await role.deleteOne();
    await audit(req, { action: 'role.delete', entity: 'Role', entityId: role._id, before: role });
    res.status(204).end();
  }),
);

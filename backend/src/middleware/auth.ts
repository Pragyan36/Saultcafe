import type { RequestHandler } from 'express';
import { ACCESS_COOKIE, verifyAccess } from '../modules/auth/tokens.js';
import { Role, User } from '../modules/users/models.js';
import { isPermissionKey, type PermissionKey } from '../modules/users/permissions.js';
import { forbidden, unauthorized } from '../utils/http.js';

/** Loads the signed-in staff user from the access cookie. Fresh from DB each request so
 *  disabling a user or changing a role takes effect immediately. */
export const requireAuth: RequestHandler = async (req, _res, next) => {
  try {
    const token = req.cookies?.[ACCESS_COOKIE];
    if (!token) throw unauthorized();
    let claims;
    try {
      claims = verifyAccess(token);
    } catch {
      throw unauthorized('Your session has expired. Please sign in again.');
    }
    const user = await User.findOne({ _id: claims.sub, deletedAt: null }).lean();
    if (!user || !user.isActive) throw unauthorized();
    if (user.passwordChangedAt && claims.iat && claims.iat * 1000 < user.passwordChangedAt.getTime() - 1000) {
      throw unauthorized('Your password was changed. Please sign in again.');
    }
    const role = await Role.findById(user.role).lean();
    if (!role) throw forbidden();
    req.user = {
      id: String(user._id),
      email: user.email,
      name: user.name,
      roleId: String(role._id),
      roleName: role.name,
      permissions: new Set(role.permissions.filter(isPermissionKey)),
      mustChangePassword: Boolean(user.mustChangePassword),
    };
    next();
  } catch (e) {
    next(e);
  }
};

/** Requires every listed permission. Use after requireAuth. */
export const permit =
  (...perms: PermissionKey[]): RequestHandler =>
  (req, _res, next) => {
    if (!req.user) return next(unauthorized());
    const missing = perms.filter((p) => !req.user!.permissions.has(p));
    if (missing.length) return next(forbidden());
    next();
  };

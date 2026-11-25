import { Router, type Request, type Response } from 'express';
import { z } from 'zod';
import { env } from '../../config/env.js';
import { requireAuth } from '../../middleware/auth.js';
import { csrfCookieOptions, CSRF_COOKIE, newCsrfToken } from '../../middleware/csrf.js';
import { authLimiter, passwordResetLimiter } from '../../middleware/rateLimit.js';
import { parse } from '../../middleware/validate.js';
import { ah, badRequest, unauthorized } from '../../utils/http.js';
import { audit } from '../audit/audit.js';
import { sendMail } from '../notifications/mailer.js';
import { RefreshToken, Role, User } from '../users/models.js';
import { dummyVerify, hashPassword, passwordSchema, verifyPassword } from './password.js';
import {
  clearAuthCookies,
  randomToken,
  REFRESH_COOKIE,
  REFRESH_TTL_DAYS,
  REFRESH_TTL_REMEMBER_DAYS,
  setAuthCookies,
  sha256,
  signAccess,
} from './tokens.js';

export const MAX_FAILED_LOGINS = 5;
export const LOCK_MINUTES = 15;
const RESET_TTL_MIN = 30;

const email = z.string().trim().toLowerCase().email('Enter a valid email.').max(254);

async function issueSession(req: Request, res: Response, userId: string, remember: boolean, family?: string) {
  const refresh = randomToken(32);
  const days = remember ? REFRESH_TTL_REMEMBER_DAYS : REFRESH_TTL_DAYS;
  await RefreshToken.create({
    user: userId,
    tokenHash: sha256(refresh),
    family: family ?? randomToken(12),
    expiresAt: new Date(Date.now() + days * 86_400_000),
    remember,
    ip: req.ip,
    userAgent: req.get('user-agent')?.slice(0, 300),
  });
  setAuthCookies(res, signAccess(userId), refresh, days);
  return refresh;
}

async function publicUser(userId: string) {
  const user = await User.findById(userId).lean();
  if (!user) throw unauthorized();
  const role = await Role.findById(user.role).lean();
  return {
    id: String(user._id),
    email: user.email,
    name: user.name,
    mustChangePassword: user.mustChangePassword,
    role: role ? { id: String(role._id), name: role.name } : null,
    permissions: role?.permissions ?? [],
  };
}

export const authRouter = Router();

authRouter.get('/csrf', (req, res) => {
  let token: string | undefined = req.cookies?.[CSRF_COOKIE];
  if (!token) {
    token = newCsrfToken();
    res.cookie(CSRF_COOKIE, token, csrfCookieOptions);
  }
  res.json({ csrfToken: token });
});

authRouter.post(
  '/login',
  authLimiter,
  ah(async (req, res) => {
    const body = parse(
      z.object({ email, password: z.string().min(1).max(200), remember: z.boolean().optional() }).strict(),
      req.body,
    );
    const generic = unauthorized('Email or password is incorrect.');
    const user = await User.findOne({ email: body.email, deletedAt: null }).select('+passwordHash');
    if (!user) {
      await dummyVerify(body.password);
      throw generic;
    }
    if (user.lockedUntil && user.lockedUntil > new Date()) {
      throw unauthorized(`Too many failed attempts. Try again after ${LOCK_MINUTES} minutes.`);
    }
    const ok = await verifyPassword(user.passwordHash, body.password);
    if (!ok || !user.isActive) {
      if (!ok) {
        user.failedLogins += 1;
        if (user.failedLogins >= MAX_FAILED_LOGINS) {
          user.lockedUntil = new Date(Date.now() + LOCK_MINUTES * 60_000);
          user.failedLogins = 0;
          await audit(req, { action: 'auth.locked', entity: 'User', entityId: user._id }, { id: String(user._id), email: user.email });
        }
        await user.save();
      }
      await audit(req, { action: 'auth.login_failed', entity: 'User', entityId: user._id }, { id: String(user._id), email: user.email });
      throw generic;
    }
    user.failedLogins = 0;
    user.lockedUntil = undefined;
    user.lastLoginAt = new Date();
    await user.save();
    await issueSession(req, res, String(user._id), body.remember ?? false);
    await audit(req, { action: 'auth.login', entity: 'User', entityId: user._id }, { id: String(user._id), email: user.email });
    res.json({ user: await publicUser(String(user._id)) });
  }),
);

authRouter.post(
  '/refresh',
  ah(async (req, res) => {
    const raw: string | undefined = req.cookies?.[REFRESH_COOKIE];
    if (!raw) throw unauthorized();
    const stored = await RefreshToken.findOne({ tokenHash: sha256(raw) });
    if (!stored || stored.expiresAt < new Date()) {
      clearAuthCookies(res);
      throw unauthorized('Your session has expired. Please sign in again.');
    }
    if (stored.revokedAt) {
      // A rotated token was used again: likely stolen. Kill the whole session family.
      await RefreshToken.updateMany({ family: stored.family, revokedAt: null }, { revokedAt: new Date() });
      await audit(req, { action: 'auth.refresh_reuse', entity: 'User', entityId: stored.user }, { id: String(stored.user), email: '' });
      clearAuthCookies(res);
      throw unauthorized('Your session has expired. Please sign in again.');
    }
    const user = await User.findOne({ _id: stored.user, deletedAt: null, isActive: true });
    if (!user) {
      clearAuthCookies(res);
      throw unauthorized();
    }
    const next = await issueSession(req, res, String(user._id), stored.remember, stored.family);
    stored.revokedAt = new Date();
    stored.replacedBy = sha256(next);
    await stored.save();
    res.json({ user: await publicUser(String(user._id)) });
  }),
);

authRouter.post(
  '/logout',
  ah(async (req, res) => {
    const raw: string | undefined = req.cookies?.[REFRESH_COOKIE];
    if (raw) {
      const t = await RefreshToken.findOneAndUpdate({ tokenHash: sha256(raw), revokedAt: null }, { revokedAt: new Date() });
      if (t) await audit(req, { action: 'auth.logout', entity: 'User', entityId: t.user }, { id: String(t.user), email: '' });
    }
    clearAuthCookies(res);
    res.status(204).end();
  }),
);

authRouter.post(
  '/logout-all',
  requireAuth,
  ah(async (req, res) => {
    await RefreshToken.updateMany({ user: req.user!.id, revokedAt: null }, { revokedAt: new Date() });
    await audit(req, { action: 'auth.logout_all', entity: 'User', entityId: req.user!.id });
    clearAuthCookies(res);
    res.status(204).end();
  }),
);

authRouter.get(
  '/me',
  requireAuth,
  ah(async (req, res) => {
    res.json({ user: await publicUser(req.user!.id) });
  }),
);

authRouter.post(
  '/password/change',
  requireAuth,
  authLimiter,
  ah(async (req, res) => {
    const body = parse(z.object({ currentPassword: z.string().min(1).max(200), newPassword: passwordSchema }).strict(), req.body);
    const user = await User.findById(req.user!.id).select('+passwordHash');
    if (!user || !(await verifyPassword(user.passwordHash, body.currentPassword))) {
      throw badRequest('Current password is incorrect.', { fields: { currentPassword: 'Current password is incorrect.' } });
    }
    if (body.currentPassword === body.newPassword) {
      throw badRequest('Choose a new password.', { fields: { newPassword: 'Choose a different password.' } });
    }
    user.passwordHash = await hashPassword(body.newPassword);
    user.passwordChangedAt = new Date();
    user.mustChangePassword = false;
    await user.save();
    await RefreshToken.updateMany({ user: user._id, revokedAt: null }, { revokedAt: new Date() });
    await issueSession(req, res, String(user._id), false);
    await audit(req, { action: 'auth.password_changed', entity: 'User', entityId: user._id });
    res.json({ user: await publicUser(String(user._id)) });
  }),
);

authRouter.post(
  '/password/forgot',
  passwordResetLimiter,
  ah(async (req, res) => {
    const body = parse(z.object({ email }).strict(), req.body);
    const user = await User.findOne({ email: body.email, deletedAt: null, isActive: true });
    if (user) {
      const token = randomToken(32);
      await User.updateOne(
        { _id: user._id },
        { resetTokenHash: sha256(token), resetTokenExpires: new Date(Date.now() + RESET_TTL_MIN * 60_000) },
      );
      const link = `${env.PUBLIC_SITE_URL}/admin/reset-password?token=${token}`;
      await sendMail({
        to: user.email,
        kind: 'password_reset',
        subject: 'Reset your SAULT admin password',
        text: `Hi ${user.name},\n\nUse this link within ${RESET_TTL_MIN} minutes to set a new password:\n${link}\n\nIf you didn't ask for this, ignore this email.`,
      });
      await audit(req, { action: 'auth.reset_requested', entity: 'User', entityId: user._id }, { id: String(user._id), email: user.email });
    }
    // Same response either way so emails can't be enumerated.
    res.status(204).end();
  }),
);

authRouter.post(
  '/password/reset',
  passwordResetLimiter,
  ah(async (req, res) => {
    const body = parse(z.object({ token: z.string().min(20).max(200), password: passwordSchema }).strict(), req.body);
    const user = await User.findOne({
      resetTokenHash: sha256(body.token),
      resetTokenExpires: { $gt: new Date() },
      deletedAt: null,
    });
    if (!user) throw badRequest('This reset link is invalid or has expired.');
    user.passwordHash = await hashPassword(body.password);
    user.passwordChangedAt = new Date();
    user.mustChangePassword = false;
    user.failedLogins = 0;
    user.lockedUntil = undefined;
    await user.save();
    await User.updateOne({ _id: user._id }, { $unset: { resetTokenHash: 1, resetTokenExpires: 1 } });
    await RefreshToken.updateMany({ user: user._id, revokedAt: null }, { revokedAt: new Date() });
    await audit(req, { action: 'auth.password_reset', entity: 'User', entityId: user._id }, { id: String(user._id), email: user.email });
    res.status(204).end();
  }),
);

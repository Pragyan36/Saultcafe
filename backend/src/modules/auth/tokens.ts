import crypto from 'node:crypto';
import jwt from 'jsonwebtoken';
import type { CookieOptions, Response } from 'express';
import { env, isProd } from '../../config/env.js';

export const ACCESS_COOKIE = 'sault_at';
export const REFRESH_COOKIE = 'sault_rt';
export const ACCESS_TTL_SEC = 15 * 60;
export const REFRESH_TTL_DAYS = 7;
export const REFRESH_TTL_REMEMBER_DAYS = 30;

export const sha256 = (v: string) => crypto.createHash('sha256').update(v).digest('hex');
export const randomToken = (bytes = 32) => crypto.randomBytes(bytes).toString('base64url');

export interface AccessClaims {
  sub: string;
  iat?: number;
}

export function signAccess(userId: string): string {
  return jwt.sign({}, env.JWT_ACCESS_SECRET, {
    algorithm: 'HS256',
    subject: userId,
    expiresIn: ACCESS_TTL_SEC,
    issuer: 'sault-api',
    audience: 'sault-staff',
  });
}

export function verifyAccess(token: string): AccessClaims {
  return jwt.verify(token, env.JWT_ACCESS_SECRET, {
    algorithms: ['HS256'],
    issuer: 'sault-api',
    audience: 'sault-staff',
  }) as AccessClaims;
}

const base: CookieOptions = { httpOnly: true, secure: isProd, sameSite: 'lax' };

export function setAuthCookies(res: Response, access: string, refresh: string, refreshDays: number) {
  res.cookie(ACCESS_COOKIE, access, { ...base, path: '/', maxAge: ACCESS_TTL_SEC * 1000 });
  res.cookie(REFRESH_COOKIE, refresh, {
    ...base,
    sameSite: 'strict',
    path: '/api/auth',
    maxAge: refreshDays * 86_400_000,
  });
}

export function clearAuthCookies(res: Response) {
  res.clearCookie(ACCESS_COOKIE, { ...base, path: '/' });
  res.clearCookie(REFRESH_COOKIE, { ...base, sameSite: 'strict', path: '/api/auth' });
}

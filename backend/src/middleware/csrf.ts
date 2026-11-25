import crypto from 'node:crypto';
import type { CookieOptions, RequestHandler } from 'express';
import { env, isProd } from '../config/env.js';
import { HttpError } from '../utils/http.js';

export const CSRF_COOKIE = 'sault_csrf';
export const CSRF_HEADER = 'x-csrf-token';

const SAFE = new Set(['GET', 'HEAD', 'OPTIONS']);

export const csrfCookieOptions: CookieOptions = {
  httpOnly: false, // the SPA must read it and echo it in a header
  secure: isProd,
  sameSite: 'lax',
  path: '/',
  maxAge: 1000 * 60 * 60 * 24 * 7,
};

export const newCsrfToken = () => crypto.randomBytes(32).toString('base64url');

function safeEqual(a: string, b: string) {
  const ab = Buffer.from(a);
  const bb = Buffer.from(b);
  return ab.length === bb.length && crypto.timingSafeEqual(ab, bb);
}

/**
 * Double-submit cookie CSRF protection + Origin check.
 * `exempt` paths (payment webhooks) authenticate with signatures instead.
 */
export function csrf(exempt: string[] = []): RequestHandler {
  return (req, res, next) => {
    let token: string | undefined = req.cookies?.[CSRF_COOKIE];
    if (!token) {
      token = newCsrfToken();
      res.cookie(CSRF_COOKIE, token, csrfCookieOptions);
      req.cookies = { ...(req.cookies ?? {}), [CSRF_COOKIE]: token };
    }
    if (SAFE.has(req.method) || exempt.some((p) => req.path.startsWith(p))) return next();

    const origin = req.get('origin');
    if (origin && !env.CORS_ORIGINS.includes(origin)) {
      return next(new HttpError(403, 'BAD_ORIGIN', 'Request origin not allowed.'));
    }
    const header = req.get(CSRF_HEADER);
    if (!header || !req.cookies?.[CSRF_COOKIE] || !safeEqual(header, req.cookies[CSRF_COOKIE])) {
      return next(new HttpError(403, 'CSRF', 'Security token missing or expired. Refresh the page and try again.'));
    }
    next();
  };
}

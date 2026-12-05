import crypto from 'node:crypto';
import type { RequestHandler } from 'express';
import { env } from '../config/env.js';

/**
 * The public website runs on Vercel and proxies /api/* here. Behind that proxy every request
 * arrives from a Vercel server, so rate limits and logs would lump many visitors together.
 * Vercel passes the visitor's address in x-real-ip and, on our proxy routes, adds a secret
 * header (x-edge-secret, the EDGE_PROXY_SECRET env var on both sides). Only when the secret
 * matches is that address used as req.ip; anyone calling the API directly can't fake it.
 */
export const edgeClientIp: RequestHandler = (req, _res, next) => {
  const secret = env.EDGE_PROXY_SECRET;
  const given = req.get('x-edge-secret');
  const ip = req.get('x-real-ip');
  if (secret && given && ip && /^[0-9a-fA-F:.]{2,45}$/.test(ip)) {
    const a = crypto.createHash('sha256').update(given).digest();
    const b = crypto.createHash('sha256').update(secret).digest();
    if (crypto.timingSafeEqual(a, b)) {
      Object.defineProperty(req, 'ip', { value: ip, configurable: true, enumerable: true });
    }
  }
  next();
};

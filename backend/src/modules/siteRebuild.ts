import type { RequestHandler } from 'express';
import { env } from '../config/env.js';
import { logger } from '../config/logger.js';

/**
 * The static website carries a copy of the menu, hours and page text taken when it was built.
 * After the owner changes any of those in the admin, ask Vercel to rebuild the site (via its
 * deploy hook) so the copy stays current. Edits come in bursts, so wait until they settle.
 */
const QUIET_MS = 90_000;
let timer: NodeJS.Timeout | null = null;

export function scheduleSiteRebuild(reason: string) {
  const hook = env.SITE_DEPLOY_HOOK;
  if (!hook) return;
  if (timer) clearTimeout(timer);
  timer = setTimeout(() => {
    timer = null;
    fetch(hook, {
      method: 'POST',
      signal: AbortSignal.timeout(15_000),
    })
      .then((r) => logger.info({ status: r.status, reason }, 'requested website rebuild'))
      .catch((err) => logger.warn({ err }, 'website rebuild request failed'));
  }, QUIET_MS);
  timer.unref?.();
}

/** Admin areas whose changes show on the public website. */
const PUBLIC_AREAS = new Set(['menu', 'settings', 'hero', 'content', 'gallery', 'hours', 'offers', 'reviews', 'uploads']);

export const rebuildSiteOnPublicEdits: RequestHandler = (req, res, next) => {
  if (req.method === 'GET') return next();
  const area = req.path.split('/')[1] ?? '';
  if (!PUBLIC_AREAS.has(area)) return next();
  res.on('finish', () => {
    if (res.statusCode < 400) scheduleSiteRebuild(area);
  });
  next();
};

// Build-time snapshot of the public data (menu, settings, hours, page text...) from the live API.
// The static site (Vercel) ships with this baked in, so visitors see the real menu instantly
// even while the API server on Render is still waking up. The site then refreshes it in the
// background from the API.
//
// Usage: node scripts/snapshot.mjs            (API from SNAPSHOT_API_URL, default the Render site)
// If the API can't be reached the previous snapshot file is kept, so a build never fails here.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const API = (process.env.SNAPSHOT_API_URL || 'https://saultcafe.onrender.com').replace(/\/+$/, '');
const OUT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'src', 'generated', 'snapshot.json');
const WAKE_TIMEOUT_MS = Number(process.env.SNAPSHOT_WAKE_TIMEOUT_MS || 150_000);

const ENDPOINTS = {
  settings: '/api/public/settings',
  menu: '/api/public/menu',
  hero: '/api/public/hero',
  hours: '/api/public/hours',
  gallery: '/api/public/gallery',
  promotions: '/api/public/promotions',
  reviews: '/api/public/reviews?page=1',
  'content:home': '/api/public/content/home',
  'content:about': '/api/public/content/about',
  'content:contact': '/api/public/content/contact',
  'content:privacy': '/api/public/content/privacy',
  'content:terms': '/api/public/content/terms',
};
// Without these the snapshot is not worth shipping.
const REQUIRED = ['settings', 'menu', 'hours'];

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function getJson(url, timeoutMs = 30_000) {
  const r = await fetch(url, { headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(timeoutMs) });
  const type = r.headers.get('content-type') || '';
  if (!r.ok || !type.includes('application/json')) {
    const err = new Error(`${r.status} ${type}`);
    err.status = r.status;
    throw err;
  }
  return r.json();
}

/** Render's free plan sleeps; keep asking until it answers (it shows an HTML "waking up" page meanwhile). */
async function wake() {
  const until = Date.now() + WAKE_TIMEOUT_MS;
  let lastErr;
  while (Date.now() < until) {
    try {
      const h = await getJson(`${API}/api/health`, 20_000);
      if (h?.ok && h.db !== 'down') return;
      lastErr = new Error('database not up yet');
    } catch (e) {
      lastErr = e;
    }
    await sleep(5_000);
  }
  throw new Error(`API did not wake up within ${WAKE_TIMEOUT_MS / 1000}s (${lastErr?.message})`);
}

async function main() {
  console.log(`[snapshot] reading public data from ${API}`);
  await wake();
  const data = {};
  for (const [key, ep] of Object.entries(ENDPOINTS)) {
    try {
      data[key] = await getJson(API + ep);
    } catch (e) {
      // Optional pages (e.g. no privacy text yet) answer 404: just leave them out.
      if (REQUIRED.includes(key)) throw new Error(`${ep}: ${e.message}`);
      console.log(`[snapshot]   skipped ${ep} (${e.message})`);
    }
  }
  const snapshot = { takenAt: new Date().toISOString(), source: API, data };
  fs.mkdirSync(path.dirname(OUT), { recursive: true });
  fs.writeFileSync(OUT, JSON.stringify(snapshot));
  const items = data.menu.categories.reduce((n, c) => n + c.items.length, 0);
  console.log(`[snapshot] saved: ${data.menu.categories.length} categories, ${items} items, ${Object.keys(data).length} endpoints`);
}

main().catch((e) => {
  const kept = fs.existsSync(OUT);
  console.warn(`[snapshot] WARNING: ${e.message}. ${kept ? 'Keeping the previous snapshot.' : 'No snapshot; the site will load data from the API.'}`);
  if (!kept) {
    fs.mkdirSync(path.dirname(OUT), { recursive: true });
    fs.writeFileSync(OUT, JSON.stringify({ takenAt: null, source: API, data: {} }));
  }
});

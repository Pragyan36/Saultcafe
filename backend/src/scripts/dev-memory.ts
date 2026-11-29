/**
 * Local preview without a database: runs the API on a throwaway in-memory SQLite database,
 * seeded with the menu, settings and a temporary owner login. Data is lost when the process stops.
 * Never use in production.
 *   npm run dev:memory
 */
import crypto from 'node:crypto';
import 'dotenv/config';

process.env.TURSO_DATABASE_URL = ':memory:';
delete process.env.TURSO_AUTH_TOKEN;
process.env.JWT_ACCESS_SECRET ||= crypto.randomBytes(48).toString('base64url');

let generated: string | undefined;
if (!process.env.SEED_OWNER_EMAIL || !process.env.SEED_OWNER_PASSWORD) {
  process.env.SEED_OWNER_EMAIL = 'owner@sault.local';
  generated = `Dev-${crypto.randomBytes(6).toString('hex')}`;
  process.env.SEED_OWNER_PASSWORD = generated;
}

const { connectDb } = await import('../config/db.js');
const { databaseUrl, env } = await import('../config/env.js');
const { logger } = await import('../config/logger.js');
const { seedAll } = await import('./seed-all.js');

await connectDb(databaseUrl);
await seedAll();
if (generated) {
  logger.warn(`[dev:memory] temporary owner login → ${env.SEED_OWNER_EMAIL} / ${generated}`);
}
await import('../server.js');

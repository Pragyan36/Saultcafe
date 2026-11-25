/**
 * Local preview without MongoDB Atlas: starts a throwaway in-memory MongoDB, seeds it and runs the API.
 * Data is lost when the process stops. Never use in production.
 *   npm run dev:memory
 */
import crypto from 'node:crypto';
import 'dotenv/config';
import { MongoMemoryServer } from 'mongodb-memory-server';

const mongo = await MongoMemoryServer.create();
process.env.MONGODB_URI = mongo.getUri('sault');
process.env.JWT_ACCESS_SECRET ||= crypto.randomBytes(48).toString('base64url');

let generated: string | undefined;
if (!process.env.SEED_OWNER_EMAIL || !process.env.SEED_OWNER_PASSWORD) {
  process.env.SEED_OWNER_EMAIL = 'owner@sault.local';
  generated = `Dev-${crypto.randomBytes(6).toString('hex')}`;
  process.env.SEED_OWNER_PASSWORD = generated;
}

const { connectDb } = await import('../config/db.js');
const { env } = await import('../config/env.js');
const { logger } = await import('../config/logger.js');
const { seedAll } = await import('./seed-all.js');

await connectDb(env.MONGODB_URI);
await seedAll();
if (generated) {
  logger.warn(`[dev:memory] temporary owner login → ${env.SEED_OWNER_EMAIL} / ${generated}`);
}
await import('../server.js');

const stop = async () => {
  await mongo.stop();
  process.exit(0);
};
process.on('SIGINT', () => void stop());
process.on('SIGTERM', () => void stop());

import { connectDb, disconnectDb } from '../config/db.js';
import { databaseUrl, env } from '../config/env.js';
import { logger } from '../config/logger.js';
import { seedAll } from './seed-all.js';

async function main() {
  await connectDb(databaseUrl, env.TURSO_AUTH_TOKEN);
  await seedAll();
  await disconnectDb();
}

main().catch(async (err) => {
  logger.fatal({ err }, 'seed failed');
  await disconnectDb().catch(() => {});
  process.exit(1);
});

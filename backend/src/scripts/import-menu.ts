import { connectDb, disconnectDb } from '../config/db.js';
import { databaseUrl, env } from '../config/env.js';
import { logger } from '../config/logger.js';
import { importMenu } from '../modules/menu/menu.seed.js';

/** Replace the live menu with src/modules/menu/menu.data.ts (see importMenu). */
async function main() {
  await connectDb(databaseUrl, env.TURSO_AUTH_TOKEN);
  await importMenu();
  await disconnectDb();
}

main().catch(async (err) => {
  logger.fatal({ err }, 'menu import failed');
  await disconnectDb().catch(() => {});
  process.exit(1);
});

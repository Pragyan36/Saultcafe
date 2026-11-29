import http from 'node:http';
import { createApp } from './app.js';
import { connectDb, disconnectDb } from './config/db.js';
import { isConnected } from './db/index.js';
import { databaseUrl, env } from './config/env.js';
import { logger } from './config/logger.js';
import { attachRealtime } from './modules/notifications/notifications.js';
import { startOrderCleanup } from './modules/orders/cleanup.js';
import { stripeMode } from './modules/orders/payments.js';

async function main() {
  // dev:memory connects (and seeds) before loading this file.
  if (!isConnected()) await connectDb(databaseUrl, env.TURSO_AUTH_TOKEN);
  const app = createApp();
  const server = http.createServer(app);
  attachRealtime(server);
  startOrderCleanup();
  logger.info({ stripe: stripeMode() }, 'card payments');
  server.listen(env.PORT, () => logger.info(`API listening on http://localhost:${env.PORT}`));

  const shutdown = async (signal: string) => {
    logger.info({ signal }, 'shutting down');
    server.close();
    await disconnectDb();
    process.exit(0);
  };
  process.on('SIGINT', () => void shutdown('SIGINT'));
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
}

main().catch((err) => {
  logger.fatal({ err }, 'failed to start');
  process.exit(1);
});

import fs from 'node:fs';
import path from 'node:path';
import { connect, disconnect, startSweeper, sweepExpired, syncAll } from '../db/index.js';
import { logger } from './logger.js';

/**
 * Connects to Turso (libsql://…) or a local SQLite file (file:…). Tables and indexes are
 * created on start, so a brand-new database works straight away.
 */
export async function connectDb(url: string, authToken?: string): Promise<void> {
  if (url.startsWith('file:')) {
    const file = url.slice('file:'.length).split('?')[0]!;
    if (file && file !== ':memory:') fs.mkdirSync(path.dirname(path.resolve(file)), { recursive: true });
  }
  connect(url, authToken);
  await syncAll();
  await sweepExpired();
  startSweeper();
  const where = url.startsWith('file:') || url === ':memory:' ? url : new URL(url.replace(/^libsql:/, 'https:')).host;
  logger.info({ db: where }, 'database connected');
}

export async function disconnectDb(): Promise<void> {
  await disconnect();
}

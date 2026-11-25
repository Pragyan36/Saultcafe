import mongoose from 'mongoose';
import { logger } from './logger.js';

mongoose.set('strictQuery', true);
// NoSQL injection: all request input passes zod (primitive types only) and
// express-mongo-sanitize strips `$`/`.` keys before any handler runs.

export async function connectDb(uri: string): Promise<typeof mongoose> {
  const conn = await mongoose.connect(uri, {
    serverSelectionTimeoutMS: 10_000,
    autoIndex: true,
  });
  logger.info({ db: conn.connection.name }, 'MongoDB connected');
  return conn;
}

export async function disconnectDb(): Promise<void> {
  await mongoose.disconnect();
}

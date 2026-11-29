import { afterAll, afterEach, beforeAll } from 'vitest';
import { clearAll, connect, disconnect } from '../src/db/index.js';

process.env.NODE_ENV = 'test';
process.env.JWT_ACCESS_SECRET ??= 'test-secret-test-secret-test-secret-test-secret';
process.env.CORS_ORIGINS ??= 'http://localhost:5173';

// Each test file gets its own in-memory SQLite database; tables are created on first use.
beforeAll(() => {
  connect(':memory:');
});

afterEach(async () => {
  await clearAll();
});

afterAll(async () => {
  await disconnect();
});

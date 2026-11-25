import argon2 from 'argon2';
import { z } from 'zod';

const OPTS = { type: argon2.argon2id, memoryCost: 19_456, timeCost: 2, parallelism: 1 } as const;

export const hashPassword = (plain: string) => argon2.hash(plain, OPTS);
export const verifyPassword = async (hash: string, plain: string) => {
  try {
    return await argon2.verify(hash, plain);
  } catch {
    return false;
  }
};

/** Precomputed hash used to keep login timing equal when the email doesn't exist. */
let dummyHash: string | undefined;
export const dummyVerify = async (plain: string) => {
  dummyHash ??= await hashPassword('not-a-real-password-placeholder');
  await verifyPassword(dummyHash, plain);
};

const COMMON = new Set([
  'password', 'password1', 'password123', '1234567890', '12345678910', 'qwertyuiop', 'letmein123',
  'iloveyou12', 'welcome123', 'admin12345', 'sault12345', 'saultcafe1', 'changeme123', 'abc1234567',
]);

export const passwordSchema = z
  .string()
  .min(10, 'Use at least 10 characters.')
  .max(200, 'Too long.')
  .refine((p) => !COMMON.has(p.toLowerCase()), 'That password is too common.')
  .refine((p) => /[a-zA-Z]/.test(p) && /[^a-zA-Z]/.test(p), 'Mix letters with numbers or symbols.');

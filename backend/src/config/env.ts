import dotenv from 'dotenv';
import { z } from 'zod';

// Tests must never pick up real keys from backend/.env (e.g. Stripe test keys).
if (process.env.NODE_ENV !== 'test') dotenv.config({ quiet: true });

const optional = z
  .string()
  .optional()
  .transform((v) => (v && v.trim() !== '' ? v.trim() : undefined));

const schema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().positive().default(4000),
  /** Turso database URL (libsql://<db>-<org>.turso.io). Locally a SQLite file is used when unset. */
  TURSO_DATABASE_URL: optional,
  /** Turso auth token (not needed for a local file). */
  TURSO_AUTH_TOKEN: optional,
  JWT_ACCESS_SECRET: z.string().min(32, 'JWT_ACCESS_SECRET must be at least 32 characters'),
  CORS_ORIGINS: z
    .string()
    .default('http://localhost:5173')
    .transform((v) => v.split(',').map((s) => s.trim()).filter(Boolean)),
  PUBLIC_SITE_URL: z.string().url().default('http://localhost:5173'),
  TRUST_PROXY: z.coerce.number().int().min(0).default(0),
  /** Path to frontend/dist; when set the API also serves the website. */
  FRONTEND_DIST: optional,

  SEED_OWNER_EMAIL: optional,
  SEED_OWNER_PASSWORD: optional,
  SEED_OWNER_NAME: optional,

  SMTP_HOST: optional,
  SMTP_PORT: z.coerce.number().int().positive().default(587),
  SMTP_USER: optional,
  SMTP_PASS: optional,
  MAIL_FROM: optional,

  CLOUDINARY_CLOUD_NAME: optional,
  CLOUDINARY_API_KEY: optional,
  CLOUDINARY_API_SECRET: optional,

  STRIPE_SECRET_KEY: optional,
  STRIPE_WEBHOOK_SECRET: optional,
  /** Publishable key (pk_…) — safe to send to browsers. */
  STRIPE_PUBLISHABLE_KEY: optional,

  /** Public website on Vercel: same value as Vercel's EDGE_PROXY_SECRET (sent as x-edge-secret). */
  EDGE_PROXY_SECRET: optional,
  /** Vercel deploy hook URL: rebuilds the website after menu/content edits in the admin. */
  SITE_DEPLOY_HOOK: z
    .string()
    .optional()
    .transform((v) => (v && v.trim() !== '' ? v.trim() : undefined))
    .pipe(z.string().url().startsWith('https://').optional()),
});

export type Env = z.infer<typeof schema>;

function load(): Env {
  const parsed = schema.safeParse(process.env);
  if (!parsed.success) {
    const msg = parsed.error.issues.map((i) => `  ${i.path.join('.')}: ${i.message}`).join('\n');
    throw new Error(`Invalid environment configuration:\n${msg}\nSee backend/.env.example`);
  }
  return parsed.data;
}

export const env = load();
if (env.NODE_ENV === 'production' && !env.TURSO_DATABASE_URL) {
  throw new Error('Invalid environment configuration:\n  TURSO_DATABASE_URL is required in production\nSee backend/.env.example');
}
/** Database to use: Turso when configured, otherwise a local SQLite file for development. */
export const databaseUrl = env.TURSO_DATABASE_URL ?? 'file:data/sault.db';
export const isProd = env.NODE_ENV === 'production';
export const isTest = env.NODE_ENV === 'test';

export const features = {
  smtp: Boolean(env.SMTP_HOST && env.MAIL_FROM),
  cloudinary: Boolean(env.CLOUDINARY_CLOUD_NAME && env.CLOUDINARY_API_KEY && env.CLOUDINARY_API_SECRET),
  stripe: Boolean(env.STRIPE_SECRET_KEY && env.STRIPE_WEBHOOK_SECRET && env.STRIPE_PUBLISHABLE_KEY),
};

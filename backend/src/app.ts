import crypto from 'node:crypto';
import cookieParser from 'cookie-parser';
import cors from 'cors';
import express from 'express';
import mongoSanitize from 'express-mongo-sanitize';
import helmet from 'helmet';
import mongoose from 'mongoose';
import { pinoHttp } from 'pino-http';
import { env, features, isProd } from './config/env.js';
import { logger } from './config/logger.js';
import { csrf } from './middleware/csrf.js';
import { errorHandler, notFoundHandler } from './middleware/error.js';
import { globalLimiter } from './middleware/rateLimit.js';
import { adminRouter } from './modules/admin.routes.js';
import { authRouter } from './modules/auth/auth.routes.js';
import { menuPublicRouter } from './modules/menu/menu.public.routes.js';
import { settingsPublicRouter } from './modules/settings/settings.js';

export const WEBHOOK_PATHS = ['/api/payments/stripe/webhook'];

export function createApp() {
  const app = express();
  app.disable('x-powered-by');
  if (env.TRUST_PROXY) app.set('trust proxy', env.TRUST_PROXY);

  app.use((req, res, next) => {
    req.requestId = crypto.randomUUID();
    res.setHeader('X-Request-Id', req.requestId);
    next();
  });
  app.use(pinoHttp({ logger, genReqId: (req) => (req as express.Request).requestId ?? crypto.randomUUID() }));

  app.use(
    helmet({
      contentSecurityPolicy: {
        useDefaults: true,
        directives: {
          'default-src': ["'self'"],
          'script-src': ["'self'", 'https://js.stripe.com'],
          'style-src': ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'],
          'font-src': ["'self'", 'https://fonts.gstatic.com'],
          'img-src': ["'self'", 'data:', 'blob:', 'https://res.cloudinary.com'],
          'media-src': ["'self'", 'blob:', 'https://res.cloudinary.com'],
          'frame-src': ['https://www.google.com', 'https://js.stripe.com', 'https://hooks.stripe.com'],
          'connect-src': ["'self'", 'https://api.stripe.com'],
          'frame-ancestors': ["'none'"],
          'upgrade-insecure-requests': isProd ? [] : null,
        },
      },
      hsts: isProd ? { maxAge: 15_552_000, includeSubDomains: true } : false,
      crossOriginEmbedderPolicy: false,
    }),
  );
  app.use(
    cors({
      origin: (origin, cb) => cb(null, !origin || env.CORS_ORIGINS.includes(origin)),
      credentials: true,
      methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'],
      allowedHeaders: ['Content-Type', 'X-CSRF-Token'],
      maxAge: 600,
    }),
  );
  app.use(globalLimiter);
  app.use(cookieParser());

  // Raw body for signed webhooks must be captured before the JSON parser.
  app.use(WEBHOOK_PATHS, express.raw({ type: 'application/json', limit: '1mb' }));
  app.use(express.json({ limit: '200kb' }));
  app.use(express.urlencoded({ extended: false, limit: '50kb' }));
  app.use(mongoSanitize({ replaceWith: '_' }));
  app.use('/api', csrf(WEBHOOK_PATHS.map((p) => p.replace(/^\/api/, ''))));

  app.get('/api/health', (_req, res) => {
    res.json({
      ok: true,
      db: mongoose.connection.readyState === 1 ? 'up' : 'down',
      integrations: features,
    });
  });

  app.use('/api/auth', authRouter);
  app.use('/api/admin', adminRouter);
  app.use('/api/public/menu', menuPublicRouter);
  app.use('/api/public/settings', settingsPublicRouter);

  app.use('/api', notFoundHandler);
  app.use(errorHandler);
  return app;
}

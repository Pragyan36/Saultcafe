import crypto from 'node:crypto';
import cookieParser from 'cookie-parser';
import cors from 'cors';
import compression from 'compression';
import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import helmet from 'helmet';
import { isConnected } from './db/index.js';
import { sanitizeKeys } from './middleware/sanitize.js';
import { pinoHttp } from 'pino-http';
import { env, features, isProd } from './config/env.js';
import { logger } from './config/logger.js';
import { csrf } from './middleware/csrf.js';
import { edgeClientIp } from './middleware/edgeProxy.js';
import { errorHandler, notFoundHandler } from './middleware/error.js';
import { globalLimiter } from './middleware/rateLimit.js';
import { adminRouter } from './modules/admin.routes.js';
import { authRouter } from './modules/auth/auth.routes.js';
import { menuPublicRouter } from './modules/menu/menu.public.routes.js';
import { settingsPublicRouter } from './modules/settings/settings.js';
import { contactPublicRouter } from './modules/content/contact.js';
import { contentPublicRouter } from './modules/content/content.js';
import { galleryPublicRouter } from './modules/gallery/gallery.js';
import { heroPublicRouter } from './modules/hero/hero.js';
import { UPLOAD_DIR } from './modules/uploads/storage.js';
import { hoursPublicRouter } from './modules/opening-hours/hours.js';
import { reservationsPublicRouter } from './modules/reservations/reservations.js';
import { ordersPublicRouter } from './modules/orders/orders.js';
import { paymentsWebhookRouter } from './modules/orders/payments.js';
import './modules/notifications/wiring.js';
import { offersPublicRouter } from './modules/offers/offers.js';
import { reviewsPublicRouter } from './modules/reviews/reviews.js';

export const WEBHOOK_PATHS = ['/api/payments/stripe/webhook'];

export function createApp() {
  const app = express();
  app.disable('x-powered-by');
  if (env.TRUST_PROXY) app.set('trust proxy', env.TRUST_PROXY);
  app.use(edgeClientIp);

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
  app.use(compression());
  app.use(globalLimiter);
  app.use(cookieParser());

  // Raw body for signed webhooks must be captured before the JSON parser.
  app.use(WEBHOOK_PATHS, express.raw({ type: 'application/json', limit: '1mb' }));
  app.use(express.json({ limit: '200kb' }));
  app.use(express.urlencoded({ extended: false, limit: '50kb' }));
  app.use(sanitizeKeys);
  app.use('/api', csrf(WEBHOOK_PATHS.map((p) => p.replace(/^\/api/, ''))));

  app.get('/api/health', (_req, res) => {
    res.json({
      ok: true,
      db: isConnected() ? 'up' : 'down',
      integrations: features,
    });
  });

  app.use('/api/auth', authRouter);
  app.use('/api/admin', adminRouter);
  app.use('/api/public/menu', menuPublicRouter);
  app.use('/api/public/settings', settingsPublicRouter);
  app.use('/api/public/content', contentPublicRouter);
  app.use('/api/public/hero', heroPublicRouter);
  app.use('/api/public/gallery', galleryPublicRouter);
  app.use('/api/public/contact', contactPublicRouter);
  app.use('/api/public/hours', hoursPublicRouter);
  app.use('/api/reservations', reservationsPublicRouter);
  app.use('/api/orders', ordersPublicRouter);
  app.use('/api/payments', paymentsWebhookRouter);
  app.use('/api/public/promotions', offersPublicRouter);
  app.use('/api/public/reviews', reviewsPublicRouter);

  // Locally stored uploads (when Cloudinary isn't configured). Files are re-encoded images or
  // magic-byte-checked videos with random names; served with no-sniff and a locked-down CSP.
  app.use(
    '/uploads',
    (_req, res, next) => {
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Content-Security-Policy', "default-src 'none'; sandbox");
      res.setHeader('Cross-Origin-Resource-Policy', 'same-site');
      next();
    },
    express.static(UPLOAD_DIR, { index: false, dotfiles: 'deny', fallthrough: false, maxAge: '30d', immutable: true }),
  );

  app.use('/api', notFoundHandler);

  // Production: serve the built React site from the same origin (cookies stay first-party).
  const dist = env.FRONTEND_DIST ? path.resolve(env.FRONTEND_DIST) : '';
  if (dist && fs.existsSync(path.join(dist, 'index.html'))) {
    app.use('/assets', express.static(path.join(dist, 'assets'), { immutable: true, maxAge: '1y', index: false }));
    app.use(express.static(dist, { index: false, maxAge: '1h' }));
    app.get(/^\/(?!api\/|uploads\/|socket\.io\/).*/, (_req, res) => {
      res.setHeader('Cache-Control', 'no-cache');
      res.sendFile(path.join(dist, 'index.html'));
    });
  }
  app.use(errorHandler);
  return app;
}

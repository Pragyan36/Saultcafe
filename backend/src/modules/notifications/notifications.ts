import crypto from 'node:crypto';
import type http from 'node:http';
import { Router } from 'express';
import { model, Schema } from '../../db/index.js';
import { parseCookie } from 'cookie';
import { Server } from 'socket.io';
import { z } from 'zod';
import { env } from '../../config/env.js';
import { logger } from '../../config/logger.js';
import { parse } from '../../middleware/validate.js';
import { ah, notFound } from '../../utils/http.js';
import { idParams } from '../../utils/objectId.js';
import { ACCESS_COOKIE, sha256, verifyAccess } from '../auth/tokens.js';
import { Role, User } from '../users/models.js';
import { isPermissionKey, type PermissionKey } from '../users/permissions.js';

/* ---------- model ---------- */
const notificationSchema = new Schema(
  {
    type: { type: String, required: true }, // order.new, reservation.new, review.new, contact.new, order.paid …
    title: { type: String, required: true, maxlength: 140 },
    body: { type: String, default: '', maxlength: 500 },
    link: { type: String, default: '' }, // admin path
    audience: { type: String, required: true }, // permission key needed to see it
    readBy: [{ type: Schema.Types.ObjectId, ref: 'User' }],
  },
  { timestamps: true },
);
notificationSchema.index({ createdAt: -1 });
notificationSchema.index({ createdAt: 1 }, { expireAfterSeconds: 60 * 60 * 24 * 90 });
export const Notification = model('Notification', notificationSchema);

/* ---------- realtime ---------- */
let io: Server | null = null;

/** Attach Socket.IO to the HTTP server. Staff authenticate with the same HttpOnly access cookie. */
export function attachRealtime(server: http.Server) {
  io = new Server(server, {
    cors: { origin: env.CORS_ORIGINS, credentials: true },
    serveClient: false,
  });
  io.use(async (socket, next) => {
    try {
      const origin = socket.handshake.headers.origin;
      if (origin && !env.CORS_ORIGINS.includes(origin)) return next(new Error('origin'));
      const token = parseCookie(socket.handshake.headers.cookie ?? '')[ACCESS_COOKIE];
      if (!token) {
        socket.data.staff = false;
        return next();
      }
      const claims = verifyAccess(token);
      const user = await User.findOne({ _id: claims.sub, isActive: true, deletedAt: null }).lean();
      const role = user ? await Role.findById(user.role).lean() : null;
      socket.data.staff = !!(user && role && !user.mustChangePassword);
      socket.data.userId = user ? String(user._id) : undefined;
      socket.data.perms = role?.permissions.filter(isPermissionKey) ?? [];
      next();
    } catch {
      socket.data.staff = false;
      next();
    }
  });
  io.on('connection', (socket) => {
    if (socket.data.staff) {
      socket.join('staff');
      for (const p of socket.data.perms as PermissionKey[]) socket.join(`perm:${p}`);
    }
    // Customers can follow one order with its tracking token.
    socket.on('track', async (msg: unknown, ack?: (ok: boolean) => void) => {
      const m = z.object({ publicId: z.string().regex(/^[\w-]{16}$/), token: z.string().min(20).max(100) }).safeParse(msg);
      if (!m.success) return ack?.(false);
      const { Order } = await import('../orders/order.models.js');
      const o = await Order.findOne({ publicId: m.data.publicId }).select('+trackingTokenHash').lean();
      const ok = !!o && crypto.timingSafeEqual(Buffer.from(o.trackingTokenHash), Buffer.from(sha256(m.data.token)));
      if (ok) socket.join(`order:${m.data.publicId}`);
      ack?.(ok);
    });
  });
  logger.info('realtime notifications ready');
  return io;
}

export function emitTo(room: string, event: string, payload: unknown) {
  io?.to(room).emit(event, payload);
}

/** Save + push a notification to staff who hold `audience`. */
export async function notify(n: { type: string; title: string; body?: string; link?: string; audience: PermissionKey }) {
  try {
    const doc = await Notification.create(n);
    emitTo(`perm:${n.audience}`, 'notification', { id: String(doc._id), type: n.type, title: n.title, body: n.body ?? '', link: n.link ?? '', createdAt: doc.createdAt });
  } catch (err) {
    logger.error({ err }, 'notify failed');
  }
}

/* ---------- admin routes ---------- */
export const notificationsAdminRouter = Router();

notificationsAdminRouter.get(
  '/',
  ah(async (req, res) => {
    const audience = [...req.user!.permissions];
    const filter = { audience: { $in: audience } };
    const [items, unread] = await Promise.all([
      Notification.find(filter).sort({ createdAt: -1 }).limit(50).lean(),
      Notification.countDocuments({ ...filter, readBy: { $ne: req.user!.id } }),
    ]);
    res.json({ unread, items: items.map((n) => ({ ...n, read: n.readBy.some((u: unknown) => String(u) === req.user!.id), readBy: undefined })) });
  }),
);

notificationsAdminRouter.post(
  '/read-all',
  ah(async (req, res) => {
    await Notification.updateMany({ audience: { $in: [...req.user!.permissions] } }, { $addToSet: { readBy: req.user!.id } });
    res.status(204).end();
  }),
);

notificationsAdminRouter.post(
  '/:id/read',
  ah(async (req, res) => {
    const { id } = parse(idParams, req.params);
    const n = await Notification.findOneAndUpdate({ _id: id, audience: { $in: [...req.user!.permissions] } }, { $addToSet: { readBy: req.user!.id } });
    if (!n) throw notFound();
    res.status(204).end();
  }),
);

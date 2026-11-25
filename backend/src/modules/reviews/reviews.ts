import crypto from 'node:crypto';
import { Router } from 'express';
import mongoose, { Schema } from 'mongoose';
import { z } from 'zod';
import { permit } from '../../middleware/auth.js';
import { publicWriteLimiter } from '../../middleware/rateLimit.js';
import { parse, parsePatch } from '../../middleware/validate.js';
import { ah, badRequest, notFound } from '../../utils/http.js';
import { idParams } from '../../utils/objectId.js';
import { paged, pageQuery, skip } from '../../utils/pagination.js';
import { registerDashboardWidget } from '../analytics/dashboard.js';
import { audit } from '../audit/audit.js';
import { sha256 } from '../auth/tokens.js';
import { notify } from '../notifications/notifications.js';
import { Order } from '../orders/order.models.js';

/** Customer reviews. Nothing is seeded: only real submissions, shown after staff approve them. */
const reviewSchema = new Schema(
  {
    name: { type: String, required: true, maxlength: 60 },
    rating: { type: Number, required: true, min: 1, max: 5 },
    body: { type: String, required: true, maxlength: 1500 },
    order: { type: Schema.Types.ObjectId, ref: 'Order' },
    verified: { type: Boolean, default: false },
    status: { type: String, enum: ['pending', 'approved', 'rejected'], default: 'pending' },
    reply: { type: String, default: '', maxlength: 1000 },
    repliedAt: Date,
    ip: String,
  },
  { timestamps: true },
);
reviewSchema.index({ status: 1, createdAt: -1 });
reviewSchema.index({ order: 1 }, { unique: true, sparse: true });
export const Review = mongoose.model('Review', reviewSchema);

export const reviewsPublicRouter = Router();

reviewsPublicRouter.get(
  '/',
  ah(async (req, res) => {
    const q = parse(pageQuery.extend({ limit: z.coerce.number().int().min(1).max(50).default(12) }), req.query);
    const filter = { status: 'approved' };
    const [items, total, agg] = await Promise.all([
      Review.find(filter).sort({ createdAt: -1 }).skip(skip(q)).limit(q.limit).select('name rating body verified reply repliedAt createdAt').lean(),
      Review.countDocuments(filter),
      Review.aggregate<{ avg: number; n: number }>([{ $match: filter }, { $group: { _id: null, avg: { $avg: '$rating' }, n: { $sum: 1 } } }]),
    ]);
    res.set('Cache-Control', 'public, max-age=60');
    res.json({ ...paged(items, total, q), average: agg[0] ? Math.round(agg[0].avg * 10) / 10 : null });
  }),
);

reviewsPublicRouter.post(
  '/',
  publicWriteLimiter,
  ah(async (req, res) => {
    const b = parse(
      z
        .object({
          name: z.string().trim().min(1, 'Enter your name.').max(60),
          rating: z.number().int().min(1).max(5),
          body: z.string().trim().min(10, 'Tell us a little more (10+ characters).').max(1500),
          order: z.object({ publicId: z.string().regex(/^[\w-]{16}$/), token: z.string().min(20).max(100) }).strict().optional(),
          website: z.string().max(0).optional(),
        })
        .strict(),
      req.body,
    );
    let orderId: unknown;
    if (b.order) {
      const o = await Order.findOne({ publicId: b.order.publicId }).select('+trackingTokenHash status').lean();
      if (!o || !crypto.timingSafeEqual(Buffer.from(o.trackingTokenHash), Buffer.from(sha256(b.order.token)))) throw badRequest('Order not found.');
      if (o.status !== 'COMPLETED') throw badRequest('You can review an order once it has been collected or delivered.');
      if (await Review.exists({ order: o._id })) throw badRequest('This order already has a review. Thank you!');
      orderId = o._id;
    }
    const r = await Review.create({ name: b.name, rating: b.rating, body: b.body, order: orderId, verified: !!orderId, ip: req.ip });
    await notify({ type: 'review.new', title: `New ${r.rating}★ review from ${r.name}`, body: r.body.slice(0, 140), link: '/admin/reviews', audience: 'reviews.read' });
    res.status(201).json({ ok: true, message: 'Thanks! Your review will appear once our team has checked it.' });
  }),
);

export const reviewsAdminRouter = Router();
reviewsAdminRouter.get(
  '/',
  permit('reviews.read'),
  ah(async (req, res) => {
    const q = parse(pageQuery.extend({ status: z.enum(['pending', 'approved', 'rejected']).optional() }), req.query);
    const filter = q.status ? { status: q.status } : {};
    const [items, total] = await Promise.all([Review.find(filter).sort({ createdAt: -1 }).skip(skip(q)).limit(q.limit).lean(), Review.countDocuments(filter)]);
    res.json(paged(items, total, q));
  }),
);
reviewsAdminRouter.patch(
  '/:id',
  permit('reviews.write'),
  ah(async (req, res) => {
    const { id } = parse(idParams, req.params);
    const b = parsePatch(z.object({ status: z.enum(['pending', 'approved', 'rejected']), reply: z.string().trim().max(1000) }).partial().strict(), req.body);
    const r = await Review.findById(id);
    if (!r) throw notFound();
    const before = r.toObject();
    if (b.status) r.status = b.status;
    if (b.reply !== undefined) {
      r.reply = b.reply;
      r.repliedAt = b.reply ? new Date() : undefined;
    }
    await r.save();
    await audit(req, { action: b.status ? `review.${b.status}` : 'review.reply', entity: 'Review', entityId: r._id, before, after: r });
    res.json(r);
  }),
);
reviewsAdminRouter.delete(
  '/:id',
  permit('reviews.write'),
  ah(async (req, res) => {
    const { id } = parse(idParams, req.params);
    const r = await Review.findByIdAndDelete(id);
    if (!r) throw notFound();
    await audit(req, { action: 'review.delete', entity: 'Review', entityId: r._id, before: r });
    res.status(204).end();
  }),
);

registerDashboardWidget({
  key: 'reviews',
  permission: 'reviews.read',
  load: async () => ({ pending: await Review.countDocuments({ status: 'pending' }) }),
});

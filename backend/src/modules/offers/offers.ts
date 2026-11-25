import { Router } from 'express';
import mongoose, { Schema } from 'mongoose';
import { z } from 'zod';
import { permit } from '../../middleware/auth.js';
import { parse, parsePatch } from '../../middleware/validate.js';
import { ah, badRequest, notFound } from '../../utils/http.js';
import { idParams, objectId } from '../../utils/objectId.js';
import { audit } from '../audit/audit.js';
import { Order } from '../orders/order.models.js';
import { FileAsset } from '../uploads/fileAsset.model.js';
import { registerAssetUsage } from '../uploads/uploads.routes.js';
import { Coupon } from './coupon.model.js';

/* ---------- Promotion: a public offer card, optionally tied to a coupon code ---------- */
const promotionSchema = new Schema(
  {
    title: { type: String, required: true, maxlength: 100 },
    body: { type: String, default: '', maxlength: 600 },
    image: { type: Schema.Types.ObjectId, ref: 'FileAsset' },
    coupon: { type: Schema.Types.ObjectId, ref: 'Coupon' },
    ctaLabel: { type: String, default: '', maxlength: 40 },
    ctaLink: { type: String, default: '', maxlength: 200 },
    startsAt: Date,
    endsAt: Date,
    isPublished: { type: Boolean, default: false },
    sortOrder: { type: Number, default: 0 },
  },
  { timestamps: true },
);
promotionSchema.index({ isPublished: 1, sortOrder: 1 });
export const Promotion = mongoose.model('Promotion', promotionSchema);
registerAssetUsage(async (id) => !!(await Promotion.exists({ image: id })));

/** Internal links only (e.g. /menu, /reserve) so promotions can't point visitors at other sites. */
const internalLink = z.union([z.literal(''), z.string().trim().max(200).regex(/^\/(?!\/)[\w\-/#?=&.]*$/, 'Use a link on this website, like /menu.')]);

export const offersPublicRouter = Router();
offersPublicRouter.get(
  '/',
  ah(async (_req, res) => {
    const now = new Date();
    const list = await Promotion.find({
      isPublished: true,
      $and: [{ $or: [{ startsAt: null }, { startsAt: { $lte: now } }] }, { $or: [{ endsAt: null }, { endsAt: { $gte: now } }] }],
    })
      .populate('image', 'url alt')
      .populate('coupon', 'code isActive endsAt')
      .sort({ sortOrder: 1, createdAt: -1 })
      .lean();
    res.set('Cache-Control', 'public, max-age=60');
    res.json(
      list.map((p: any) => ({
        id: String(p._id),
        title: p.title,
        body: p.body,
        image: p.image ? { url: p.image.url, alt: p.image.alt || p.title } : null,
        code: p.coupon?.isActive ? p.coupon.code : null,
        ctaLabel: p.ctaLabel,
        ctaLink: p.ctaLink,
        endsAt: p.endsAt,
      })),
    );
  }),
);

export const offersAdminRouter = Router();

/* ---------- coupons ---------- */
const couponBody = z
  .object({
    code: z.string().trim().toUpperCase().regex(/^[A-Z0-9-]{3,30}$/, 'Use 3–30 letters, numbers or dashes.'),
    description: z.string().trim().max(200).default(''),
    type: z.enum(['percent', 'fixed']),
    value: z.number().int().min(1),
    minSubtotalCents: z.number().int().min(0).default(0),
    maxDiscountCents: z.number().int().min(0).default(0),
    startsAt: z.coerce.date().nullable().optional(),
    endsAt: z.coerce.date().nullable().optional(),
    usageLimit: z.number().int().min(0).default(0),
    perCustomerLimit: z.number().int().min(0).default(0),
    isActive: z.boolean().default(true),
  })
  .strict()
  .refine((c) => c.type !== 'percent' || c.value <= 100, { path: ['value'], message: 'A percentage can be at most 100.' })
  .refine((c) => !c.startsAt || !c.endsAt || c.startsAt < c.endsAt, { path: ['endsAt'], message: 'End must be after start.' });

offersAdminRouter.get(
  '/coupons',
  permit('offers.read'),
  ah(async (_req, res) => {
    res.json(await Coupon.find().sort({ createdAt: -1 }).lean());
  }),
);
offersAdminRouter.post(
  '/coupons',
  permit('offers.write'),
  ah(async (req, res) => {
    const b = parse(couponBody, req.body);
    const c = await Coupon.create(b);
    await audit(req, { action: 'coupon.create', entity: 'Coupon', entityId: c._id, after: c });
    res.status(201).json(c);
  }),
);
offersAdminRouter.patch(
  '/coupons/:id',
  permit('offers.write'),
  ah(async (req, res) => {
    const { id } = parse(idParams, req.params);
    const b = parsePatch(
      z
        .object({
          description: z.string().trim().max(200),
          minSubtotalCents: z.number().int().min(0),
          maxDiscountCents: z.number().int().min(0),
          startsAt: z.coerce.date().nullable(),
          endsAt: z.coerce.date().nullable(),
          usageLimit: z.number().int().min(0),
          perCustomerLimit: z.number().int().min(0),
          isActive: z.boolean(),
        })
        .partial()
        .strict(),
      req.body,
    );
    const c = await Coupon.findById(id);
    if (!c) throw notFound();
    const before = c.toObject();
    c.set(b);
    await c.save();
    await audit(req, { action: 'coupon.update', entity: 'Coupon', entityId: c._id, before, after: c });
    res.json(c);
  }),
);
offersAdminRouter.delete(
  '/coupons/:id',
  permit('offers.write'),
  ah(async (req, res) => {
    const { id } = parse(idParams, req.params);
    if (await Order.exists({ coupon: id })) throw badRequest('This code has been used on orders. Switch it off instead of deleting it.');
    const c = await Coupon.findByIdAndDelete(id);
    if (!c) throw notFound();
    await Promotion.updateMany({ coupon: id }, { $unset: { coupon: 1 } });
    await audit(req, { action: 'coupon.delete', entity: 'Coupon', entityId: c._id, before: c });
    res.status(204).end();
  }),
);

/* ---------- promotions ---------- */
const promoBody = z
  .object({
    title: z.string().trim().min(1).max(100),
    body: z.string().trim().max(600).default(''),
    image: objectId.nullable().optional(),
    coupon: objectId.nullable().optional(),
    ctaLabel: z.string().trim().max(40).default(''),
    ctaLink: internalLink.default(''),
    startsAt: z.coerce.date().nullable().optional(),
    endsAt: z.coerce.date().nullable().optional(),
    isPublished: z.boolean().default(false),
  })
  .strict();

async function checkRefs(b: { image?: string | null; coupon?: string | null }) {
  if (b.image && !(await FileAsset.exists({ _id: b.image, kind: 'image', deletedAt: null }))) throw badRequest('Choose an image from the media library.');
  if (b.coupon && !(await Coupon.exists({ _id: b.coupon }))) throw badRequest('That discount code was not found.');
}

offersAdminRouter.get(
  '/promotions',
  permit('offers.read'),
  ah(async (_req, res) => {
    res.json(await Promotion.find().populate('image', 'url alt').populate('coupon', 'code').sort({ sortOrder: 1, createdAt: -1 }).lean());
  }),
);
offersAdminRouter.post(
  '/promotions',
  permit('offers.write'),
  ah(async (req, res) => {
    const b = parse(promoBody, req.body);
    await checkRefs(b);
    const p = await Promotion.create(b);
    await audit(req, { action: 'promotion.create', entity: 'Promotion', entityId: p._id, after: p });
    res.status(201).json(p);
  }),
);
offersAdminRouter.patch(
  '/promotions/:id',
  permit('offers.write'),
  ah(async (req, res) => {
    const { id } = parse(idParams, req.params);
    const b = parsePatch(promoBody.partial(), req.body);
    await checkRefs(b);
    const p = await Promotion.findById(id);
    if (!p) throw notFound();
    const before = p.toObject();
    p.set(b);
    await p.save();
    await audit(req, { action: 'promotion.update', entity: 'Promotion', entityId: p._id, before, after: p });
    res.json(p);
  }),
);
offersAdminRouter.delete(
  '/promotions/:id',
  permit('offers.write'),
  ah(async (req, res) => {
    const { id } = parse(idParams, req.params);
    const p = await Promotion.findByIdAndDelete(id);
    if (!p) throw notFound();
    await audit(req, { action: 'promotion.delete', entity: 'Promotion', entityId: p._id, before: p });
    res.status(204).end();
  }),
);

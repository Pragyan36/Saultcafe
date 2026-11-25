import { Router } from 'express';
import mongoose, { Schema } from 'mongoose';
import { z } from 'zod';
import { permit } from '../../middleware/auth.js';
import { parse } from '../../middleware/validate.js';
import { ah, badRequest, notFound } from '../../utils/http.js';
import { objectId } from '../../utils/objectId.js';
import { audit } from '../audit/audit.js';
import { MenuItem } from '../menu/menu.models.js';
import { FileAsset } from '../uploads/fileAsset.model.js';
import { registerAssetUsage } from '../uploads/uploads.routes.js';

/* ---------- model ---------- */
const contentSchema = new Schema(
  {
    key: { type: String, required: true, unique: true },
    data: { type: Schema.Types.Mixed, required: true },
    updatedBy: { type: Schema.Types.ObjectId, ref: 'User' },
  },
  { timestamps: true },
);
export const WebsiteContent = mongoose.model('WebsiteContent', contentSchema);

/* ---------- schemas per key: editable text only, no HTML anywhere ---------- */
const t = (max: number) => z.string().trim().max(max);
const assetRef = objectId.nullable();
export const ICONS = ['i-chef', 'i-bag', 'i-cup', 'i-seat', 'i-leaf', 'i-clock', 'i-pin', 'i-phone', 'i-bike', 'i-check'] as const;

const SCHEMAS = {
  home: z
    .object({
      hero: z.object({ script: t(60), headline: t(80).min(1), headlineAccent: t(80), lede: t(300) }).strict(),
      priceTag: z.object({ show: z.boolean(), itemId: objectId.nullable(), topLabel: t(20), bottomLabel: t(20) }).strict(),
      award: z.object({ show: z.boolean(), year: t(6), title: t(40), subtitle: t(40) }).strict(),
      features: z.array(z.object({ icon: z.enum(ICONS), title: t(40).min(1), text: t(80) }).strict()).max(4),
      popular: z.object({ eyebrow: t(60), title: t(80), sub: t(200) }).strict(),
      quality: z
        .object({
          eyebrow: t(60),
          title: t(100),
          body: t(1000),
          checks: z.array(t(60).min(1)).max(8),
          image: assetRef,
          stamp: z.object({ show: z.boolean(), line1: t(20), line2: t(20), small: t(20) }).strict(),
        })
        .strict(),
      specials: z.object({ eyebrow: t(60), title: t(80), sub: t(200), note: t(200) }).strict(),
      orderBand: z.object({ title: t(80), text: t(200) }).strict(),
      visit: z.object({ eyebrow: t(60), title: t(80), hoursNote: t(200) }).strict(),
    })
    .strict(),
  about: z.object({ eyebrow: t(60), title: t(100).min(1), paragraphs: z.array(t(2000).min(1)).max(12), image: assetRef }).strict(),
  contact: z.object({ eyebrow: t(60), title: t(100).min(1), intro: t(600) }).strict(),
  privacy: z.object({ title: t(100).min(1), body: t(30000) }).strict(),
  terms: z.object({ title: t(100).min(1), body: t(30000) }).strict(),
} as const;
export type ContentKey = keyof typeof SCHEMAS;
const KEYS = Object.keys(SCHEMAS) as [ContentKey, ...ContentKey[]];

registerAssetUsage(async (id) => !!(await WebsiteContent.exists({ $or: [{ 'data.quality.image': id }, { 'data.image': id }] })));

/* ---------- seed: copy taken word for word from original-ui/index.html ---------- */
export async function seedContent() {
  const quality = await FileAsset.findOneAndUpdate(
    { url: '/media/quality.jpg' },
    {
      $setOnInsert: {
        provider: 'static',
        url: '/media/quality.jpg',
        kind: 'image',
        mime: 'image/jpeg',
        width: 900,
        height: 900,
        alt: 'A SAULT drink held up on Main Road, Moonah, with the hills behind',
        isProtected: true,
      },
    },
    { upsert: true, new: true },
  );
  const hash = await MenuItem.findOne({ slug: 'house-made-hash-brown' }).lean();
  const body =
    "SAULT is the café a suburb needs. Regulars stop in for their morning coffee, tradies grab breakfast on the way to a job, and families settle in over carbonara and fish of the day.";
  const defaults: Record<string, unknown> = {
    home: {
      hero: {
        script: "Moonah's local café",
        headline: 'Hearty food &',
        headlineAccent: 'proper good coffee',
        lede: 'House-made hash browns, baked eggs, creamy pasta, burgers and fish of the day. Cooked fresh on Main Road, Tuesday to Sunday.',
      },
      priceTag: { show: !!hash, itemId: hash ? String(hash._id) : null, topLabel: 'Hash brown', bottomLabel: 'Bestseller' },
      // Hero badge (white pill). The café has not won an award, so it carries a slogan, not a claim.
      award: { show: true, year: '☕', title: 'Fresh food, good mood', subtitle: 'Your Main Road local' },
      features: [
        { icon: 'i-chef', title: 'Made fresh', text: 'Hash browns made in-house' },
        { icon: 'i-bag', title: 'Order ahead', text: 'Online, ready for pickup' },
        { icon: 'i-cup', title: 'Great coffee', text: 'Brewed to order' },
        { icon: 'i-seat', title: 'Dine in', text: 'Six days a week' },
      ],
      popular: { eyebrow: 'Most ordered', title: 'Our popular food items', sub: 'The dishes Moonah orders again and again.' },
      quality: {
        eyebrow: 'Why Moonah loves us',
        title: 'Where good food meets a proper welcome',
        body,
        checks: ['Hash browns made by hand', 'Lamb braised for 12 hours', 'Gluten-free options', 'Vegetarian dishes', 'Dine in or pick up', 'Fresh juices & smoothies'],
        image: String(quality!._id),
        stamp: { show: true, line1: 'Made', line2: 'fresh', small: 'Moonah' },
      },
      specials: { eyebrow: "Sault's specials", title: 'The big plates', sub: 'Proper lunches, served all day.', note: 'Add a mushroom, diane or pepper sauce to any special.' },
      orderBand: { title: 'Hungry? Order ahead.', text: 'Order online and pick it up hot from 110 Main Road.' },
      visit: { eyebrow: 'Come and say hello', title: 'Find us on Main Road', hoursNote: "Hours can change on public holidays. Call ahead if you're making a trip." },
    },
    // About reuses the original "Why Moonah loves us" copy; the owner can expand it in admin.
    about: { eyebrow: 'Why Moonah loves us', title: 'Where good food meets a proper welcome', paragraphs: [body], image: String(quality!._id) },
    contact: { eyebrow: 'Come and say hello', title: 'Contact us', intro: '' },
  };
  let created = 0;
  for (const [key, data] of Object.entries(defaults)) {
    const r = await WebsiteContent.updateOne({ key }, { $setOnInsert: { key, data } }, { upsert: true });
    created += r.upsertedCount;
  }
  return { created };
}

/* ---------- resolve asset ids → urls for the public site ---------- */
async function resolve(key: string, data: Record<string, any>) {
  const out = structuredClone(data);
  const asset = async (id?: string | null) => {
    if (!id) return null;
    const a = await FileAsset.findOne({ _id: id, deletedAt: null }).lean();
    return a ? { url: a.url, alt: a.alt, width: a.width, height: a.height } : null;
  };
  if (key === 'home') {
    out.quality.image = await asset(data.quality?.image);
    if (data.priceTag?.itemId) {
      const item = await MenuItem.findOne({ _id: data.priceTag.itemId, deletedAt: null }).lean();
      out.priceTag = item && data.priceTag.show ? { ...data.priceTag, priceCents: item.priceCents, slug: item.slug } : { show: false };
    }
  }
  if (key === 'about') out.image = await asset(data.image);
  return out;
}

export async function getContent(key: ContentKey) {
  return (await WebsiteContent.findOne({ key }).lean())?.data as Record<string, any> | undefined;
}

/* ---------- routes ---------- */
export const contentPublicRouter = Router();
contentPublicRouter.get(
  '/:key',
  ah(async (req, res) => {
    const { key } = parse(z.object({ key: z.enum(KEYS) }), req.params);
    const data = await getContent(key);
    if (!data) throw notFound();
    if ((key === 'privacy' || key === 'terms') && !data.body) throw notFound();
    res.set('Cache-Control', 'public, max-age=30');
    res.json(await resolve(key, data));
  }),
);

export const contentAdminRouter = Router();
contentAdminRouter.get(
  '/:key',
  permit('content.read'),
  ah(async (req, res) => {
    const { key } = parse(z.object({ key: z.enum(KEYS) }), req.params);
    const doc = await WebsiteContent.findOne({ key }).lean();
    res.json({ key, data: doc?.data ?? null, updatedAt: doc?.updatedAt ?? null });
  }),
);
contentAdminRouter.put(
  '/:key',
  permit('content.write'),
  ah(async (req, res) => {
    const { key } = parse(z.object({ key: z.enum(KEYS) }), req.params);
    const data = parse(SCHEMAS[key], req.body) as Record<string, any>;
    const ids = [data.quality?.image, data.image].filter(Boolean);
    if (ids.length && (await FileAsset.countDocuments({ _id: { $in: ids }, deletedAt: null, kind: 'image' })) !== ids.length) {
      throw badRequest('Choose an image from the media library.');
    }
    if (data.priceTag?.itemId && !(await MenuItem.exists({ _id: data.priceTag.itemId, deletedAt: null }))) {
      throw badRequest('That menu item no longer exists.');
    }
    const before = await getContent(key);
    await WebsiteContent.updateOne({ key }, { $set: { data, updatedBy: req.user!.id } }, { upsert: true });
    await audit(req, { action: 'content.update', entity: 'WebsiteContent', entityId: key, before, after: data });
    res.json({ key, data });
  }),
);

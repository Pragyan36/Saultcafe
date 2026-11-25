import { Router } from 'express';
import mongoose, { Schema } from 'mongoose';
import { z } from 'zod';
import { permit } from '../../middleware/auth.js';
import { parse, parsePatch } from '../../middleware/validate.js';
import { ah, badRequest, notFound } from '../../utils/http.js';
import { idParams, objectId } from '../../utils/objectId.js';
import { audit } from '../audit/audit.js';
import { FileAsset } from '../uploads/fileAsset.model.js';
import { registerAssetUsage } from '../uploads/uploads.routes.js';

/** Homepage hero media. Exactly one is active. The seeded original video can never be deleted. */
const heroSchema = new Schema(
  {
    label: { type: String, default: '', maxlength: 80 },
    type: { type: String, enum: ['video', 'image'], required: true },
    asset: { type: Schema.Types.ObjectId, ref: 'FileAsset', required: true },
    poster: { type: Schema.Types.ObjectId, ref: 'FileAsset' },
    isActive: { type: Boolean, default: false },
    isOriginal: { type: Boolean, default: false },
  },
  { timestamps: true },
);
heroSchema.index({ isActive: 1 });
export const HeroMedia = mongoose.model('HeroMedia', heroSchema);

registerAssetUsage(async (id) => !!(await HeroMedia.exists({ $or: [{ asset: id }, { poster: id }] })));

export async function seedHero() {
  if (await HeroMedia.exists({ isOriginal: true })) return { created: false };
  const video = await FileAsset.create({
    provider: 'static',
    url: '/media/hero.mp4',
    kind: 'video',
    mime: 'video/mp4',
    width: 720,
    height: 1280,
    durationSec: 4.1,
    bytes: 1094693,
    alt: 'SAULT café hero video',
    isProtected: true,
  });
  const poster = await FileAsset.create({
    provider: 'static',
    url: '/media/hero-poster.jpg',
    kind: 'image',
    mime: 'image/jpeg',
    bytes: 45975,
    alt: 'SAULT café',
    isProtected: true,
  });
  const anyActive = await HeroMedia.exists({ isActive: true });
  await HeroMedia.create({ label: 'Original hero video', type: 'video', asset: video._id, poster: poster._id, isActive: !anyActive, isOriginal: true });
  return { created: true };
}

const view = (h: Record<string, any>) => ({
  id: String(h._id),
  label: h.label,
  type: h.type,
  url: h.asset?.url,
  posterUrl: h.poster?.url ?? null,
  isActive: h.isActive,
  isOriginal: h.isOriginal,
  createdAt: h.createdAt,
});

export const heroPublicRouter = Router();
heroPublicRouter.get(
  '/',
  ah(async (_req, res) => {
    let h = await HeroMedia.findOne({ isActive: true }).populate('asset poster').lean();
    // Safety net: if nothing is active, fall back to the original.
    h ??= await HeroMedia.findOne({ isOriginal: true }).populate('asset poster').lean();
    if (!h) throw notFound();
    res.set('Cache-Control', 'public, max-age=60');
    const v = view(h);
    res.json({ type: v.type, url: v.url, posterUrl: v.posterUrl });
  }),
);

export const heroAdminRouter = Router();
heroAdminRouter.get(
  '/',
  permit('content.read'),
  ah(async (_req, res) => {
    const list = await HeroMedia.find().populate('asset poster').sort({ isOriginal: -1, createdAt: -1 }).lean();
    res.json(list.map(view));
  }),
);

heroAdminRouter.post(
  '/',
  permit('content.write'),
  ah(async (req, res) => {
    const body = parse(z.object({ label: z.string().trim().max(80).default(''), asset: objectId, poster: objectId.optional() }).strict(), req.body);
    const asset = await FileAsset.findOne({ _id: body.asset, deletedAt: null });
    if (!asset) throw badRequest('Upload the video or image first.');
    if (body.poster && !(await FileAsset.exists({ _id: body.poster, kind: 'image', deletedAt: null }))) throw badRequest('Poster must be an image.');
    const h = await HeroMedia.create({ label: body.label, type: asset.kind, asset: asset._id, poster: body.poster });
    await audit(req, { action: 'hero.create', entity: 'HeroMedia', entityId: h._id, after: h });
    res.status(201).json(h);
  }),
);

heroAdminRouter.patch(
  '/:id',
  permit('content.write'),
  ah(async (req, res) => {
    const { id } = parse(idParams, req.params);
    const body = parsePatch(z.object({ label: z.string().trim().max(80), poster: objectId.nullable() }).strict(), req.body);
    const h = await HeroMedia.findById(id);
    if (!h) throw notFound();
    if (body.label !== undefined) h.label = body.label;
    if (body.poster !== undefined) h.set('poster', body.poster ?? undefined);
    await h.save();
    res.json(h);
  }),
);

heroAdminRouter.post(
  '/:id/activate',
  permit('content.write'),
  ah(async (req, res) => {
    const { id } = parse(idParams, req.params);
    const h = await HeroMedia.findById(id);
    if (!h) throw notFound();
    await HeroMedia.updateMany({ _id: { $ne: h._id } }, { isActive: false });
    h.isActive = true;
    await h.save();
    await audit(req, { action: 'hero.activate', entity: 'HeroMedia', entityId: h._id });
    res.status(204).end();
  }),
);

heroAdminRouter.delete(
  '/:id',
  permit('content.write'),
  ah(async (req, res) => {
    const { id } = parse(idParams, req.params);
    const h = await HeroMedia.findById(id);
    if (!h) throw notFound();
    if (h.isOriginal) throw badRequest('The original hero video is kept permanently.');
    if (h.isActive) throw badRequest('Switch to another hero first.');
    await h.deleteOne();
    await audit(req, { action: 'hero.delete', entity: 'HeroMedia', entityId: h._id, before: h });
    res.status(204).end();
  }),
);

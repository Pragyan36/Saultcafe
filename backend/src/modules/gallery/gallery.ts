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

const gallerySchema = new Schema(
  {
    asset: { type: Schema.Types.ObjectId, ref: 'FileAsset', required: true },
    caption: { type: String, default: '', maxlength: 200 },
    alt: { type: String, default: '', maxlength: 300 },
    sortOrder: { type: Number, default: 0 },
    isPublished: { type: Boolean, default: true },
  },
  { timestamps: true },
);
gallerySchema.index({ isPublished: 1, sortOrder: 1 });
export const GalleryItem = mongoose.model('GalleryItem', gallerySchema);

registerAssetUsage(async (id) => !!(await GalleryItem.exists({ asset: id })));

export const galleryPublicRouter = Router();
galleryPublicRouter.get(
  '/',
  ah(async (_req, res) => {
    const items = await GalleryItem.find({ isPublished: true }).populate('asset').sort({ sortOrder: 1, createdAt: -1 }).lean();
    res.set('Cache-Control', 'public, max-age=60');
    res.json(
      items
        .filter((g: any) => g.asset && !g.asset.deletedAt)
        .map((g: any) => ({ id: String(g._id), url: g.asset.url, kind: g.asset.kind, width: g.asset.width, height: g.asset.height, caption: g.caption, alt: g.alt || g.caption || g.asset.alt })),
    );
  }),
);

export const galleryAdminRouter = Router();
galleryAdminRouter.get(
  '/',
  permit('content.read'),
  ah(async (_req, res) => {
    res.json(await GalleryItem.find().populate('asset', 'url kind alt width height').sort({ sortOrder: 1, createdAt: -1 }).lean());
  }),
);

galleryAdminRouter.post(
  '/',
  permit('content.write'),
  ah(async (req, res) => {
    const body = parse(
      z.object({ asset: objectId, caption: z.string().trim().max(200).default(''), alt: z.string().trim().max(300).default(''), isPublished: z.boolean().default(true) }).strict(),
      req.body,
    );
    if (!(await FileAsset.exists({ _id: body.asset, deletedAt: null }))) throw badRequest('Upload the photo first.');
    const first = await GalleryItem.findOne().sort({ sortOrder: 1 }).lean();
    const g = await GalleryItem.create({ ...body, sortOrder: (first?.sortOrder ?? 0) - 10 });
    await audit(req, { action: 'gallery.create', entity: 'GalleryItem', entityId: g._id, after: g });
    res.status(201).json(g);
  }),
);

galleryAdminRouter.patch(
  '/reorder',
  permit('content.write'),
  ah(async (req, res) => {
    const { ids } = parse(z.object({ ids: z.array(objectId).min(1).max(500) }).strict(), req.body);
    await GalleryItem.bulkWrite(ids.map((id, i) => ({ updateOne: { filter: { _id: id }, update: { sortOrder: (i + 1) * 10 } } })));
    res.status(204).end();
  }),
);

galleryAdminRouter.patch(
  '/:id',
  permit('content.write'),
  ah(async (req, res) => {
    const { id } = parse(idParams, req.params);
    const body = parsePatch(z.object({ caption: z.string().trim().max(200), alt: z.string().trim().max(300), isPublished: z.boolean() }).partial().strict(), req.body);
    const g = await GalleryItem.findByIdAndUpdate(id, body, { new: true });
    if (!g) throw notFound();
    await audit(req, { action: 'gallery.update', entity: 'GalleryItem', entityId: g._id, after: g });
    res.json(g);
  }),
);

galleryAdminRouter.delete(
  '/:id',
  permit('content.write'),
  ah(async (req, res) => {
    const { id } = parse(idParams, req.params);
    const g = await GalleryItem.findByIdAndDelete(id);
    if (!g) throw notFound();
    await audit(req, { action: 'gallery.delete', entity: 'GalleryItem', entityId: g._id, before: g });
    res.status(204).end();
  }),
);

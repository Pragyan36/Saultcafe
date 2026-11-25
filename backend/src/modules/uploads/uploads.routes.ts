import { Router } from 'express';
import multer from 'multer';
import { z } from 'zod';
import { permit } from '../../middleware/auth.js';
import { parse, parsePatch } from '../../middleware/validate.js';
import { ah, badRequest, notFound } from '../../utils/http.js';
import { idParams } from '../../utils/objectId.js';
import { paged, pageQuery, skip } from '../../utils/pagination.js';
import { audit } from '../audit/audit.js';
import { FileAsset } from './fileAsset.model.js';
import { LIMITS, removeStored, storeUpload } from './storage.js';

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: LIMITS.video, files: 1, fields: 5 },
});

/** Every collection that may point at a FileAsset. Modules register here so delete can check usage. */
const usageChecks: ((id: string) => Promise<boolean>)[] = [];
export const registerAssetUsage = (fn: (id: string) => Promise<boolean>) => usageChecks.push(fn);

export const uploadsRouter = Router();

uploadsRouter.post(
  '/',
  permit('media.write'),
  (req, res, next) =>
    upload.single('file')(req, res, (err) => {
      if (err instanceof multer.MulterError) return next(badRequest(err.code === 'LIMIT_FILE_SIZE' ? 'That file is too large.' : 'Upload failed.'));
      next(err);
    }),
  ah(async (req, res) => {
    if (!req.file) throw badRequest('Choose a file to upload.');
    const alt = parse(z.string().trim().max(300).default(''), req.body?.alt);
    const stored = await storeUpload(req.file.buffer);
    const asset = await FileAsset.create({
      ...stored,
      alt,
      originalName: req.file.originalname.slice(0, 200),
      uploadedBy: req.user!.id,
    });
    await audit(req, { action: 'media.upload', entity: 'FileAsset', entityId: asset._id, after: asset });
    res.status(201).json(asset);
  }),
);

uploadsRouter.get(
  '/',
  permit('content.read'),
  ah(async (req, res) => {
    const q = parse(pageQuery.extend({ kind: z.enum(['image', 'video']).optional() }), req.query);
    const filter = { deletedAt: null, ...(q.kind ? { kind: q.kind } : {}) };
    const [items, total] = await Promise.all([
      FileAsset.find(filter).sort({ createdAt: -1 }).skip(skip(q)).limit(q.limit).lean(),
      FileAsset.countDocuments(filter),
    ]);
    res.json(paged(items, total, q));
  }),
);

uploadsRouter.patch(
  '/:id',
  permit('media.write'),
  ah(async (req, res) => {
    const { id } = parse(idParams, req.params);
    const body = parsePatch(z.object({ alt: z.string().trim().max(300) }).strict(), req.body);
    const a = await FileAsset.findOneAndUpdate({ _id: id, deletedAt: null }, body, { new: true });
    if (!a) throw notFound();
    res.json(a);
  }),
);

uploadsRouter.delete(
  '/:id',
  permit('media.write'),
  ah(async (req, res) => {
    const { id } = parse(idParams, req.params);
    const a = await FileAsset.findOne({ _id: id, deletedAt: null });
    if (!a) throw notFound();
    if (a.isProtected) throw badRequest('This is an original site asset and cannot be deleted.');
    for (const used of usageChecks) if (await used(id)) throw badRequest('This file is in use. Remove it from where it is used first.');
    a.deletedAt = new Date();
    await a.save();
    await removeStored(a);
    await audit(req, { action: 'media.delete', entity: 'FileAsset', entityId: a._id, before: a });
    res.status(204).end();
  }),
);

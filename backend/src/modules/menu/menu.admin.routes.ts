import { Router } from 'express';
import { z } from 'zod';
import { permit } from '../../middleware/auth.js';
import { parse, parsePatch } from '../../middleware/validate.js';
import { ah, badRequest, notFound } from '../../utils/http.js';
import { escapeRegex, idParams, objectId } from '../../utils/objectId.js';
import { paged, pageQuery, skip } from '../../utils/pagination.js';
import { uniqueSlug } from '../../utils/slug.js';
import { audit } from '../audit/audit.js';
import { FileAsset } from '../uploads/fileAsset.model.js';
import { registerAssetUsage } from '../uploads/uploads.routes.js';
import { DIETARY, MenuCategory, MenuItem, ProductOption } from './menu.models.js';

export const menuAdminRouter = Router();

registerAssetUsage(async (id) => !!(await MenuItem.exists({ image: id, deletedAt: null })) || !!(await MenuCategory.exists({ image: id, deletedAt: null })));

const cents = z.number().int('Use whole cents.').min(0).max(1_000_000);
const text = (max: number) => z.string().trim().max(max);

/* ================= Categories ================= */
const categoryBody = z
  .object({
    name: text(80).min(1, 'Enter a name.'),
    description: text(500).default(''),
    isActive: z.boolean().default(true),
    image: objectId.nullable().optional(),
  })
  .strict();

menuAdminRouter.get(
  '/categories',
  permit('menu.read'),
  ah(async (_req, res) => {
    const cats = await MenuCategory.find({ deletedAt: null }).sort({ sortOrder: 1, name: 1 }).lean();
    const counts = await MenuItem.aggregate<{ _id: unknown; n: number }>([
      { $match: { deletedAt: null } },
      { $group: { _id: '$category', n: { $sum: 1 } } },
    ]);
    const by = new Map(counts.map((c) => [String(c._id), c.n]));
    res.json(cats.map((c) => ({ ...c, itemCount: by.get(String(c._id)) ?? 0 })));
  }),
);

menuAdminRouter.post(
  '/categories',
  permit('menu.write'),
  ah(async (req, res) => {
    const body = parse(categoryBody, req.body);
    const last = await MenuCategory.findOne({ deletedAt: null }).sort({ sortOrder: -1 }).lean();
    const cat = await MenuCategory.create({
      ...body,
      slug: await uniqueSlug(MenuCategory, body.name),
      sortOrder: (last?.sortOrder ?? 0) + 10,
    });
    await audit(req, { action: 'category.create', entity: 'MenuCategory', entityId: cat._id, after: cat });
    res.status(201).json(cat);
  }),
);

menuAdminRouter.patch(
  '/categories/reorder',
  permit('menu.write'),
  ah(async (req, res) => {
    const { ids } = parse(z.object({ ids: z.array(objectId).min(1).max(200) }).strict(), req.body);
    await MenuCategory.bulkWrite(ids.map((id, i) => ({ updateOne: { filter: { _id: id }, update: { sortOrder: (i + 1) * 10 } } })));
    await audit(req, { action: 'category.reorder', entity: 'MenuCategory', after: ids });
    res.status(204).end();
  }),
);

menuAdminRouter.patch(
  '/categories/:id',
  permit('menu.write'),
  ah(async (req, res) => {
    const { id } = parse(idParams, req.params);
    const body = parsePatch(categoryBody.partial(), req.body);
    const cat = await MenuCategory.findOne({ _id: id, deletedAt: null });
    if (!cat) throw notFound();
    const before = cat.toObject();
    if (body.name && body.name !== cat.name) cat.slug = await uniqueSlug(MenuCategory, body.name, cat._id);
    cat.set(body);
    await cat.save();
    await audit(req, { action: 'category.update', entity: 'MenuCategory', entityId: cat._id, before, after: cat });
    res.json(cat);
  }),
);

menuAdminRouter.delete(
  '/categories/:id',
  permit('menu.write'),
  ah(async (req, res) => {
    const { id } = parse(idParams, req.params);
    const cat = await MenuCategory.findOne({ _id: id, deletedAt: null });
    if (!cat) throw notFound();
    if (await MenuItem.exists({ category: cat._id, deletedAt: null })) {
      throw badRequest('Move or delete the items in this category first.');
    }
    cat.deletedAt = new Date();
    cat.slug = `${cat.slug}--deleted-${cat._id}`;
    await cat.save();
    await audit(req, { action: 'category.delete', entity: 'MenuCategory', entityId: cat._id, before: cat });
    res.status(204).end();
  }),
);

/* ================= Option groups ================= */
const optionBody = z
  .object({
    name: text(80).min(1, 'Enter a name.'),
    internalName: text(80).default(''),
    minSelect: z.number().int().min(0).max(20).default(0),
    maxSelect: z.number().int().min(1).max(20).default(1),
    choices: z
      .array(
        z
          .object({
            _id: objectId.optional(),
            name: text(80).min(1, 'Enter a choice name.'),
            priceCents: cents.default(0),
            isAvailable: z.boolean().default(true),
          })
          .strict(),
      )
      .min(1, 'Add at least one choice.')
      .max(40),
  })
  .strict()
  .refine((v) => v.minSelect <= v.maxSelect, { path: ['minSelect'], message: 'Minimum cannot be more than maximum.' })
  .refine((v) => v.minSelect <= v.choices.length, { path: ['minSelect'], message: 'Minimum is more than the number of choices.' });

menuAdminRouter.get(
  '/option-groups',
  permit('menu.read'),
  ah(async (_req, res) => {
    const groups = await ProductOption.find({ deletedAt: null }).sort({ name: 1 }).lean();
    const usage = await MenuItem.aggregate<{ _id: unknown; n: number }>([
      { $match: { deletedAt: null } },
      { $unwind: '$optionGroups' },
      { $group: { _id: '$optionGroups', n: { $sum: 1 } } },
    ]);
    const by = new Map(usage.map((u) => [String(u._id), u.n]));
    res.json(groups.map((g) => ({ ...g, itemCount: by.get(String(g._id)) ?? 0 })));
  }),
);

menuAdminRouter.post(
  '/option-groups',
  permit('menu.write'),
  ah(async (req, res) => {
    const body = parse(optionBody, req.body);
    const g = await ProductOption.create(body);
    await audit(req, { action: 'option.create', entity: 'ProductOption', entityId: g._id, after: g });
    res.status(201).json(g);
  }),
);

menuAdminRouter.put(
  '/option-groups/:id',
  permit('menu.write'),
  ah(async (req, res) => {
    const { id } = parse(idParams, req.params);
    const body = parse(optionBody, req.body);
    const g = await ProductOption.findOne({ _id: id, deletedAt: null });
    if (!g) throw notFound();
    const before = g.toObject();
    g.set(body);
    await g.save();
    await audit(req, { action: 'option.update', entity: 'ProductOption', entityId: g._id, before, after: g });
    res.json(g);
  }),
);

menuAdminRouter.delete(
  '/option-groups/:id',
  permit('menu.write'),
  ah(async (req, res) => {
    const { id } = parse(idParams, req.params);
    const g = await ProductOption.findOne({ _id: id, deletedAt: null });
    if (!g) throw notFound();
    if (await MenuItem.exists({ optionGroups: g._id, deletedAt: null })) {
      throw badRequest('Remove this option group from its menu items first.');
    }
    g.deletedAt = new Date();
    await g.save();
    await audit(req, { action: 'option.delete', entity: 'ProductOption', entityId: g._id, before: g });
    res.status(204).end();
  }),
);

/* ================= Items ================= */
const itemBody = z
  .object({
    name: text(100).min(1, 'Enter a name.'),
    description: text(600).default(''),
    category: objectId,
    priceCents: cents,
    image: objectId.nullable().optional(),
    badges: z.array(text(30).min(1)).max(5).default([]),
    dietary: z.array(z.enum(DIETARY)).max(4).default([]),
    isAvailable: z.boolean().default(true),
    isFeatured: z.boolean().default(false),
    featuredSort: z.number().int().min(0).max(999).default(0),
    isSpecial: z.boolean().default(false),
    variations: z
      .array(
        z
          .object({
            _id: objectId.optional(),
            name: text(60).min(1, 'Enter a size name.'),
            priceCents: cents,
            isDefault: z.boolean().default(false),
            isAvailable: z.boolean().default(true),
          })
          .strict(),
      )
      .max(10)
      .default([])
      .refine((v) => v.length === 0 || v.filter((x) => x.isDefault).length === 1, 'Pick exactly one default size.'),
    optionGroups: z.array(objectId).max(10).default([]),
  })
  .strict();

async function assertRefs(body: { category?: string; optionGroups?: string[]; image?: string | null }) {
  if (body.image && !(await FileAsset.exists({ _id: body.image, kind: 'image', deletedAt: null }))) {
    throw badRequest('Choose an image from the media library.', { fields: { image: 'Image not found.' } });
  }
  if (body.category && !(await MenuCategory.exists({ _id: body.category, deletedAt: null }))) {
    throw badRequest('Category not found.', { fields: { category: 'Category not found.' } });
  }
  if (body.optionGroups?.length) {
    const n = await ProductOption.countDocuments({ _id: { $in: body.optionGroups }, deletedAt: null });
    if (n !== new Set(body.optionGroups).size) throw badRequest('An option group was not found.');
  }
}

menuAdminRouter.get(
  '/items',
  permit('menu.read'),
  ah(async (req, res) => {
    const q = parse(
      pageQuery.extend({
        limit: z.coerce.number().int().min(1).max(200).default(100),
        category: objectId.optional(),
        q: z.string().trim().max(100).optional(),
        available: z.enum(['true', 'false']).optional(),
      }),
      req.query,
    );
    const filter: Record<string, unknown> = { deletedAt: null };
    if (q.category) filter.category = q.category;
    if (q.available) filter.isAvailable = q.available === 'true';
    if (q.q) filter.name = new RegExp(escapeRegex(q.q), 'i');
    const [items, total] = await Promise.all([
      MenuItem.find(filter).populate('category', 'name').populate('image', 'url alt').sort({ sortOrder: 1, name: 1 }).skip(skip(q)).limit(q.limit).lean(),
      MenuItem.countDocuments(filter),
    ]);
    res.json(paged(items, total, q));
  }),
);

menuAdminRouter.get(
  '/items/:id',
  permit('menu.read'),
  ah(async (req, res) => {
    const { id } = parse(idParams, req.params);
    const item = await MenuItem.findOne({ _id: id, deletedAt: null }).populate('image', 'url alt').lean();
    if (!item) throw notFound();
    res.json(item);
  }),
);

menuAdminRouter.post(
  '/items',
  permit('menu.write'),
  ah(async (req, res) => {
    const body = parse(itemBody, req.body);
    await assertRefs(body);
    const last = await MenuItem.findOne({ category: body.category, deletedAt: null }).sort({ sortOrder: -1 }).lean();
    const item = await MenuItem.create({
      ...body,
      slug: await uniqueSlug(MenuItem, body.name),
      sortOrder: (last?.sortOrder ?? 0) + 10,
    });
    await audit(req, { action: 'item.create', entity: 'MenuItem', entityId: item._id, after: item });
    res.status(201).json(item);
  }),
);

menuAdminRouter.patch(
  '/items/reorder',
  permit('menu.write'),
  ah(async (req, res) => {
    const { ids } = parse(z.object({ ids: z.array(objectId).min(1).max(500) }).strict(), req.body);
    await MenuItem.bulkWrite(ids.map((id, i) => ({ updateOne: { filter: { _id: id }, update: { sortOrder: (i + 1) * 10 } } })));
    await audit(req, { action: 'item.reorder', entity: 'MenuItem', after: ids });
    res.status(204).end();
  }),
);

menuAdminRouter.patch(
  '/items/:id',
  permit('menu.write'),
  ah(async (req, res) => {
    const { id } = parse(idParams, req.params);
    const body = parsePatch(itemBody.partial(), req.body);
    await assertRefs(body);
    const item = await MenuItem.findOne({ _id: id, deletedAt: null });
    if (!item) throw notFound();
    const before = item.toObject();
    if (body.name && body.name !== item.name) item.slug = await uniqueSlug(MenuItem, body.name, item._id);
    item.set(body);
    await item.save();
    const action = Object.keys(body).length === 1 && 'isAvailable' in body ? 'item.availability' : before.priceCents !== item.priceCents ? 'item.price_change' : 'item.update';
    await audit(req, { action, entity: 'MenuItem', entityId: item._id, before, after: item });
    res.json(item);
  }),
);

menuAdminRouter.delete(
  '/items/:id',
  permit('menu.write'),
  ah(async (req, res) => {
    const { id } = parse(idParams, req.params);
    const item = await MenuItem.findOne({ _id: id, deletedAt: null });
    if (!item) throw notFound();
    // Soft delete so past orders keep their reference.
    item.deletedAt = new Date();
    item.isAvailable = false;
    item.slug = `${item.slug}--deleted-${item._id}`;
    await item.save();
    await audit(req, { action: 'item.delete', entity: 'MenuItem', entityId: item._id, before: item });
    res.status(204).end();
  }),
);

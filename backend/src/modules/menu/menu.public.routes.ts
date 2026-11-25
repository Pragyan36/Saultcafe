import { Router } from 'express';
import { z } from 'zod';
import { parse } from '../../middleware/validate.js';
import { ah, notFound } from '../../utils/http.js';
import { MenuCategory, MenuItem, ProductOption } from './menu.models.js';

export const menuPublicRouter = Router();

type Lean = Record<string, any>;

function publicItem(i: Lean, groups: Map<string, Lean>) {
  return {
    id: String(i._id),
    slug: i.slug,
    name: i.name,
    description: i.description,
    category: String(i.category),
    priceCents: i.variations?.length ? (i.variations.find((v: Lean) => v.isDefault)?.priceCents ?? i.priceCents) : i.priceCents,
    image: i.image ? { url: i.image.url, alt: i.image.alt || i.name } : null,
    badges: i.badges,
    dietary: i.dietary,
    isAvailable: i.isAvailable,
    isFeatured: i.isFeatured,
    featuredSort: i.featuredSort ?? 0,
    isSpecial: i.isSpecial,
    variations: (i.variations ?? []).map((v: Lean) => ({
      id: String(v._id),
      name: v.name,
      priceCents: v.priceCents,
      isDefault: v.isDefault,
      isAvailable: v.isAvailable,
    })),
    optionGroups: (i.optionGroups ?? [])
      .map((gid: unknown) => groups.get(String(gid)))
      .filter(Boolean)
      .map((g: Lean) => ({
        id: String(g._id),
        name: g.name,
        minSelect: g.minSelect,
        maxSelect: g.maxSelect,
        choices: g.choices.map((c: Lean) => ({ id: String(c._id), name: c.name, priceCents: c.priceCents, isAvailable: c.isAvailable })),
      })),
  };
}

async function loadGroups(items: Lean[]) {
  const ids = [...new Set(items.flatMap((i) => i.optionGroups.map(String)))];
  const groups = await ProductOption.find({ _id: { $in: ids }, deletedAt: null }).lean();
  return new Map(groups.map((g) => [String(g._id), g as Lean]));
}

/** Full public menu: active categories in order, each with its items (sold-out items included and flagged). */
menuPublicRouter.get(
  '/',
  ah(async (_req, res) => {
    const cats = await MenuCategory.find({ isActive: true, deletedAt: null }).sort({ sortOrder: 1, name: 1 }).lean();
    const items = await MenuItem.find({ category: { $in: cats.map((c) => c._id) }, deletedAt: null })
      .populate('image', 'url alt')
      .sort({ sortOrder: 1, name: 1 })
      .lean();
    const groups = await loadGroups(items);
    res.set('Cache-Control', 'public, max-age=30');
    res.json({
      categories: cats.map((c) => ({
        id: String(c._id),
        slug: c.slug,
        name: c.name,
        description: c.description,
        items: items.filter((i) => String(i.category) === String(c._id)).map((i) => publicItem(i, groups)),
      })),
    });
  }),
);

menuPublicRouter.get(
  '/items/:slug',
  ah(async (req, res) => {
    const { slug } = parse(z.object({ slug: z.string().trim().toLowerCase().max(120).regex(/^[a-z0-9-]+$/) }), req.params);
    const item = await MenuItem.findOne({ slug, deletedAt: null }).populate('image', 'url alt').lean();
    if (!item) throw notFound('That dish is not on the menu.');
    const cat = await MenuCategory.findOne({ _id: item.category, isActive: true, deletedAt: null }).lean();
    if (!cat) throw notFound('That dish is not on the menu.');
    const groups = await loadGroups([item]);
    res.json({ ...publicItem(item, groups), categoryName: cat.name, categorySlug: cat.slug });
  }),
);

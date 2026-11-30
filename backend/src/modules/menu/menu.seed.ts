import { logger } from '../../config/logger.js';
import { slugify } from '../../utils/slug.js';
import { MENU, OPTION_GROUPS, type CategorySeed, type OptionSeed } from './menu.data.js';
import { MenuCategory, MenuItem, ProductOption } from './menu.models.js';

/**
 * SAULT's menu comes from menu.data.ts (copied from the café's printed menu).
 *
 * - seedMenu(): first-run seed. Runs only when the menu is empty, so owner edits are never overwritten.
 * - importMenu(): explicit "replace the menu with menu.data.ts" (npm run menu:import). Matches categories
 *   and items by slug and option groups by internal name, updates them in place (photos are kept),
 *   creates what is new and soft-deletes anything no longer on the printed menu. Past orders keep their
 *   own copy of names and prices, so they are unaffected.
 */

export async function seedMenu() {
  if (await MenuCategory.exists({})) {
    logger.info('seed: menu already exists, left unchanged');
    return { created: false };
  }
  await writeMenu(MENU, OPTION_GROUPS);
  logger.info('seed: menu created from the printed menu');
  return { created: true };
}

export async function importMenu() {
  const r = await writeMenu(MENU, OPTION_GROUPS);
  logger.info(r, 'menu import: done');
  return r;
}

async function writeMenu(menu: CategorySeed[], groups: OptionSeed[]) {
  const now = new Date();
  const stats = { categories: 0, items: 0, optionGroups: 0, created: 0, updated: 0, retired: 0 };

  const groupIds = new Map<string, unknown>();
  for (const g of groups) {
    const data = {
      name: g.name,
      internalName: g.internalName,
      minSelect: g.minSelect,
      maxSelect: g.maxSelect,
      choices: g.choices.map(([name, priceCents]) => ({ name, priceCents, isAvailable: true })),
    };
    const doc = await upsert(ProductOption, { internalName: g.internalName }, data, stats);
    groupIds.set(g.internalName, doc._id);
    stats.optionGroups++;
  }
  const group = (name: string) => {
    const id = groupIds.get(name);
    if (!id) throw new Error(`menu data: unknown option group "${name}"`);
    return id;
  };

  const catSlugs: string[] = [];
  const itemSlugs: string[] = [];
  let catOrder = 0;
  for (const c of menu) {
    catOrder += 10;
    const slug = slugify(c.name);
    catSlugs.push(slug);
    const cat = await upsert(MenuCategory, { slug }, { name: c.name, slug, description: c.d ?? '', sortOrder: catOrder, isActive: true }, stats);
    stats.categories++;
    let order = 0;
    for (const s of c.items) {
      order += 10;
      const itemSlug = slugify(s.n);
      if (itemSlugs.includes(itemSlug)) throw new Error(`menu data: duplicate item slug "${itemSlug}"`);
      itemSlugs.push(itemSlug);
      await upsert(
        MenuItem,
        { slug: itemSlug },
        {
          name: s.n,
          slug: itemSlug,
          description: s.d ?? '',
          category: cat._id,
          priceCents: s.sizes ? s.sizes[0]![1] : s.p,
          badges: s.tag ? [s.tag] : [],
          dietary: s.diet ? [s.diet] : [],
          isAvailable: true,
          isFeatured: !!s.featured,
          featuredSort: s.featured ?? 0,
          isSpecial: !!s.special,
          sortOrder: order,
          variations: (s.sizes ?? []).map(([name, priceCents], i) => ({ name, priceCents, isDefault: i === 0, isAvailable: true })),
          optionGroups: (s.opts ?? []).map(group),
        },
        stats,
      );
      stats.items++;
    }
  }

  // Retire what is no longer on the menu (items first, so categories/groups are no longer in use).
  for (const it of await MenuItem.find({ deletedAt: null, slug: { $nin: itemSlugs } })) {
    it.deletedAt = now;
    it.isFeatured = false;
    it.isSpecial = false;
    await it.save();
    stats.retired++;
  }
  for (const c of await MenuCategory.find({ deletedAt: null, slug: { $nin: catSlugs } })) {
    c.deletedAt = now;
    await c.save();
    stats.retired++;
  }
  const keepGroups = groups.map((g) => g.internalName);
  for (const g of await ProductOption.find({ deletedAt: null })) {
    if (keepGroups.includes(g.internalName)) continue;
    g.deletedAt = now;
    await g.save();
    stats.retired++;
  }
  return stats;
}

/** Find by key (deleted or not), overwrite the given fields and un-delete; or create. */
async function upsert(model: typeof MenuItem, key: Record<string, unknown>, data: Record<string, unknown>, stats: { created: number; updated: number }) {
  const existing = await model.findOne(key);
  if (!existing) {
    stats.created++;
    return model.create(data);
  }
  existing.set(data);
  existing.set('deletedAt', undefined);
  await existing.save();
  stats.updated++;
  return existing;
}

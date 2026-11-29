import type { Model } from '../db/index.js';

export const slugify = (s: string) =>
  s
    .normalize('NFKD')
    .replace(/\p{M}/gu, '') // strip accents
    .toLowerCase()
    .replace(/['’]/g, '')
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80) || 'item';

/** A slug unique within the model, adding -2, -3… if needed. */
export async function uniqueSlug(model: Model, name: string, excludeId?: unknown): Promise<string> {
  const base = slugify(name);
  for (let i = 1; i < 500; i++) {
    const slug = i === 1 ? base : `${base}-${i}`;
    const clash = await model.exists({ slug, ...(excludeId ? { _id: { $ne: excludeId } } : {}) });
    if (!clash) return slug;
  }
  throw new Error('Could not create a unique slug');
}

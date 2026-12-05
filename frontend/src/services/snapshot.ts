import type { QueryClient } from '@tanstack/react-query';
import snapshot from '../generated/snapshot.json';
import type { PublicMenu } from '../types/public';
import { computeStatus, type HoursData } from '../utils/hours';

/**
 * The static site ships with a copy of the public data taken at build time (scripts/snapshot.mjs).
 * Seeding React Query with it lets every public page render instantly, without waiting for the API
 * server to wake up. The seeded entries are marked old, so each page still refreshes them from the
 * API in the background and swaps in the live data once it answers.
 */
interface Snapshot {
  takenAt: string | null;
  data: Record<string, unknown>;
}

const SEEDED_AT = 1; // "very old": always refetched on mount, but shown meanwhile

export function seedFromSnapshot(qc: QueryClient) {
  const { data } = snapshot as Snapshot;
  if (!data || !data.menu) return;
  const put = (key: unknown[], value: unknown) => {
    if (value !== undefined && qc.getQueryData(key) === undefined) qc.setQueryData(key, value, { updatedAt: SEEDED_AT });
  };

  for (const [k, v] of Object.entries(data)) {
    if (k.startsWith('content:')) put(['public', 'content', k.slice('content:'.length)], v);
    else if (k === 'reviews') put(['public', 'reviews', 1], v);
    else if (k === 'hours') {
      // Open/closed was right when the snapshot was taken; work it out again for now.
      const h = v as HoursData;
      put(['public', 'hours'], { ...h, status: computeStatus(h) });
    } else put(['public', k], v);
  }

  // Product pages: the item endpoint returns the menu item plus its category's name and slug.
  for (const c of (data.menu as PublicMenu).categories) {
    for (const i of c.items) put(['public', 'item', i.slug], { ...i, categoryName: c.name, categorySlug: c.slug });
  }
}

import { useQuery } from '@tanstack/react-query';
import { api } from '../services/api';
import type { PublicItem, PublicMenu, SiteSettings } from '../types/public';

export const useSettings = () =>
  useQuery({ queryKey: ['public', 'settings'], queryFn: () => api.get<SiteSettings>('/api/public/settings'), staleTime: 5 * 60_000 });

export const useMenu = () =>
  useQuery({ queryKey: ['public', 'menu'], queryFn: () => api.get<PublicMenu>('/api/public/menu'), staleTime: 60_000 });

export const useMenuItem = (slug: string) =>
  useQuery({
    queryKey: ['public', 'item', slug],
    queryFn: () => api.get<PublicItem & { categoryName: string; categorySlug: string }>(`/api/public/menu/items/${encodeURIComponent(slug)}`),
  });

/** Index of every item by id, for the cart. */
export function useItemIndex() {
  const m = useMenu();
  const index = new Map<string, PublicItem>();
  m.data?.categories.forEach((c) => c.items.forEach((i) => index.set(i.id, i)));
  return { index, ready: m.isSuccess };
}

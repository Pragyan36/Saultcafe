import type { HoursData } from '../utils/hours';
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

export interface HeroData { type: 'video' | 'image'; url: string; posterUrl: string | null }
export const useHero = () => useQuery({ queryKey: ['public', 'hero'], queryFn: () => api.get<HeroData>('/api/public/hero'), staleTime: 5 * 60_000 });

export const useContent = <T,>(key: string) =>
  useQuery({ queryKey: ['public', 'content', key], queryFn: () => api.get<T>(`/api/public/content/${key}`), staleTime: 5 * 60_000, retry: false });

export interface GalleryPhoto { id: string; url: string; kind: 'image' | 'video'; width?: number; height?: number; caption: string; alt: string }
export const useGallery = () => useQuery({ queryKey: ['public', 'gallery'], queryFn: () => api.get<GalleryPhoto[]>('/api/public/gallery') });

/** Keyless Google Maps embed for the address, unless the owner pasted their own embed link. */
export const mapsEmbed = (s: SiteSettings) =>
  s.mapsEmbedUrl ||
  `https://www.google.com/maps?q=${encodeURIComponent([s.name, s.address.line1, s.address.suburb, s.address.state, s.address.postcode].filter(Boolean).join(', '))}&output=embed`;
export const mapsDirections = (s: SiteSettings) =>
  `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent([s.address.line1, s.address.suburb, s.address.state, s.address.postcode].join(' '))}`;

/** Open/closed is computed by the server in the restaurant's time zone; refreshed every minute like the original. */
export const useHours = () =>
  useQuery({ queryKey: ['public', 'hours'], queryFn: () => api.get<HoursData>('/api/public/hours'), refetchInterval: 60_000, staleTime: 30_000 });

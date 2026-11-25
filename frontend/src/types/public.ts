export interface SiteSettings {
  name: string;
  shortName: string;
  locality: string;
  tagline: string;
  address: { line1: string; suburb: string; state: string; postcode: string; country: string };
  phone: string;
  email: string;
  timezone: string;
  currency: string;
  socials: { facebook: string; instagram: string; tiktok: string; google: string };
  mapsEmbedUrl: string;
  externalOrderingUrl: string;
  ordering: {
    enabled: boolean;
    pickupEnabled: boolean;
    deliveryEnabled: boolean;
    pickupLeadMin: number;
    deliveryLeadMin: number;
    slotMin: number;
    deliveryFeeCents: number;
    deliveryMinCents: number;
    freeDeliveryOverCents: number;
    deliverySuburbs: { name: string; postcode: string }[];
    payAtPickup: boolean;
  };
  reservations: { enabled: boolean; maxPartySize?: number };
  hasPrivacy: boolean;
  hasTerms: boolean;
}

export interface OptionChoice { id: string; name: string; priceCents: number; isAvailable: boolean }
export interface OptionGroup { id: string; name: string; minSelect: number; maxSelect: number; choices: OptionChoice[] }
export interface Variation { id: string; name: string; priceCents: number; isDefault: boolean; isAvailable: boolean }

export interface PublicItem {
  id: string;
  slug: string;
  name: string;
  description: string;
  category: string;
  priceCents: number;
  image: { url: string; alt: string } | null;
  badges: string[];
  dietary: string[];
  isAvailable: boolean;
  isFeatured: boolean;
  featuredSort: number;
  isSpecial: boolean;
  variations: Variation[];
  optionGroups: OptionGroup[];
}

export interface PublicCategory { id: string; slug: string; name: string; description: string; items: PublicItem[] }
export interface PublicMenu { categories: PublicCategory[] }

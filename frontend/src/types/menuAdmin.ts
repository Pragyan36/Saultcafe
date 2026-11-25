export interface AdminCategory {
  _id: string;
  name: string;
  slug: string;
  description: string;
  sortOrder: number;
  isActive: boolean;
  itemCount?: number;
}

export interface AdminChoice { _id?: string; name: string; priceCents: number; isAvailable: boolean }
export interface AdminOptionGroup {
  _id: string;
  name: string;
  internalName: string;
  minSelect: number;
  maxSelect: number;
  choices: AdminChoice[];
  itemCount?: number;
}

export interface AdminVariation { _id?: string; name: string; priceCents: number; isDefault: boolean; isAvailable: boolean }
export interface AdminItem {
  _id: string;
  name: string;
  slug: string;
  description: string;
  category: { _id: string; name: string } | string;
  priceCents: number;
  image?: { _id: string; url: string; alt: string } | string | null;
  badges: string[];
  dietary: string[];
  isAvailable: boolean;
  isFeatured: boolean;
  featuredSort: number;
  isSpecial: boolean;
  sortOrder: number;
  variations: AdminVariation[];
  optionGroups: string[];
}

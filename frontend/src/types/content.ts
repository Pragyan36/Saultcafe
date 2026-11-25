export interface Img { url: string; alt: string; width?: number; height?: number }
export interface HomeContent {
  hero: { script: string; headline: string; headlineAccent: string; lede: string };
  priceTag: { show: boolean; topLabel?: string; bottomLabel?: string; priceCents?: number; slug?: string };
  award: { show: boolean; year: string; title: string; subtitle: string };
  features: { icon: string; title: string; text: string }[];
  popular: { eyebrow: string; title: string; sub: string };
  quality: { eyebrow: string; title: string; body: string; checks: string[]; image: Img | null; stamp: { show: boolean; line1: string; line2: string; small: string } };
  specials: { eyebrow: string; title: string; sub: string; note: string };
  orderBand: { title: string; text: string };
  visit: { eyebrow: string; title: string; hoursNote: string };
}
export interface AboutContent { eyebrow: string; title: string; paragraphs: string[]; image: Img | null }
export interface ContactContent { eyebrow: string; title: string; intro: string }
export interface LegalContent { title: string; body: string }

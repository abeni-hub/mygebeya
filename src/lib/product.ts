import type { Product, SalesChallenge } from '@/types';

export function generateProductCode(hint?: string): string {
  const letters = (hint || '')
    .split(/\s+/)
    .map((w) => w.replace(/[^a-zA-Z0-9]/g, '')[0])
    .filter(Boolean)
    .join('')
    .toUpperCase()
    .slice(0, 3);
  const num = String(Date.now()).slice(-4);
  const rand = Math.random().toString(36).slice(2, 5).toUpperCase();
  return `PRD-${letters}${num}${rand}`;
}

/** Main heading for a listing: always the product name. */
export function productTitle(p: Pick<Product, 'name'>): string {
  return p.name;
}

export function primaryPhotoOf(p: Pick<Product, 'photos'>) {
  return p.photos.find((ph) => ph.isMain) ?? p.photos[0];
}

export function orderedPhotos(p: Pick<Product, 'photos'>) {
  const main = primaryPhotoOf(p);
  if (!main) return p.photos;
  return [main, ...p.photos.filter((ph) => ph.id !== main.id)];
}

export function cardThumbUrl(p: Pick<Product, 'photos'>): string | undefined {
  const ph = primaryPhotoOf(p);
  return ph ? ph.thumbnailUrl || ph.url : undefined;
}

export const PRESET_SOURCE_TAGS = [
  'Turkey Perfumes',
  'Arabic Perfumes',
  'Original Perfumes',
  'Ibraq Perfumes',
  'Outsourced Watches',
] as const;

export function matchesProductQuery(p: Product, rawQuery: string): boolean {
  const q = rawQuery.trim().toLowerCase();
  if (!q) return true;
  const resellerNames = (p.assignedResellerDetails ?? []).map((r) => r.name);
  const tagList = p.tags ?? [];
  return [p.name, p.description, p.code, p.brand, p.model, p.variant, p.category, p.barcode, ...tagList, ...resellerNames]
    .filter(Boolean)
    .some((field) => field!.toLowerCase().includes(q));
}

export function productSellingPriceOf(p: Pick<Product, 'sellingPrice' | 'wholesalePrice'>): number {
  return p.sellingPrice !== undefined && p.sellingPrice > 0 ? p.sellingPrice : p.wholesalePrice;
}

export function productEffectiveCustomerPriceOf(
  p: Pick<Product, 'sellingPrice' | 'wholesalePrice' | 'effectiveCustomerPrice' | 'activePromotion'>,
): number {
  if (p.effectiveCustomerPrice !== undefined && p.effectiveCustomerPrice >= 0) {
    return p.effectiveCustomerPrice;
  }
  if (p.activePromotion) {
    return p.activePromotion.discountedPrice;
  }
  return productSellingPriceOf(p);
}

export function productBuyingPriceOf(p: Pick<Product, 'buyingPrice'>): number {
  return p.buyingPrice ?? 0;
}

export function productOwnerProfitOf(p: Pick<Product, 'buyingPrice' | 'sellingPrice' | 'wholesalePrice' | 'ownerProfit'>): number {
  if (typeof p.ownerProfit === 'number') return p.ownerProfit;
  return Math.round((productSellingPriceOf(p) - productBuyingPriceOf(p)) * 100) / 100;
}

export function matchesResellerFilter(p: Product, filterValue: string): boolean {
  if (filterValue === 'all' || !filterValue) return true;
  const ids = p.assignedResellerIds ?? [];
  if (filterValue === 'general') return ids.length === 0 && !p.isResellerExclusive;
  if (filterValue === 'tagged') return ids.length > 0;
  if (filterValue === 'exclusive') return Boolean(p.isResellerExclusive);
  return ids.includes(filterValue);
}

export function challengeTargetLabel(c: SalesChallenge): string {
  const parts: string[] = [];
  if (c.categories.length > 0) parts.push(...c.categories);
  if (c.brands.length > 0) parts.push(...c.brands);
  if (c.tags.length > 0) parts.push(...c.tags);
  if (c.scope === 'all') parts.push('any items');
  else if (c.scope === 'single-product' || c.scope === 'products') {
    parts.push(`${c.productIds.length || 1} selected item${c.productIds.length === 1 ? '' : 's'}`);
  }
  const subject = parts.length > 0 ? parts.join(', ') : 'qualifying items';
  return `Sell ${c.targetQuantity} ${subject}`;
}

export const SAMPLE_PHOTOS = [
  { url: 'https://images.pexels.com/photos/8839887/pexels-photo-8839887.jpeg?auto=compress&cs=tinysrgb&h=650&w=940', alt: 'Black wristwatch' },
  { url: 'https://images.pexels.com/photos/9561297/pexels-photo-9561297.jpeg?auto=compress&cs=tinysrgb&h=650&w=940', alt: 'Rose gold watch' },
  { url: 'https://images.pexels.com/photos/14312717/pexels-photo-14312717.jpeg?auto=compress&cs=tinysrgb&h=650&w=940', alt: 'Roman numeral watch' },
  { url: 'https://images.pexels.com/photos/9261531/pexels-photo-9261531.jpeg?auto=compress&cs=tinysrgb&h=650&w=940', alt: 'Watch and jewelry' },
  { url: 'https://images.pexels.com/photos/28977357/pexels-photo-28977357.jpeg?auto=compress&cs=tinysrgb&h=650&w=940', alt: 'Chronograph on black' },
  { url: 'https://images.pexels.com/photos/11638635/pexels-photo-11638635.jpeg?auto=compress&cs=tinysrgb&h=650&w=940', alt: 'Silver chronograph' },
  { url: 'https://images.pexels.com/photos/13273980/pexels-photo-13273980.jpeg?auto=compress&cs=tinysrgb&h=650&w=940', alt: 'Chronograph brown strap' },
  { url: 'https://images.pexels.com/photos/13273982/pexels-photo-13273982.jpeg?auto=compress&cs=tinysrgb&h=650&w=940', alt: 'Watch on stone' },
  { url: 'https://images.pexels.com/photos/12835319/pexels-photo-12835319.jpeg?auto=compress&cs=tinysrgb&h=650&w=940', alt: 'Gold automatic watch' },
  { url: 'https://images.pexels.com/photos/36339051/pexels-photo-36339051.jpeg?auto=compress&cs=tinysrgb&h=650&w=940', alt: 'Black perfume bottle' },
  { url: 'https://images.pexels.com/photos/22589350/pexels-photo-22589350.jpeg?auto=compress&cs=tinysrgb&h=650&w=940', alt: 'Rose perfume' },
  { url: 'https://images.pexels.com/photos/12456259/pexels-photo-12456259.jpeg?auto=compress&cs=tinysrgb&h=650&w=940', alt: 'Golden perfume' },
  { url: 'https://images.pexels.com/photos/32677205/pexels-photo-32677205.jpeg?auto=compress&cs=tinysrgb&h=650&w=940', alt: 'Aviator sunglasses' },
  { url: 'https://images.pexels.com/photos/10237074/pexels-photo-10237074.jpeg?auto=compress&cs=tinysrgb&h=650&w=940', alt: 'Cat-eye sunglasses' },
  { url: 'https://images.pexels.com/photos/27046143/pexels-photo-27046143.jpeg?auto=compress&cs=tinysrgb&h=650&w=940', alt: 'Leather handbags' },
  { url: 'https://images.pexels.com/photos/27174573/pexels-photo-27174573.jpeg?auto=compress&cs=tinysrgb&h=650&w=940', alt: 'Brown handbag' },
  { url: 'https://images.pexels.com/photos/27204287/pexels-photo-27204287.jpeg?auto=compress&cs=tinysrgb&h=650&w=940', alt: 'Crossbody bag' },
];

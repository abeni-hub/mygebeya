import type { Product } from '@/types';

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

export function cardThumbUrl(p: Pick<Product, 'photos'>): string | undefined {
  const ph = primaryPhotoOf(p);
  return ph ? ph.thumbnailUrl || ph.url : undefined;
}

export function matchesProductQuery(p: Product, rawQuery: string): boolean {
  const q = rawQuery.trim().toLowerCase();
  if (!q) return true;
  return [p.name, p.description, p.code, p.brand, p.model, p.variant, p.category, p.barcode]
    .filter(Boolean)
    .some((field) => field!.toLowerCase().includes(q));
}

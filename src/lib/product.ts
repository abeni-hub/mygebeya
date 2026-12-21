import type { Product } from '@/types';

export function generateProductCode(brand: string): string {
  const prefix = (brand || 'PRD')
    .split(/\s+/)
    .map((w) => w[0])
    .join('')
    .toUpperCase()
    .slice(0, 4);
  const rand = Math.random().toString(36).slice(2, 7).toUpperCase();
  const num = String(Date.now()).slice(-4);
  return `${prefix}-${num}${rand}`;
}

/** Main heading for a listing: brand + model (or original name). */
export function productTitle(p: Product): string {
  return p.model ? `${p.brand} ${p.model}` : `${p.brand} ${p.name}`;
}

export function primaryPhotoOf(p: Pick<Product, 'photos'>) {
  return p.photos.find((ph) => ph.isMain) ?? p.photos[0];
}

/** Small text under the title: variant or the original name when a model exists. */
export function productSubtitle(p: Product): string {
  if (p.variant) return p.variant;
  if (p.model && p.name && p.name.toLowerCase() !== p.model.toLowerCase()) return p.name;
  return '';
}

export function matchesProductQuery(p: Product, rawQuery: string): boolean {
  const q = rawQuery.trim().toLowerCase();
  if (!q) return true;
  return [p.name, p.brand, p.model, p.variant, p.code, p.barcode]
    .filter(Boolean)
    .some((field) => field!.toLowerCase().includes(q));
}

export function brandList(products: Product[]): string[] {
  return Array.from(new Set(products.map((p) => p.brand))).sort((a, b) => a.localeCompare(b));
}

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');

/** Products that look like possible duplicates of the candidate — never merged, only flagged. */
export function findSimilarProducts(
  products: Product[],
  candidate: { brand: string; model?: string; variant?: string; excludeId?: string },
): Product[] {
  if (!candidate.brand) return [];
  return products
    .filter((p) => p.id !== candidate.excludeId)
    .filter((p) => norm(p.brand) === norm(candidate.brand))
    .filter((p) => {
      const a = [p.model, p.variant].filter(Boolean).map((s) => norm(s!)).join('|');
      const b = [candidate.model, candidate.variant].filter(Boolean).map((s) => norm(s!)).join('|');
      if (!a && !b) return true; // both "brand only" listings
      return !!a && !!b && a === b;
    });
}

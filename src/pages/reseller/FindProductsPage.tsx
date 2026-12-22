import React, { useMemo, useState } from 'react';
import { ChevronLeft, ChevronRight, MapPin, PackageCheck, Search, Sparkles, Star } from 'lucide-react';
import { useStore } from '@/lib/store';
import { PageHeader, SearchInput, Select, EmptyState, Skeleton } from '@/components/ui';
import { AvailabilityBadge, Badge } from '@/components/Badges';
import { Dialog, FormActions } from '@/components/Dialog';
import { ProductSaleDialog } from './RecordSale';
import { brandList, matchesProductQuery, primaryPhotoOf, productTitle } from '@/lib/product';
import { cn, formatETB, formatDate } from '@/lib/format';
import { PRODUCT_CATEGORIES, type Product } from '@/types';

export function BranchAvailability({ product, compact }: { product: Product; compact?: boolean }) {
  const { branches } = useStore();
  if (product.stockMode !== 'exact') return null;
  const stocked = product.branchStock.filter((x) => x.quantity > 0);
  if (stocked.length === 0) return null;
  return (
    <div className={cn('flex flex-wrap items-center gap-1.5', compact && 'gap-1')}>
      {!compact && <span className="text-xs text-neutral-400 flex items-center gap-1"><MapPin size={12} /> Available at:</span>}
      {stocked.map((x) => {
        const b = branches.find((br) => br.id === x.branchId);
        if (!b) return null;
        return (
          <Badge key={x.branchId} tone="blue" className="normal-case">
            {b.name}
            {!compact && ` · ${x.quantity}`}
          </Badge>
        );
      })}
    </div>
  );
}

export function SwipeableGallery({ product }: { product: Product }) {
  const [index, setIndex] = useState(0);
  const [touchStart, setTouchStart] = useState<number | null>(null);
  const photos = product.photos;
  if (photos.length === 0) return <div className="aspect-square max-h-80 w-full rounded-xl bg-neutral-100" />;
  const go = (dir: 1 | -1) => setIndex((i) => Math.min(photos.length - 1, Math.max(0, i + dir)));
  return (
    <div
      className="relative select-none max-w-md mx-auto w-full"
      onTouchStart={(e) => setTouchStart(e.touches[0].clientX)}
      onTouchEnd={(e) => {
        if (touchStart === null) return;
        const dx = e.changedTouches[0].clientX - touchStart;
        if (Math.abs(dx) > 40) go(dx > 0 ? -1 : 1);
        setTouchStart(null);
      }}
    >
      <div className="overflow-hidden rounded-xl border border-neutral-200 aspect-square w-full bg-neutral-100">
        <div className="flex w-full h-full transition-transform duration-300 ease-out" style={{ transform: `translateX(-${index * 100}%)` }}>
          {photos.map((ph) => (
            <div key={ph.id} className="w-full h-full shrink-0 basis-full">
              <img src={ph.url} alt={ph.angle ? `${ph.alt} — ${ph.angle} view` : ph.alt} className="w-full h-full object-cover" draggable={false} />
            </div>
          ))}
        </div>
      </div>
      {photos.length > 1 && (
        <>
          <button
            className="absolute left-2 top-1/2 -translate-y-1/2 rounded-full bg-white/90 border border-neutral-200 p-1.5 shadow hover:bg-white"
            onClick={() => go(-1)}
            aria-label="Previous photo"
          >
            <ChevronLeft size={16} />
          </button>
          <button
            className="absolute right-2 top-1/2 -translate-y-1/2 rounded-full bg-white/90 border border-neutral-200 p-1.5 shadow hover:bg-white"
            onClick={() => go(1)}
            aria-label="Next photo"
          >
            <ChevronRight size={16} />
          </button>
          <div className="absolute bottom-2 inset-x-0 flex justify-center gap-1.5">
            {photos.map((ph, i) => (
              <button
                key={ph.id}
                className={cn('w-2 h-2 rounded-full transition-colors', i === index ? 'bg-brand-600' : 'bg-white/80 border border-neutral-300')}
                onClick={() => setIndex(i)}
                aria-label={`Go to photo ${i + 1}`}
              />
            ))}
          </div>
          {photos[index]?.angle && (
            <span className="absolute top-2 left-2 rounded-md bg-neutral-900/70 text-white text-[11px] font-medium px-2 py-0.5">{photos[index].angle}</span>
          )}
        </>
      )}
    </div>
  );
}

export default function FindProductsPage() {
  const { products, initialLoading, requestReservation } = useStore();
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState('all');
  const [brand, setBrand] = useState('all');
  const [availability, setAvailability] = useState('all');
  const [sort, setSort] = useState('recent');
  const [detail, setDetail] = useState<Product | null>(null);
  const [saleProduct, setSaleProduct] = useState<Product | null>(null);
  const [reserving, setReserving] = useState<Product | null>(null);

  const filtered = useMemo(() => {
    let list = products
      .filter((p) => matchesProductQuery(p, query))
      .filter((p) => category === 'all' || p.category === category)
      .filter((p) => brand === 'all' || p.brand === brand)
      .filter((p) => availability === 'all' || p.status === availability);
    if (sort === 'recent') list = list.slice().sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    if (sort === 'price-asc') list = list.slice().sort((a, b) => a.wholesalePrice - b.wholesalePrice);
    if (sort === 'price-desc') list = list.slice().sort((a, b) => b.wholesalePrice - a.wholesalePrice);
    if (sort === 'points') list = list.slice().sort((a, b) => b.points - a.points);
    return list;
  }, [products, query, category, brand, availability, sort]);

  const brands = useMemo(() => brandList(products), [products]);

  const submitReservation = async (quantity: number, customerName: string, customerPhone: string, note: string) => {
    if (!reserving) return;
    await requestReservation(reserving.id, quantity, customerName, customerPhone, note);
    setReserving(null);
  };

  return (
    <div>
      <PageHeader title="Find Products" description="Browse the shop's catalog with wholesale prices and reward points." />

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:flex lg:flex-wrap gap-2 mb-5">
        <SearchInput value={query} onChange={setQuery} placeholder="Search by name..." className="sm:col-span-2 lg:flex-1" />
        <Select value={category} onChange={setCategory} ariaLabel="Filter by category" options={[{ value: 'all', label: 'All categories' }, ...PRODUCT_CATEGORIES.map((c) => ({ value: c, label: c }))]} />
        <Select value={brand} onChange={setBrand} ariaLabel="Filter by brand" options={[{ value: 'all', label: 'All brands' }, ...brands.map((b) => ({ value: b, label: b }))]} />
        <Select value={availability} onChange={setAvailability} ariaLabel="Filter by availability" options={[{ value: 'all', label: 'All availability' }, { value: 'available', label: 'Available' }, { value: 'sold-out', label: 'Sold out' }]} />
        <Select value={sort} onChange={setSort} ariaLabel="Sort" options={[{ value: 'recent', label: 'Recently added' }, { value: 'price-asc', label: 'Price: low to high' }, { value: 'price-desc', label: 'Price: high to low' }, { value: 'points', label: 'Most points' }]} />
      </div>

      {initialLoading ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-4">
          {Array.from({ length: 6 }).map((_, i) => <Skeleton key={i} className="h-72 rounded-xl" />)}
        </div>
      ) : filtered.length === 0 ? (
        <div className="card"><EmptyState icon={<Search size={28} />} title="Nothing found" description="Try another name, category or availability filter." /></div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-4">
          {filtered.map((p) => (
            <ProductCard
              key={p.id}
              p={p}
              onView={() => setDetail(p)}
              onSell={() => setSaleProduct(p)}
              onReserve={() => setReserving(p)}
            />
          ))}
        </div>
      )}

      {/* Product detail modal */}
      <Dialog
        open={!!detail}
        onClose={() => setDetail(null)}
        title={detail ? productTitle(detail) : ''}
        description={detail ? `${detail.category} · Added ${formatDate(detail.createdAt)}` : ''}
        wide
        footer={
          detail && detail.status === 'available' ? (
            <FormActions>
              <button className="btn-secondary" onClick={() => { setReserving(detail); setDetail(null); }}>Request reservation</button>
              <button className="btn-primary" onClick={() => { setSaleProduct(detail); setDetail(null); }}>Record a sale</button>
            </FormActions>
          ) : undefined
        }
      >
        {detail && (
          <div className="space-y-5">
            <SwipeableGallery product={detail} />
            <p className="text-sm text-neutral-600 leading-relaxed break-words">{detail.description}</p>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="rounded-lg bg-neutral-50 border border-neutral-100 p-3">
                <p className="text-xs text-neutral-500">Wholesale price</p>
                <p className="font-bold text-brand-800">{formatETB(detail.wholesalePrice)}</p>
              </div>
              <div className="rounded-lg bg-neutral-50 border border-neutral-100 p-3">
                <p className="text-xs text-neutral-500">Reward points</p>
                <p className="font-bold">{detail.points} pts / unit</p>
              </div>
              <div className="rounded-lg bg-neutral-50 border border-neutral-100 p-3">
                <p className="text-xs text-neutral-500">Availability</p>
                <div className="mt-0.5"><AvailabilityBadge status={detail.status} /></div>
              </div>
            </div>
            <BranchAvailability product={detail} />
            <p className="text-xs text-neutral-400">
              {detail.stockMode === 'exact'
                ? `Exact stock: ${detail.quantity} unit${detail.quantity === 1 ? '' : 's'} available across branches.`
                : 'Exact quantity not shared by the owner — the item is available unless marked sold out.'}
            </p>
          </div>
        )}
      </Dialog>

      {/* Reservation request dialog */}
      <Dialog open={!!reserving} onClose={() => setReserving(null)} title="Request reservation" description={reserving ? `Hold ${productTitle(reserving)}${reserving.variant ? ` (${reserving.variant})` : ''} — code ${reserving.code} — for a customer.` : ''}>
        <ReservationForm onSubmit={submitReservation} onCancel={() => setReserving(null)} />
      </Dialog>

      {saleProduct && (
        <ProductSaleDialog product={saleProduct} open={!!saleProduct} onClose={() => setSaleProduct(null)} />
      )}
    </div>
  );
}

export function ProductCard({
  p,
  onView,
  onSell,
  onReserve,
}: {
  p: Product;
  onView: () => void;
  onSell: () => void;
  onReserve: () => void;
}) {
  const lastPiece = p.stockMode === 'exact' && p.quantity === 1;
  const thumb = primaryPhotoOf(p);
  return (
    <div className="card overflow-hidden flex flex-col hover:shadow-pop transition-shadow group">
      <button className="relative block aspect-square overflow-hidden bg-neutral-100 w-full" onClick={onView} aria-label={`View ${productTitle(p)}`}>
        {thumb && (
          <img src={thumb.url} alt={thumb.alt} className="w-full h-full object-cover group-hover:scale-[1.03] transition-transform duration-300" loading="lazy" />
        )}
        <div className="absolute top-3 left-3 flex flex-col gap-1.5 items-start">
          {p.status === 'available' ? <Badge tone="green"><PackageCheck size={12} /> Available</Badge> : <Badge tone="red">Sold out</Badge>}
          {lastPiece && <Badge tone="dark"><Sparkles size={12} /> Last piece</Badge>}
          {p.stockMode === 'exact' && p.quantity !== null && p.quantity > 1 && (
            <Badge tone="dark">{p.quantity} in stock</Badge>
          )}
        </div>
        <span className="absolute bottom-3 right-3 rounded-full bg-white/95 border border-neutral-200 px-2.5 py-1 text-xs font-bold text-brand-800 flex items-center gap-1">
          <Star size={12} className="text-amber-500" /> {p.points} pts
        </span>
      </button>
      <div className="p-4 flex flex-col flex-1">
        <p className="text-[11px] font-semibold uppercase tracking-wide text-brand-700">{p.brand}</p>
        <button className="text-left font-semibold text-sm leading-snug line-clamp-2 hover:text-brand-700 mt-0.5" onClick={onView}>
          {p.model || p.name}
          {p.variant && <span className="block text-xs font-normal text-neutral-500 mt-0.5">{p.variant}</span>}
        </button>
        <p className="text-[11px] text-neutral-400 font-mono mt-1.5">{p.code}</p>
        <p className="text-xs text-neutral-500 mt-1.5 line-clamp-2 leading-relaxed flex-1">{p.description}</p>
        <div className="mt-2"><BranchAvailability product={p} compact /></div>
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
          <div>
            <p className="text-[11px] text-neutral-400">Wholesale</p>
            <p className="font-bold text-brand-800">{formatETB(p.wholesalePrice)}</p>
          </div>
          {p.stockMode === 'exact' && p.quantity !== null && p.quantity > 0 && (
            <Badge tone={p.quantity === 1 ? 'amber' : 'gray'}>{p.quantity === 1 ? 'Last piece' : `${p.quantity} units`}</Badge>
          )}
        </div>
        <div className="mt-3 flex gap-2">
          <button className="btn-secondary btn-sm flex-1" disabled={p.status !== 'available'} onClick={onReserve}>Reserve</button>
          <button className="btn-primary btn-sm flex-1" disabled={p.status !== 'available'} onClick={onSell}>Record sale</button>
        </div>
      </div>
    </div>
  );
}

function ReservationForm({
  onSubmit,
  onCancel,
}: {
  onSubmit: (qty: number, name: string, phone: string, note: string) => Promise<void> | void;
  onCancel: () => void;
}) {
  const [quantity, setQuantity] = useState(1);
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [note, setNote] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  const submit = async () => {
    if (saving) return;
    if (!name.trim()) return setError('Customer name is required.');
    setError('');
    setSaving(true);
    try {
      await onSubmit(quantity, name.trim(), phone.trim(), note.trim());
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to send reservation.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-4">
      <p className="text-sm text-neutral-500">Customer details are optional for a quick inquiry — a name is needed to hold stock.</p>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div>
          <label className="label">Quantity</label>
          <input className="input" type="number" min={1} value={quantity} onChange={(e) => setQuantity(Math.max(1, Number(e.target.value)))} />
        </div>
        <div>
          <label className="label">Customer name</label>
          <input className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Abebe Kebede" />
        </div>
      </div>
      <div>
        <label className="label">Customer phone (optional)</label>
        <input className="input" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="+251 9.. ... ..." />
      </div>
      <div>
        <label className="label">Note (optional)</label>
        <textarea className="input min-h-[70px] py-2" value={note} onChange={(e) => setNote(e.target.value)} placeholder="Anything the owner should know..." />
      </div>
      {error && <p className="text-sm text-red-600 bg-red-50 border border-red-200 rounded-lg px-3 py-2">{error}</p>}
      <div className="flex flex-wrap justify-end gap-2 pt-2 border-t border-neutral-100">
        <button type="button" className="btn-secondary" disabled={saving} onClick={onCancel}>Cancel</button>
        <button type="button" className="btn-primary" disabled={saving} onClick={() => void submit()}>
          {saving ? 'Sending...' : 'Send request'}
        </button>
      </div>
    </div>
  );
}

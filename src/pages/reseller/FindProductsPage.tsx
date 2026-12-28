import React, { useMemo, useState } from 'react';
import { ChevronLeft, ChevronRight, MapPin, PackageCheck, Search, Send, Sparkles, Star } from 'lucide-react';
import { useStore } from '@/lib/store';
import { PageHeader, SearchInput, Select, EmptyState, Skeleton } from '@/components/ui';
import { AvailabilityBadge, Badge } from '@/components/Badges';
import { Dialog, FormActions } from '@/components/Dialog';
import { PromoBadge, PromoPriceText } from '@/components/PromoPriceTag';
import { SendPhotoDialog, type SendPhotoTarget } from '@/components/SendPhotoDialog';
import { ProductSaleDialog } from './RecordSale';
import { cardThumbUrl, matchesProductQuery, productEffectiveCustomerPriceOf, productTitle } from '@/lib/product';
import { cn, formatDate } from '@/lib/format';
import type { Product } from '@/types';

export function BranchAvailability({ product, compact }: { product: Product; compact?: boolean }) {
  const { branches } = useStore();
  if (product.stockMode !== 'exact') return null;
  const stocked = product.branchStock.filter((x) => x.quantity > 0);
  if (stocked.length === 0) return null;
  return (
    <div className={cn('flex flex-wrap items-center gap-1.5', compact && 'gap-1')}>
      {!compact && <span className="text-xs text-ink-muted flex items-center gap-1"><MapPin size={12} /> Available at:</span>}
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
  if (photos.length === 0) return <div className="aspect-square max-h-80 w-full rounded-xl bg-surface-muted" />;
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
      <div className="overflow-hidden rounded-xl border border-edge aspect-square w-full bg-surface-muted">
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
            className="absolute left-2 top-1/2 -translate-y-1/2 rounded-full bg-surface-raised/90 border border-edge text-ink p-1.5 shadow-card hover:bg-surface-raised"
            onClick={() => go(-1)}
            aria-label="Previous photo"
          >
            <ChevronLeft size={16} />
          </button>
          <button
            className="absolute right-2 top-1/2 -translate-y-1/2 rounded-full bg-surface-raised/90 border border-edge text-ink p-1.5 shadow-card hover:bg-surface-raised"
            onClick={() => go(1)}
            aria-label="Next photo"
          >
            <ChevronRight size={16} />
          </button>
          <div className="absolute bottom-2 inset-x-0 flex justify-center gap-1.5">
            {photos.map((ph, i) => (
              <button
                key={ph.id}
                className={cn('w-2 h-2 rounded-full transition-colors', i === index ? 'bg-accent' : 'bg-surface-raised/80 border border-edge-strong')}
                onClick={() => setIndex(i)}
                aria-label={`Go to photo ${i + 1}`}
              />
            ))}
          </div>
          {photos[index]?.angle && (
            <span className="absolute top-2 left-2 rounded-md bg-surface-raised/90 border border-edge text-ink text-[11px] font-medium px-2 py-0.5">{photos[index].angle}</span>
          )}
        </>
      )}
    </div>
  );
}

export default function FindProductsPage() {
  const { products, initialLoading, requestReservation } = useStore();
  const [query, setQuery] = useState('');
  const [availability, setAvailability] = useState('all');
  const [sort, setSort] = useState('recent');
  const [detail, setDetail] = useState<Product | null>(null);
  const [saleProduct, setSaleProduct] = useState<Product | null>(null);
  const [reserving, setReserving] = useState<Product | null>(null);
  const [photoTarget, setPhotoTarget] = useState<SendPhotoTarget | null>(null);
  const hasAssignedItems = products.some((p) => p.assignedToMe);

  const filtered = useMemo(() => {
    let list = products
      .filter((p) => matchesProductQuery(p, query))
      .filter((p) => {
        if (availability === 'assigned') return Boolean(p.assignedToMe);
        return availability === 'all' || p.status === availability;
      });
    if (sort === 'recent') list = list.slice().sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    if (sort === 'price-asc') list = list.slice().sort((a, b) => productEffectiveCustomerPriceOf(a) - productEffectiveCustomerPriceOf(b));
    if (sort === 'price-desc') list = list.slice().sort((a, b) => productEffectiveCustomerPriceOf(b) - productEffectiveCustomerPriceOf(a));
    if (sort === 'points') list = list.slice().sort((a, b) => b.points - a.points);
    return list;
  }, [products, query, availability, sort]);
  const livePromoProducts = useMemo(() => products.filter((p) => Boolean(p.activePromotion)), [products]);

  const submitReservation = async (quantity: number, customerName: string, customerPhone: string, note: string) => {
    if (!reserving) return;
    await requestReservation(reserving.id, quantity, customerName, customerPhone, note);
    setReserving(null);
  };

  return (
    <div>
      <PageHeader title="Find Products" description="Browse the shop's catalog with live promo prices, wholesale prices, and reward points." />

      {livePromoProducts.length > 0 && (
        <div className="mb-4 rounded-xl border border-accent-border bg-accent-soft px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs sm:text-sm">
          <div className="flex flex-wrap items-center gap-2 text-ink">
            <PromoBadge promo={livePromoProducts[0].activePromotion!} />
            <span>
              <strong>{livePromoProducts.length}</strong> product{livePromoProducts.length === 1 ? '' : 's'} currently have active promo pricing.
            </span>
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:flex lg:flex-wrap gap-2 mb-5">
        <SearchInput value={query} onChange={setQuery} placeholder="Search by product name or code..." className="sm:col-span-2 lg:flex-1" />
        <Select
          value={availability}
          onChange={setAvailability}
          ariaLabel="Filter by availability"
          options={[
            { value: 'all', label: 'All availability' },
            ...(hasAssignedItems ? [{ value: 'assigned', label: 'Assigned to me' }] : []),
            { value: 'available', label: 'Available' },
            { value: 'sold-out', label: 'Sold out' },
          ]}
        />
        <Select value={sort} onChange={setSort} ariaLabel="Sort" options={[{ value: 'recent', label: 'Recently added' }, { value: 'price-asc', label: 'Price: low to high' }, { value: 'price-desc', label: 'Price: high to low' }, { value: 'points', label: 'Most points' }]} />
      </div>

      {initialLoading ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-4">
          {Array.from({ length: 6 }).map((_, i) => <Skeleton key={i} className="h-72 rounded-xl" />)}
        </div>
      ) : filtered.length === 0 ? (
        <div className="card"><EmptyState icon={<Search size={28} />} title="Nothing found" description="Try another product name or availability filter." /></div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-4">
          {filtered.map((p) => (
            <ProductCard
              key={p.id}
              p={p}
              onView={() => setDetail(p)}
              onSell={() => setSaleProduct(p)}
              onReserve={() => setReserving(p)}
              onSendPhoto={() =>
                setPhotoTarget({
                  product: p,
                  title: `Send photo — ${productTitle(p)}`,
                })
              }
            />
          ))}
        </div>
      )}

      {/* Product detail modal */}
      <Dialog
        open={!!detail}
        onClose={() => setDetail(null)}
        title={detail ? productTitle(detail) : ''}
        description={detail ? `${detail.code} · Added ${formatDate(detail.createdAt)}` : ''}
        wide
        footer={
          detail ? (
            <FormActions>
              <button
                type="button"
                className="btn-secondary"
                onClick={() => {
                  const p = detail;
                  setDetail(null);
                  setPhotoTarget({ product: p, title: `Send photo — ${productTitle(p)}` });
                }}
              >
                <Send size={14} /> Send photo
              </button>
              {detail.status === 'available' && (
                <>
                  <button className="btn-secondary" onClick={() => { setReserving(detail); setDetail(null); }}>Request reservation</button>
                  <button className="btn-primary" onClick={() => { setSaleProduct(detail); setDetail(null); }}>Record a sale</button>
                </>
              )}
            </FormActions>
          ) : undefined
        }
      >
        {detail && (
          <div className="space-y-5">
            <SwipeableGallery product={detail} />
            <p className="text-sm text-ink-secondary leading-relaxed break-words">{detail.description}</p>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="rounded-lg bg-surface-muted border border-edge p-3">
                <p className="text-xs text-ink-muted">{detail.activePromotion ? 'Active promo price' : 'Wholesale price'}</p>
                <PromoPriceText basePrice={detail.wholesalePrice} promo={detail.activePromotion} size="lg" />
                {detail.activePromotion && (
                  <div className="mt-1.5"><PromoBadge promo={detail.activePromotion} /></div>
                )}
              </div>
              <div className="rounded-lg bg-surface-muted border border-edge p-3">
                <p className="text-xs text-ink-muted">Reward points</p>
                <p className="font-bold text-ink">{detail.points} pts / unit</p>
              </div>
              <div className="rounded-lg bg-surface-muted border border-edge p-3">
                <p className="text-xs text-ink-muted">Availability</p>
                <div className="mt-0.5"><AvailabilityBadge status={detail.status} /></div>
              </div>
            </div>
            <BranchAvailability product={detail} />
            <p className="text-xs text-ink-muted">
              {detail.stockMode === 'exact'
                ? `Exact stock: ${detail.quantity} unit${detail.quantity === 1 ? '' : 's'} available across branches.`
                : 'Exact quantity not shared by the owner — the item is available unless marked sold out.'}
            </p>
          </div>
        )}
      </Dialog>

      {/* Reservation request dialog */}
      <Dialog open={!!reserving} onClose={() => setReserving(null)} title="Request reservation" description={reserving ? `Hold ${productTitle(reserving)} — code ${reserving.code} — for a customer.` : ''}>
        <ReservationForm onSubmit={submitReservation} onCancel={() => setReserving(null)} />
      </Dialog>

      {saleProduct && (
        <ProductSaleDialog product={saleProduct} open={!!saleProduct} onClose={() => setSaleProduct(null)} />
      )}

      <SendPhotoDialog
        open={!!photoTarget}
        target={photoTarget}
        onClose={() => setPhotoTarget(null)}
      />
    </div>
  );
}

export function ProductCard({
  p,
  onView,
  onSell,
  onReserve,
  onSendPhoto,
}: {
  p: Product;
  onView: () => void;
  onSell: () => void;
  onReserve: () => void;
  onSendPhoto?: () => void;
}) {
  const lastPiece = p.stockMode === 'exact' && p.quantity === 1;
  const thumbUrl = cardThumbUrl(p);
  return (
    <div className="card overflow-hidden flex flex-col hover:border-edge-strong transition-colors group">
      <button className="relative block aspect-square overflow-hidden bg-surface-muted w-full" onClick={onView} aria-label={`View ${productTitle(p)}`}>
        {thumbUrl && (
          <img src={thumbUrl} alt={p.name} className="w-full h-full object-cover group-hover:scale-[1.03] transition-transform duration-300" loading="lazy" decoding="async" />
        )}
        <div className="absolute top-3 left-3 flex flex-col gap-1.5 items-start">
          {p.status === 'available' ? <Badge tone="green"><PackageCheck size={12} /> Available</Badge> : <Badge tone="red">Sold out</Badge>}
          {p.assignedToMe && (
            <Badge tone={p.isResellerExclusive ? 'violet' : 'blue'}>
              {p.isResellerExclusive ? 'Exclusive to you' : 'Assigned to you'}
            </Badge>
          )}
          {lastPiece && <Badge tone="dark"><Sparkles size={12} /> Last piece</Badge>}
          {p.stockMode === 'exact' && p.quantity !== null && p.quantity > 1 && (
            <Badge tone="dark">{p.quantity} in stock</Badge>
          )}
        </div>
        <span className="absolute bottom-3 right-3 rounded-full bg-surface-raised/95 border border-edge px-2.5 py-1 text-xs font-bold text-ink flex items-center gap-1 shadow-card">
          <Star size={12} className="text-warning" /> {p.points} pts
        </span>
      </button>
      <div className="p-3 sm:p-4 flex flex-col flex-1">
        <button className="text-left font-semibold text-ink text-sm leading-snug line-clamp-2 hover:text-accent" onClick={onView}>
          {productTitle(p)}
        </button>
        <p className="text-[11px] text-ink-muted font-mono mt-1">{p.code}</p>
        <p className="text-xs text-ink-secondary mt-1.5 line-clamp-2 leading-relaxed flex-1">{p.description}</p>
        <div className="mt-2"><BranchAvailability product={p} compact /></div>
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
          <div>
            <p className="type-caption">{p.activePromotion ? 'Promo price' : 'Wholesale'}</p>
            <PromoPriceText basePrice={p.wholesalePrice} promo={p.activePromotion} />
            {p.activePromotion && (
              <div className="mt-1"><PromoBadge promo={p.activePromotion} /></div>
            )}
          </div>
          {p.stockMode === 'exact' && p.quantity !== null && p.quantity > 0 && (
            <Badge tone={p.quantity === 1 ? 'amber' : 'gray'}>{p.quantity === 1 ? 'Last piece' : `${p.quantity} units`}</Badge>
          )}
        </div>
        <div className="mt-3 grid grid-cols-2 gap-2">
          <button className="btn-secondary btn-action w-full" disabled={p.status !== 'available'} onClick={onReserve}>Reserve</button>
          <button className="btn-primary btn-action w-full" disabled={p.status !== 'available'} onClick={onSell}>Record sale</button>
          {onSendPhoto && (
            <button type="button" className="btn-secondary btn-action w-full col-span-2" onClick={onSendPhoto}>
              <Send size={13} /> Send photo to customer
            </button>
          )}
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
      <p className="text-sm text-ink-muted">Customer details are optional for a quick inquiry — a name is needed to hold stock.</p>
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
      {error && <p className="alert-error" role="alert">{error}</p>}
      <div className="flex flex-wrap justify-end gap-2 pt-2 border-t border-edge">
        <button type="button" className="btn-secondary" disabled={saving} onClick={onCancel}>Cancel</button>
        <button type="button" className="btn-primary" disabled={saving} onClick={() => void submit()}>
          {saving ? 'Sending...' : 'Send request'}
        </button>
      </div>
    </div>
  );
}

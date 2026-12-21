import React, { useState } from 'react';
import { Bike, CheckCircle2, ChevronLeft, ChevronRight, Search, Store } from 'lucide-react';
import { useStore } from '@/lib/store';
import { Dialog, Field } from '@/components/Dialog';
import { AvailabilityBadge, Badge } from '@/components/Badges';
import { Select } from '@/components/ui';
import { cn, formatETB } from '@/lib/format';
import { matchesProductQuery, primaryPhotoOf, productTitle } from '@/lib/product';
import type { DeliveryFeeMethod, DeliveryFeePayer, Product } from '@/types';

// Standalone wizard page
export function RecordSalePage() {
  const [selected, setSelected] = useState<Product | null>(null);

  return (
    <div>
      <h1 className="text-3xl sm:text-[32px] font-bold leading-tight">Record Sale</h1>
      <p className="text-sm text-neutral-500 mt-1 mb-6">Log a customer sale in a few quick steps. Earnings are calculated for you.</p>
      {!selected ? (
        <ProductPicker onPick={setSelected} />
      ) : (
        <SaleWizard product={selected} onDone={() => setSelected(null)} />
      )}
    </div>
  );
}

// Modal version launched from product cards
export function ProductSaleDialog({ product, open, onClose }: { product: Product; open: boolean; onClose: () => void }) {
  return (
    <Dialog open={open} onClose={onClose} title={`Record sale — ${product.name}`} description="Follow the steps to log this sale." wide>
      <SaleWizard product={product} onDone={onClose} />
    </Dialog>
  );
}

function ProductPicker({ onPick }: { onPick: (p: Product) => void }) {
  const { products } = useStore();
  const [query, setQuery] = useState('');
  const list = products.filter((p) => p.status === 'available' && matchesProductQuery(p, query));
  return (
    <div>
      <div className="relative mb-4 max-w-md">
        <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-neutral-400" />
        <input className="input pl-9" placeholder="Search by brand, model, name or product code..." value={query} onChange={(e) => setQuery(e.target.value)} />
      </div>
      <p className="text-xs text-neutral-400 mb-3">Each card is one exact listing — check the code before choosing, brands can have several models.</p>
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-3">
        {list.map((p) => {
          const thumb = primaryPhotoOf(p);
          return (
            <button key={p.id} className="card p-3 flex items-center gap-3 text-left hover:shadow-pop hover:border-brand-300 transition min-w-0" onClick={() => onPick(p)}>
              {thumb ? (
                <img src={thumb.url} alt="" className="w-14 h-14 rounded-lg object-cover border border-neutral-200 shrink-0" />
              ) : (
                <div className="w-14 h-14 rounded-lg bg-neutral-100 shrink-0" />
              )}
              <div className="min-w-0 flex-1">
                <p className="text-[11px] font-semibold uppercase tracking-wide text-brand-700">{p.brand}</p>
                <p className="text-sm font-semibold truncate">{p.model || p.name}{p.variant ? ` · ${p.variant}` : ''}</p>
                <p className="text-[11px] text-neutral-400 font-mono">{p.code}</p>
                <p className="text-xs text-neutral-500">Wholesale {formatETB(p.wholesalePrice)} · {p.points} pts</p>
              </div>
            </button>
          );
        })}
        {list.length === 0 && <p className="text-sm text-neutral-400 col-span-full py-8 text-center">No available products match.</p>}
      </div>
    </div>
  );
}

const STEPS = ['Product & price', 'Pickup or delivery', 'Customer details', 'Review & submit'];

function SaleWizard({ product, onDone }: { product: Product; onDone: () => void }) {
  const { branches, zones, recordSale } = useStore();
  const [step, setStep] = useState(0);

  const defaultBranchId =
    product.branchStock.find((b) => b.quantity > 0)?.branchId ??
    product.branchStock[0]?.branchId ??
    branches.find((b) => b.active)?.id ??
    '';
  const [branchId, setBranchId] = useState(defaultBranchId);
  const [quantity, setQuantity] = useState(1);
  const [unitPrice, setUnitPrice] = useState(Math.round(product.wholesalePrice * 1.3));
  const [method, setMethod] = useState<'pickup' | 'delivery'>('pickup');
  const [feeMethod, setFeeMethod] = useState<DeliveryFeeMethod>('included');
  const [fee, setFee] = useState(0);
  const [feePayer, setFeePayer] = useState<DeliveryFeePayer>('customer');
  const [zoneId, setZoneId] = useState(zones[0]?.id ?? '');
  const [customerName, setCustomerName] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [address, setAddress] = useState('');
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const total = unitPrice * quantity;
  const feeOnReseller = method === 'delivery' && feePayer === 'reseller' ? fee : 0;
  const earnings = (unitPrice - product.wholesalePrice) * quantity - feeOnReseller;
  const zone = zones.find((z) => z.id === zoneId);

  const branchAvailable = product.branchStock.find((b) => b.branchId === branchId)?.quantity;
  const maxQty = product.stockMode === 'exact' ? Math.max(1, branchAvailable ?? product.quantity ?? 1) : 99;

  const next = () => {
    setError('');
    if (step === 0 && unitPrice < product.wholesalePrice) {
      return setError(`Selling price is below your wholesale cost of ${formatETB(product.wholesalePrice)}.`);
    }
    setStep((s) => Math.min(STEPS.length - 1, s + 1));
  };

  const submit = async () => {
    setError('');
    setSubmitting(true);
    try {
      await recordSale({
        productId: product.id,
        branchId: branchId || undefined,
        quantity,
        unitPrice,
        customerName: customerName.trim() || 'Walk-in customer',
        customerPhone: customerPhone.trim(),
        deliveryMethod: method,
        deliveryFeeMethod: method === 'pickup' ? 'included' : feeMethod,
        deliveryFee: method === 'pickup' ? 0 : fee,
        deliveryFeePayer: method === 'pickup' ? 'reseller' : feePayer,
        zoneId: method === 'delivery' ? zoneId : null,
        customerAddress: method === 'delivery' ? address.trim() : '',
      });
      onDone();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to record sale.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div>
      {/* Steps indicator */}
      <ol className="grid grid-cols-4 gap-1.5 mb-5">
        {STEPS.map((label, i) => (
          <li key={label} className="min-w-0">
            <div className={cn('h-1.5 rounded-full transition-colors', i <= step ? 'bg-brand-600' : 'bg-neutral-200')} />
            <p className={cn('text-[10px] sm:text-[11px] mt-1.5 font-medium leading-tight truncate', i === step ? 'text-brand-800' : 'text-neutral-400')} title={label}>
              {i + 1}. {label}
            </p>
          </li>
        ))}
      </ol>

      {step === 0 && (
        <div className="space-y-4">
          <div className="card p-3 flex flex-wrap sm:flex-nowrap items-center gap-3">
            {primaryPhotoOf(product) && <img src={primaryPhotoOf(product)!.url} alt="" className="w-14 h-14 rounded-lg object-cover shrink-0" />}
            <div className="flex-1 min-w-0">
              <p className="text-[11px] font-semibold uppercase tracking-wide text-brand-700">{product.brand}</p>
              <p className="font-semibold text-sm truncate">{product.model || product.name}{product.variant ? ` · ${product.variant}` : ''}</p>
              <p className="text-[11px] text-neutral-400 font-mono">{product.code}</p>
              <p className="text-xs text-neutral-500">Your cost: {formatETB(product.wholesalePrice)} per unit</p>
            </div>
            <div className="shrink-0"><AvailabilityBadge status={product.status} /></div>
          </div>
          <div className="grid sm:grid-cols-2 gap-4">
            <Field label="Quantity" hint={product.stockMode === 'exact' ? `Up to ${maxQty} in stock` : 'Stock count not tracked'}>
              <input className="input" type="number" min={1} max={maxQty} value={quantity} onChange={(e) => setQuantity(Math.min(maxQty, Math.max(1, Number(e.target.value))))} />
            </Field>
            <Field label="Customer selling price per unit (ETB)" hint="Your margin is calculated from this.">
              <input className="input" type="number" min={0} value={unitPrice} onChange={(e) => setUnitPrice(Number(e.target.value))} />
            </Field>
          </div>
          {branches.length > 0 && (
            <Field label="Fulfillment branch">
              <select className="input" value={branchId} onChange={(e) => setBranchId(e.target.value)}>
                {branches.filter((b) => b.active).map((b) => {
                  const qty = product.branchStock.find((x) => x.branchId === b.id)?.quantity;
                  return (
                    <option key={b.id} value={b.id}>
                      {b.name}{product.stockMode === 'exact' ? ` (${qty ?? 0} in stock)` : ''}
                    </option>
                  );
                })}
              </select>
            </Field>
          )}
          <div className="rounded-lg bg-brand-50 border border-brand-100 p-3.5 text-sm">
            <div className="flex justify-between text-brand-900"><span>Selling total</span><span className="font-semibold">{formatETB(total)}</span></div>
            <div className="flex justify-between text-neutral-600"><span>Your cost</span><span>{formatETB(product.wholesalePrice * quantity)}</span></div>
            <div className="flex justify-between mt-1 pt-1 border-t border-brand-200 text-brand-900 font-bold"><span>Estimated earnings</span><span>{formatETB(earnings)}</span></div>
          </div>
        </div>
      )}

      {step === 1 && (
        <div className="space-y-4">
          <div className="grid sm:grid-cols-2 gap-3">
            <button
              className={cn('card p-4 text-left transition', method === 'pickup' && 'border-brand-500 ring-2 ring-brand-500/20')}
              onClick={() => setMethod('pickup')}
            >
              <Store size={20} className="text-brand-700" />
              <p className="font-semibold mt-2 text-sm">Customer pickup</p>
              <p className="text-xs text-neutral-500 mt-0.5">Customer collects from you or the shop.</p>
            </button>
            <button
              className={cn('card p-4 text-left transition', method === 'delivery' && 'border-brand-500 ring-2 ring-brand-500/20')}
              onClick={() => setMethod('delivery')}
            >
              <Bike size={20} className="text-brand-700" />
              <p className="font-semibold mt-2 text-sm">Delivery</p>
              <p className="text-xs text-neutral-500 mt-0.5">Send the product to the customer.</p>
            </button>
          </div>

          {method === 'delivery' && (
            <>
              <Field label="Delivery pricing method">
                <Select
                  value={feeMethod}
                  onChange={(v) => setFeeMethod(v as DeliveryFeeMethod)}
                  options={[
                    { value: 'included', label: 'Included in the product price' },
                    { value: 'separate', label: 'Charged separately to the customer' },
                    { value: 'custom', label: 'Custom arrangement' },
                  ]}
                />
              </Field>
              <div className="grid sm:grid-cols-2 gap-4">
                <Field label="Delivery fee (ETB)" hint={zone ? `Estimated for ${zone.name}: ${formatETB(zone.estimatedFee)}` : undefined}>
                  <input className="input" type="number" min={0} value={fee} onChange={(e) => setFee(Number(e.target.value))} />
                </Field>
                <Field label="Who pays the delivery fee?">
                  <Select
                    value={feePayer}
                    onChange={(v) => setFeePayer(v as DeliveryFeePayer)}
                    options={[
                      { value: 'customer', label: 'The customer' },
                      { value: 'reseller', label: 'Me (the reseller)' },
                      { value: 'owner', label: 'The shop' },
                    ]}
                  />
                </Field>
              </div>
              <Field label="Delivery area">
                <Select value={zoneId} onChange={setZoneId} options={zones.map((z) => ({ value: z.id, label: `${z.name} — ${z.estimatedFee} ETB (estimated)` }))} />
              </Field>
              {feePayer === 'reseller' && fee > 0 && (
                <p className="text-xs text-amber-700 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">
                  The {formatETB(fee)} fee will be deducted from your earnings on this sale.
                </p>
              )}
            </>
          )}
        </div>
      )}

      {step === 2 && (
        <div className="space-y-4">
          <p className="text-sm text-neutral-500">For a quick product inquiry you can skip the details and continue.</p>
          <div className="grid sm:grid-cols-2 gap-4">
            <Field label="Customer name (optional)">
              <input className="input" value={customerName} onChange={(e) => setCustomerName(e.target.value)} placeholder="e.g. Abebe Kebede" />
            </Field>
            <Field label="Customer phone (optional)">
              <input className="input" value={customerPhone} onChange={(e) => setCustomerPhone(e.target.value)} placeholder="+251 9.. ... ..." />
            </Field>
          </div>
          {method === 'delivery' && (
            <Field label="Delivery address" hint="Include a landmark to help the driver.">
              <textarea className="input min-h-[80px] py-2" value={address} onChange={(e) => setAddress(e.target.value)} placeholder="Sub-city, street, building..." />
            </Field>
          )}
        </div>
      )}

      {step === 3 && (
        <div className="space-y-4">
          <div className="card p-4 space-y-2 text-sm">
            <Row label="Product" value={`${productTitle(product)}${product.variant ? ` (${product.variant})` : ''} ×${quantity}`} />
            <Row label="Product code" value={product.code} />
            <Row label="Customer price" value={`${formatETB(unitPrice)} / unit`} />
            <Row label="Order total" value={formatETB(total)} strong />
            <Row label="Your cost" value={formatETB(product.wholesalePrice * quantity)} />
            {method === 'pickup' ? (
              <Row label="Handover" value="Customer pickup" />
            ) : (
              <>
                <Row label="Handover" value="Delivery" />
                <Row label="Delivery fee" value={`${formatETB(fee)} (${feeMethod === 'included' ? 'in product price' : feeMethod === 'separate' ? 'charged to customer' : 'custom'})`} />
                <Row label="Fee paid by" value={feePayer === 'customer' ? 'Customer' : feePayer === 'reseller' ? 'You' : 'The shop'} />
                {zone && <Row label="Area" value={zone.name} />}
                {address && <Row label="Address" value={address} />}
              </>
            )}
            {customerName && <Row label="Customer" value={`${customerName}${customerPhone ? ` · ${customerPhone}` : ''}`} />}
          </div>
          <div className="rounded-xl bg-brand-600 text-white p-4 flex items-center justify-between">
            <div>
              <p className="text-xs text-brand-100">You earn from this sale</p>
              <p className="text-2xl font-bold">{formatETB(earnings)}</p>
            </div>
            <Badge tone="dark" className="!bg-white/15 !border-white/20">
              <CheckCircle2 size={12} /> +{product.points * quantity} points
            </Badge>
          </div>
          {error && <p className="text-sm text-red-600 bg-red-50 border border-red-200 rounded-lg px-3 py-2">{error}</p>}
        </div>
      )}

      {error && step < 3 && <p className="text-sm text-red-600 bg-red-50 border border-red-200 rounded-lg px-3 py-2 mt-4">{error}</p>}

      <div className="flex justify-between mt-6 pt-4 border-t border-neutral-100">
        <button className="btn-secondary" onClick={() => (step === 0 ? onDone() : setStep((s) => s - 1))}>
          <ChevronLeft size={16} /> {step === 0 ? 'Cancel' : 'Back'}
        </button>
        {step < STEPS.length - 1 ? (
          <button className="btn-primary" onClick={next}>Continue <ChevronRight size={16} /></button>
        ) : (
          <button className="btn-primary" disabled={submitting} onClick={() => void submit()}><CheckCircle2 size={16} /> {submitting ? 'Submitting...' : 'Submit sale'}</button>
        )}
      </div>
    </div>
  );
}

function Row({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  return (
    <div className="flex flex-wrap justify-between gap-x-4 gap-y-0.5">
      <span className="text-neutral-500 shrink-0">{label}</span>
      <span className={cn('text-right font-medium break-words min-w-0', strong && 'font-bold')}>{value}</span>
    </div>
  );
}

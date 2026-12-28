import React, { useState } from 'react';
import { Bike, CheckCircle2, ChevronLeft, ChevronRight, MapPin, Phone, Send, Store } from 'lucide-react';
import { useStore } from '@/lib/store';
import { Dialog, Field } from '@/components/Dialog';
import { AvailabilityBadge, Badge } from '@/components/Badges';
import { PageHeader, SearchInput, Select } from '@/components/ui';
import { PackagingOptionsPicker } from '@/components/PackagingOptionsPicker';
import { PromoBadge, PromoPriceText } from '@/components/PromoPriceTag';
import { SendPhotoDialog, type SendPhotoTarget } from '@/components/SendPhotoDialog';
import { CopyOrderCaptionButton, StandardOrderCard } from '@/components/StandardOrderCard';
import {
  computePackagingTotal,
  createEmptyPackagingState,
  serializePackagingSelections,
  validatePackagingSelections,
  type PackagingSelectionState,
} from '@/lib/packaging';
import { formatOrderCaption, resolveProductPhotoUrl, resolveSaleCaption } from '@/lib/orderCaption';
import { cn, formatETB } from '@/lib/format';
import { cardThumbUrl, matchesProductQuery, productEffectiveCustomerPriceOf, productTitle } from '@/lib/product';
import type { DeliveryFeeMethod, DeliveryFeePayer, Product, Sale } from '@/types';

// Standalone wizard page
export function RecordSalePage() {
  const [selected, setSelected] = useState<Product | null>(null);

  return (
    <div>
      <PageHeader title="Record Sale" description="Log a customer sale in a few quick steps. Earnings are calculated for you." />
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
  const [scope, setScope] = useState<'all' | 'assigned'>('all');
  const hasAssigned = products.some((p) => p.status === 'available' && p.assignedToMe);
  const list = products.filter(
    (p) =>
      p.status === 'available' &&
      matchesProductQuery(p, query) &&
      (scope === 'all' || Boolean(p.assignedToMe)),
  );
  return (
    <div>
      <div className="flex flex-col sm:flex-row gap-2 mb-4 max-w-2xl">
        <SearchInput
          value={query}
          onChange={setQuery}
          placeholder="Search by product name or code..."
          className="flex-1"
        />
        {hasAssigned && (
          <Select
            value={scope}
            onChange={(v) => setScope(v as 'all' | 'assigned')}
            ariaLabel="Filter assigned items"
            options={[
              { value: 'all', label: 'All catalog items' },
              { value: 'assigned', label: 'Assigned to me' },
            ]}
          />
        )}
      </div>
      <p className="type-caption mb-3">Select a product below to record a sale.</p>
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-3">
        {list.map((p) => {
          const thumbUrl = cardThumbUrl(p);
          return (
            <button key={p.id} className="card p-3 flex items-center gap-3 text-left hover:border-accent-border transition-colors min-w-0" onClick={() => onPick(p)}>
              {thumbUrl ? (
                <img src={thumbUrl} alt={p.name} className="w-14 h-14 rounded-lg object-cover border border-edge shrink-0" loading="lazy" decoding="async" />
              ) : (
                <div className="w-14 h-14 rounded-lg bg-surface-muted shrink-0" />
              )}
              <div className="min-w-0 flex-1">
                <p className="text-sm font-semibold text-ink truncate">{productTitle(p)}</p>
                <p className="text-[11px] text-ink-muted font-mono">{p.code}</p>
                <p className="type-caption">
                  {p.activePromotion ? 'Promo' : 'Wholesale'} {formatETB(productEffectiveCustomerPriceOf(p))} · {p.points} pts
                </p>
                {p.activePromotion && <div className="mt-1"><PromoBadge promo={p.activePromotion} /></div>}
                {p.assignedToMe && (
                  <Badge tone={p.isResellerExclusive ? 'violet' : 'blue'} className="mt-1">
                    {p.isResellerExclusive ? 'Exclusive to you' : 'Assigned to you'}
                  </Badge>
                )}
              </div>
            </button>
          );
        })}
        {list.length === 0 && <p className="text-sm text-ink-muted col-span-full py-8 text-center">No available products match.</p>}
      </div>
    </div>
  );
}

const STEPS = ['Product & price', 'Pickup or delivery', 'Customer details', 'Review & submit'];

function SaleWizard({ product, onDone }: { product: Product; onDone: () => void }) {
  const { branches, zones, resellers, productOptionGroups, currentUser, recordSale } = useStore();
  const [step, setStep] = useState(0);
  const [createdSale, setCreatedSale] = useState<Sale | null>(null);
  const [photoTarget, setPhotoTarget] = useState<SendPhotoTarget | null>(null);

  const defaultBranchId =
    product.branchStock.find((b) => b.quantity > 0)?.branchId ??
    product.branchStock[0]?.branchId ??
    branches.find((b) => b.active)?.id ??
    '';
  const [branchId, setBranchId] = useState(defaultBranchId);
  const [quantity, setQuantity] = useState(1);
  const effectiveBaseCost = productEffectiveCustomerPriceOf(product);
  const [unitPrice, setUnitPrice] = useState(
    product.activePromotion ? effectiveBaseCost : Math.round(product.wholesalePrice * 1.3),
  );
  const [packaging, setPackaging] = useState<PackagingSelectionState>(() => createEmptyPackagingState());
  const [additionalExpense, setAdditionalExpense] = useState(0);
  const [expenseNote, setExpenseNote] = useState('');
  const [method, setMethod] = useState<'pickup' | 'delivery'>('pickup');
  const [feeMethod, setFeeMethod] = useState<DeliveryFeeMethod>('separate');
  const [zoneId, setZoneId] = useState(zones[0]?.id ?? '');
  const [fee, setFee] = useState<number>(() => zones[0]?.estimatedFee ?? 0);
  const [customerName, setCustomerName] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [address, setAddress] = useState('');
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const handleZoneChange = (nextZoneId: string) => {
    setZoneId(nextZoneId);
    const matched = zones.find((z) => z.id === nextZoneId);
    if (matched) setFee(matched.estimatedFee);
  };

  const selectDeliveryMethod = (nextMethod: 'pickup' | 'delivery') => {
    setMethod(nextMethod);
    if (nextMethod === 'delivery') {
      const activeZone = zones.find((z) => z.id === zoneId) ?? zones[0];
      if (activeZone) {
        if (!zoneId) setZoneId(activeZone.id);
        setFee((prev) => (prev === 0 || !zoneId ? activeZone.estimatedFee : prev));
      }
    }
  };

  const derivedFeePayer: DeliveryFeePayer = method === 'pickup' ? 'customer' : feeMethod === 'included' ? 'reseller' : 'customer';
  const packagingTotal = computePackagingTotal(product, productOptionGroups, packaging);
  const total = unitPrice * quantity;
  const deliveryFeeApplied = method === 'delivery' ? fee : 0;
  const customerDeliveryCharge = method === 'delivery' && feeMethod !== 'included' ? deliveryFeeApplied : 0;
  const feeOnReseller = method === 'delivery' && feeMethod === 'included' ? deliveryFeeApplied : 0;
  const earnings = total - effectiveBaseCost * quantity - feeOnReseller - additionalExpense - packagingTotal;
  const zone = zones.find((z) => z.id === zoneId);

  const branchAvailable = product.branchStock.find((b) => b.branchId === branchId)?.quantity;
  const maxQty = product.stockMode === 'exact' ? Math.max(1, branchAvailable ?? product.quantity ?? 1) : 99;

  const next = () => {
    setError('');
    if (step === 0) {
      if (unitPrice < effectiveBaseCost) {
        return setError(`Selling price is below your product cost of ${formatETB(effectiveBaseCost)}.`);
      }
      const optErr = validatePackagingSelections(product, productOptionGroups, packaging);
      if (optErr) return setError(optErr);
    }
    if (step === 1 && method === 'delivery') {
      if (zones.length > 0 && !zoneId) {
        return setError('Please select a delivery area.');
      }
    }
    if (step === 2) {
      if (!customerName.trim()) {
        return setError('Customer name is required.');
      }
      if (!customerPhone.trim()) {
        return setError('Customer phone number is required.');
      }
    }
    setStep((s) => Math.min(STEPS.length - 1, s + 1));
  };

  const submit = async () => {
    setError('');
    const optErr = validatePackagingSelections(product, productOptionGroups, packaging);
    if (optErr) return setError(optErr);
    if (!customerName.trim()) return setError('Customer name is required.');
    if (!customerPhone.trim()) return setError('Customer phone number is required.');
    setSubmitting(true);
    try {
      const saved = await recordSale({
        productId: product.id,
        branchId: branchId || undefined,
        quantity,
        unitPrice,
        customerName: customerName.trim(),
        customerPhone: customerPhone.trim(),
        deliveryMethod: method,
        deliveryFeeMethod: method === 'pickup' ? 'included' : feeMethod,
        deliveryFee: deliveryFeeApplied,
        deliveryFeePayer: derivedFeePayer,
        zoneId: method === 'delivery' ? zoneId || null : null,
        customerAddress: method === 'delivery' ? address.trim() : '',
        selectedOptions: serializePackagingSelections(product, productOptionGroups, packaging),
        packagingNotes: packaging.notes.trim(),
        extraPackagingFee: packaging.extraPrice > 0 ? packaging.extraPrice : 0,
        additionalExpense: additionalExpense > 0 ? additionalExpense : 0,
        expenseNote: expenseNote.trim(),
      });
      setCreatedSale(saved);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to record sale.');
    } finally {
      setSubmitting(false);
    }
  };

  const selectedBranchObj = branches.find((b) => b.id === branchId);
  const draftSelectedOptions = serializePackagingSelections(product, productOptionGroups, packaging).map((sel) => {
    const g = productOptionGroups.find((x) => x.id === sel.groupId);
    const c = g?.choices.find((x) => x.id === sel.choiceId);
    return {
      groupId: sel.groupId,
      groupName: g?.name ?? '',
      choiceId: sel.choiceId,
      choiceLabel: c?.label ?? '',
      price: sel.price,
    };
  });
  const previewCaption = formatOrderCaption({
    items: [
      {
        name: product.name,
        code: product.code,
        quantity,
        unitPrice,
        selectedOptions: draftSelectedOptions,
        packagingNotes: packaging.notes.trim(),
        packagingFee: packagingTotal,
      },
    ],
    customerName: customerName.trim(),
    customerPhone: customerPhone.trim(),
    customerAddress: method === 'delivery' ? address.trim() : '',
    deliveryMethod: method,
    deliveryZoneName: zone?.name ?? '',
    deliveryFee: deliveryFeeApplied,
    resellerName: currentUser?.full_name ?? '',
    branchName: selectedBranchObj?.name ?? '',
  });
  const productPhotoUrl = resolveProductPhotoUrl(product);

  if (createdSale) {
    const createdCaption = resolveSaleCaption(createdSale, [product], resellers, zones, branches);
    const createdPhoto = createdSale.productImageUrl || productPhotoUrl;
    return (
      <div className="space-y-4">
        <div className="rounded-xl border border-accent-border bg-accent-soft p-3.5 flex items-center gap-2.5">
          <CheckCircle2 size={20} className="text-accent shrink-0" />
          <div className="min-w-0">
            <p className="text-sm font-semibold text-ink">
              Order {createdSale.orderCode || createdSale.code} created!
            </p>
            <p className="text-xs text-ink-secondary">
              Copy the standardized order caption or send the watch/product photo directly to the customer.
            </p>
          </div>
        </div>

        <StandardOrderCard
          code={createdSale.orderCode || createdSale.code}
          photoUrl={createdPhoto}
          itemTitle={`${productTitle(product)} ×${createdSale.quantity}`}
          items={[
            {
              productName: product.name,
              productCode: product.code,
              quantity: createdSale.quantity,
              unitPrice: createdSale.unitPrice,
              selectedOptions: createdSale.selectedOptions,
              packagingNotes: createdSale.packagingNotes,
              packagingFee: createdSale.packagingFee,
            },
          ]}
          totalAmount={createdSale.unitPrice * createdSale.quantity}
          customerName={createdSale.customerName}
          customerPhone={createdSale.customerPhone}
          customerAddress={createdSale.customerAddress}
          deliveryMethod={createdSale.deliveryMethod}
          deliveryZoneName={createdSale.deliveryZoneName || zone?.name}
          deliveryFee={createdSale.deliveryFee}
          branchName={createdSale.branchName || selectedBranchObj?.name}
          resellerLabel={currentUser?.full_name}
          caption={createdCaption}
          statusBadge={
            <Badge tone={createdSale.status === 'completed' ? 'green' : 'amber'}>
              {createdSale.status === 'completed' ? 'Completed' : 'Pending delivery'}
            </Badge>
          }
          onSendPhoto={() =>
            setPhotoTarget({
              product,
              fallbackPhotoUrl: createdPhoto,
              orderId: createdSale.orderId ?? undefined,
              saleId: createdSale.id,
              customerName: createdSale.customerName,
              customerPhone: createdSale.customerPhone,
              customerAddress: createdSale.customerAddress,
              defaultCaption: createdCaption,
              title: 'Send product photo & order caption',
            })
          }
        />

        <div className="flex justify-end pt-2 border-t border-edge">
          <button type="button" className="btn-primary w-full sm:w-auto" onClick={onDone}>
            Done
          </button>
        </div>

        <SendPhotoDialog
          open={!!photoTarget}
          target={photoTarget}
          onClose={() => setPhotoTarget(null)}
        />
      </div>
    );
  }

  return (
    <div>
      {/* Steps indicator */}
      <ol className="grid grid-cols-4 gap-1.5 mb-5">
        {STEPS.map((label, i) => (
          <li key={label} className="min-w-0">
            <div className={cn('h-1.5 rounded-full transition-colors', i <= step ? 'bg-primary' : 'bg-surface-muted')} />
            <p className={cn('text-[10px] sm:text-[11px] mt-1.5 font-medium leading-tight truncate', i === step ? 'text-accent' : 'text-ink-muted')} title={label}>
              {i + 1}. {label}
            </p>
          </li>
        ))}
      </ol>

      {step === 0 && (
        <div className="space-y-4">
          <div className="card p-3 flex flex-wrap sm:flex-nowrap items-center gap-3">
            {cardThumbUrl(product) && <img src={cardThumbUrl(product)!} alt={product.name} className="w-14 h-14 rounded-lg object-cover shrink-0" loading="lazy" decoding="async" />}
            <div className="flex-1 min-w-0">
              <p className="font-semibold text-ink text-sm truncate">{productTitle(product)}</p>
              <p className="text-[11px] text-ink-muted font-mono">{product.code}</p>
              <div className="type-caption flex flex-wrap items-center gap-1.5">
                <span>Your cost:</span>
                <PromoPriceText basePrice={product.wholesalePrice} promo={product.activePromotion} size="sm" />
                <span>per unit</span>
              </div>
              {product.activePromotion && <div className="mt-1"><PromoBadge promo={product.activePromotion} /></div>}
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
          <PackagingOptionsPicker
            product={product}
            groups={productOptionGroups}
            value={packaging}
            onChange={setPackaging}
          />
          <div className="grid sm:grid-cols-2 gap-3">
            <Field label="Extra expense / deduction (ETB, optional)" hint="Deducted from net commission if entered.">
              <input className="input" type="number" min={0} value={additionalExpense} onChange={(e) => setAdditionalExpense(Math.max(0, Number(e.target.value) || 0))} />
            </Field>
            {additionalExpense > 0 && (
              <Field label="Expense note">
                <input className="input" value={expenseNote} onChange={(e) => setExpenseNote(e.target.value)} placeholder="e.g. Special wrapping / rider fee" />
              </Field>
            )}
          </div>
          <div className="rounded-lg bg-accent-soft border border-accent-border p-3.5 text-sm space-y-1">
            <div className="flex justify-between text-ink font-semibold"><span>Total sale</span><span>{formatETB(total)}</span></div>
            <div className="flex justify-between text-ink-secondary"><span>Your product cost</span><span>{formatETB(effectiveBaseCost * quantity)}</span></div>
            {packagingTotal > 0 && (
              <div className="flex justify-between text-ink-secondary"><span>Packaging &amp; box cost</span><span>−{formatETB(packagingTotal)}</span></div>
            )}
            {additionalExpense > 0 && <div className="flex justify-between text-ink-secondary"><span>Deduction{expenseNote ? ` (${expenseNote})` : ''}</span><span>−{formatETB(additionalExpense)}</span></div>}
            <div className="flex justify-between mt-1 pt-1 border-t border-accent-border text-accent font-bold"><span>Estimated earnings</span><span>{formatETB(earnings)}</span></div>
          </div>
        </div>
      )}

      {step === 1 && (
        <div className="space-y-4">
          <div className="grid sm:grid-cols-2 gap-3">
            <button
              className={cn('card p-4 text-left transition', method === 'pickup' && 'border-accent ring-1 ring-accent')}
              onClick={() => selectDeliveryMethod('pickup')}
            >
              <Store size={20} className="text-accent" />
              <p className="font-semibold text-ink mt-2 text-sm">Customer pickup</p>
              <p className="text-xs text-ink-muted mt-0.5">Customer collects from you or the shop.</p>
            </button>
            <button
              className={cn('card p-4 text-left transition', method === 'delivery' && 'border-accent ring-1 ring-accent')}
              onClick={() => selectDeliveryMethod('delivery')}
            >
              <Bike size={20} className="text-accent" />
              <p className="font-semibold text-ink mt-2 text-sm">Delivery</p>
              <p className="text-xs text-ink-muted mt-0.5">Send the product to the customer.</p>
            </button>
          </div>

          {method === 'delivery' && (
            <>
              <Field label="Delivery area *">
                <Select
                  value={zoneId}
                  onChange={handleZoneChange}
                  options={zones.map((z) => ({ value: z.id, label: `${z.name} — ${formatETB(z.estimatedFee)}` }))}
                />
              </Field>
              <div className="grid sm:grid-cols-2 gap-4">
                <Field label="Delivery fee (ETB)" hint={zone ? `Auto-set from ${zone.name} (${formatETB(zone.estimatedFee)})` : undefined}>
                  <input className="input" type="number" min={0} value={fee} onChange={(e) => setFee(Math.max(0, Number(e.target.value) || 0))} />
                </Field>
                <Field label="Delivery pricing method">
                  <Select
                    value={feeMethod}
                    onChange={(v) => setFeeMethod(v as DeliveryFeeMethod)}
                    options={[
                      { value: 'separate', label: 'Charged separately to customer' },
                      { value: 'included', label: 'Included in the product price' },
                      { value: 'custom', label: 'Custom arrangement' },
                    ]}
                  />
                </Field>
              </div>
              <div className="rounded-lg bg-accent-soft border border-accent-border p-3 text-sm space-y-1">
                <div className="flex justify-between text-ink-secondary">
                  <span>Delivery area fee{zone ? ` (${zone.name})` : ''}</span>
                  <span className="font-semibold text-ink">{formatETB(fee)}</span>
                </div>
                {feeMethod === 'included' ? (
                  <p className="text-xs text-warning">
                    Included in product price: {formatETB(fee)} will be deducted from your earnings (net earnings: {formatETB(earnings)}).
                  </p>
                ) : (
                  <div className="flex justify-between text-ink font-semibold pt-1 border-t border-accent-border">
                    <span>Total to collect from customer</span>
                    <span>{formatETB(total + fee)}</span>
                  </div>
                )}
              </div>
            </>
          )}
        </div>
      )}

      {step === 2 && (
        <div className="space-y-4">
          <p className="text-sm text-ink-muted">
            {method === 'delivery'
              ? 'Customer name and phone number are required to schedule delivery.'
              : 'Enter customer name and phone number for this sale.'}
          </p>
          <div className="grid sm:grid-cols-2 gap-4">
            <Field label="Customer name *">
              <input className="input" required value={customerName} onChange={(e) => setCustomerName(e.target.value)} placeholder="e.g. Abebe Kebede" />
            </Field>
            <Field label="Customer phone *">
              <input className="input" required value={customerPhone} onChange={(e) => setCustomerPhone(e.target.value)} placeholder="+251 9.. ... ..." />
            </Field>
          </div>
          {method === 'delivery' && (
            <Field label="Delivery address" hint="Include a street or landmark to help the driver.">
              <textarea className="input min-h-[80px] py-2" value={address} onChange={(e) => setAddress(e.target.value)} placeholder="Sub-city, street, building..." />
            </Field>
          )}
        </div>
      )}

      {step === 3 && (
        <div className="space-y-4">
          <div className="card p-4 space-y-3 text-sm">
            <div className="flex items-start gap-3 pb-3 border-b border-edge">
              {productPhotoUrl ? (
                <img
                  src={productPhotoUrl}
                  alt={product.name}
                  className="w-16 h-16 rounded-xl object-cover border border-edge shrink-0"
                  decoding="async"
                />
              ) : null}
              <div className="min-w-0 flex-1 space-y-1 text-xs">
                <p className="font-semibold text-sm text-ink break-words">
                  {productTitle(product)} ×{quantity}
                </p>
                <p className="inline-flex items-center gap-1 text-ink-secondary">
                  <Phone size={12} className="text-accent shrink-0" />
                  <span>{customerName || 'Customer'} · {customerPhone || 'Not provided'}</span>
                </p>
                <p className="flex items-start gap-1 text-ink-secondary">
                  <MapPin size={12} className="text-accent shrink-0 mt-0.5" />
                  <span className="break-words">
                    {method === 'delivery'
                      ? address.trim() || zone?.name || 'Delivery address not provided'
                      : `Shop pickup${selectedBranchObj ? ` — ${selectedBranchObj.name}` : ''}`}
                  </span>
                </p>
              </div>
            </div>
            <Row label="Product" value={`${productTitle(product)} ×${quantity}`} />
            <Row label="Product code" value={product.code} />
            <Row label="Customer price" value={`${formatETB(unitPrice)} / unit`} />
            <Row label="Total sale" value={formatETB(total)} strong />
            <Row label="Your cost" value={formatETB(effectiveBaseCost * quantity)} />
            {packagingTotal > 0 && <Row label="Packaging & box deduction" value={`−${formatETB(packagingTotal)}`} />}
            {additionalExpense > 0 && <Row label="Deduction" value={`−${formatETB(additionalExpense)}${expenseNote ? ` (${expenseNote})` : ''}`} />}
            {Object.values(packaging.choices).some((arr) => arr.length > 0) && (
              <Row
                label="Packaging options"
                value={serializePackagingSelections(product, productOptionGroups, packaging)
                  .map((sel) => {
                    const g = productOptionGroups.find((x) => x.id === sel.groupId);
                    const c = g?.choices.find((x) => x.id === sel.choiceId);
                    if (!g || !c) return '';
                    return sel.price && sel.price > 0
                      ? `${g.name}: ${c.label} (${formatETB(sel.price)})`
                      : `${g.name}: ${c.label}`;
                  })
                  .filter(Boolean)
                  .join(' · ')}
              />
            )}
            {packaging.notes && <Row label="Packaging note" value={packaging.notes} />}
            {method === 'pickup' ? (
              <Row label="Handover" value="Customer pickup" />
            ) : (
              <>
                <Row label="Handover" value="Delivery" />
                {zone && <Row label="Delivery area" value={`${zone.name} (${formatETB(zone.estimatedFee)})`} />}
                <Row label="Delivery fee" value={`${formatETB(fee)} (${feeMethod === 'included' ? 'included in price — deducted from earnings' : feeMethod === 'separate' ? 'charged separately to customer' : 'custom'})`} />
                {customerDeliveryCharge > 0 && (
                  <Row label="Total to collect from customer" value={formatETB(total + customerDeliveryCharge)} strong />
                )}
                {address && <Row label="Address" value={address} />}
              </>
            )}
            {customerName && <Row label="Customer" value={`${customerName}${customerPhone ? ` · ${customerPhone}` : ''}`} />}
            <div className="pt-2 border-t border-edge flex flex-wrap gap-2 justify-end">
              <CopyOrderCaptionButton caption={previewCaption} size="sm" />
              <button
                type="button"
                className="btn-secondary btn-sm"
                onClick={() =>
                  setPhotoTarget({
                    product,
                    fallbackPhotoUrl: productPhotoUrl,
                    customerName: customerName.trim(),
                    customerPhone: customerPhone.trim(),
                    customerAddress: method === 'delivery' ? address.trim() : '',
                    defaultCaption: previewCaption,
                    title: 'Send product photo & order caption',
                  })
                }
              >
                <Send size={13} /> Send photo
              </button>
            </div>
          </div>
          <div className="rounded-xl bg-primary text-primary-fg p-4 flex items-center justify-between gap-2">
            <div>
              <p className="text-xs text-primary-fg">You earn from this sale</p>
              <p className="text-2xl font-bold">{formatETB(earnings)}</p>
            </div>
            <span className="inline-flex items-center gap-1 rounded-full border border-primary-fg/30 px-2.5 py-0.5 text-xs font-medium text-primary-fg shrink-0">
              <CheckCircle2 size={12} /> +{product.points * quantity} points
            </span>
          </div>
          {error && <p className="alert-error" role="alert">{error}</p>}
        </div>
      )}

      {error && step < 3 && <p className="alert-error mt-4" role="alert">{error}</p>}

      <div className="flex justify-between mt-6 pt-4 border-t border-edge">
        <button className="btn-secondary" onClick={() => (step === 0 ? onDone() : setStep((s) => s - 1))}>
          <ChevronLeft size={16} /> {step === 0 ? 'Cancel' : 'Back'}
        </button>
        {step < STEPS.length - 1 ? (
          <button className="btn-primary" onClick={next}>Continue <ChevronRight size={16} /></button>
        ) : (
          <button className="btn-primary" disabled={submitting} onClick={() => void submit()}><CheckCircle2 size={16} /> {submitting ? 'Submitting...' : 'Submit sale'}</button>
        )}
      </div>

      <SendPhotoDialog
        open={!!photoTarget}
        target={photoTarget}
        onClose={() => setPhotoTarget(null)}
      />
    </div>
  );
}

function Row({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  return (
    <div className="flex flex-wrap justify-between gap-x-4 gap-y-0.5">
      <span className="text-ink-muted shrink-0">{label}</span>
      <span className={cn('text-right font-medium text-ink break-words min-w-0', strong && 'font-bold')}>{value}</span>
    </div>
  );
}

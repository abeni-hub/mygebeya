import React, { useMemo, useState } from 'react';
import {
  CheckCircle2,
  GitCompare,
  Package,
  Plus,
  Send,
  ShoppingBag,
  Store,
  Trash2,
  UserCheck,
  UserX,
  X,
} from 'lucide-react';
import { useStore } from '@/lib/store';
import {
  PageHeader,
  SearchInput,
  Select,
  SectionCard,
  EmptyState,
} from '@/components/ui';
import { AvailabilityBadge, Badge } from '@/components/Badges';
import { Dialog, Field, FormActions } from '@/components/Dialog';
import { PackagingOptionsPicker } from '@/components/PackagingOptionsPicker';
import { PromoBadge, PromoPriceText } from '@/components/PromoPriceTag';
import { SendPhotoDialog, type SendPhotoTarget } from '@/components/SendPhotoDialog';
import { OrderDeliveryChannelBadge, StandardOrderCard } from '@/components/StandardOrderCard';
import {
  computePackagingTotal,
  createEmptyPackagingState,
  serializePackagingSelections,
  validatePackagingSelections,
  type PackagingSelectionState,
} from '@/lib/packaging';
import { resolveOrderCaption, resolveProductPhotoUrl } from '@/lib/orderCaption';
import { cardThumbUrl, matchesProductQuery, productEffectiveCustomerPriceOf, productTitle } from '@/lib/product';
import { ResellerAssignmentBadges } from './ProductsPage';
import { cn, formatETB } from '@/lib/format';
import {
  PRODUCT_CATEGORIES,
  type DeliveryFeeMethod,
  type DeliveryFeePayer,
  type Order,
  type Product,
  type SalesChannel,
} from '@/types';

interface CartLine {
  product: Product;
  quantity: number;
  unitPrice: number;
  additionalExpense: number;
  expenseNote: string;
  packaging: PackagingSelectionState;
}

export default function InShopSalePage() {
  const {
    products,
    resellers,
    branches,
    zones,
    productOptionGroups,
    currentUser,
    currentBranchId,
    recordInShopCheckout,
  } = useStore();

  const activeResellers = useMemo(() => resellers.filter((r) => r.status === 'active'), [resellers]);
  const activeBranches = useMemo(() => branches.filter((b) => b.active), [branches]);

  const [mobilePane, setMobilePane] = useState<'browse' | 'cart'>('browse');
  const [salesChannel, setSalesChannel] = useState<SalesChannel>('in-shop-assisted');
  const [resellerId, setResellerId] = useState('');
  const [branchId, setBranchId] = useState(() => currentBranchId || activeBranches[0]?.id || '');
  const [query, setQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('all');
  const [compareIds, setCompareIds] = useState<string[]>([]);
  const [compareOpen, setCompareOpen] = useState(false);

  const [cart, setCart] = useState<CartLine[]>([]);
  const [customerName, setCustomerName] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [customerReference, setCustomerReference] = useState('');
  const [deliveryMethod, setDeliveryMethod] = useState<'pickup' | 'delivery'>('pickup');
  const [deliveryFeeMethod, setDeliveryFeeMethod] = useState<DeliveryFeeMethod>('separate');
  const [zoneId, setZoneId] = useState(() => zones[0]?.id ?? '');
  const [deliveryFee, setDeliveryFee] = useState(() => zones[0]?.estimatedFee ?? 0);
  const [customerAddress, setCustomerAddress] = useState('');
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [lastOrder, setLastOrder] = useState<{ order: Order; total: number; attributedTo: string } | null>(null);
  const [photoTarget, setPhotoTarget] = useState<SendPhotoTarget | null>(null);

  const handleZoneChange = (nextZoneId: string) => {
    setZoneId(nextZoneId);
    const matched = zones.find((z) => z.id === nextZoneId);
    if (matched) setDeliveryFee(matched.estimatedFee);
  };

  const handleDeliveryMethodChange = (nextMethod: 'pickup' | 'delivery') => {
    setDeliveryMethod(nextMethod);
    if (nextMethod === 'delivery') {
      const z = zones.find((item) => item.id === zoneId) ?? zones[0];
      if (z) {
        if (!zoneId) setZoneId(z.id);
        setDeliveryFee((prev) => (prev === 0 || !zoneId ? z.estimatedFee : prev));
      }
    }
  };

  const effectiveFeePayer: DeliveryFeePayer =
    deliveryMethod === 'pickup' ? 'customer' : deliveryFeeMethod === 'included' ? 'reseller' : 'customer';

  const effectiveBranchId = branchId || activeBranches[0]?.id || '';

  const branchAvailableOf = (p: Product): number => {
    if (p.stockMode !== 'exact') return p.status === 'available' ? 99 : 0;
    const bs = p.branchStock.find((x) => x.branchId === effectiveBranchId);
    return bs ? bs.quantity : 0;
  };

  const filteredProducts = useMemo(() => {
    return products
      .filter((p) => (categoryFilter === 'all' ? true : p.category === categoryFilter))
      .filter((p) => matchesProductQuery(p, query));
  }, [products, categoryFilter, query]);

  const isExclusiveMismatch = (p: Product) => {
    if (!p.isResellerExclusive) return false;
    if (salesChannel === 'direct-shop') return false;
    if (!resellerId) return false;
    return !(p.assignedResellerIds ?? []).includes(resellerId);
  };

  const comparedProducts = useMemo(
    () => compareIds.map((id) => products.find((p) => p.id === id)).filter((p): p is Product => Boolean(p)),
    [compareIds, products],
  );

  const toggleCompare = (id: string) => {
    setCompareIds((prev) => {
      if (prev.includes(id)) return prev.filter((x) => x !== id);
      if (prev.length >= 4) return [...prev.slice(1), id];
      return [...prev, id];
    });
  };

  const addToCart = (p: Product) => {
    setError('');
    setLastOrder(null);
    const avail = branchAvailableOf(p);
    if (p.status !== 'available' || (p.stockMode === 'exact' && avail <= 0)) return;
    setCart((prev) => {
      const existing = prev.find((line) => line.product.id === p.id);
      if (existing) {
        const nextQty = p.stockMode === 'exact' ? Math.min(avail, existing.quantity + 1) : existing.quantity + 1;
        return prev.map((line) => (line.product.id === p.id ? { ...line, quantity: nextQty } : line));
      }
      const defaultUnit = p.activePromotion
        ? productEffectiveCustomerPriceOf(p)
        : Math.round(p.wholesalePrice * 1.25);
      return [
        ...prev,
        {
          product: p,
          quantity: 1,
          unitPrice: defaultUnit,
          additionalExpense: 0,
          expenseNote: '',
          packaging: createEmptyPackagingState(),
        },
      ];
    });
  };

  const updateCartLine = (productId: string, patch: Partial<CartLine>) => {
    setCart((prev) => prev.map((line) => (line.product.id === productId ? { ...line, ...patch } : line)));
  };

  const updateCartLinePackaging = (
    productId: string,
    updater: (prev: PackagingSelectionState) => PackagingSelectionState,
  ) => {
    setCart((prev) =>
      prev.map((line) => (line.product.id === productId ? { ...line, packaging: updater(line.packaging) } : line)),
    );
  };

  const removeCartLine = (productId: string) => {
    setCart((prev) => prev.filter((line) => line.product.id !== productId));
  };

  const cartTotals = useMemo(() => {
    const gross = cart.reduce((s, l) => s + l.unitPrice * l.quantity, 0);
    const packagingTotal = cart.reduce((s, l) => s + computePackagingTotal(l.product, productOptionGroups, l.packaging), 0);
    const wholesale = cart.reduce((s, l) => s + productEffectiveCustomerPriceOf(l.product) * l.quantity, 0);
    const deductions = cart.reduce((s, l) => s + (l.additionalExpense || 0), 0);
    const feeValue = deliveryMethod === 'delivery' ? deliveryFee : 0;
    const customerDeliveryCharge = deliveryMethod === 'delivery' && deliveryFeeMethod !== 'included' ? feeValue : 0;
    const resellerFee = deliveryMethod === 'delivery' && deliveryFeeMethod === 'included' ? feeValue : 0;
    const commission = salesChannel === 'direct-shop' ? 0 : gross - wholesale - deductions - packagingTotal - resellerFee;
    const points = salesChannel === 'direct-shop' ? 0 : cart.reduce((s, l) => s + l.product.points * l.quantity, 0);
    return { gross, packagingTotal, wholesale, deductions, feeValue, customerDeliveryCharge, commission, points };
  }, [cart, productOptionGroups, deliveryMethod, deliveryFeeMethod, deliveryFee, salesChannel]);

  const selectedReseller = activeResellers.find((r) => r.id === resellerId) ?? null;

  const submitCheckout = async () => {
    if (submitting) return;
    setError('');
    if (!effectiveBranchId) return setError('Please select a branch.');
    if (salesChannel !== 'direct-shop' && !resellerId) {
      return setError('Select the referring reseller, or switch channel to Direct Shop Sale.');
    }
    if (cart.length === 0) return setError('Add at least one available product to the cart.');
    if (!customerName.trim()) return setError('Enter the customer name.');
    if (deliveryMethod === 'delivery' && !customerPhone.trim()) {
      return setError('Customer phone number is required for delivery.');
    }

    for (const line of cart) {
      const avail = branchAvailableOf(line.product);
      if (line.product.stockMode === 'exact' && line.quantity > avail) {
        return setError(`Only ${avail} unit(s) of ${line.product.name} available at this branch.`);
      }
      const optErr = validatePackagingSelections(line.product, productOptionGroups, line.packaging);
      if (optErr) return setError(`${line.product.name}: ${optErr}`);
    }

    setSubmitting(true);
    try {
      const res = await recordInShopCheckout({
        salesChannel,
        resellerId: salesChannel === 'direct-shop' ? null : resellerId,
        branchId: effectiveBranchId,
        customerName: customerName.trim(),
        customerPhone: customerPhone.trim(),
        customerAddress: deliveryMethod === 'delivery' ? customerAddress.trim() : '',
        customerReference: customerReference.trim(),
        deliveryMethod,
        deliveryFeeMethod: deliveryMethod === 'pickup' ? 'included' : deliveryFeeMethod,
        deliveryFee: deliveryMethod === 'pickup' ? 0 : deliveryFee,
        deliveryFeePayer: effectiveFeePayer,
        zoneId: deliveryMethod === 'delivery' ? zoneId || null : null,
        completeImmediately: deliveryMethod === 'pickup',
        items: cart.map((line) => ({
          productId: line.product.id,
          quantity: line.quantity,
          unitPrice: line.unitPrice,
          additionalExpense: line.additionalExpense || 0,
          expenseNote: line.expenseNote,
          selectedOptions: serializePackagingSelections(line.product, productOptionGroups, line.packaging),
          packagingNotes: line.packaging.notes.trim(),
          extraPackagingFee: line.packaging.extraPrice > 0 ? line.packaging.extraPrice : 0,
        })),
      });
      setLastOrder({
        order: res.order,
        total: cartTotals.gross,
        attributedTo: salesChannel === 'direct-shop' ? 'Direct Shop Sale (no reseller)' : (selectedReseller?.name || 'Reseller'),
      });
      setCart([]);
      setCustomerName('');
      setCustomerPhone('');
      setCustomerReference('');
      setCustomerAddress('');
      setMobilePane('browse');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to complete in-shop checkout.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-4">
      <PageHeader
        title="In-Shop Sales & Attribution"
        description="Assist walk-in customers comparing shop products while preserving the referring reseller's commission, or record direct shop sales."
        actions={
          compareIds.length > 0 && (
            <button type="button" className="btn-secondary w-full sm:w-auto" onClick={() => setCompareOpen(true)}>
              <GitCompare size={16} /> Compare ({compareIds.length})
            </button>
          )
        }
      />

      {lastOrder && (() => {
        const ord = lastOrder.order;
        const ordItems = ord.items ?? [];
        const firstProd = products.find((p) => p.id === (ordItems[0]?.productId ?? ord.productId)) ?? null;
        const photoUrl = ord.itemPhotoUrl || ordItems[0]?.productImageUrl || resolveProductPhotoUrl(firstProd);
        const caption = resolveOrderCaption(ord, products, resellers, branches);
        const summaryTitle = ordItems.length > 1
          ? `${ordItems[0].productName} (+${ordItems.length - 1} more)`
          : `${ordItems[0]?.productName ?? firstProd?.name ?? 'Product'} ×${ord.quantity}`;
        return (
          <div className="space-y-2">
            <div className="rounded-xl border border-accent-border bg-accent-soft px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-sm">
              <div className="flex items-center gap-2 text-ink">
                <CheckCircle2 size={18} className="text-accent shrink-0" />
                <span>
                  Recorded <strong className="font-mono">{ord.code || ord.id}</strong> ({formatETB(lastOrder.total)}) · Attribution: <strong>{lastOrder.attributedTo}</strong>
                </span>
              </div>
              <button type="button" className="text-xs font-medium text-ink-muted hover:text-ink inline-flex items-center gap-1" onClick={() => setLastOrder(null)}>
                <X size={13} /> Dismiss
              </button>
            </div>
            <StandardOrderCard
              code={ord.code || ord.id}
              photoUrl={photoUrl}
              itemTitle={summaryTitle}
              items={ordItems}
              totalAmount={lastOrder.total}
              customerName={ord.customerName}
              customerPhone={ord.customerPhone}
              customerAddress={ord.customerAddress}
              deliveryMethod={ord.deliveryMethod}
              deliveryZoneName={ord.deliveryZoneName}
              deliveryFee={ord.deliveryFee}
              branchName={ord.branchName}
              resellerLabel={lastOrder.attributedTo}
              noteText={ord.customerReference}
              caption={caption}
              channelBadge={<OrderDeliveryChannelBadge salesChannel={ord.salesChannel} assistedByName={ord.assistedByName} />}
              onSendPhoto={() =>
                setPhotoTarget({
                  product: firstProd,
                  fallbackPhotoUrl: photoUrl,
                  orderId: ord.id,
                  customerName: ord.customerName,
                  customerPhone: ord.customerPhone,
                  customerAddress: ord.customerAddress,
                  defaultCaption: caption,
                  title: `Send order photo — ${ord.code || ord.id}`,
                })
              }
            />
          </div>
        );
      })()}

      {/* Attribution & channel confirmation */}
      <SectionCard
        title="1. Channel & Attribution"
        description={`Assisted by ${currentUser?.full_name ?? 'Staff'}. Confirm whether this walk-in customer came via a reseller or is a direct customer.`}
      >
        <div className="space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => setSalesChannel('in-shop-assisted')}
              className={cn(
                'rounded-xl border p-3.5 text-left transition-colors min-h-[44px]',
                salesChannel === 'in-shop-assisted'
                  ? 'border-accent bg-accent-soft ring-1 ring-accent'
                  : 'border-edge bg-surface hover:border-edge-strong',
              )}
            >
              <div className="flex items-center gap-2 font-semibold text-sm text-ink">
                <UserCheck size={16} className="text-accent shrink-0" />
                In-Shop Assisted Sale (Reseller Referred)
              </div>
              <p className="text-xs text-ink-secondary mt-1">
                Customer came through a reseller and chose shop product(s). Reseller earns commission & points.
              </p>
            </button>
            <button
              type="button"
              onClick={() => { setSalesChannel('direct-shop'); setResellerId(''); }}
              className={cn(
                'rounded-xl border p-3.5 text-left transition-colors min-h-[44px]',
                salesChannel === 'direct-shop'
                  ? 'border-accent bg-accent-soft ring-1 ring-accent'
                  : 'border-edge bg-surface hover:border-edge-strong',
              )}
            >
              <div className="flex items-center gap-2 font-semibold text-sm text-ink">
                <UserX size={16} className="text-ink-muted shrink-0" />
                Direct Shop Sale (No Reseller)
              </div>
              <p className="text-xs text-ink-secondary mt-1">
                Direct walk-in customer with no referring reseller. Zero reseller commission assigned.
              </p>
            </button>
          </div>

          <div className="grid sm:grid-cols-2 gap-3">
            <Field label="Fulfillment branch">
              <select className="input" value={effectiveBranchId} onChange={(e) => setBranchId(e.target.value)}>
                {activeBranches.map((b) => (
                  <option key={b.id} value={b.id}>{b.name}</option>
                ))}
              </select>
            </Field>
            {salesChannel !== 'direct-shop' && (
              <Field label="Referring reseller *">
                <select className="input" value={resellerId} onChange={(e) => setResellerId(e.target.value)}>
                  <option value="">Select referring reseller...</option>
                  {activeResellers.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.name}{r.phone ? ` · ${r.phone}` : ''}
                    </option>
                  ))}
                </select>
              </Field>
            )}
          </div>
        </div>
      </SectionCard>

      {/* Mobile pane switcher */}
      <div className="grid grid-cols-2 lg:hidden rounded-xl border border-edge bg-surface p-1 gap-1">
        <button
          type="button"
          className={cn(
            'h-10 rounded-lg text-sm font-semibold transition-colors',
            mobilePane === 'browse' ? 'bg-primary text-primary-fg' : 'text-ink-secondary',
          )}
          onClick={() => setMobilePane('browse')}
        >
          Browse ({filteredProducts.length})
        </button>
        <button
          type="button"
          className={cn(
            'h-10 rounded-lg text-sm font-semibold transition-colors flex items-center justify-center gap-1.5',
            mobilePane === 'cart' ? 'bg-primary text-primary-fg' : 'text-ink-secondary',
          )}
          onClick={() => setMobilePane('cart')}
        >
          <ShoppingBag size={15} /> Cart ({cart.reduce((s, l) => s + l.quantity, 0)})
        </button>
      </div>

      <div className="grid lg:grid-cols-12 gap-5 items-start">
        {/* Left: Product catalog & comparison */}
        <div className={cn('lg:col-span-7 space-y-3', mobilePane === 'cart' && 'hidden lg:block')}>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
            <SearchInput
              value={query}
              onChange={setQuery}
              placeholder="Search name, brand, model, variant, category..."
              className="sm:col-span-2"
            />
            <Select
              value={categoryFilter}
              onChange={setCategoryFilter}
              ariaLabel="Filter by category"
              options={[
                { value: 'all', label: 'All categories' },
                ...PRODUCT_CATEGORIES.map((c) => ({ value: c, label: c })),
              ]}
            />
          </div>

          {filteredProducts.length === 0 ? (
            <div className="card">
              <EmptyState icon={<Package size={28} />} title="No matching products" description="Try a different search or category filter." />
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {filteredProducts.map((p) => {
                const avail = branchAvailableOf(p);
                const isAvailable = p.status === 'available' && (p.stockMode !== 'exact' || avail > 0);
                const thumb = cardThumbUrl(p);
                const inCompare = compareIds.includes(p.id);
                const inCart = cart.find((c) => c.product.id === p.id);
                const blockedForReseller = isExclusiveMismatch(p);
                return (
                  <div key={p.id} className="card p-3.5 flex flex-col gap-3">
                    <div className="flex gap-3">
                      {thumb ? (
                        <img src={thumb} alt={p.name} className="w-16 h-16 rounded-lg object-cover border border-edge shrink-0" loading="lazy" decoding="async" />
                      ) : (
                        <div className="w-16 h-16 rounded-lg bg-surface-muted grid place-items-center text-ink-muted shrink-0"><Package size={18} /></div>
                      )}
                      <div className="min-w-0 flex-1">
                        <p className="font-semibold text-sm text-ink leading-snug break-words">{productTitle(p)}</p>
                        <div className="flex flex-wrap gap-1 mt-1">
                          <AvailabilityBadge status={isAvailable ? 'available' : 'sold-out'} />
                          {p.activePromotion && <PromoBadge promo={p.activePromotion} />}
                          {p.category && <Badge tone="gray">{p.category}</Badge>}
                          <ResellerAssignmentBadges p={p} />
                        </div>
                        <p className="text-xs text-ink-muted mt-1 font-mono">{p.code}</p>
                      </div>
                    </div>

                    <div className="grid grid-cols-3 gap-2 pt-2 border-t border-edge text-xs">
                      <div>
                        <span className="text-ink-muted block">{p.activePromotion ? 'Promo price' : 'Wholesale'}</span>
                        <PromoPriceText basePrice={p.wholesalePrice} promo={p.activePromotion} size="sm" />
                      </div>
                      <div>
                        <span className="text-ink-muted block">Branch stock</span>
                        <span className={cn('font-semibold tabular-nums', avail <= 0 && p.stockMode === 'exact' ? 'text-danger' : 'text-ink')}>
                          {p.stockMode === 'exact' ? `${avail} avail` : isAvailable ? 'Available' : 'Out'}
                        </span>
                      </div>
                      <div className="text-right">
                        <span className="text-ink-muted block">Points</span>
                        <span className="font-semibold text-accent tabular-nums">{p.points} pts</span>
                      </div>
                    </div>
                    {avail <= 0 && p.stockMode === 'exact' && (
                      <p className="text-[11px] text-ink-muted">
                        {(() => {
                          const alt = p.branchStock.find((bs) => bs.quantity > 0);
                          const altBranch = alt ? branches.find((b) => b.id === alt.branchId) : null;
                          return altBranch ? `Stock at ${altBranch.name}: ${alt!.quantity} units` : 'Out of stock or held in reservation';
                        })()}
                      </p>
                    )}

                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        className={cn('btn-action w-full', inCompare ? 'btn-primary' : 'btn-secondary')}
                        onClick={() => toggleCompare(p.id)}
                      >
                        <GitCompare size={14} /> {inCompare ? 'Comparing' : 'Compare'}
                      </button>
                      <button
                        type="button"
                        className="btn-primary btn-action w-full"
                        disabled={!isAvailable || blockedForReseller}
                        title={blockedForReseller ? 'Exclusive to assigned reseller(s)' : undefined}
                        onClick={() => addToCart(p)}
                      >
                        <Plus size={14} /> {blockedForReseller ? 'Exclusive' : inCart ? `In cart (${inCart.quantity})` : 'Add'}
                      </button>
                      <button
                        type="button"
                        className="btn-secondary btn-action w-full col-span-2"
                        onClick={() => setPhotoTarget({ product: p, title: `Send photo — ${productTitle(p)}` })}
                      >
                        <Send size={13} /> Send photo to customer
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Right: Multi-item Cart, Packaging Options & Checkout */}
        <div className={cn('lg:col-span-5 space-y-4', mobilePane === 'browse' && 'hidden lg:block')}>
          <SectionCard
            title={`2. Selected Products (${cart.length})`}
            description="Adjust quantities, customer prices, packaging options, and complete in one transaction."
          >
            {cart.length === 0 ? (
              <EmptyState
                icon={<Store size={26} />}
                title="Cart is empty"
                description="Select one or more available products from the catalog to build this transaction."
              />
            ) : (
              <div className="space-y-4">
                {cart.map((line) => {
                  const avail = branchAvailableOf(line.product);
                  const maxQty = line.product.stockMode === 'exact' ? Math.max(1, avail) : 99;
                  const linePkgTotal = computePackagingTotal(line.product, productOptionGroups, line.packaging);
                  const lineWholesale = productEffectiveCustomerPriceOf(line.product);
                  const lineProfit =
                    salesChannel === 'direct-shop'
                      ? 0
                      : (line.unitPrice - lineWholesale) * line.quantity - (line.additionalExpense || 0) - linePkgTotal;
                  return (
                    <div key={line.product.id} className="rounded-xl border border-edge bg-surface p-3 space-y-3">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <p className="font-semibold text-sm text-ink break-words">{line.product.name}</p>
                          <p className="text-xs text-ink-muted">
                            {line.product.activePromotion ? 'Promo base' : 'Wholesale'} {formatETB(lineWholesale)} · {line.product.points} pts/unit
                          </p>
                          {line.product.activePromotion && (
                            <div className="mt-1"><PromoBadge promo={line.product.activePromotion} /></div>
                          )}
                        </div>
                        <button
                          type="button"
                          className="btn-ghost btn-sm text-danger shrink-0"
                          onClick={() => removeCartLine(line.product.id)}
                          aria-label={`Remove ${line.product.name}`}
                        >
                          <Trash2 size={14} />
                        </button>
                      </div>

                      <div className="grid grid-cols-3 gap-2">
                        <Field label="Qty">
                          <input
                            className="input h-9 text-sm"
                            type="number"
                            min={1}
                            max={maxQty}
                            value={line.quantity}
                            onChange={(e) =>
                              updateCartLine(line.product.id, {
                                quantity: Math.min(maxQty, Math.max(1, Number(e.target.value) || 1)),
                              })
                            }
                          />
                        </Field>
                        <Field label="Sell price">
                          <input
                            className="input h-9 text-sm"
                            type="number"
                            min={0}
                            value={line.unitPrice}
                            onChange={(e) => updateCartLine(line.product.id, { unitPrice: Math.max(0, Number(e.target.value) || 0) })}
                          />
                        </Field>
                        <Field label="Deduction">
                          <input
                            className="input h-9 text-sm"
                            type="number"
                            min={0}
                            value={line.additionalExpense}
                            onChange={(e) =>
                              updateCartLine(line.product.id, { additionalExpense: Math.max(0, Number(e.target.value) || 0) })
                            }
                          />
                        </Field>
                      </div>

                      {line.additionalExpense > 0 && (
                        <input
                          className="input h-9 text-xs"
                          value={line.expenseNote}
                          onChange={(e) => updateCartLine(line.product.id, { expenseNote: e.target.value })}
                          placeholder="Deduction reason (e.g. box or delivery fee split)"
                        />
                      )}

                      <PackagingOptionsPicker
                        compact
                        product={line.product}
                        groups={productOptionGroups}
                        value={line.packaging}
                        onChange={(updater) => updateCartLinePackaging(line.product.id, updater)}
                      />

                      <div className="flex flex-wrap justify-between gap-2 text-xs pt-1 border-t border-edge">
                        <span className="text-ink-muted">
                          Line total: <strong className="text-ink">{formatETB(line.unitPrice * line.quantity)}</strong>
                          {linePkgTotal > 0 ? ` (pkg −${formatETB(linePkgTotal)})` : ''}
                        </span>
                        {salesChannel !== 'direct-shop' ? (
                          <span className="text-accent font-semibold">Commission: {formatETB(lineProfit)}</span>
                        ) : (
                          <span className="text-ink-muted">Direct shop revenue</span>
                        )}
                      </div>
                    </div>
                  );
                })}

                <div className="border-t border-edge pt-3 space-y-3">
                  <div className="grid sm:grid-cols-2 gap-3">
                    <Field label="Customer name *">
                      <input className="input" value={customerName} onChange={(e) => setCustomerName(e.target.value)} placeholder="Customer full name" />
                    </Field>
                    <Field label={deliveryMethod === 'delivery' ? 'Customer phone *' : 'Customer phone'}>
                      <input className="input" value={customerPhone} onChange={(e) => setCustomerPhone(e.target.value)} placeholder="+251 9..." />
                    </Field>
                  </div>

                  <Field label="Customer reference / note (optional)">
                    <input
                      className="input"
                      value={customerReference}
                      onChange={(e) => setCustomerReference(e.target.value)}
                      placeholder="e.g. Referred for Rolex, chose Seiko after in-shop comparison"
                    />
                  </Field>

                  <Field label="Handover">
                    <select
                      className="input"
                      value={deliveryMethod}
                      onChange={(e) => handleDeliveryMethodChange(e.target.value as 'pickup' | 'delivery')}
                    >
                      <option value="pickup">In-shop collection (Complete now)</option>
                      <option value="delivery">Schedule delivery</option>
                    </select>
                  </Field>

                  {deliveryMethod === 'delivery' && (
                    <div className="space-y-3 rounded-xl border border-edge bg-surface-muted p-3">
                      <Field label="Delivery area *">
                        <select className="input h-9 text-sm" value={zoneId} onChange={(e) => handleZoneChange(e.target.value)}>
                          {zones.map((z) => (
                            <option key={z.id} value={z.id}>
                              {z.name} — {formatETB(z.estimatedFee)}
                            </option>
                          ))}
                        </select>
                      </Field>
                      <div className="grid grid-cols-2 gap-2">
                        <Field label="Delivery fee (ETB)">
                          <input className="input h-9 text-sm" type="number" min={0} value={deliveryFee} onChange={(e) => setDeliveryFee(Math.max(0, Number(e.target.value) || 0))} />
                        </Field>
                        <Field label="Fee arrangement">
                          <select className="input h-9 text-sm" value={deliveryFeeMethod} onChange={(e) => setDeliveryFeeMethod(e.target.value as DeliveryFeeMethod)}>
                            <option value="separate">Charged separately</option>
                            <option value="included">Included in price</option>
                            <option value="custom">Custom</option>
                          </select>
                        </Field>
                      </div>
                      <Field label="Delivery address">
                        <input className="input h-9 text-sm" value={customerAddress} onChange={(e) => setCustomerAddress(e.target.value)} placeholder="Street, landmark..." />
                      </Field>
                    </div>
                  )}

                  <div className="rounded-xl bg-accent-soft border border-accent-border p-3.5 text-sm space-y-1">
                    <div className="flex justify-between">
                      <span className="text-ink-secondary font-medium">Total sale</span>
                      <span className="font-bold text-ink">{formatETB(cartTotals.gross)}</span>
                    </div>
                    {cartTotals.feeValue > 0 && (
                      <div className="flex justify-between text-xs text-ink-secondary">
                        <span>Delivery fee ({deliveryFeeMethod === 'included' ? 'included in price' : 'charged to customer'})</span>
                        <span>{deliveryFeeMethod === 'included' ? `−${formatETB(cartTotals.feeValue)}` : `+${formatETB(cartTotals.feeValue)}`}</span>
                      </div>
                    )}
                    {cartTotals.customerDeliveryCharge > 0 && (
                      <div className="flex justify-between text-xs font-semibold text-ink">
                        <span>Total to collect from customer</span>
                        <span>{formatETB(cartTotals.gross + cartTotals.customerDeliveryCharge)}</span>
                      </div>
                    )}
                    {cartTotals.packagingTotal > 0 && (
                      <div className="flex justify-between text-xs text-ink-secondary">
                        <span>Packaging &amp; box cost</span>
                        <span>−{formatETB(cartTotals.packagingTotal)}</span>
                      </div>
                    )}
                    {salesChannel === 'direct-shop' ? (
                      <div className="flex justify-between text-ink-secondary text-xs">
                        <span>Channel</span>
                        <span className="font-semibold text-ink">Direct Shop (0 reseller commission)</span>
                      </div>
                    ) : (
                      <>
                        <div className="flex justify-between">
                          <span className="text-ink-secondary">Attributed reseller</span>
                          <span className="font-semibold text-ink">{selectedReseller?.name ?? 'Select reseller'}</span>
                        </div>
                        <div className="flex justify-between text-accent font-bold">
                          <span>Reseller commission</span>
                          <span>{formatETB(cartTotals.commission)} (+{cartTotals.points} pts)</span>
                        </div>
                      </>
                    )}
                  </div>

                  {error && <p className="alert-error" role="alert">{error}</p>}

                  <button
                    type="button"
                    className="btn-primary w-full h-11"
                    disabled={submitting}
                    onClick={() => void submitCheckout()}
                  >
                    <CheckCircle2 size={16} /> {submitting ? 'Recording...' : 'Record In-Shop Sale'}
                  </button>
                </div>
              </div>
            )}
          </SectionCard>
        </div>
      </div>

      {/* Side-by-side comparison modal */}
      <Dialog
        open={compareOpen}
        onClose={() => setCompareOpen(false)}
        title={`Compare products (${comparedProducts.length})`}
        description="Help the in-shop customer compare side by side, then add their choice to the cart."
        wide
        footer={
          <FormActions>
            <button type="button" className="btn-secondary" onClick={() => setCompareIds([])}>Clear</button>
            <button type="button" className="btn-primary" onClick={() => setCompareOpen(false)}>Done</button>
          </FormActions>
        }
      >
        {comparedProducts.length === 0 ? (
          <p className="text-sm text-ink-muted py-6 text-center">Select 2–4 products to compare.</p>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {comparedProducts.map((p) => {
              const avail = branchAvailableOf(p);
              const thumb = cardThumbUrl(p);
              const canAdd = p.status === 'available' && (p.stockMode !== 'exact' || avail > 0);
              return (
                <div key={p.id} className="rounded-xl border border-edge p-3 space-y-2.5 bg-surface-muted/40">
                  <div className="flex items-center gap-3">
                    {thumb && <img src={thumb} alt={p.name} className="w-14 h-14 rounded-lg object-cover border border-edge shrink-0" />}
                    <div className="min-w-0 flex-1">
                      <p className="font-semibold text-sm text-ink break-words">{p.name}</p>
                      <p className="text-xs text-ink-muted">{p.category || 'General'} · {p.code}</p>
                    </div>
                  </div>
                  <div className="grid grid-cols-2 gap-2 text-xs">
                    <div><span className="text-ink-muted">Wholesale:</span> <strong className="text-ink">{formatETB(p.wholesalePrice)}</strong></div>
                    <div><span className="text-ink-muted">Points:</span> <strong className="text-accent">{p.points} pts</strong></div>
                    <div><span className="text-ink-muted">Stock:</span> <strong className="text-ink">{p.stockMode === 'exact' ? `${avail} units` : 'Available'}</strong></div>
                    <div><span className="text-ink-muted">Suggested:</span> <strong className="text-ink">{formatETB(Math.round(p.wholesalePrice * 1.25))}</strong></div>
                  </div>
                  {p.description && <p className="text-xs text-ink-secondary line-clamp-3">{p.description}</p>}
                  <button
                    type="button"
                    className="btn-primary btn-action w-full"
                    disabled={!canAdd}
                    onClick={() => { addToCart(p); setCompareOpen(false); }}
                  >
                    <Plus size={14} /> Add to transaction
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </Dialog>

      <SendPhotoDialog
        open={!!photoTarget}
        target={photoTarget}
        onClose={() => setPhotoTarget(null)}
      />
    </div>
  );
}

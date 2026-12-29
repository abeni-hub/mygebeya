import React, { useMemo, useState } from 'react';
import { Check, MapPin, Package, Pencil, Phone, Send, ShoppingCart, X } from 'lucide-react';
import { useStore } from '@/lib/store';
import { PageHeader, SearchInput, Select, EmptyState, ResponsiveTable } from '@/components/ui';
import { Badge, OrderBadge, ReservationBadge } from '@/components/Badges';
import { ConfirmDeleteDialog, Dialog, Field, FormActions } from '@/components/Dialog';
import { PackagingOptionsList } from '@/components/PackagingOptionsPicker';
import { SendPhotoDialog, type SendPhotoTarget } from '@/components/SendPhotoDialog';
import {
  CopyOrderCaptionButton,
  OrderDeliveryChannelBadge,
  StandardOrderCard,
} from '@/components/StandardOrderCard';
import { resolveOrderCaption, resolveProductPhotoUrl } from '@/lib/orderCaption';
import { cardThumbUrl } from '@/lib/product';
import { cn, formatETB, formatDateTime, relativeTime } from '@/lib/format';
import type { Order, Reservation, SalesChannel } from '@/types';

type Tab = 'reservations' | 'orders';
type ResFilter = 'all' | 'pending' | 'approved' | 'rejected' | 'expired';

export default function OrdersPage() {
  const { reservations, orders, products, resellers, branches, role, setReservationStatus, setOrderStatus, correctOrderAttribution } = useStore();
  const [tab, setTab] = useState<Tab>('reservations');
  const [query, setQuery] = useState('');
  const [resFilter, setResFilter] = useState<ResFilter>('all');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [cancelOrder, setCancelOrder] = useState<Order | null>(null);
  const [detailOrder, setDetailOrder] = useState<Order | null>(null);
  const [photoTarget, setPhotoTarget] = useState<SendPhotoTarget | null>(null);
  const [attrOrder, setAttrOrder] = useState<Order | null>(null);
  const [attrChannel, setAttrChannel] = useState<SalesChannel>('in-shop-assisted');
  const [attrResellerId, setAttrResellerId] = useState('');
  const [attrReason, setAttrReason] = useState('');
  const [attrSaving, setAttrSaving] = useState(false);

  const openAttr = (o: Order) => {
    setAttrOrder(o);
    setAttrChannel(o.salesChannel || (o.resellerId ? 'reseller-direct' : 'direct-shop'));
    setAttrResellerId(o.resellerId || '');
    setAttrReason('');
  };

  const filteredReservations = useMemo(() => {
    return reservations
      .filter((r) => (resFilter === 'all' ? true : r.status === resFilter))
      .filter((r) => {
        if (!query) return true;
        const product = products.find((p) => p.id === r.productId);
        return (
          r.customerName.toLowerCase().includes(query.toLowerCase()) ||
          (product?.name.toLowerCase().includes(query.toLowerCase()) ?? false)
        );
      });
  }, [reservations, resFilter, query, products]);

  const filteredOrders = useMemo(() => {
    const q = query.trim().toLowerCase();
    return orders.filter((o) => {
      if (!q) return true;
      const product = products.find((p) => p.id === o.productId);
      return (
        (o.code ?? '').toLowerCase().includes(q) ||
        o.customerName.toLowerCase().includes(q) ||
        o.customerPhone.toLowerCase().includes(q) ||
        o.customerAddress.toLowerCase().includes(q) ||
        (product?.name.toLowerCase().includes(q) ?? false) ||
        (o.items ?? []).some((it) => it.productName.toLowerCase().includes(q))
      );
    });
  }, [orders, query, products]);

  const counts = {
    pending: reservations.filter((r) => r.status === 'pending').length,
    approved: reservations.filter((r) => r.status === 'approved').length,
    rejected: reservations.filter((r) => r.status === 'rejected').length,
    expired: reservations.filter((r) => r.status === 'expired').length,
  };

  const handleSetReservation = async (id: string, status: Reservation['status']) => {
    setBusyId(id);
    try {
      await setReservationStatus(id, status);
    } catch {
      // Toast handled by store
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div>
      <PageHeader
        title="Orders & Reservations"
        description="Review customer interest, approve reservations and track confirmed orders."
      />

      <div className="flex flex-col sm:flex-row sm:flex-wrap gap-2 mb-5">
        <div className="grid grid-cols-2 sm:inline-flex rounded-lg border border-edge bg-surface p-1 w-full sm:w-fit shrink-0">
          {(['reservations', 'orders'] as Tab[]).map((t) => (
            <button
              key={t}
              type="button"
              className={cn(
                'px-3 sm:px-4 h-8 rounded-md text-xs sm:text-sm font-medium transition-colors whitespace-nowrap truncate',
                tab === t ? 'bg-primary text-primary-fg' : 'text-ink-secondary hover:text-ink',
              )}
              onClick={() => setTab(t)}
            >
              {t === 'reservations' ? 'Reservations' : 'Confirmed orders'}
            </button>
          ))}
        </div>
        <SearchInput value={query} onChange={setQuery} placeholder="Search by code, customer, phone, address, product..." className="w-full sm:flex-1 sm:min-w-[200px]" />
        {tab === 'reservations' && (
          <Select
            value={resFilter}
            onChange={(v) => setResFilter(v as ResFilter)}
            ariaLabel="Filter reservations"
            className="sm:w-44 sm:shrink-0"
            options={[
              { value: 'all', label: `All (${reservations.length})` },
              { value: 'pending', label: `Pending (${counts.pending})` },
              { value: 'approved', label: `Approved (${counts.approved})` },
              { value: 'rejected', label: `Rejected (${counts.rejected})` },
              { value: 'expired', label: `Expired (${counts.expired})` },
            ]}
          />
        )}
      </div>

      {tab === 'reservations' ? (
        filteredReservations.length === 0 ? (
          <div className="card"><EmptyState icon={<ShoppingCart size={28} />} title="No reservations here" description="Reservation requests from resellers will appear in this list." /></div>
        ) : (
          <div className="grid md:grid-cols-2 xl:grid-cols-3 gap-4">
            {filteredReservations.map((r) => (
              <ReservationCard key={r.id} r={r} busy={busyId === r.id} onSet={handleSetReservation} products={products} resellers={resellers} />
            ))}
          </div>
        )
      ) : filteredOrders.length === 0 ? (
        <div className="card"><EmptyState icon={<ShoppingCart size={28} />} title="No confirmed orders" description="Orders appear here once a sale is recorded." /></div>
      ) : (
        <div className="space-y-3">
          <div className="md:hidden space-y-3">
            {filteredOrders.map((o) => {
              const product = products.find((p) => p.id === o.productId) ?? null;
              const reseller = o.resellerId ? resellers.find((r) => r.id === o.resellerId) : null;
              const items = o.items ?? [];
              const photoUrl = o.itemPhotoUrl || items[0]?.productImageUrl || resolveProductPhotoUrl(product);
              const caption = resolveOrderCaption(o, products, resellers, branches);
              const summaryName = items.length > 1
                ? `${items[0].productName} (+${items.length - 1} more)`
                : `${items[0]?.productName ?? product?.name ?? 'Product'} ×${o.quantity}`;
              const total = items.length > 0
                ? items.reduce((s, it) => s + it.unitPrice * it.quantity, 0)
                : o.quantity * o.unitPrice;
              return (
                <StandardOrderCard
                  key={o.id}
                  code={o.code ?? o.id}
                  photoUrl={photoUrl}
                  itemTitle={summaryName}
                  items={items}
                  totalAmount={total}
                  customerName={o.customerName}
                  customerPhone={o.customerPhone}
                  customerAddress={o.customerAddress}
                  deliveryMethod={o.deliveryMethod}
                  deliveryZoneName={o.deliveryZoneName}
                  deliveryFee={o.deliveryFee}
                  branchName={o.branchName}
                  resellerLabel={o.resellerId ? (reseller?.name ?? o.resellerName ?? 'Reseller') : 'Direct Shop'}
                  metaText={relativeTime(o.createdAt)}
                  noteText={o.customerReference}
                  caption={caption}
                  statusBadge={<OrderBadge status={o.status} />}
                  channelBadge={<OrderDeliveryChannelBadge salesChannel={o.salesChannel} assistedByName={o.assistedByName} />}
                  onViewDetails={() => setDetailOrder(o)}
                  onSendPhoto={() =>
                    setPhotoTarget({
                      product,
                      fallbackPhotoUrl: photoUrl,
                      orderId: o.id,
                      customerName: o.customerName,
                      customerPhone: o.customerPhone,
                      customerAddress: o.customerAddress,
                      defaultCaption: caption,
                      title: `Send order photo — ${o.code ?? o.id}`,
                    })
                  }
                  extraActions={
                    <>
                      {role === 'owner' && (
                        <button className="btn-secondary btn-action" onClick={() => openAttr(o)}>
                          <Pencil size={13} /> Attribution
                        </button>
                      )}
                      {o.status === 'confirmed' && (
                        <button className="btn-danger btn-action" onClick={() => setCancelOrder(o)}>
                          <X size={14} /> Cancel
                        </button>
                      )}
                    </>
                  }
                />
              );
            })}
          </div>

          <div className="hidden md:block card overflow-hidden">
            <ResponsiveTable>
              <table className="w-full min-w-[960px]">
                <thead>
                  <tr>
                    <th className="table-th">Order &amp; Item Photo</th>
                    <th className="table-th">Reseller</th>
                    <th className="table-th">Customer Phone &amp; Address</th>
                    <th className="table-th">Total</th>
                    <th className="table-th">Status</th>
                    <th className="table-th text-right">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredOrders.map((o) => {
                    const product = products.find((p) => p.id === o.productId) ?? null;
                    const reseller = o.resellerId ? resellers.find((r) => r.id === o.resellerId) : null;
                    const items = o.items ?? [];
                    const photoUrl = o.itemPhotoUrl || items[0]?.productImageUrl || resolveProductPhotoUrl(product);
                    const caption = resolveOrderCaption(o, products, resellers, branches);
                    const summaryName = items.length > 1
                      ? `${items[0].productName} (+${items.length - 1} more)`
                      : (items[0]?.productName ?? product?.name ?? '—');
                    const total = items.length > 0
                      ? items.reduce((s, it) => s + it.unitPrice * it.quantity, 0)
                      : o.quantity * o.unitPrice;
                    const displayAddr = o.deliveryMethod === 'delivery' || o.customerAddress
                      ? (o.customerAddress || o.deliveryZoneName || 'Address not provided')
                      : (o.branchName ? `Shop pickup — ${o.branchName}` : 'Shop pickup');
                    return (
                      <tr key={o.id} className="hover:bg-surface-muted/50">
                        <td className="table-td">
                          <button type="button" className="flex items-start gap-3 text-left" onClick={() => setDetailOrder(o)}>
                            {photoUrl ? (
                              <img src={photoUrl} alt={summaryName} className="w-12 h-12 rounded-lg object-cover border border-edge shrink-0" loading="lazy" decoding="async" />
                            ) : (
                              <div className="w-12 h-12 rounded-lg bg-surface-muted border border-edge grid place-items-center text-ink-muted shrink-0"><Package size={16} /></div>
                            )}
                            <div className="min-w-0">
                              <p className="font-mono text-[11px] font-semibold text-accent">{o.code ?? o.id}</p>
                              <p className="font-medium text-ink hover:text-accent">{summaryName} · ×{o.quantity}</p>
                              {items.map((it) => (
                                <PackagingOptionsList key={it.id} options={it.selectedOptions} notes={it.packagingNotes} packagingFee={it.packagingFee} />
                              ))}
                            </div>
                          </button>
                        </td>
                        <td className="table-td">
                          <p>{o.resellerId ? (reseller?.name ?? o.resellerName ?? '—') : 'Direct Shop'}</p>
                          {o.salesChannel && o.salesChannel !== 'reseller-direct' && (
                            <Badge tone={o.salesChannel === 'in-shop-assisted' ? 'blue' : 'gray'} className="mt-0.5">
                              {o.salesChannel === 'in-shop-assisted' ? 'In-Shop Assisted' : 'Direct Shop'}
                            </Badge>
                          )}
                          {o.assistedByName && <p className="text-[11px] text-ink-muted">By {o.assistedByName}</p>}
                        </td>
                        <td className="table-td max-w-[260px]">
                          {o.customerPhone ? (
                            <p className="text-xs font-medium text-ink inline-flex items-center gap-1 tabular-nums">
                              <Phone size={11} className="text-accent shrink-0" /> {o.customerPhone}
                            </p>
                          ) : o.deliveryMethod === 'delivery' ? (
                            <p className="text-xs text-warning">Phone missing</p>
                          ) : null}
                          <p className="text-xs text-ink-secondary flex items-start gap-1 mt-0.5 break-words">
                            <MapPin size={11} className="text-accent shrink-0 mt-0.5" /> <span>{displayAddr}</span>
                          </p>
                          {o.customerReference && <p className="text-[11px] text-ink-muted italic mt-0.5">{o.customerReference}</p>}
                        </td>
                        <td className="table-td font-semibold tabular-nums">{formatETB(total)}</td>
                        <td className="table-td"><OrderBadge status={o.status} /></td>
                        <td className="table-td text-right">
                          <div className="flex flex-wrap gap-1.5 justify-end">
                            <CopyOrderCaptionButton caption={caption} label="Copy" size="sm" />
                            <button
                              type="button"
                              className="btn-primary btn-sm"
                              onClick={() =>
                                setPhotoTarget({
                                  product,
                                  fallbackPhotoUrl: photoUrl,
                                  orderId: o.id,
                                  customerName: o.customerName,
                                  customerPhone: o.customerPhone,
                                  customerAddress: o.customerAddress,
                                  defaultCaption: caption,
                                  title: `Send order photo — ${o.code ?? o.id}`,
                                })
                              }
                            >
                              <Send size={12} /> Photo
                            </button>
                            {role === 'owner' && (
                              <button className="btn-secondary btn-sm" onClick={() => openAttr(o)}>
                                <Pencil size={12} />
                              </button>
                            )}
                            {o.status === 'confirmed' && (
                              <button className="btn-danger btn-sm" onClick={() => setCancelOrder(o)}>
                                <X size={13} />
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </ResponsiveTable>
          </div>
        </div>
      )}

      {/* Order Detail Dialog */}
      <Dialog
        open={!!detailOrder}
        onClose={() => setDetailOrder(null)}
        title={`Order ${detailOrder?.code ?? detailOrder?.id ?? ''}`}
        description={detailOrder ? formatDateTime(detailOrder.createdAt) : ''}
        wide
      >
        {detailOrder && (() => {
          const product = products.find((p) => p.id === detailOrder.productId) ?? null;
          const reseller = detailOrder.resellerId ? resellers.find((r) => r.id === detailOrder.resellerId) : null;
          const items = detailOrder.items ?? [];
          const photoUrl = detailOrder.itemPhotoUrl || items[0]?.productImageUrl || resolveProductPhotoUrl(product);
          const caption = resolveOrderCaption(detailOrder, products, resellers, branches);
          const total = items.length > 0
            ? items.reduce((s, it) => s + it.unitPrice * it.quantity, 0)
            : detailOrder.quantity * detailOrder.unitPrice;
          return (
            <StandardOrderCard
              code={detailOrder.code ?? detailOrder.id}
              photoUrl={photoUrl}
              itemTitle={
                items.length > 1
                  ? `${items[0].productName} (+${items.length - 1} more)`
                  : `${items[0]?.productName ?? product?.name ?? 'Product'} ×${detailOrder.quantity}`
              }
              items={items}
              totalAmount={total}
              customerName={detailOrder.customerName}
              customerPhone={detailOrder.customerPhone}
              customerAddress={detailOrder.customerAddress}
              deliveryMethod={detailOrder.deliveryMethod}
              deliveryZoneName={detailOrder.deliveryZoneName}
              deliveryFee={detailOrder.deliveryFee}
              branchName={detailOrder.branchName}
              resellerLabel={detailOrder.resellerId ? (reseller?.name ?? detailOrder.resellerName ?? 'Reseller') : 'Direct Shop'}
              noteText={detailOrder.customerReference}
              caption={caption}
              statusBadge={<OrderBadge status={detailOrder.status} />}
              channelBadge={<OrderDeliveryChannelBadge salesChannel={detailOrder.salesChannel} assistedByName={detailOrder.assistedByName} />}
              onSendPhoto={() => {
                const o = detailOrder;
                setDetailOrder(null);
                setPhotoTarget({
                  product,
                  fallbackPhotoUrl: photoUrl,
                  orderId: o.id,
                  customerName: o.customerName,
                  customerPhone: o.customerPhone,
                  customerAddress: o.customerAddress,
                  defaultCaption: caption,
                  title: `Send order photo — ${o.code ?? o.id}`,
                });
              }}
            />
          );
        })()}
      </Dialog>

      <SendPhotoDialog
        open={!!photoTarget}
        target={photoTarget}
        onClose={() => setPhotoTarget(null)}
      />

      <ConfirmDeleteDialog
        open={!!cancelOrder}
        onClose={() => setCancelOrder(null)}
        title="Cancel order"
        description={`Cancel order for ${cancelOrder?.customerName ?? 'this customer'} (${cancelOrder ? formatETB(cancelOrder.quantity * cancelOrder.unitPrice) : ''})? Historical records stay preserved and stock is safely restored.`}
        confirmLabel="Cancel order"
        onConfirm={async () => {
          if (cancelOrder) await setOrderStatus(cancelOrder.id, 'cancelled');
        }}
      />

      <Dialog
        open={!!attrOrder}
        onClose={() => !attrSaving && setAttrOrder(null)}
        closeDisabled={attrSaving}
        title="Correct order attribution"
        description={`Audited attribution update for ${attrOrder?.code ?? attrOrder?.id ?? ''}. Updates all linked sales and points cleanly.`}
        footer={
          attrOrder && (
            <FormActions>
              <button type="button" className="btn-secondary" disabled={attrSaving} onClick={() => setAttrOrder(null)}>Cancel</button>
              <button
                type="button"
                className="btn-primary"
                disabled={attrSaving || attrReason.trim().length < 3 || (attrChannel !== 'direct-shop' && !attrResellerId)}
                onClick={async () => {
                  setAttrSaving(true);
                  try {
                    await correctOrderAttribution(attrOrder.id, {
                      salesChannel: attrChannel,
                      resellerId: attrChannel === 'direct-shop' ? null : attrResellerId,
                      reason: attrReason.trim(),
                    });
                    setAttrOrder(null);
                  } finally {
                    setAttrSaving(false);
                  }
                }}
              >
                {attrSaving ? 'Updating...' : 'Save attribution'}
              </button>
            </FormActions>
          )
        }
      >
        <div className="space-y-3">
          <Field label="Sales channel">
            <select className="input" value={attrChannel} onChange={(e) => setAttrChannel(e.target.value as SalesChannel)}>
              <option value="in-shop-assisted">In-Shop Assisted Sale</option>
              <option value="reseller-direct">Reseller Telegram / Online</option>
              <option value="direct-shop">Direct Shop Sale (No Reseller)</option>
            </select>
          </Field>
          {attrChannel !== 'direct-shop' && (
            <Field label="Attributed reseller *">
              <select className="input" value={attrResellerId} onChange={(e) => setAttrResellerId(e.target.value)}>
                <option value="">Select reseller...</option>
                {resellers.filter((r) => r.status === 'active').map((r) => (
                  <option key={r.id} value={r.id}>{r.name}</option>
                ))}
              </select>
            </Field>
          )}
          <Field label="Audit reason *">
            <input className="input" value={attrReason} onChange={(e) => setAttrReason(e.target.value)} placeholder="Why attribution is being corrected..." />
          </Field>
        </div>
      </Dialog>
    </div>
  );
}

function ReservationCard({
  r,
  busy,
  onSet,
  products,
  resellers,
}: {
  r: Reservation;
  busy: boolean;
  onSet: (id: string, status: Reservation['status']) => void;
  products: ReturnType<typeof useStore>['products'];
  resellers: ReturnType<typeof useStore>['resellers'];
}) {
  const product = products.find((p) => p.id === r.productId);
  const reseller = resellers.find((x) => x.id === r.resellerId);
  const thumbUrl = product ? cardThumbUrl(product) : undefined;
  return (
    <div className="card p-4 flex flex-col">
      <div className="flex items-start justify-between gap-2.5">
        <div className="flex gap-3 min-w-0 flex-1">
          {thumbUrl ? (
            <img src={thumbUrl} alt={product?.name ?? ''} className="w-11 h-11 rounded-lg object-cover border border-edge shrink-0" loading="lazy" decoding="async" />
          ) : (
            <div className="w-11 h-11 rounded-lg bg-surface-muted shrink-0" />
          )}
          <div className="min-w-0 flex-1">
            <p className="text-sm font-semibold text-ink truncate">{product?.name ?? 'Unknown product'}</p>
            <p className="text-xs text-ink-muted truncate">{r.quantity} unit{r.quantity > 1 ? 's' : ''} · {reseller?.name}</p>
          </div>
        </div>
        <div className="shrink-0"><ReservationBadge status={r.status} /></div>
      </div>
      <div className="mt-3 text-sm">
        {r.customerPhone && <p className="text-xs font-medium text-ink tabular-nums">{r.customerPhone}</p>}
        {r.note && <p className="text-xs text-ink-muted mt-1 italic break-words">“{r.note}”</p>}
      </div>
      <div className="mt-3 pt-3 border-t border-edge flex flex-wrap items-center justify-between gap-1 type-caption">
        <span>Requested {relativeTime(r.createdAt)}</span>
        <span>Expires {formatDateTime(r.expiresAt)}</span>
      </div>
      {r.status === 'pending' && (
        <div className="mt-3 grid grid-cols-2 gap-2">
          <button className="btn-primary btn-action w-full" disabled={busy} onClick={() => onSet(r.id, 'approved')}>
            <Check size={14} /> Approve
          </button>
          <button className="btn-danger btn-action w-full" disabled={busy} onClick={() => onSet(r.id, 'rejected')}>
            <X size={14} /> Reject
          </button>
        </div>
      )}
    </div>
  );
}

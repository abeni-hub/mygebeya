import React, { useMemo, useState } from 'react';
import { Check, Pencil, ShoppingCart, X } from 'lucide-react';
import { useStore } from '@/lib/store';
import { PageHeader, SearchInput, Select, EmptyState, ResponsiveTable, ResponsiveDataCard } from '@/components/ui';
import { Badge, OrderBadge, ReservationBadge } from '@/components/Badges';
import { ConfirmDeleteDialog, Dialog, Field, FormActions } from '@/components/Dialog';
import { PackagingOptionsList } from '@/components/PackagingOptionsPicker';
import { cardThumbUrl } from '@/lib/product';
import { cn, formatETB, formatDateTime, relativeTime } from '@/lib/format';
import type { Order, Reservation, SalesChannel } from '@/types';

type Tab = 'reservations' | 'orders';
type ResFilter = 'all' | 'pending' | 'approved' | 'rejected' | 'expired';

export default function OrdersPage() {
  const { reservations, orders, products, resellers, role, setReservationStatus, setOrderStatus, correctOrderAttribution } = useStore();
  const [tab, setTab] = useState<Tab>('reservations');
  const [query, setQuery] = useState('');
  const [resFilter, setResFilter] = useState<ResFilter>('all');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [cancelOrder, setCancelOrder] = useState<Order | null>(null);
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
    return orders.filter((o) => {
      if (!query) return true;
      const product = products.find((p) => p.id === o.productId);
      return (
        o.customerName.toLowerCase().includes(query.toLowerCase()) ||
        (product?.name.toLowerCase().includes(query.toLowerCase()) ?? false)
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
        <SearchInput value={query} onChange={setQuery} placeholder="Search by customer or product..." className="w-full sm:flex-1 sm:min-w-[200px]" />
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
        <div className="card overflow-hidden">
          <div className="md:hidden divide-y divide-edge">
            {filteredOrders.map((o) => {
              const product = products.find((p) => p.id === o.productId);
              const reseller = o.resellerId ? resellers.find((r) => r.id === o.resellerId) : null;
              const items = o.items ?? [];
              const summaryName = items.length > 1
                ? `${items[0].productName} + ${items.length - 1} more`
                : (items[0]?.productName ?? product?.name ?? '—');
              return (
                <ResponsiveDataCard key={o.id}>
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="font-semibold text-sm text-ink truncate">{summaryName}</p>
                      <p className="text-xs text-ink-muted truncate">{o.customerName} · {o.customerPhone || 'no phone'}</p>
                    </div>
                    <OrderBadge status={o.status} />
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {o.salesChannel && o.salesChannel !== 'reseller-direct' && (
                      <Badge tone={o.salesChannel === 'in-shop-assisted' ? 'blue' : 'gray'}>
                        {o.salesChannel === 'in-shop-assisted' ? 'In-Shop Assisted' : 'Direct Shop'}
                      </Badge>
                    )}
                    {o.assistedByName && <Badge tone="gray">Assisted: {o.assistedByName}</Badge>}
                  </div>
                  {items.map((it) => (
                    <PackagingOptionsList key={it.id} options={it.selectedOptions} notes={it.packagingNotes} packagingFee={it.packagingFee} />
                  ))}
                  {o.customerReference && <p className="text-xs text-ink-muted italic">{o.customerReference}</p>}
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-ink-secondary">
                    <span>{o.resellerId ? (reseller?.name ?? o.resellerName ?? 'Reseller') : 'Direct Shop'} · {o.quantity} unit(s)</span>
                    <span className="font-bold text-sm text-ink">
                      {formatETB(
                        items.length > 0
                          ? items.reduce((s, it) => s + it.unitPrice * it.quantity + (it.packagingFee ?? 0), 0)
                          : o.quantity * o.unitPrice,
                      )}
                    </span>
                  </div>
                  {(o.status === 'confirmed' || role === 'owner') && (
                    <div className="flex flex-wrap justify-end gap-2 pt-1">
                      {role === 'owner' && (
                        <button className="btn-secondary btn-action" onClick={() => openAttr(o)}>
                          <Pencil size={13} /> Attribution
                        </button>
                      )}
                      {o.status === 'confirmed' && (
                        <button className="btn-danger btn-action" onClick={() => setCancelOrder(o)}>
                          <X size={14} /> Cancel order
                        </button>
                      )}
                    </div>
                  )}
                </ResponsiveDataCard>
              );
            })}
          </div>

          <div className="hidden md:block">
            <ResponsiveTable>
              <table className="w-full min-w-[720px]">
                <thead>
                  <tr>
                    <th className="table-th">Order</th>
                    <th className="table-th">Product</th>
                    <th className="table-th">Reseller</th>
                    <th className="table-th">Customer</th>
                    <th className="table-th">Qty × Price</th>
                    <th className="table-th">Total</th>
                    <th className="table-th">Status</th>
                    <th className="table-th text-right">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredOrders.map((o) => {
                    const product = products.find((p) => p.id === o.productId);
                    const reseller = o.resellerId ? resellers.find((r) => r.id === o.resellerId) : null;
                    const items = o.items ?? [];
                    const summaryName = items.length > 1
                      ? `${items[0].productName} (+${items.length - 1} more)`
                      : (items[0]?.productName ?? product?.name ?? '—');
                    return (
                      <tr key={o.id}>
                        <td className="table-td font-medium">{o.code ?? o.id}</td>
                        <td className="table-td">
                          <p>{summaryName}</p>
                          {items.map((it) => (
                            <PackagingOptionsList key={it.id} options={it.selectedOptions} notes={it.packagingNotes} packagingFee={it.packagingFee} />
                          ))}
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
                        <td className="table-td">
                          <p>{o.customerName}</p>
                          <p className="text-xs text-ink-muted">{o.customerPhone}</p>
                          {o.customerReference && <p className="text-[11px] text-ink-muted italic">{o.customerReference}</p>}
                        </td>
                        <td className="table-td">{o.quantity} × {formatETB(o.unitPrice)}</td>
                        <td className="table-td font-semibold">
                          {formatETB(
                            items.length > 0
                              ? items.reduce((s, it) => s + it.unitPrice * it.quantity + (it.packagingFee ?? 0), 0)
                              : o.quantity * o.unitPrice,
                          )}
                        </td>
                        <td className="table-td"><OrderBadge status={o.status} /></td>
                        <td className="table-td text-right">
                          <div className="flex gap-1 justify-end">
                            {role === 'owner' && (
                              <button className="btn-secondary btn-sm" onClick={() => openAttr(o)}>
                                <Pencil size={12} /> Attribution
                              </button>
                            )}
                            {o.status === 'confirmed' && (
                              <button className="btn-danger btn-sm" onClick={() => setCancelOrder(o)}>
                                <X size={13} /> Cancel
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
        <p className="font-medium text-ink break-words">{r.customerName}</p>
        <p className="text-xs text-ink-muted">{r.customerPhone}</p>
        {r.note && <p className="text-xs text-ink-muted mt-1.5 italic break-words">“{r.note}”</p>}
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

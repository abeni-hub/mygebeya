import React, { useState } from 'react';
import { Package, ShoppingCart } from 'lucide-react';
import { useStore, resellerEarningsOf, saleTotalOf } from '@/lib/store';
import { PageHeader, EmptyState } from '@/components/ui';
import { OrderBadge, ReservationBadge, SaleStatusBadge, DeliveryStatusBadge, Badge } from '@/components/Badges';
import { SendPhotoDialog, type SendPhotoTarget } from '@/components/SendPhotoDialog';
import { OrderDeliveryChannelBadge, StandardOrderCard } from '@/components/StandardOrderCard';
import { resolveOrderCaption, resolveProductPhotoUrl, resolveSaleCaption } from '@/lib/orderCaption';
import { primaryPhotoOf } from '@/lib/product';
import { cn, formatETB, relativeTime } from '@/lib/format';

type Tab = 'reservations' | 'orders' | 'sales';

export default function ActivitiesPage() {
  const { reservations, orders, sales, products, resellers, zones, branches, currentResellerId } = useStore();
  const [tab, setTab] = useState<Tab>('reservations');
  const [photoTarget, setPhotoTarget] = useState<SendPhotoTarget | null>(null);

  const myReservations = reservations.filter((r) => r.resellerId === currentResellerId);
  const myOrders = orders.filter((o) => o.resellerId === currentResellerId);
  const mySales = sales.filter((s) => s.resellerId === currentResellerId);

  return (
    <div>
      <PageHeader title="My Activities" description="Your reservation requests, confirmed orders and recorded sales." />

      <div className="grid grid-cols-3 sm:inline-flex rounded-lg border border-edge bg-surface p-1 w-full sm:w-fit mb-5">
        {([
          ['reservations', `Reservations (${myReservations.length})`],
          ['orders', `Orders (${myOrders.length})`],
          ['sales', `Sales (${mySales.length})`],
        ] as [Tab, string][]).map(([t, label]) => (
          <button
            key={t}
            type="button"
            className={cn(
              'px-2 sm:px-4 h-8 rounded-md text-xs sm:text-sm font-medium transition-colors whitespace-nowrap truncate',
              tab === t ? 'bg-primary text-primary-fg' : 'text-ink-secondary hover:text-ink',
            )}
            onClick={() => setTab(t)}
          >
            {label}
          </button>
        ))}
      </div>

      {tab === 'reservations' && (
        myReservations.length === 0 ? (
          <div className="card"><EmptyState icon={<ShoppingCart size={28} />} title="No reservation requests yet" /></div>
        ) : (
          <div className="space-y-2">
            {myReservations.map((r) => {
              const p = products.find((x) => x.id === r.productId);
              const thumb = p ? primaryPhotoOf(p) : undefined;
              return (
                <div key={r.id} className="card p-4 flex flex-wrap sm:flex-nowrap items-center gap-3">
                  {thumb && <img src={thumb.url} alt="" className="w-12 h-12 rounded-lg object-cover border border-edge shrink-0" />}
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-semibold text-ink truncate">{p?.name ?? r.productId} · {r.quantity} unit{r.quantity > 1 ? 's' : ''}</p>
                    <p className="text-xs text-ink-muted break-words">{r.customerName || 'Customer'} · {r.customerPhone || 'no phone'} · {relativeTime(r.createdAt)}</p>
                  </div>
                  <div className="shrink-0 ml-auto"><ReservationBadge status={r.status} /></div>
                </div>
              );
            })}
          </div>
        )
      )}

      {tab === 'orders' && (
        myOrders.length === 0 ? (
          <div className="card"><EmptyState icon={<Package size={28} />} title="No confirmed orders yet" description="Orders appear here after you record a sale." /></div>
        ) : (
          <div className="space-y-3">
            {myOrders.map((o) => {
              const p = products.find((x) => x.id === o.productId) ?? null;
              const items = o.items ?? [];
              const photoUrl = o.itemPhotoUrl || items[0]?.productImageUrl || resolveProductPhotoUrl(p);
              const caption = resolveOrderCaption(o, products, resellers, branches);
              const total = items.length > 0
                ? items.reduce((s, it) => s + it.unitPrice * it.quantity, 0)
                : o.quantity * o.unitPrice;
              const summaryTitle = items.length > 1
                ? `${items[0].productName} (+${items.length - 1} more)`
                : `${items[0]?.productName ?? p?.name ?? 'Product'} ×${o.quantity}`;

              return (
                <StandardOrderCard
                  key={o.id}
                  code={o.code ?? o.id}
                  photoUrl={photoUrl}
                  itemTitle={summaryTitle}
                  items={items}
                  totalAmount={total}
                  customerName={o.customerName}
                  customerPhone={o.customerPhone}
                  customerAddress={o.customerAddress}
                  deliveryMethod={o.deliveryMethod}
                  deliveryZoneName={o.deliveryZoneName}
                  deliveryFee={o.deliveryFee}
                  branchName={o.branchName}
                  metaText={relativeTime(o.createdAt)}
                  noteText={o.customerReference}
                  caption={caption}
                  statusBadge={<OrderBadge status={o.status} />}
                  channelBadge={<OrderDeliveryChannelBadge salesChannel={o.salesChannel} assistedByName={o.assistedByName} />}
                  onSendPhoto={() =>
                    setPhotoTarget({
                      product: p,
                      fallbackPhotoUrl: photoUrl,
                      orderId: o.id,
                      customerName: o.customerName,
                      customerPhone: o.customerPhone,
                      customerAddress: o.customerAddress,
                      defaultCaption: caption,
                      title: `Send order photo — ${o.code ?? o.id}`,
                    })
                  }
                />
              );
            })}
          </div>
        )
      )}

      {tab === 'sales' && (
        mySales.length === 0 ? (
          <div className="card"><EmptyState icon={<ShoppingCart size={28} />} title="No sales recorded yet" /></div>
        ) : (
          <div className="space-y-3">
            {mySales.map((s) => {
              const p = products.find((x) => x.id === s.productId) ?? null;
              const photoUrl = s.productImageUrl || resolveProductPhotoUrl(p);
              const caption = resolveSaleCaption(s, products, resellers, zones, branches);
              const zone = s.deliveryZoneId ? zones.find((z) => z.id === s.deliveryZoneId) : undefined;
              return (
                <StandardOrderCard
                  key={s.id}
                  code={s.orderCode || s.code}
                  photoUrl={photoUrl}
                  itemTitle={`${p?.name ?? s.productName ?? s.productId} · ${s.quantity} × ${formatETB(s.unitPrice)}`}
                  items={[
                    {
                      productName: p?.name ?? s.productName ?? 'Product',
                      quantity: s.quantity,
                      unitPrice: s.unitPrice,
                      selectedOptions: s.selectedOptions,
                      packagingNotes: s.packagingNotes,
                      packagingFee: s.packagingFee,
                    },
                  ]}
                  totalAmount={saleTotalOf(s)}
                  customerName={s.customerName || 'Walk-in customer'}
                  customerPhone={s.customerPhone}
                  customerAddress={s.customerAddress}
                  deliveryMethod={s.deliveryMethod}
                  deliveryZoneName={s.deliveryZoneName || zone?.name}
                  deliveryFee={s.deliveryFee}
                  branchName={s.branchName}
                  metaText={`${relativeTime(s.createdAt)} · Commission ${formatETB(resellerEarningsOf(s))}${s.assistedByName ? ` · Assisted by ${s.assistedByName}` : ''}`}
                  noteText={s.customerReference}
                  caption={caption}
                  channelBadge={
                    s.salesChannel === 'in-shop-assisted' ? (
                      <Badge tone="blue">In-shop assisted sale</Badge>
                    ) : s.isManual ? (
                      <Badge tone="violet">Manual / Unposted</Badge>
                    ) : undefined
                  }
                  statusBadge={
                    <div className="flex flex-wrap gap-1 justify-end">
                      <SaleStatusBadge status={s.status} />
                      {s.deliveryMethod === 'delivery' && <DeliveryStatusBadge status={s.deliveryStatus} />}
                      <Badge tone="violet">+{s.pointsEarned} pts</Badge>
                    </div>
                  }
                  onSendPhoto={() =>
                    setPhotoTarget({
                      product: p,
                      fallbackPhotoUrl: photoUrl,
                      orderId: s.orderId ?? undefined,
                      saleId: s.id,
                      customerName: s.customerName,
                      customerPhone: s.customerPhone,
                      customerAddress: s.customerAddress,
                      defaultCaption: caption,
                      title: `Send product photo — ${s.orderCode || s.code || s.id}`,
                    })
                  }
                />
              );
            })}
          </div>
        )
      )}

      <SendPhotoDialog
        open={!!photoTarget}
        target={photoTarget}
        onClose={() => setPhotoTarget(null)}
      />
    </div>
  );
}

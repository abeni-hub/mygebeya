import React, { useState } from 'react';
import { Package, ShoppingCart } from 'lucide-react';
import { useStore, resellerEarningsOf, saleTotalOf } from '@/lib/store';
import { PageHeader, EmptyState } from '@/components/ui';
import { OrderBadge, ReservationBadge, SaleStatusBadge, DeliveryStatusBadge, Badge } from '@/components/Badges';
import { PackagingOptionsList } from '@/components/PackagingOptionsPicker';
import { primaryPhotoOf } from '@/lib/product';
import { cn, formatETB, relativeTime } from '@/lib/format';

type Tab = 'reservations' | 'orders' | 'sales';

export default function ActivitiesPage() {
  const { reservations, orders, sales, products, currentResellerId } = useStore();
  const [tab, setTab] = useState<Tab>('reservations');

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
          <div className="space-y-2">
            {myOrders.map((o) => {
              const p = products.find((x) => x.id === o.productId);
              const thumb = p ? primaryPhotoOf(p) : undefined;
              return (
                <div key={o.id} className="card p-4 flex flex-wrap sm:flex-nowrap items-center gap-3">
                  {thumb && <img src={thumb.url} alt="" className="w-12 h-12 rounded-lg object-cover border border-edge shrink-0" />}
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-semibold text-ink truncate">{p?.name ?? o.productId} · {o.quantity} × {formatETB(o.unitPrice)}</p>
                    <p className="text-xs text-ink-muted break-words">{o.customerName} · {o.customerAddress || 'Pickup'} · {relativeTime(o.createdAt)}</p>
                  </div>
                  <div className="text-right shrink-0 ml-auto">
                    <p className="text-sm font-bold text-ink">{formatETB(o.quantity * o.unitPrice)}</p>
                    <OrderBadge status={o.status} />
                  </div>
                </div>
              );
            })}
          </div>
        )
      )}

      {tab === 'sales' && (
        mySales.length === 0 ? (
          <div className="card"><EmptyState icon={<ShoppingCart size={28} />} title="No sales recorded yet" /></div>
        ) : (
          <div className="space-y-2">
            {mySales.map((s) => {
              const p = products.find((x) => x.id === s.productId);
              const thumb = p ? primaryPhotoOf(p) : undefined;
              return (
                <div key={s.id} className="card p-4 flex flex-wrap sm:flex-nowrap items-center gap-3">
                  {thumb && <img src={thumb.url} alt="" className="w-12 h-12 rounded-lg object-cover border border-edge shrink-0" />}
                  <div className="flex-1 min-w-0 space-y-1">
                    <p className="text-sm font-semibold text-ink truncate">{p?.name ?? s.productName ?? s.productId} · {s.quantity} × {formatETB(s.unitPrice)}</p>
                    <p className="text-xs text-ink-muted break-words">
                      {s.customerName || 'Walk-in customer'} · {relativeTime(s.createdAt)} · <span className="uppercase tracking-wide">{s.deliveryMethod}</span>
                      {s.assistedByName ? ` · Assisted by ${s.assistedByName}` : ''}
                    </p>
                    {s.salesChannel === 'in-shop-assisted' && (
                      <Badge tone="blue">In-shop assisted sale</Badge>
                    )}
                    <PackagingOptionsList options={s.selectedOptions} notes={s.packagingNotes} packagingFee={s.packagingFee} />
                  </div>
                  <div className="text-right space-y-1 shrink-0 ml-auto">
                    <p className="text-sm font-bold text-ink">{formatETB(saleTotalOf(s))}</p>
                    <p className="text-xs font-semibold text-accent">Commission: {formatETB(resellerEarningsOf(s))}</p>
                    <div className="flex flex-wrap gap-1 justify-end">
                      <SaleStatusBadge status={s.status} />
                      {s.deliveryMethod === 'delivery' && <DeliveryStatusBadge status={s.deliveryStatus} />}
                    </div>
                    <Badge tone="violet">+{s.pointsEarned} pts</Badge>
                  </div>
                </div>
              );
            })}
          </div>
        )
      )}
    </div>
  );
}

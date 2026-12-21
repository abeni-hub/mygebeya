import React, { useState } from 'react';
import { Package, ShoppingCart } from 'lucide-react';
import { useStore } from '@/lib/store';
import { PageHeader, EmptyState } from '@/components/ui';
import { OrderBadge, ReservationBadge, SaleStatusBadge, DeliveryStatusBadge, Badge } from '@/components/Badges';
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

      <div className="flex rounded-lg border border-neutral-300 bg-white p-1 w-fit mb-5">
        {([
          ['reservations', `Reservations (${myReservations.length})`],
          ['orders', `Orders (${myOrders.length})`],
          ['sales', `Sales (${mySales.length})`],
        ] as [Tab, string][]).map(([t, label]) => (
          <button
            key={t}
            className={cn('px-4 h-8 rounded-md text-sm font-medium transition-colors', tab === t ? 'bg-brand-600 text-white' : 'text-neutral-600 hover:text-neutral-900')}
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
              return (
                <div key={r.id} className="card p-4 flex items-center gap-3">
                  {p?.photos[0] && <img src={p.photos[0].url} alt="" className="w-12 h-12 rounded-lg object-cover border border-neutral-200" />}
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-semibold truncate">{p?.name ?? r.productId} · {r.quantity} unit{r.quantity > 1 ? 's' : ''}</p>
                    <p className="text-xs text-neutral-500">{r.customerName || 'Customer'} · {r.customerPhone || 'no phone'} · {relativeTime(r.createdAt)}</p>
                  </div>
                  <ReservationBadge status={r.status} />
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
              return (
                <div key={o.id} className="card p-4 flex items-center gap-3">
                  {p?.photos[0] && <img src={p.photos[0].url} alt="" className="w-12 h-12 rounded-lg object-cover border border-neutral-200" />}
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-semibold truncate">{p?.name ?? o.productId} · {o.quantity} × {formatETB(o.unitPrice)}</p>
                    <p className="text-xs text-neutral-500">{o.customerName} · {o.customerAddress || 'Pickup'} · {relativeTime(o.createdAt)}</p>
                  </div>
                  <div className="text-right">
                    <p className="text-sm font-bold">{formatETB(o.quantity * o.unitPrice)}</p>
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
              return (
                <div key={s.id} className="card p-4 flex items-center gap-3">
                  {p?.photos[0] && <img src={p.photos[0].url} alt="" className="w-12 h-12 rounded-lg object-cover border border-neutral-200" />}
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-semibold truncate">{p?.name ?? s.productId} · {s.quantity} × {formatETB(s.unitPrice)}</p>
                    <p className="text-xs text-neutral-500">{s.customerName || 'Walk-in customer'} · {relativeTime(s.createdAt)} · <span className="uppercase tracking-wide">{s.deliveryMethod}</span></p>
                  </div>
                  <div className="text-right space-y-1">
                    <p className="text-sm font-bold">{formatETB(s.unitPrice * s.quantity)}</p>
                    <div className="flex gap-1 justify-end">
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

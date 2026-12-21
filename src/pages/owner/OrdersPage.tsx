import React, { useMemo, useState } from 'react';
import { Check, ShoppingCart, X } from 'lucide-react';
import { useStore } from '@/lib/store';
import { PageHeader, SearchInput, Select, EmptyState } from '@/components/ui';
import { OrderBadge, ReservationBadge } from '@/components/Badges';
import { cn, formatETB, formatDateTime, relativeTime } from '@/lib/format';
import type { Reservation } from '@/types';

type Tab = 'reservations' | 'orders';
type ResFilter = 'all' | 'pending' | 'approved' | 'rejected' | 'expired';

export default function OrdersPage() {
  const { reservations, orders, products, resellers, setReservationStatus, setOrderStatus } = useStore();
  const [tab, setTab] = useState<Tab>('reservations');
  const [query, setQuery] = useState('');
  const [resFilter, setResFilter] = useState<ResFilter>('all');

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

  return (
    <div>
      <PageHeader
        title="Orders & Reservations"
        description="Review customer interest, approve reservations and track confirmed orders."
      />

      <div className="flex flex-col sm:flex-row gap-2 mb-5">
        <div className="flex rounded-lg border border-neutral-300 bg-white p-1 w-fit">
          {(['reservations', 'orders'] as Tab[]).map((t) => (
            <button
              key={t}
              className={cn('px-4 h-8 rounded-md text-sm font-medium transition-colors', tab === t ? 'bg-brand-600 text-white' : 'text-neutral-600 hover:text-neutral-900')}
              onClick={() => setTab(t)}
            >
              {t === 'reservations' ? 'Reservations' : 'Confirmed orders'}
            </button>
          ))}
        </div>
        <SearchInput value={query} onChange={setQuery} placeholder="Search by customer or product..." className="flex-1" />
        {tab === 'reservations' && (
          <Select
            value={resFilter}
            onChange={(v) => setResFilter(v as ResFilter)}
            ariaLabel="Filter reservations"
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
              <ReservationCard key={r.id} r={r} onSet={setReservationStatus} products={products} resellers={resellers} />
            ))}
          </div>
        )
      ) : filteredOrders.length === 0 ? (
        <div className="card"><EmptyState icon={<ShoppingCart size={28} />} title="No confirmed orders" description="Orders appear here once a sale is recorded." /></div>
      ) : (
        <div className="card overflow-x-auto">
          <table className="w-full min-w-[720px]">
            <thead className="bg-neutral-50">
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
                const reseller = resellers.find((r) => r.id === o.resellerId);
                return (
                  <tr key={o.id}>
                    <td className="table-td font-medium">{o.id}</td>
                    <td className="table-td">{product?.name ?? '—'}</td>
                    <td className="table-td">{reseller?.name ?? '—'}</td>
                    <td className="table-td">
                      <p>{o.customerName}</p>
                      <p className="text-xs text-neutral-400">{o.customerPhone}</p>
                    </td>
                    <td className="table-td">{o.quantity} × {formatETB(o.unitPrice)}</td>
                    <td className="table-td font-semibold">{formatETB(o.quantity * o.unitPrice)}</td>
                    <td className="table-td"><OrderBadge status={o.status} /></td>
                    <td className="table-td text-right">
                      {o.status === 'confirmed' ? (
                        <button
                          className="btn-danger btn-sm"
                          onClick={() => setOrderStatus(o.id, 'cancelled')}
                        >
                          <X size={13} /> Cancel
                        </button>
                      ) : (
                        <span className="text-xs text-neutral-400">—</span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

function ReservationCard({
  r,
  onSet,
  products,
  resellers,
}: {
  r: Reservation;
  onSet: (id: string, status: Reservation['status']) => void;
  products: ReturnType<typeof useStore>['products'];
  resellers: ReturnType<typeof useStore>['resellers'];
}) {
  const product = products.find((p) => p.id === r.productId);
  const reseller = resellers.find((x) => x.id === r.resellerId);
  return (
    <div className="card p-4 flex flex-col">
      <div className="flex items-start justify-between gap-3">
        <div className="flex gap-3 min-w-0">
          {product?.photos[0] ? (
            <img src={product.photos[0].url} alt="" className="w-11 h-11 rounded-lg object-cover border border-neutral-200 shrink-0" />
          ) : (
            <div className="w-11 h-11 rounded-lg bg-neutral-100 shrink-0" />
          )}
          <div className="min-w-0">
            <p className="text-sm font-semibold truncate">{product?.name ?? 'Unknown product'}</p>
            <p className="text-xs text-neutral-500">{r.quantity} unit{r.quantity > 1 ? 's' : ''} · {reseller?.name}</p>
          </div>
        </div>
        <ReservationBadge status={r.status} />
      </div>
      <div className="mt-3 text-sm">
        <p className="font-medium">{r.customerName}</p>
        <p className="text-xs text-neutral-500">{r.customerPhone}</p>
        {r.note && <p className="text-xs text-neutral-500 mt-1.5 italic">“{r.note}”</p>}
      </div>
      <div className="mt-3 pt-3 border-t border-neutral-100 flex items-center justify-between text-xs text-neutral-400">
        <span>Requested {relativeTime(r.createdAt)}</span>
        <span>Expires {formatDateTime(r.expiresAt)}</span>
      </div>
      {r.status === 'pending' && (
        <div className="mt-3 flex gap-2">
          <button className="btn-primary btn-sm flex-1" onClick={() => onSet(r.id, 'approved')}>
            <Check size={14} /> Approve
          </button>
          <button className="btn-danger btn-sm flex-1" onClick={() => onSet(r.id, 'rejected')}>
            <X size={14} /> Reject
          </button>
        </div>
      )}
    </div>
  );
}

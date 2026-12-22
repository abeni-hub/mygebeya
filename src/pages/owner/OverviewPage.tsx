import React, { useState } from 'react';
import {
  AlertTriangle,
  CalendarCheck,
  Clock,
  Gift,
  MapPin,
  Megaphone,
  Package,
  PackageCheck,
  PackageX,
  Plus,
  Receipt,
  ShoppingCart,
  Truck,
  UserPlus,
  Users,
} from 'lucide-react';
import { useStore, resellerEarningsOf } from '@/lib/store';
import { PageHeader, StatCard, StatGrid, SectionCard, LoadingCards } from '@/components/ui';
import { Badge, ReservationBadge, DeliveryStatusBadge } from '@/components/Badges';
import { cardThumbUrl } from '@/lib/product';
import { cn, formatETB, formatNumber, relativeTime } from '@/lib/format';
import { ProductFormDialog } from './ProductForm';

export default function OverviewPage({ setPage }: { setPage: (p: string) => void }) {
  const store = useStore();
  const { products, sales, reservations, resellers, settings, initialLoading, saveProduct, setResellerStatus, branches, movements, transfers } = store;
  const [productFormOpen, setProductFormOpen] = useState(false);
  const [approvingResellerId, setApprovingResellerId] = useState<string | null>(null);

  if (initialLoading) {
    return (
      <div>
        <PageHeader title="Overview" description="Today's pulse of your shop." />
        <LoadingCards count={8} />
      </div>
    );
  }

  const todayIso = new Date().toISOString().slice(0, 10);
  const today = sales.filter((s) => s.createdAt.slice(0, 10) === todayIso);
  const available = products.filter((p) => p.status === 'available');
  const soldOut = products.filter((p) => p.status === 'sold-out');
  const pendingReservations = reservations.filter((r) => r.status === 'pending');
  const activeResellers = resellers.filter((r) => r.status === 'active');
  const pendingResellers = resellers.filter((r) => r.status === 'inactive');
  const outstanding = store.settlements
    .filter((s) => s.status !== 'paid')
    .flatMap((s) =>
      s.lines.map((l) => {
        const paid = s.payments.filter((p) => p.resellerId === l.resellerId).reduce((sum, p) => sum + p.amount, 0);
        return Math.max(0, l.resellerEarnings + l.adjustmentsTotal - paid);
      }),
    )
    .reduce((a, b) => a + b, 0);
  const totalPoints = store.pointsLedger.reduce((s, p) => s + Math.max(0, p.points), 0);

  const quickActions = [
    { label: 'Add product', icon: <Plus size={16} />, onClick: () => setProductFormOpen(true) },
    { label: 'Update stock', icon: <PackageCheck size={16} />, onClick: () => setPage('inventory') },
    { label: 'Branches & stock', icon: <MapPin size={16} />, onClick: () => setPage('branches') },
    { label: 'Create promotion', icon: <Megaphone size={16} />, onClick: () => setPage('promotions') },
    { label: 'Add reseller', icon: <UserPlus size={16} />, onClick: () => setPage('resellers') },
    { label: 'Weekly settlement', icon: <CalendarCheck size={16} />, onClick: () => setPage('settlements') },
  ];

  const lowStock = products.filter((p) => p.stockMode === 'exact' && p.quantity !== null && p.quantity > 0 && p.quantity <= settings.lowStockThreshold);
  const recentSales = sales.slice(0, 5);
  const recentReservations = reservations.slice(0, 5);
  const pendingDeliveries = store.deliveryRecords.filter((d) => d.status === 'pending' || d.status === 'in-transit' || d.status === 'failed');
  const pendingTransfers = transfers.filter((t) => t.status === 'pending');
  const arrivalsToday = movements.filter((m) => m.kind === 'arrival' && m.createdAt.slice(0, 10) === todayIso);
  const recentMovements = movements.slice(0, 6);
  const greetingName = (settings.ownerName || store.currentUser?.full_name || 'Owner').split(' ')[0];
  const todayLabel = new Date().toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' });

  return (
    <div>
      <PageHeader
        title={`Good morning, ${greetingName}`}
        description={`Here is what is happening at ${settings.shopName} today, ${todayLabel}.`}
        actions={
          <button className="btn-primary" onClick={() => setProductFormOpen(true)}>
            <Plus size={16} /> Add product
          </button>
        }
      />

      <StatGrid>
        <StatCard label="Total products" value={products.length} sub={`${available.length} available`} icon={<Package size={16} />} />
        <StatCard label="Available products" value={available.length} sub="Ready to sell" icon={<PackageCheck size={16} />} tone="good" />
        <StatCard label="Sold-out products" value={soldOut.length} sub="Need restocking" icon={<PackageX size={16} />} tone="bad" />
        <StatCard label="Pending reservations" value={pendingReservations.length} sub="Awaiting approval" icon={<Clock size={16} />} tone="warn" />
        <StatCard label="Today's sales" value={today.length} sub={formatETB(today.reduce((s, x) => s + x.unitPrice * x.quantity, 0))} icon={<Receipt size={16} />} />
        <StatCard label="Branches" value={branches.filter((b) => b.active).length} sub={`${arrivalsToday.length} arrivals today`} icon={<MapPin size={16} />} />
        <StatCard label="Pending transfers" value={pendingTransfers.length} sub="Between branches" icon={<Truck size={16} />} tone={pendingTransfers.length ? 'warn' : 'good'} />
        <StatCard label="Active resellers" value={activeResellers.length} sub={`of ${resellers.length} total`} icon={<Users size={16} />} />
        <StatCard label="Payouts due" value={formatETB(outstanding)} sub="Owed to resellers" icon={<ShoppingCart size={16} />} tone={outstanding > 0 ? 'warn' : 'good'} />
        <StatCard label="Points awarded" value={formatNumber(totalPoints)} sub="All resellers" icon={<Gift size={16} />} />
      </StatGrid>

      {pendingResellers.length > 0 && (
        <SectionCard
          title={`Pending reseller approvals (${pendingResellers.length})`}
          description="Self-registered or deactivated resellers waiting for owner approval before they can sign in."
          className="mb-6 border-amber-200 bg-amber-50/40"
          actions={
            <button type="button" className="btn-secondary btn-sm" onClick={() => setPage('resellers')}>
              View all resellers
            </button>
          }
          bodyClassName="p-0"
        >
          <ul className="divide-y divide-amber-100">
            {pendingResellers.map((r) => (
              <li key={r.id} className="px-4 sm:px-5 py-3 flex flex-wrap items-center justify-between gap-3">
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-semibold text-neutral-900 truncate">{r.name}</p>
                  <p className="text-xs text-neutral-600 truncate">
                    {r.phone}
                    {r.telegramUsername ? ` · @${r.telegramUsername.replace(/^@+/, '')}` : ''}
                    {r.town ? ` · ${r.town}` : ''}
                  </p>
                </div>
                <button
                  type="button"
                  className="btn-primary btn-sm shrink-0"
                  disabled={approvingResellerId === r.id}
                  onClick={async () => {
                    setApprovingResellerId(r.id);
                    try {
                      await setResellerStatus(r.id, 'active');
                    } catch {
                      /* toast handled by store */
                    } finally {
                      setApprovingResellerId(null);
                    }
                  }}
                >
                  {approvingResellerId === r.id ? 'Approving...' : 'Approve'}
                </button>
              </li>
            ))}
          </ul>
        </SectionCard>
      )}

      <div className="grid lg:grid-cols-2 gap-5 mb-6">
        <SectionCard title="Branch stock overview" description="Units currently held at each branch." bodyClassName="p-0">
          <ul className="divide-y divide-neutral-100">
            {branches.map((b) => {
              const units = products.reduce(
                (sum, p) => sum + (p.branchStock.find((x) => x.branchId === b.id)?.quantity ?? 0),
                0,
              );
              return (
                <li key={b.id} className="px-5 py-3 flex items-center gap-3">
                  <span className="w-9 h-9 rounded-lg bg-brand-50 text-brand-700 grid place-items-center shrink-0"><MapPin size={16} /></span>
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-medium truncate">{b.name}</p>
                    <p className="text-xs text-neutral-500">{b.area}</p>
                  </div>
                  <div className="text-right">
                    <p className="text-sm font-semibold">{units}</p>
                    <p className="text-[11px] text-neutral-400">units</p>
                  </div>
                  {!b.active && <Badge tone="gray">Inactive</Badge>}
                </li>
              );
            })}
          </ul>
        </SectionCard>

        <SectionCard title="Recent stock movements" description="Arrivals, transfers and adjustments across branches." bodyClassName="p-0">
          <ul className="divide-y divide-neutral-100">
            {recentMovements.map((m) => {
              const product = products.find((p) => p.id === m.productId);
              const branch = branches.find((b) => b.id === m.branchId);
              return (
                <li key={m.id} className="px-5 py-3 flex items-center gap-3">
                  <span
                    className={cn(
                      'w-8 h-8 rounded-lg grid place-items-center shrink-0 text-xs font-semibold',
                      m.quantity >= 0 ? 'bg-brand-50 text-brand-700' : 'bg-red-50 text-red-600',
                    )}
                  >
                    {m.quantity >= 0 ? `+${m.quantity}` : m.quantity}
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-medium truncate">{product?.name ?? 'Unknown product'}</p>
                    <p className="text-xs text-neutral-500">
                      {m.kind.replace('-', ' ')}{branch ? ` · ${branch.name}` : ''} · {relativeTime(m.createdAt)}
                    </p>
                  </div>
                </li>
              );
            })}
          </ul>
        </SectionCard>
      </div>

      <div className="grid lg:grid-cols-3 gap-5 mb-6">
        <SectionCard title="Quick actions" description="Common tasks, one tap away." className="lg:col-span-1">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            {quickActions.map((a) => (
              <button key={a.label} onClick={a.onClick} className="flex items-center gap-2.5 rounded-lg border border-neutral-200 px-3 py-3 text-sm font-medium text-neutral-700 hover:bg-neutral-50 hover:border-brand-300 hover:text-brand-800 transition-colors text-left min-w-0">
                <span className="text-brand-600 shrink-0">{a.icon}</span>
                <span className="truncate">{a.label}</span>
              </button>
            ))}
          </div>
        </SectionCard>

        <SectionCard title="Recent sales" description="Latest completed and in-progress sales." className="lg:col-span-2" bodyClassName="p-0">
          <ul className="divide-y divide-neutral-100">
            {recentSales.map((s) => {
              const product = products.find((p) => p.id === s.productId);
              const reseller = resellers.find((r) => r.id === s.resellerId);
              return (
                <li key={s.id} className="flex items-center gap-3 px-5 py-3">
                  {product && cardThumbUrl(product) ? (
                    <img src={cardThumbUrl(product)!} alt={product.name} className="w-10 h-10 rounded-lg object-cover border border-neutral-200 shrink-0" loading="lazy" decoding="async" />
                  ) : (
                    <div className="w-10 h-10 rounded-lg bg-neutral-100 shrink-0" />
                  )}
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-medium truncate">{product?.name ?? 'Unknown product'}</p>
                    <p className="text-xs text-neutral-500">{reseller?.name} · {s.quantity} × {formatETB(s.unitPrice)} · {relativeTime(s.createdAt)}</p>
                  </div>
                  <div className="text-right">
                    <p className="text-sm font-semibold">{formatETB(s.unitPrice * s.quantity)}</p>
                    <p className="text-xs text-neutral-400">earn {formatETB(resellerEarningsOf(s))}</p>
                  </div>
                </li>
              );
            })}
          </ul>
        </SectionCard>
      </div>

      <div className="grid lg:grid-cols-3 gap-5">
        <SectionCard title="Recent reservations" description="Customer interest from your resellers." bodyClassName="p-0">
          <ul className="divide-y divide-neutral-100">
            {recentReservations.map((r) => (
              <li key={r.id} className="px-5 py-3 flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-sm font-medium truncate">{products.find((p) => p.id === r.productId)?.name ?? 'Unknown'}</p>
                  <p className="text-xs text-neutral-500">{r.customerName} · {r.quantity} unit{r.quantity > 1 ? 's' : ''}</p>
                </div>
                <ReservationBadge status={r.status} />
              </li>
            ))}
          </ul>
        </SectionCard>

        <SectionCard title="Low-stock alerts" description={`Products at or below ${settings.lowStockThreshold} units.`} bodyClassName="p-0">
          {lowStock.length === 0 ? (
            <p className="px-5 py-8 text-sm text-neutral-400 text-center">All good — nothing running low.</p>
          ) : (
            <ul className="divide-y divide-neutral-100">
              {lowStock.map((p) => (
                <li key={p.id} className="px-5 py-3 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-sm font-medium truncate">{p.name}</p>
                    <p className="type-caption font-mono">{p.code}</p>
                  </div>
                  <Badge tone="amber"><AlertTriangle size={12} /> {p.quantity} left</Badge>
                </li>
              ))}
            </ul>
          )}
        </SectionCard>

        <SectionCard title="Pending delivery updates" description="Deliveries that need attention." bodyClassName="p-0">
          <ul className="divide-y divide-neutral-100">
            {pendingDeliveries.map((d) => (
              <li key={d.id} className="px-5 py-3 flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-sm font-medium truncate">{d.customerAddress.split(',')[0]}</p>
                  <p className="text-xs text-neutral-500">{d.customerPhone}</p>
                </div>
                <DeliveryStatusBadge status={d.status} />
              </li>
            ))}
            {pendingDeliveries.length === 0 && <li className="px-5 py-8 text-sm text-neutral-400 text-center">No active deliveries.</li>}
          </ul>
        </SectionCard>
      </div>

      <ProductFormDialog open={productFormOpen} onClose={() => setProductFormOpen(false)} initial={null} onSave={saveProduct} />
    </div>
  );
}

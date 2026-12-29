import React, { useState } from 'react';
import { CalendarCheck, CheckCircle2, Clock, Gift, Home as HomeIcon, PackageCheck, Receipt, Wallet } from 'lucide-react';
import { useStore, resellerEarningsOf } from '@/lib/store';
import { PageHeader, StatCard, StatGrid, SectionCard, EmptyState } from '@/components/ui';
import { ReservationBadge, DeliveryStatusBadge } from '@/components/Badges';
import { ChallengeProgressCard } from '@/components/ChallengeProgressCard';
import { PromoBadge } from '@/components/PromoPriceTag';
import { formatETB, formatNumber, relativeTime, weekKeyOf, weekRange, formatDate } from '@/lib/format';
import { cardThumbUrl } from '@/lib/product';
import { ProductSaleDialog } from './RecordSale';
import type { Product } from '@/types';

export default function ResellerHomePage({ setPage }: { setPage: (p: string) => void }) {
  const store = useStore();
  const { products, sales, reservations, pointsLedger, settlements, challenges, currentResellerId, initialLoading } = store;
  const me = store.resellers.find((r) => r.id === currentResellerId);
  const [saleProduct, setSaleProduct] = useState<Product | null>(null);

  if (initialLoading) {
    return <div><PageHeader title="Home" /><div className="grid grid-cols-2 xl:grid-cols-4 gap-4">{Array.from({ length: 8 }).map((_, i) => <div key={i} className="skeleton h-24 rounded-xl" />)}</div></div>;
  }

  const mySales = sales.filter((s) => s.resellerId === currentResellerId && s.status === 'completed');
  const myReservations = reservations.filter((r) => r.resellerId === currentResellerId);
  const pending = myReservations.filter((r) => r.status === 'pending');
  const available = products.filter((p) => p.status === 'available');
  const activePromoProducts = available.filter((p) => Boolean(p.activePromotion));
  const activeChallenges = challenges.filter((c) => c.active);
  const myPoints = pointsLedger.filter((p) => p.resellerId === currentResellerId).reduce((s, p) => s + p.points, 0);
  const thisWeek = weekKeyOf(new Date());
  const myWeekSales = mySales.filter((s) => s.weekKey === thisWeek);
  const weekEarnings = myWeekSales.reduce((s, x) => s + resellerEarningsOf(x), 0);
  const mySettlements = settlements.filter((s) => s.lines.some((l) => l.resellerId === currentResellerId));
  const lastSettlement = mySettlements[0];
  const lastPaid = lastSettlement?.payments.filter((p) => p.resellerId === currentResellerId).reduce((s, p) => s + p.amount, 0) ?? 0;
  const totalEarnings = mySales.reduce((s, x) => s + resellerEarningsOf(x), 0);
  const range = weekRange(thisWeek);

  return (
    <div>
      <PageHeader
        title={`Hello, ${me?.name.split(' ')[0]}`}
        description={`Your week ${formatDate(range.start)} – ${formatDate(range.end)}. Settlements are paid every ${store.settings.weeklySettlementDay}.`}
        actions={
          <button className="btn-primary" onClick={() => setPage('find-products')}>
            <PackageCheck size={16} /> Browse products
          </button>
        }
      />

      <StatGrid>
        <StatCard label="Products available" value={available.length} sub="Ready to sell" icon={<PackageCheck size={16} />} />
        <StatCard label="My sales" value={mySales.length} sub={`${mySales.reduce((s, x) => s + x.quantity, 0)} units total`} icon={<Receipt size={16} />} />
        <StatCard label="Pending orders" value={pending.length} sub="Awaiting approval" icon={<Clock size={16} />} tone={pending.length ? 'warn' : 'default'} />
        <StatCard label="Completed sales" value={mySales.filter((s) => s.deliveryStatus === 'delivered').length} icon={<CheckCircle2 size={16} />} tone="good" />
        <StatCard label="Total earnings" value={formatETB(totalEarnings)} sub="Margin after cost" icon={<Wallet size={16} />} tone="good" />
        <StatCard label="Current points" value={formatNumber(myPoints)} sub="Redeemable rewards" icon={<Gift size={16} />} />
        <StatCard label="Week earnings" value={formatETB(weekEarnings)} sub={`${myWeekSales.length} sales`} icon={<Wallet size={16} />} />
        <StatCard label="Last settlement" value={lastSettlement ? formatETB(lastPaid) : '—'} sub={lastSettlement ? `${lastSettlement.weekKey}` : 'No settlement yet'} icon={<CalendarCheck size={16} />} />
      </StatGrid>

      <div className="grid lg:grid-cols-3 gap-5">
        <SectionCard title="Next settlement" description="What to expect on the next payout day." className="lg:col-span-1">
          <div className="rounded-xl bg-primary text-primary-fg p-4">
            <p className="text-xs text-primary-fg">Estimated for week {thisWeek}</p>
            <p className="text-3xl font-bold mt-1">{formatETB(weekEarnings)}</p>
            <p className="text-xs text-primary-fg mt-2">
              Paid every {store.settings.weeklySettlementDay}. Last payout: {lastSettlement ? `${formatETB(lastPaid)} for ${lastSettlement.weekKey}` : 'none yet'}.
            </p>
          </div>
          <button className="btn-secondary w-full mt-3" onClick={() => setPage('weekly-reports')}>
            <CalendarCheck size={16} /> View weekly reports
          </button>
        </SectionCard>

        <SectionCard title="My recent sales" description="Your latest recorded sales." className="lg:col-span-2" bodyClassName="p-0">
          {mySales.length === 0 ? (
            <EmptyState icon={<Receipt size={28} />} title="No sales yet" description="Record your first sale from a product card." action={<button className="btn-primary" onClick={() => setPage('find-products')}>Find products</button>} />
          ) : (
            <ul className="divide-y divide-edge max-h-[320px] overflow-y-auto">
              {mySales.slice(0, 6).map((s) => {
                const product = products.find((p) => p.id === s.productId);
                const thumbUrl = product ? cardThumbUrl(product) : undefined;
                return (
                  <li key={s.id} className="flex flex-wrap sm:flex-nowrap items-center gap-3 px-4 sm:px-5 py-3">
                    {thumbUrl && <img src={thumbUrl} alt={product?.name ?? ''} className="w-10 h-10 rounded-lg object-cover border border-edge shrink-0" loading="lazy" decoding="async" />}
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-medium text-ink truncate">{product?.name ?? s.productName ?? 'Manual sale'} ×{s.quantity}</p>
                      <p className="text-xs text-ink-muted">
                        {s.customerPhone ? `${s.customerPhone} · ` : ''}{relativeTime(s.createdAt)}
                      </p>
                    </div>
                    <div className="text-right shrink-0 ml-auto">
                      <p className="text-sm font-semibold text-ink">{formatETB(resellerEarningsOf(s))}</p>
                      <DeliveryStatusBadge status={s.deliveryStatus} />
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </SectionCard>
      </div>

      <SectionCard title="My reservations" description="Customer interest you have requested." className="mt-5" bodyClassName="p-0">
        {myReservations.length === 0 ? (
          <EmptyState icon={<HomeIcon size={28} />} title="No reservations yet" description="Request a hold for a customer from any product card." />
        ) : (
          <ul className="divide-y divide-edge">
            {myReservations.slice(0, 5).map((r) => (
              <li key={r.id} className="px-4 sm:px-5 py-3 flex flex-wrap sm:flex-nowrap items-center justify-between gap-2.5">
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-medium text-ink truncate">{products.find((p) => p.id === r.productId)?.name ?? r.productId} · {r.quantity} unit{r.quantity > 1 ? 's' : ''}</p>
                  <p className="text-xs text-ink-muted">{r.customerPhone ? `${r.customerPhone} · ` : ''}{relativeTime(r.createdAt)}</p>
                </div>
                <ReservationBadge status={r.status} />
              </li>
            ))}
          </ul>
        )}
      </SectionCard>

      {activePromoProducts.length > 0 && (
        <SectionCard
          title="Live promotions & Happy Hour"
          description={`${activePromoProducts.length} product${activePromoProducts.length === 1 ? '' : 's'} currently discounted for customers.`}
          className="mt-5"
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap gap-2">
              {activePromoProducts.slice(0, 3).map((p) => (
                <PromoBadge key={p.id} promo={p.activePromotion!} />
              ))}
            </div>
            <button type="button" className="btn-secondary btn-sm" onClick={() => setPage('find-products')}>
              View deals
            </button>
          </div>
        </SectionCard>
      )}

      {activeChallenges.length > 0 && (
        <SectionCard
          title="Sales Challenges"
          description="Track your weekly, daily, and single-order incentive targets."
          className="mt-5"
        >
          <div className="grid md:grid-cols-2 gap-3">
            {activeChallenges.slice(0, 4).map((ch) => (
              <ChallengeProgressCard key={ch.id} challenge={ch} />
            ))}
          </div>
          {activeChallenges.length > 4 && (
            <button type="button" className="btn-secondary btn-sm mt-3" onClick={() => setPage('points')}>
              View all challenges ({activeChallenges.length})
            </button>
          )}
        </SectionCard>
      )}

      {saleProduct && <ProductSaleDialog product={saleProduct} open={!!saleProduct} onClose={() => setSaleProduct(null)} />}
    </div>
  );
}

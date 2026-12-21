import React from 'react';
import { Download, Wallet } from 'lucide-react';
import { useStore, resellerEarningsOf } from '@/lib/store';
import { PageHeader, StatCard, SectionCard, EmptyState } from '@/components/ui';
import { Badge } from '@/components/Badges';
import { formatETB, formatDate } from '@/lib/format';

export default function EarningsPage() {
  const { sales, adjustments, settlements, currentResellerId, pushToast } = useStore();
  const mySales = sales.filter((s) => s.resellerId === currentResellerId && s.status === 'completed');
  const myAdjustments = adjustments.filter((a) => a.resellerId === currentResellerId);
  const mySettlements = settlements.filter((s) => s.lines.some((l) => l.resellerId === currentResellerId));

  const grossMargin = mySales.reduce((s, x) => s + resellerEarningsOf(x), 0);
  const paidTotal = mySettlements.flatMap((s) => s.payments.filter((p) => p.resellerId === currentResellerId)).reduce((s, p) => s + p.amount, 0);
  const pendingAdj = myAdjustments.filter((a) => a.status === 'pending').reduce((s, a) => s + (a.type === 'bonus' ? a.amount : -a.amount), 0);

  const byWeek = new Map<string, { earnings: number; count: number }>();
  mySales.forEach((s) => {
    const cur = byWeek.get(s.weekKey) ?? { earnings: 0, count: 0 };
    cur.earnings += resellerEarningsOf(s);
    cur.count += 1;
    byWeek.set(s.weekKey, cur);
  });
  const weeks = Array.from(byWeek.entries()).sort((a, b) => b[0].localeCompare(a[0]));

  return (
    <div>
      <PageHeader
        title="My Earnings"
        description="Your margin on every sale, approved adjustments and what has been paid out."
        actions={
          <button
            className="btn-secondary"
            onClick={() => {
              const rows = mySales.map((s) => `${s.id},${s.weekKey},${s.quantity},${s.unitPrice},${resellerEarningsOf(s)}`).join('\n');
              const blob = new Blob([`Sale,Week,Qty,Unit price,Earnings\n${rows}`], { type: 'text/csv' });
              const url = URL.createObjectURL(blob);
              const a = document.createElement('a');
              a.href = url;
              a.download = 'my-earnings.csv';
              a.click();
              URL.revokeObjectURL(url);
              pushToast('success', 'Earnings exported.');
            }}
          >
            <Download size={16} /> Export
          </button>
        }
      />

      <div className="grid grid-cols-2 xl:grid-cols-4 gap-3 sm:gap-4 mb-6">
        <StatCard label="Gross earnings" value={formatETB(grossMargin)} sub="All completed sales" icon={<Wallet size={18} />} tone="good" />
        <StatCard label="Paid out" value={formatETB(paidTotal)} sub="From settlements" icon={<Wallet size={18} />} />
        <StatCard label="Pending adjustments" value={formatETB(pendingAdj)} sub="Awaiting approval" icon={<Wallet size={18} />} tone={pendingAdj >= 0 ? 'good' : 'warn'} />
        <StatCard label="Completed sales" value={mySales.length} sub="Lifetime" icon={<Wallet size={18} />} />
      </div>

      <div className="grid lg:grid-cols-2 gap-5">
        <SectionCard title="Earnings by week" description="Your margin per settlement week." bodyClassName="p-0">
          {weeks.length === 0 ? (
            <EmptyState icon={<Wallet size={28} />} title="No earnings yet" />
          ) : (
            <ul className="divide-y divide-neutral-100">
              {weeks.map(([wk, v]) => (
                <li key={wk} className="px-4 sm:px-5 py-3 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-sm font-medium">{wk}</p>
                    <p className="text-xs text-neutral-400">{v.count} sale{v.count > 1 ? 's' : ''}</p>
                  </div>
                  <span className="font-bold text-emerald-700 shrink-0">{formatETB(v.earnings)}</span>
                </li>
              ))}
            </ul>
          )}
        </SectionCard>

        <SectionCard title="Adjustments" description="Bonuses and deductions applied by the owner." bodyClassName="p-0">
          {myAdjustments.length === 0 ? (
            <EmptyState icon={<Wallet size={28} />} title="No adjustments" />
          ) : (
            <ul className="divide-y divide-neutral-100">
              {myAdjustments.map((a) => (
                <li key={a.id} className="px-4 sm:px-5 py-3 flex flex-wrap sm:flex-nowrap items-center justify-between gap-3">
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-medium break-words">{a.label}</p>
                    <p className="text-xs text-neutral-400">{a.weekKey} · {a.type}</p>
                  </div>
                  <div className="text-right shrink-0 ml-auto">
                    <p className={`text-sm font-bold ${a.type === 'bonus' ? 'text-emerald-700' : 'text-red-600'}`}>
                      {a.type === 'bonus' ? '+' : '-'}{formatETB(a.amount)}
                    </p>
                    <Badge tone={a.status === 'approved' ? 'green' : a.status === 'pending' ? 'amber' : 'red'}>{a.status}</Badge>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </SectionCard>
      </div>

      <SectionCard title="Payment history" description="Payments received from the shop." bodyClassName="p-0" className="mt-5">
        {(() => {
          const payments = mySettlements.flatMap((s) => s.payments.filter((p) => p.resellerId === currentResellerId).map((p) => ({ ...p, week: s.weekKey })));
          if (payments.length === 0) return <EmptyState icon={<Wallet size={28} />} title="No payments yet" description="Payments appear after the owner settles your week." />;
          return (
            <ul className="divide-y divide-neutral-100">
              {payments.map((p) => (
                <li key={p.id} className="px-4 sm:px-5 py-3 flex flex-wrap sm:flex-nowrap items-center justify-between gap-3">
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-medium">{p.week} · {p.kind} payment</p>
                    <p className="text-xs text-neutral-400 break-words">{formatDate(p.paidAt)}{p.note ? ` · ${p.note}` : ''}</p>
                  </div>
                  <span className="font-bold text-emerald-700 shrink-0 ml-auto">{formatETB(p.amount)}</span>
                </li>
              ))}
            </ul>
          );
        })()}
      </SectionCard>
    </div>
  );
}

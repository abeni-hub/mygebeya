import React from 'react';
import { Gift, Trophy } from 'lucide-react';
import { useStore } from '@/lib/store';
import { PageHeader, SectionCard, StatCard, EmptyState } from '@/components/ui';
import { Badge } from '@/components/Badges';
import { initials, relativeTime } from '@/lib/format';

export default function PointsPage() {
  const { pointsLedger, resellers, settings } = useStore();

  const perReseller = resellers
    .map((r) => {
      const entries = pointsLedger.filter((p) => p.resellerId === r.id);
      const balance = entries.reduce((s, p) => s + p.points, 0);
      return { ...r, balance, entryCount: entries.length };
    })
    .sort((a, b) => b.balance - a.balance);

  const totalPositive = pointsLedger.filter((p) => p.points > 0).reduce((s, p) => s + p.points, 0);
  const redeemed = pointsLedger.filter((p) => p.points < 0).reduce((s, p) => s + Math.abs(p.points), 0);

  return (
    <div>
      <PageHeader
        title="Points & Rewards"
        description={`Resellers earn points on every sale. 1 point per ${settings.pointsPerBirr} ETB of product value (sample rule).`}
      />

      <div className="grid grid-cols-2 xl:grid-cols-4 gap-4 mb-6">
        <StatCard label="Points awarded" value={totalPositive} icon={<Gift size={18} />} />
        <StatCard label="Points redeemed" value={redeemed} icon={<Gift size={18} />} />
        <StatCard label="Active balance" value={totalPositive - redeemed} tone="good" icon={<Gift size={18} />} />
        <StatCard label="Top earner" value={perReseller[0]?.name.split(' ')[0] ?? '—'} sub={`${perReseller[0]?.balance ?? 0} points`} tone="good" icon={<Trophy size={18} />} />
      </div>

      <div className="grid lg:grid-cols-2 gap-5">
        <SectionCard title="Leaderboard" description="Balances across all resellers." bodyClassName="p-0">
          <ul className="divide-y divide-neutral-100">
            {perReseller.map((r, i) => (
              <li key={r.id} className="px-5 py-3.5 flex items-center gap-3">
                <span className="w-7 h-7 rounded-full bg-neutral-100 text-neutral-500 grid place-items-center text-xs font-bold">{i + 1}</span>
                <span className="w-9 h-9 rounded-full bg-brand-100 text-brand-800 grid place-items-center text-xs font-bold">{initials(r.name)}</span>
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-medium truncate">{r.name}</p>
                  <p className="text-xs text-neutral-400">{r.entryCount} ledger entries</p>
                </div>
                <Badge tone={r.balance >= 50 ? 'green' : 'gray'}>{r.balance} pts</Badge>
              </li>
            ))}
          </ul>
        </SectionCard>

        <SectionCard title="Recent points activity" description="Latest ledger entries across all resellers." bodyClassName="p-0">
          {pointsLedger.length === 0 ? (
            <EmptyState icon={<Gift size={28} />} title="No points yet" />
          ) : (
            <ul className="divide-y divide-neutral-100 max-h-[430px] overflow-y-auto">
              {pointsLedger.slice(0, 12).map((p) => {
                const r = resellers.find((x) => x.id === p.resellerId);
                return (
                  <li key={p.id} className="px-5 py-3 flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-sm font-medium truncate">{p.label}</p>
                      <p className="text-xs text-neutral-400">{r?.name} · {relativeTime(p.createdAt)}</p>
                    </div>
                    <span className={`text-sm font-bold tabular-nums ${p.points >= 0 ? 'text-emerald-600' : 'text-red-600'}`}>
                      {p.points >= 0 ? '+' : ''}{p.points}
                    </span>
                  </li>
                );
              })}
            </ul>
          )}
        </SectionCard>
      </div>
    </div>
  );
}

import React from 'react';
import { Gift, Trophy } from 'lucide-react';
import { useStore } from '@/lib/store';
import { PageHeader, StatCard, SectionCard, EmptyState } from '@/components/ui';
import { Badge } from '@/components/Badges';
import { formatNumber, relativeTime } from '@/lib/format';

export default function ResellerPointsPage() {
  const { pointsLedger, currentResellerId, settings } = useStore();
  const mine = pointsLedger.filter((p) => p.resellerId === currentResellerId);
  const earned = mine.filter((p) => p.points > 0).reduce((s, p) => s + p.points, 0);
  const redeemed = mine.filter((p) => p.points < 0).reduce((s, p) => s + Math.abs(p.points), 0);
  const balance = earned - redeemed;

  // Simple reward milestones (sample data, illustrative).
  const rewards = [
    { label: '50 pts — 100 ETB airtime', at: 50 },
    { label: '150 pts — branded shop tote', at: 150 },
    { label: '300 pts — priority stock reservations', at: 300 },
    { label: '600 pts — featured reseller badge', at: 600 },
  ];

  return (
    <div>
      <PageHeader
        title="My Points"
        description={`You earn 1 point per ${settings.pointsPerBirr} ETB of product value sold (sample rule).`}
      />

      <div className="grid grid-cols-2 xl:grid-cols-4 gap-4 mb-6">
        <StatCard label="Current balance" value={formatNumber(balance)} icon={<Gift size={18} />} tone="good" />
        <StatCard label="Points earned" value={formatNumber(earned)} icon={<Gift size={18} />} />
        <StatCard label="Points redeemed" value={formatNumber(redeemed)} icon={<Gift size={18} />} />
        <StatCard label="Lifetime sales" value={mine.filter((p) => p.points > 0).length} sub="Point-earning sales" icon={<Trophy size={18} />} />
      </div>

      <div className="grid lg:grid-cols-2 gap-5">
        <SectionCard title="Reward milestones" description="Sample rewards — the shop decides what points unlock.">
          <ul className="space-y-3">
            {rewards.map((r) => {
              const reached = balance >= r.at;
              return (
                <li key={r.label} className="flex items-center justify-between rounded-lg border border-neutral-200 px-4 py-3">
                  <div>
                    <p className="text-sm font-medium">{r.label}</p>
                    {!reached && <p className="text-xs text-neutral-400">{r.at - balance} points to go</p>}
                  </div>
                  {reached ? <Badge tone="green">Unlocked</Badge> : <Badge tone="gray">Locked</Badge>}
                </li>
              );
            })}
          </ul>
        </SectionCard>

        <SectionCard title="Points history" description="Every point you earned or redeemed." bodyClassName="p-0">
          {mine.length === 0 ? (
            <EmptyState icon={<Gift size={28} />} title="No points yet" description="Record your first sale to start earning." />
          ) : (
            <ul className="divide-y divide-neutral-100 max-h-[420px] overflow-y-auto">
              {mine.map((p) => (
                <li key={p.id} className="px-5 py-3 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-sm font-medium truncate">{p.label}</p>
                    <p className="text-xs text-neutral-400">{relativeTime(p.createdAt)}</p>
                  </div>
                  <span className={`text-sm font-bold tabular-nums ${p.points >= 0 ? 'text-emerald-600' : 'text-red-600'}`}>
                    {p.points >= 0 ? '+' : ''}{p.points}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </SectionCard>
      </div>
    </div>
  );
}

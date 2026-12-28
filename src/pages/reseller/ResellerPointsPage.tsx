import React, { useState } from 'react';
import { Gift, Trophy } from 'lucide-react';
import { useStore } from '@/lib/store';
import { PageHeader, StatCard, StatGrid, SectionCard, EmptyState } from '@/components/ui';
import { Badge } from '@/components/Badges';
import { ChallengeProgressCard } from '@/components/ChallengeProgressCard';
import { formatNumber, relativeTime } from '@/lib/format';

export default function ResellerPointsPage() {
  const { pointsLedger, rewards, rewardRedemptions, challenges, currentResellerId, settings, redeemReward } = useStore();
  const [redeemingId, setRedeemingId] = useState<string | null>(null);
  const mine = pointsLedger.filter((p) => p.resellerId === currentResellerId);
  const earned = mine.filter((p) => p.points > 0).reduce((s, p) => s + p.points, 0);
  const redeemed = mine.filter((p) => p.points < 0).reduce((s, p) => s + Math.abs(p.points), 0);
  const balance = earned - redeemed;

  return (
    <div>
      <PageHeader
        title="My Points"
        description={`You earn points per unit sold (shop rule: 1 point per ${settings.pointsPerBirr} ETB).`}
      />

      <StatGrid>
        <StatCard label="Current balance" value={formatNumber(balance)} icon={<Gift size={16} />} tone="good" />
        <StatCard label="Points earned" value={formatNumber(earned)} icon={<Gift size={16} />} />
        <StatCard label="Points redeemed" value={formatNumber(redeemed)} icon={<Gift size={16} />} />
        <StatCard label="Lifetime sales" value={mine.filter((p) => p.points > 0).length} sub="Point entries" icon={<Trophy size={16} />} />
      </StatGrid>

      {challenges.length > 0 && (
        <SectionCard
          title="Active Sales Challenges"
          description="Complete weekly, daily, or single-order targets to unlock bonus points, multipliers, and prizes."
          className="mb-5"
        >
          <div className="grid md:grid-cols-2 gap-3">
            {challenges.map((c) => (
              <ChallengeProgressCard key={c.id} challenge={c} />
            ))}
          </div>
        </SectionCard>
      )}

      <div className="grid lg:grid-cols-2 gap-5">
        <SectionCard title="Available rewards" description="Redeem your points for rewards set up by the shop.">
          {rewards.length === 0 ? (
            <EmptyState icon={<Gift size={28} />} title="No rewards configured" description="Ask the shop owner to add rewards." />
          ) : (
            <ul className="space-y-3">
              {rewards.map((r) => {
                const canRedeem = balance >= r.pointsCost;
                return (
                  <li key={r.id} className="flex flex-wrap sm:flex-nowrap items-center justify-between gap-3 rounded-lg border border-edge px-4 py-3">
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-medium text-ink break-words">{r.pointsCost} pts — {r.name}</p>
                      {r.description && <p className="text-xs text-ink-secondary break-words">{r.description}</p>}
                      {!canRedeem && <p className="text-xs text-ink-muted">{r.pointsCost - balance} points to go</p>}
                    </div>
                    {canRedeem ? (
                      <button
                        className="btn-primary btn-sm shrink-0 ml-auto"
                        disabled={redeemingId === r.id}
                        onClick={async () => {
                          setRedeemingId(r.id);
                          try { await redeemReward(r.id); } catch { /* toast handled by store */ } finally { setRedeemingId(null); }
                        }}
                      >
                        {redeemingId === r.id ? 'Requesting...' : 'Redeem'}
                      </button>
                    ) : (
                      <Badge tone="gray">Locked</Badge>
                    )}
                  </li>
                );
              })}
            </ul>
          )}

          {rewardRedemptions.length > 0 && (
            <div className="mt-5 pt-4 border-t border-edge">
              <p className="text-xs font-semibold uppercase tracking-wide text-ink-muted mb-2">My redemptions</p>
              <ul className="space-y-2">
                {rewardRedemptions.map((rd) => (
                  <li key={rd.id} className="flex items-center justify-between gap-2 text-sm text-ink">
                    <span className="truncate min-w-0">{rd.rewardName} ({rd.pointsSpent} pts)</span>
                    <Badge tone={rd.status === 'fulfilled' ? 'green' : rd.status === 'approved' ? 'blue' : rd.status === 'rejected' ? 'red' : 'amber'}>{rd.status}</Badge>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </SectionCard>

        <SectionCard title="Points history" description="Every point you earned or redeemed." bodyClassName="p-0">
          {mine.length === 0 ? (
            <EmptyState icon={<Gift size={28} />} title="No points yet" description="Record your first sale to start earning." />
          ) : (
            <ul className="divide-y divide-edge max-h-[420px] overflow-y-auto">
              {mine.map((p) => (
                <li key={p.id} className="px-4 sm:px-5 py-3 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-ink truncate">{p.label}</p>
                    <p className="text-xs text-ink-muted">{relativeTime(p.createdAt)}</p>
                  </div>
                  <span className={`text-sm font-bold tabular-nums shrink-0 ${p.points >= 0 ? 'text-success' : 'text-danger'}`}>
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

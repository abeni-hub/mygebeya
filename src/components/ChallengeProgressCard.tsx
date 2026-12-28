import React from 'react';
import { Award, CheckCircle2, Clock, Flame, Gift, Trophy } from 'lucide-react';
import { Badge } from './Badges';
import { challengeTargetLabel } from '@/lib/product';
import { cn } from '@/lib/format';
import type { ChallengeProgress, SalesChallenge } from '@/types';

const TIMEFRAME_LABEL: Record<SalesChallenge['timeframe'], string> = {
  weekly: 'Weekly target',
  daily: 'Daily target',
  'single-order': 'Single-order target',
};

export function ChallengeProgressCard({
  challenge,
  progress,
}: {
  challenge: SalesChallenge;
  progress?: ChallengeProgress | null;
}) {
  const p = progress ?? challenge.myProgress;
  const current = p?.currentValue ?? 0;
  const target = p?.targetValue ?? challenge.targetQuantity;
  const pct = Math.min(100, Math.max(0, p?.percent ?? (target > 0 ? Math.round((current / target) * 100) : 0)));
  const achieved = Boolean(p?.achieved);
  const remaining = p?.remaining ?? Math.max(0, target - current);

  return (
    <div
      className={cn(
        'rounded-xl border p-3.5 sm:p-4 space-y-2.5 transition-colors',
        achieved ? 'border-accent-border bg-accent-soft/70' : 'border-edge bg-surface',
      )}
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <h4 className="font-semibold text-sm text-ink break-words">{challenge.name}</h4>
            <Badge tone="blue">{TIMEFRAME_LABEL[challenge.timeframe]}</Badge>
            {achieved ? (
              <Badge tone="green"><CheckCircle2 size={11} /> Achieved</Badge>
            ) : (
              <Badge tone="amber"><Flame size={11} /> In progress</Badge>
            )}
          </div>
          <p className="text-xs text-ink-secondary mt-1 break-words">
            {challengeTargetLabel(challenge)}
            {challenge.description ? ` · ${challenge.description}` : ''}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-1.5 shrink-0">
          {challenge.rewardType === 'multiplier' ? (
            <Badge tone="violet"><Trophy size={11} /> {challenge.pointsMultiplier}x points</Badge>
          ) : challenge.rewardType === 'prize' ? (
            <Badge tone="amber"><Gift size={11} /> {challenge.rewardSummary}</Badge>
          ) : (
            <Badge tone="green"><Award size={11} /> {challenge.rewardSummary}</Badge>
          )}
        </div>
      </div>

      <div className="space-y-1.5">
        <div className="flex items-center justify-between gap-2 text-xs">
          <span className="font-medium text-ink tabular-nums">
            {current} / {target} {target === 1 ? 'item' : 'items'}
          </span>
          <span className={cn('font-semibold tabular-nums', achieved ? 'text-accent' : 'text-ink-muted')}>
            {achieved
              ? challenge.timeframe === 'single-order' && (p?.completionsCount ?? 0) > 1
                ? `${p!.completionsCount}× unlocked`
                : 'Target reached!'
              : `${remaining} left (${pct}%)`}
          </span>
        </div>
        <div className="h-2 rounded-full bg-surface-muted border border-edge overflow-hidden">
          <div
            className={cn(
              'h-full rounded-full transition-all duration-300',
              achieved ? 'bg-accent' : 'bg-primary',
            )}
            style={{ width: `${pct}%` }}
          />
        </div>
      </div>

      {p && (p.bonusPointsAwarded > 0 || p.prizeStatus !== 'none') && (
        <div className="flex flex-wrap items-center gap-2 pt-1 text-xs">
          {p.bonusPointsAwarded > 0 && (
            <span className="text-accent font-medium">
              +{p.bonusPointsAwarded} bonus pts awarded
            </span>
          )}
          {p.prizeStatus === 'pending' && (
            <Badge tone="amber"><Clock size={11} /> Prize awaiting handover</Badge>
          )}
          {p.prizeStatus === 'fulfilled' && (
            <Badge tone="green"><CheckCircle2 size={11} /> Prize delivered</Badge>
          )}
        </div>
      )}
    </div>
  );
}

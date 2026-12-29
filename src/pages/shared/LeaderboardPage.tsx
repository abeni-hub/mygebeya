import React, { useEffect, useMemo, useState } from 'react';
import { Award, Medal, Plus, ShoppingBag, TrendingUp, Trophy, Users } from 'lucide-react';
import { useStore } from '@/lib/store';
import {
  PageHeader,
  SearchInput,
  Select,
  StatCard,
  StatGrid,
  SectionCard,
  EmptyState,
  ResponsiveTable,
  ResponsiveDataCard,
  LoadingCards,
} from '@/components/ui';
import { Badge } from '@/components/Badges';
import { ManualSaleDialog } from '@/components/ManualSaleDialog';
import { cn, formatETB, formatNumber, initials } from '@/lib/format';
import type { LeaderboardPeriod, LeaderboardSortBy } from '@/types';

const PERIOD_OPTIONS: { value: LeaderboardPeriod; label: string }[] = [
  { value: 'week', label: 'This week' },
  { value: 'month', label: 'This month' },
  { value: 'all', label: 'All time' },
];

export default function LeaderboardPage() {
  const { leaderboard, role, initialLoading, loadLeaderboard } = useStore();
  const [period, setPeriod] = useState<LeaderboardPeriod>('week');
  const [sortBy, setSortBy] = useState<LeaderboardSortBy>('revenue');
  const [query, setQuery] = useState('');
  const [loading, setLoading] = useState(false);
  const [manualOpen, setManualOpen] = useState(false);
  const [manualResellerId, setManualResellerId] = useState<string | undefined>(undefined);

  const canLogManual = role === 'owner' || role === 'stock-operator' || role === 'branch-staff';
  const canViewMoneyAll = role !== 'reseller';

  useEffect(() => {
    let active = true;
    const run = async () => {
      setLoading(true);
      try {
        await loadLeaderboard(period, sortBy);
      } catch {
        // Ignore transient offline error; cached leaderboard remains visible
      } finally {
        if (active) setLoading(false);
      }
    };
    void run();
    return () => { active = false; };
  }, [period, sortBy, loadLeaderboard]);

  const entries = useMemo(() => {
    const list = leaderboard?.results ?? [];
    const q = query.trim().toLowerCase();
    if (!q) return list;
    return list.filter(
      (e) =>
        e.resellerName.toLowerCase().includes(q) ||
        e.town.toLowerCase().includes(q) ||
        e.phone.toLowerCase().includes(q),
    );
  }, [leaderboard, query]);

  const summary = leaderboard?.summary;
  const topThree = useMemo(() => (query.trim() ? [] : entries.slice(0, 3)), [entries, query]);

  const rankBadgeTone = (rank: number): 'amber' | 'blue' | 'violet' | 'gray' => {
    if (rank === 1) return 'amber';
    if (rank === 2) return 'blue';
    if (rank === 3) return 'violet';
    return 'gray';
  };

  if (initialLoading && !leaderboard) {
    return (
      <div>
        <PageHeader title="Reseller Leaderboard" description="Ranking top-performing resellers." />
        <LoadingCards count={4} />
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <PageHeader
        title="Reseller Leaderboard"
        description={`Performance rankings by sales, items sold, and points earned (${leaderboard?.periodLabel ?? 'This week'}).`}
        actions={
          canLogManual ? (
            <button
              type="button"
              className="btn-primary w-full sm:w-auto"
              onClick={() => {
                setManualResellerId(undefined);
                setManualOpen(true);
              }}
            >
              <Plus size={16} /> Manual sale entry
            </button>
          ) : undefined
        }
      />

      <StatGrid>
        <StatCard
          label="Top performer"
          value={summary?.topPerformer?.resellerName.split(' ')[0] ?? '—'}
          sub={
            summary?.topPerformer
              ? `${summary.topPerformer.salesCount} sales · ${summary.topPerformer.pointsEarned} pts`
              : 'No completed sales yet'
          }
          tone="good"
          icon={<Trophy size={16} />}
        />
        <StatCard
          label="Total sales"
          value={formatNumber(summary?.totalSalesCount ?? 0)}
          sub={canViewMoneyAll ? formatETB(summary?.totalRevenue ?? 0) : `${summary?.activeResellers ?? 0} active resellers`}
          icon={<TrendingUp size={16} />}
        />
        <StatCard
          label="Items sold"
          value={formatNumber(summary?.totalItemsSold ?? 0)}
          sub="Completed units"
          icon={<ShoppingBag size={16} />}
        />
        <StatCard
          label="Points earned"
          value={formatNumber(summary?.totalPointsEarned ?? 0)}
          sub="Including challenge bonuses"
          tone="good"
          icon={<Award size={16} />}
        />
      </StatGrid>

      <div className="flex flex-col sm:flex-row sm:flex-wrap items-stretch sm:items-center gap-2">
        <div className="grid grid-cols-3 sm:inline-flex rounded-lg border border-edge bg-surface p-1 gap-1 shrink-0">
          {PERIOD_OPTIONS.map((opt) => (
            <button
              key={opt.value}
              type="button"
              onClick={() => setPeriod(opt.value)}
              className={cn(
                'px-3 h-8 rounded-md text-xs sm:text-sm font-medium transition-colors whitespace-nowrap',
                period === opt.value ? 'bg-primary text-primary-fg' : 'text-ink-secondary hover:text-ink',
              )}
            >
              {opt.label}
            </button>
          ))}
        </div>

        <Select
          value={sortBy}
          onChange={(v) => setSortBy(v as LeaderboardSortBy)}
          ariaLabel="Rank resellers by"
          className="sm:w-52 shrink-0"
          options={[
            { value: 'revenue', label: 'Rank: Total sales value' },
            { value: 'sales', label: 'Rank: Number of sales' },
            { value: 'items', label: 'Rank: Items sold' },
            { value: 'points', label: 'Rank: Points earned' },
          ]}
        />

        <SearchInput
          value={query}
          onChange={setQuery}
          placeholder="Search resellers by name or area..."
          className="flex-1 min-w-[200px]"
        />
      </div>

      {topThree.length > 0 && (
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          {topThree.map((entry) => (
            <div
              key={entry.resellerId}
              className={cn(
                'card p-4 space-y-3',
                entry.rank === 1 && 'border-accent-border bg-accent-soft/50',
              )}
            >
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-center gap-3 min-w-0">
                  <span className="w-10 h-10 rounded-full bg-primary text-primary-fg grid place-items-center text-sm font-bold shrink-0">
                    #{entry.rank}
                  </span>
                  <div className="min-w-0">
                    <p className="font-semibold text-sm text-ink truncate">
                      {entry.resellerName}
                      {entry.isMe && ' (You)'}
                    </p>
                    <p className="type-caption truncate">{entry.town || 'Reseller partner'}</p>
                  </div>
                </div>
                <Badge tone={rankBadgeTone(entry.rank)}>
                  <Medal size={11} /> {entry.rank === 1 ? '1st' : entry.rank === 2 ? '2nd' : '3rd'}
                </Badge>
              </div>

              <div className="grid grid-cols-3 gap-2 pt-2 border-t border-edge text-xs">
                <div>
                  <span className="text-ink-muted block">Sales</span>
                  <span className="font-bold text-ink tabular-nums">{entry.salesCount}</span>
                </div>
                <div>
                  <span className="text-ink-muted block">Items</span>
                  <span className="font-bold text-ink tabular-nums">{entry.itemsSold}</span>
                </div>
                <div className="text-right">
                  <span className="text-ink-muted block">Points</span>
                  <span className="font-bold text-accent tabular-nums">{entry.pointsEarned} pts</span>
                </div>
              </div>
              {(canViewMoneyAll || entry.isMe) && (
                <div className="flex items-center justify-between text-xs pt-1 border-t border-edge">
                  <span className="text-ink-muted">Total sales</span>
                  <span className="font-bold text-ink tabular-nums">{formatETB(entry.totalRevenue)}</span>
                </div>
              )}
            </div>
          ))}
        </div>
      )}

      {loading && entries.length === 0 ? (
        <LoadingCards count={3} />
      ) : entries.length === 0 ? (
        <div className="card">
          <EmptyState
            icon={<Users size={28} />}
            title="No resellers ranked yet"
            description="Complete sales or log a manual sale entry to see rankings here."
          />
        </div>
      ) : (
        <SectionCard title={`Rankings (${entries.length})`} bodyClassName="p-0">
          {/* Mobile stacked cards */}
          <div className="md:hidden divide-y divide-edge">
            {entries.map((e) => (
              <ResponsiveDataCard key={e.resellerId}>
                <div className="flex items-center justify-between gap-2.5">
                  <div className="flex items-center gap-2.5 min-w-0 flex-1">
                    <Badge tone={rankBadgeTone(e.rank)}>#{e.rank}</Badge>
                    <span className="w-9 h-9 rounded-full bg-accent-soft text-accent grid place-items-center text-xs font-bold shrink-0">
                      {initials(e.resellerName)}
                    </span>
                    <div className="min-w-0">
                      <p className="font-semibold text-sm text-ink truncate">
                        {e.resellerName}
                        {e.isMe && <span className="text-accent"> · You</span>}
                      </p>
                      <p className="type-caption truncate">{e.town || 'Partner'}</p>
                    </div>
                  </div>
                  {e.manualSalesCount > 0 && (
                    <Badge tone="violet">{e.manualSalesCount} manual</Badge>
                  )}
                </div>

                <div className="grid grid-cols-3 gap-2 pt-1 text-xs">
                  <div>
                    <span className="text-ink-muted block">Sales / Items</span>
                    <span className="font-semibold text-ink tabular-nums">{e.salesCount} · {e.itemsSold} pcs</span>
                  </div>
                  <div>
                    <span className="text-ink-muted block">{canViewMoneyAll || e.isMe ? 'Total sales' : 'Balance'}</span>
                    <span className="font-semibold text-ink tabular-nums">
                      {canViewMoneyAll || e.isMe ? formatETB(e.totalRevenue) : `${e.currentBalance} pts`}
                    </span>
                  </div>
                  <div className="text-right">
                    <span className="text-ink-muted block">Points earned</span>
                    <span className="font-bold text-accent tabular-nums">+{e.pointsEarned} pts</span>
                  </div>
                </div>

                {canLogManual && (
                  <div className="flex justify-end pt-1">
                    <button
                      type="button"
                      className="btn-secondary btn-action w-full sm:w-auto"
                      onClick={() => {
                        setManualResellerId(e.resellerId);
                        setManualOpen(true);
                      }}
                    >
                      <Plus size={13} /> Log manual sale
                    </button>
                  </div>
                )}
              </ResponsiveDataCard>
            ))}
          </div>

          {/* Desktop table */}
          <div className="hidden md:block">
            <ResponsiveTable>
              <table className="w-full min-w-[780px]">
                <thead>
                  <tr>
                    <th className="table-th">Rank</th>
                    <th className="table-th">Reseller</th>
                    <th className="table-th">Sales</th>
                    <th className="table-th">Items sold</th>
                    <th className="table-th">Total sales</th>
                    <th className="table-th">Points earned</th>
                    <th className="table-th">Points balance</th>
                    {canLogManual && <th className="table-th text-right">Action</th>}
                  </tr>
                </thead>
                <tbody>
                  {entries.map((e) => (
                    <tr key={e.resellerId} className={cn('hover:bg-surface-muted/60', e.isMe && 'bg-accent-soft/40')}>
                      <td className="table-td">
                        <Badge tone={rankBadgeTone(e.rank)}>#{e.rank}</Badge>
                      </td>
                      <td className="table-td">
                        <div className="flex items-center gap-2.5">
                          <span className="w-8 h-8 rounded-full bg-accent-soft text-accent grid place-items-center text-xs font-bold shrink-0">
                            {initials(e.resellerName)}
                          </span>
                          <div>
                            <p className="font-medium text-ink">
                              {e.resellerName}
                              {e.isMe && <span className="text-xs text-accent ml-1">(You)</span>}
                            </p>
                            <div className="flex flex-wrap items-center gap-1.5">
                              {e.town && <span className="text-xs text-ink-muted">{e.town}</span>}
                              {e.manualSalesCount > 0 && (
                                <Badge tone="violet">{e.manualSalesCount} unposted</Badge>
                              )}
                            </div>
                          </div>
                        </div>
                      </td>
                      <td className="table-td font-medium tabular-nums">{e.salesCount}</td>
                      <td className="table-td tabular-nums">{e.itemsSold} pcs</td>
                      <td className="table-td font-semibold tabular-nums">
                        {canViewMoneyAll || e.isMe ? formatETB(e.totalRevenue) : '—'}
                      </td>
                      <td className="table-td font-bold text-accent tabular-nums">+{e.pointsEarned} pts</td>
                      <td className="table-td tabular-nums">{e.currentBalance} pts</td>
                      {canLogManual && (
                        <td className="table-td text-right">
                          <button
                            type="button"
                            className="btn-secondary btn-sm"
                            onClick={() => {
                              setManualResellerId(e.resellerId);
                              setManualOpen(true);
                            }}
                          >
                            <Plus size={13} /> Manual sale
                          </button>
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </ResponsiveTable>
          </div>
        </SectionCard>
      )}

      <ManualSaleDialog
        open={manualOpen}
        onClose={() => setManualOpen(false)}
        initialResellerId={manualResellerId}
      />
    </div>
  );
}

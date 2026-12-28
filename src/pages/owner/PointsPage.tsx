import React, { useState } from 'react';
import { Check, Gift, Plus, Trash2, Trophy, X } from 'lucide-react';
import { useStore } from '@/lib/store';
import { PageHeader, SectionCard, StatCard, StatGrid, EmptyState } from '@/components/ui';
import { Badge } from '@/components/Badges';
import { ConfirmDeleteDialog, Dialog, Field, FormActions } from '@/components/Dialog';
import { initials, relativeTime } from '@/lib/format';
import type { Reward } from '@/types';

export default function PointsPage() {
  const {
    pointsLedger,
    resellers,
    rewards,
    rewardRedemptions,
    challenges,
    challengeAchievements,
    settings,
    saveReward,
    deleteReward,
    transitionRedemption,
    fulfillChallengePrize,
    adjustPoints,
  } = useStore();

  const [rewardDialog, setRewardDialog] = useState<Omit<Reward, 'createdAt'> | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Reward | null>(null);
  const [adjOpen, setAdjOpen] = useState(false);
  const [adjReseller, setAdjReseller] = useState('');
  const [adjPoints, setAdjPoints] = useState(10);
  const [adjLabel, setAdjLabel] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const [busyRedeemId, setBusyRedeemId] = useState<string | null>(null);

  const perReseller = resellers
    .map((r) => {
      const entries = pointsLedger.filter((p) => p.resellerId === r.id);
      const balance = entries.reduce((s, p) => s + p.points, 0);
      return { ...r, balance, entryCount: entries.length };
    })
    .sort((a, b) => b.balance - a.balance);

  const totalPositive = pointsLedger.filter((p) => p.points > 0).reduce((s, p) => s + p.points, 0);
  const redeemed = pointsLedger.filter((p) => p.points < 0).reduce((s, p) => s + Math.abs(p.points), 0);

  const submitReward = async () => {
    if (!rewardDialog || saving) return;
    if (!rewardDialog.name.trim()) return setError('Reward name is required.');
    if (rewardDialog.pointsCost < 1) return setError('Points cost must be at least 1.');
    setError('');
    setSaving(true);
    try {
      await saveReward({ ...rewardDialog, name: rewardDialog.name.trim() });
      setRewardDialog(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save reward.');
    } finally {
      setSaving(false);
    }
  };

  const submitAdjust = async () => {
    if (saving) return;
    const target = adjReseller || resellers[0]?.id;
    if (!target) return setError('Pick a reseller.');
    if (!adjPoints) return setError('Points cannot be zero.');
    setError('');
    setSaving(true);
    try {
      await adjustPoints(target, adjPoints, adjLabel.trim() || 'Manual point adjustment');
      setAdjOpen(false);
      setAdjLabel('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to apply points.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div>
      <PageHeader
        title="Points & Rewards"
        description={`Resellers earn points on completed sales (rule: 1 point per ${settings.pointsPerBirr} ETB).`}
        actions={
          <div className="flex flex-wrap gap-2">
            <button className="btn-secondary" onClick={() => { setError(''); setAdjReseller(resellers[0]?.id ?? ''); setAdjOpen(true); }}>
              Adjust points
            </button>
            <button className="btn-primary" onClick={() => { setError(''); setRewardDialog({ id: '', name: '', description: '', pointsCost: 50, active: true }); }}>
              <Plus size={16} /> Add reward
            </button>
          </div>
        }
      />

      <StatGrid>
        <StatCard label="Points awarded" value={totalPositive} icon={<Gift size={16} />} />
        <StatCard label="Points redeemed" value={redeemed} icon={<Gift size={16} />} />
        <StatCard label="Active balance" value={totalPositive - redeemed} tone="good" icon={<Gift size={16} />} />
        <StatCard label="Top earner" value={perReseller[0]?.name.split(' ')[0] ?? '—'} sub={`${perReseller[0]?.balance ?? 0} points`} tone="good" icon={<Trophy size={16} />} />
      </StatGrid>

      {challenges.filter((c) => c.active).length > 0 && (
        <SectionCard
          title="Sales Challenge Targets & Prizes"
          description="Live challenge progress and unlocked reseller prizes across your team (manage rules under Promotions → Sales Challenges)."
          className="mb-5"
        >
          <div className="space-y-3">
            {challengeAchievements.filter((a) => a.prizeStatus === 'pending').map((ach) => (
              <div key={ach.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-accent-border bg-accent-soft px-3.5 py-2.5 text-sm">
                <div className="min-w-0">
                  <p className="font-medium text-ink">
                    {ach.resellerName} unlocked <span className="text-accent">{ach.challengeName}</span>
                  </p>
                  <p className="text-xs text-ink-muted">Prize: {ach.prizeNoteSnapshot} ({ach.periodKey})</p>
                </div>
                <button
                  type="button"
                  className="btn-primary btn-sm"
                  disabled={busyRedeemId === ach.id}
                  onClick={async () => {
                    setBusyRedeemId(ach.id);
                    try { await fulfillChallengePrize(ach.id); } finally { setBusyRedeemId(null); }
                  }}
                >
                  <Check size={14} /> Mark prize fulfilled
                </button>
              </div>
            ))}
            <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
              {challenges.filter((c) => c.active).map((ch) => (
                <div key={ch.id} className="rounded-lg border border-edge bg-surface-muted/40 p-3 text-xs space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-ink truncate">{ch.name}</span>
                    <Badge tone="violet">{ch.rewardSummary}</Badge>
                  </div>
                  <p className="text-ink-muted">
                    {ch.resellerProgress.filter((r) => r.achieved).length} achieved · {ch.resellerProgress.length} tracking
                  </p>
                </div>
              ))}
            </div>
          </div>
        </SectionCard>
      )}

      <div className="grid lg:grid-cols-2 gap-5 mb-5">
        <SectionCard title="Reward catalog" description="Active rewards resellers can redeem with points." bodyClassName="p-0">
          {rewards.length === 0 ? (
            <EmptyState icon={<Gift size={28} />} title="No rewards yet" description="Create a reward so resellers can redeem their points." />
          ) : (
            <ul className="divide-y divide-edge">
              {rewards.map((rw) => (
                <li key={rw.id} className="px-4 sm:px-5 py-3.5 flex flex-wrap sm:flex-nowrap items-center gap-2.5">
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-medium text-ink truncate">{rw.name}</p>
                    <p className="text-xs text-ink-muted break-words">{rw.pointsCost} pts{rw.description ? ` · ${rw.description}` : ''}</p>
                  </div>
                  <div className="flex items-center gap-1.5 ml-auto shrink-0">
                    <Badge tone={rw.active ? 'green' : 'gray'}>{rw.active ? 'Active' : 'Inactive'}</Badge>
                    <button className="btn-secondary btn-action" onClick={() => { setError(''); setRewardDialog(rw); }}>Edit</button>
                    <button className="btn-danger btn-action" onClick={() => setDeleteTarget(rw)} aria-label={`Delete ${rw.name}`}><Trash2 size={14} /></button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </SectionCard>

        <SectionCard title="Redemption requests" description="Approve, fulfill, or reject reseller redemptions." bodyClassName="p-0">
          {rewardRedemptions.length === 0 ? (
            <EmptyState icon={<Gift size={28} />} title="No redemptions yet" />
          ) : (
            <ul className="divide-y divide-edge max-h-[380px] overflow-y-auto">
              {rewardRedemptions.map((rd) => {
                const r = resellers.find((x) => x.id === rd.resellerId);
                return (
                  <li key={rd.id} className="px-4 sm:px-5 py-3.5 flex flex-wrap sm:flex-nowrap items-center justify-between gap-2.5">
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-medium text-ink truncate">{rd.rewardName} · {rd.pointsSpent} pts</p>
                      <p className="text-xs text-ink-muted">{r?.name ?? 'Reseller'} · {relativeTime(rd.createdAt)}</p>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0 ml-auto">
                      <Badge tone={rd.status === 'fulfilled' ? 'green' : rd.status === 'approved' ? 'blue' : rd.status === 'rejected' ? 'red' : 'amber'}>{rd.status}</Badge>
                      {rd.status === 'pending' && (
                        <>
                          <button
                            className="btn-secondary btn-sm"
                            disabled={busyRedeemId === rd.id}
                            onClick={async () => {
                              setBusyRedeemId(rd.id);
                              try { await transitionRedemption(rd.id, 'approved'); } catch { /* toast handled by store */ } finally { setBusyRedeemId(null); }
                            }}
                            aria-label="Approve redemption"
                          >
                            <Check size={13} />
                          </button>
                          <button
                            className="btn-ghost btn-sm text-danger hover:bg-danger-soft"
                            disabled={busyRedeemId === rd.id}
                            onClick={async () => {
                              setBusyRedeemId(rd.id);
                              try { await transitionRedemption(rd.id, 'rejected'); } catch { /* toast handled by store */ } finally { setBusyRedeemId(null); }
                            }}
                            aria-label="Reject redemption"
                          >
                            <X size={13} />
                          </button>
                        </>
                      )}
                      {rd.status === 'approved' && (
                        <button
                          className="btn-primary btn-sm"
                          disabled={busyRedeemId === rd.id}
                          onClick={async () => {
                            setBusyRedeemId(rd.id);
                            try { await transitionRedemption(rd.id, 'fulfilled'); } catch { /* toast handled by store */ } finally { setBusyRedeemId(null); }
                          }}
                        >
                          Fulfill
                        </button>
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </SectionCard>
      </div>

      <div className="grid lg:grid-cols-2 gap-5">
        <SectionCard title="Leaderboard" description="Balances across all resellers." bodyClassName="p-0">
          <ul className="divide-y divide-edge">
            {perReseller.map((r, i) => (
              <li key={r.id} className="px-4 sm:px-5 py-3.5 flex items-center gap-3">
                <span className="w-7 h-7 rounded-full bg-surface-muted text-ink-muted grid place-items-center text-xs font-bold shrink-0">{i + 1}</span>
                <span className="w-9 h-9 rounded-full bg-accent-soft text-accent grid place-items-center text-xs font-bold shrink-0">{initials(r.name)}</span>
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-medium text-ink truncate">{r.name}</p>
                  <p className="text-xs text-ink-muted">{r.entryCount} ledger entries</p>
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
            <ul className="divide-y divide-edge max-h-[430px] overflow-y-auto">
              {pointsLedger.slice(0, 12).map((p) => {
                const r = resellers.find((x) => x.id === p.resellerId);
                return (
                  <li key={p.id} className="px-4 sm:px-5 py-3 flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-ink truncate">{p.label}</p>
                      <p className="text-xs text-ink-muted">{r?.name ?? 'Reseller'} · {relativeTime(p.createdAt)}</p>
                    </div>
                    <span className={`text-sm font-bold tabular-nums shrink-0 ${p.points >= 0 ? 'text-success' : 'text-danger'}`}>
                      {p.points >= 0 ? '+' : ''}{p.points}
                    </span>
                  </li>
                );
              })}
            </ul>
          )}
        </SectionCard>
      </div>

      {rewardDialog && (
        <Dialog
          open
          onClose={() => !saving && setRewardDialog(null)}
          title={rewardDialog.id ? 'Edit reward' : 'Create reward'}
          footer={
            <FormActions>
              <button type="button" className="btn-secondary" disabled={saving} onClick={() => setRewardDialog(null)}>Cancel</button>
              <button type="button" className="btn-primary" disabled={saving} onClick={() => void submitReward()}>
                {saving ? 'Saving...' : 'Save reward'}
              </button>
            </FormActions>
          }
        >
          <div className="space-y-4">
            <Field label="Reward name">
              <input className="input" value={rewardDialog.name} onChange={(e) => setRewardDialog({ ...rewardDialog, name: e.target.value })} placeholder="e.g. 100 ETB Airtime" />
            </Field>
            <Field label="Points cost">
              <input className="input" type="number" min={1} value={rewardDialog.pointsCost} onChange={(e) => setRewardDialog({ ...rewardDialog, pointsCost: Number(e.target.value) })} />
            </Field>
            <Field label="Description (optional)">
              <input className="input" value={rewardDialog.description} onChange={(e) => setRewardDialog({ ...rewardDialog, description: e.target.value })} />
            </Field>
            <label className="flex items-center gap-2 text-sm text-ink-secondary">
              <input type="checkbox" className="accent-primary" checked={rewardDialog.active} onChange={(e) => setRewardDialog({ ...rewardDialog, active: e.target.checked })} />
              Active for resellers
            </label>
            {error && <p className="alert-error" role="alert">{error}</p>}
          </div>
        </Dialog>
      )}

      {adjOpen && (
        <Dialog
          open
          onClose={() => !saving && setAdjOpen(false)}
          title="Manual points adjustment"
          footer={
            <FormActions>
              <button type="button" className="btn-secondary" disabled={saving} onClick={() => setAdjOpen(false)}>Cancel</button>
              <button type="button" className="btn-primary" disabled={saving} onClick={() => void submitAdjust()}>
                {saving ? 'Applying...' : 'Apply points'}
              </button>
            </FormActions>
          }
        >
          <div className="space-y-4">
            <Field label="Reseller">
              <select className="input" value={adjReseller} onChange={(e) => setAdjReseller(e.target.value)}>
                {resellers.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
              </select>
            </Field>
            <Field label="Points (+ to add, - to deduct)">
              <input className="input" type="number" value={adjPoints} onChange={(e) => setAdjPoints(Number(e.target.value))} />
            </Field>
            <Field label="Reason">
              <input className="input" value={adjLabel} onChange={(e) => setAdjLabel(e.target.value)} placeholder="e.g. Monthly bonus" />
            </Field>
            {error && <p className="alert-error" role="alert">{error}</p>}
          </div>
        </Dialog>
      )}

      <ConfirmDeleteDialog
        open={!!deleteTarget}
        onClose={() => setDeleteTarget(null)}
        title="Delete reward"
        description={`Remove reward "${deleteTarget?.name ?? ''}"? Existing redemption history remains intact.`}
        confirmLabel="Delete reward"
        onConfirm={async () => {
          if (deleteTarget) await deleteReward(deleteTarget.id);
        }}
      />
    </div>
  );
}

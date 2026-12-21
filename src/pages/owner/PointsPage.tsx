import React, { useState } from 'react';
import { Check, Gift, Plus, Trash2, Trophy, X } from 'lucide-react';
import { useStore } from '@/lib/store';
import { PageHeader, SectionCard, StatCard, EmptyState } from '@/components/ui';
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
    settings,
    saveReward,
    deleteReward,
    transitionRedemption,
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

      <div className="grid grid-cols-2 xl:grid-cols-4 gap-3 sm:gap-4 mb-6">
        <StatCard label="Points awarded" value={totalPositive} icon={<Gift size={18} />} />
        <StatCard label="Points redeemed" value={redeemed} icon={<Gift size={18} />} />
        <StatCard label="Active balance" value={totalPositive - redeemed} tone="good" icon={<Gift size={18} />} />
        <StatCard label="Top earner" value={perReseller[0]?.name.split(' ')[0] ?? '—'} sub={`${perReseller[0]?.balance ?? 0} points`} tone="good" icon={<Trophy size={18} />} />
      </div>

      <div className="grid lg:grid-cols-2 gap-5 mb-5">
        <SectionCard title="Reward catalog" description="Active rewards resellers can redeem with points." bodyClassName="p-0">
          {rewards.length === 0 ? (
            <EmptyState icon={<Gift size={28} />} title="No rewards yet" description="Create a reward so resellers can redeem their points." />
          ) : (
            <ul className="divide-y divide-neutral-100">
              {rewards.map((rw) => (
                <li key={rw.id} className="px-4 sm:px-5 py-3.5 flex flex-wrap sm:flex-nowrap items-center gap-2.5">
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-medium truncate">{rw.name}</p>
                    <p className="text-xs text-neutral-500 break-words">{rw.pointsCost} pts{rw.description ? ` · ${rw.description}` : ''}</p>
                  </div>
                  <div className="flex items-center gap-1.5 ml-auto shrink-0">
                    <Badge tone={rw.active ? 'green' : 'gray'}>{rw.active ? 'Active' : 'Inactive'}</Badge>
                    <button className="btn-ghost btn-sm" onClick={() => { setError(''); setRewardDialog(rw); }}>Edit</button>
                    <button className="btn-ghost btn-sm text-red-600" onClick={() => setDeleteTarget(rw)} aria-label={`Delete ${rw.name}`}><Trash2 size={14} /></button>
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
            <ul className="divide-y divide-neutral-100 max-h-[380px] overflow-y-auto">
              {rewardRedemptions.map((rd) => {
                const r = resellers.find((x) => x.id === rd.resellerId);
                return (
                  <li key={rd.id} className="px-4 sm:px-5 py-3.5 flex flex-wrap sm:flex-nowrap items-center justify-between gap-2.5">
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-medium truncate">{rd.rewardName} · {rd.pointsSpent} pts</p>
                      <p className="text-xs text-neutral-500">{r?.name ?? 'Reseller'} · {relativeTime(rd.createdAt)}</p>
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
                            className="btn-ghost btn-sm text-red-600"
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
          <ul className="divide-y divide-neutral-100">
            {perReseller.map((r, i) => (
              <li key={r.id} className="px-4 sm:px-5 py-3.5 flex items-center gap-3">
                <span className="w-7 h-7 rounded-full bg-neutral-100 text-neutral-500 grid place-items-center text-xs font-bold shrink-0">{i + 1}</span>
                <span className="w-9 h-9 rounded-full bg-brand-100 text-brand-800 grid place-items-center text-xs font-bold shrink-0">{initials(r.name)}</span>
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
                  <li key={p.id} className="px-4 sm:px-5 py-3 flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-sm font-medium truncate">{p.label}</p>
                      <p className="text-xs text-neutral-400">{r?.name ?? 'Reseller'} · {relativeTime(p.createdAt)}</p>
                    </div>
                    <span className={`text-sm font-bold tabular-nums shrink-0 ${p.points >= 0 ? 'text-emerald-600' : 'text-red-600'}`}>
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
            <label className="flex items-center gap-2 text-sm text-neutral-700">
              <input type="checkbox" checked={rewardDialog.active} onChange={(e) => setRewardDialog({ ...rewardDialog, active: e.target.checked })} />
              Active for resellers
            </label>
            {error && <p className="text-sm text-red-600 bg-red-50 border border-red-200 rounded-lg px-3 py-2">{error}</p>}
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
            {error && <p className="text-sm text-red-600 bg-red-50 border border-red-200 rounded-lg px-3 py-2">{error}</p>}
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

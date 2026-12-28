import React, { useState } from 'react';
import { Award, CheckCircle2, Flame, Gift, Plus, Save, Trash2, Trophy } from 'lucide-react';
import { useStore } from '@/lib/store';
import { EmptyState } from './ui';
import { Badge } from './Badges';
import { ConfirmDeleteDialog, Dialog, Field, FormActions } from './Dialog';
import { challengeTargetLabel } from '@/lib/product';
import { cn, formatDate } from '@/lib/format';
import type {
  ChallengeRewardType,
  ChallengeScope,
  ChallengeTimeframe,
  ProductCategory,
  SalesChallenge,
} from '@/types';

const TIMEFRAME_LABELS: Record<ChallengeTimeframe, string> = {
  weekly: 'Weekly target',
  daily: 'Daily target',
  'single-order': 'Single-order target',
};

export function ChallengesManager() {
  const {
    challenges,
    challengeAchievements,
    products,
    promotionTargetingOptions,
    saveChallenge,
    deleteChallenge,
    fulfillChallengePrize,
  } = useStore();

  const [editing, setEditing] = useState<SalesChallenge | null>(null);
  const [form, setForm] = useState<SalesChallenge | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<SalesChallenge | null>(null);
  const [customTagInput, setCustomTagInput] = useState('');
  const [customBrandInput, setCustomBrandInput] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const [busyAchId, setBusyAchId] = useState<string | null>(null);

  const availableCategories = promotionTargetingOptions.categories.length > 0
    ? promotionTargetingOptions.categories
    : (['Watches', 'Perfumes', 'Glasses', 'Accessories', 'Other'] as ProductCategory[]);

  const openNew = () => {
    setError('');
    setCustomTagInput('');
    setCustomBrandInput('');
    const draft: SalesChallenge = {
      id: '',
      name: '',
      description: '',
      timeframe: 'weekly',
      startDate: new Date().toISOString().slice(0, 10),
      endDate: new Date(Date.now() + 30 * 86400000).toISOString().slice(0, 10),
      scope: 'categories',
      productIds: [],
      categories: ['Watches'],
      brands: [],
      tags: [],
      targetQuantity: 20,
      rewardType: 'bonus-points',
      bonusPoints: 50,
      pointsMultiplier: 1,
      prizeNote: '',
      active: true,
      rewardSummary: '+50 pts',
      myProgress: null,
      resellerProgress: [],
      createdAt: '',
    };
    setForm(draft);
    setEditing(draft);
  };

  const openEdit = (c: SalesChallenge) => {
    setError('');
    setCustomTagInput('');
    setCustomBrandInput('');
    setForm({
      ...c,
      productIds: [...c.productIds],
      categories: [...c.categories],
      brands: [...c.brands],
      tags: [...c.tags],
    });
    setEditing(c);
  };

  const submit = async () => {
    if (!form || saving) return;
    setError('');
    if (!form.name.trim()) return setError('Challenge name is required.');
    if (form.targetQuantity < 1) return setError('Target quantity must be at least 1.');
    if (form.scope === 'single-product' && form.productIds.length !== 1) {
      return setError('Select exactly 1 product for a single-product challenge.');
    }
    if (form.scope === 'products' && form.productIds.length === 0) {
      return setError('Pick at least one product.');
    }
    if (
      form.scope === 'categories' &&
      form.categories.length === 0 &&
      form.brands.length === 0 &&
      form.tags.length === 0
    ) {
      return setError('Pick at least one category, brand, or source tag.');
    }
    if (form.rewardType === 'bonus-points' && form.bonusPoints <= 0) {
      return setError('Bonus points must be greater than 0.');
    }
    if (form.rewardType === 'multiplier' && form.pointsMultiplier <= 1) {
      return setError('Point multiplier must be greater than 1x (for example 2).');
    }
    if (form.rewardType === 'prize' && !form.prizeNote.trim()) {
      return setError('Describe the physical or custom prize.');
    }

    setSaving(true);
    try {
      await saveChallenge({
        ...form,
        name: form.name.trim(),
        description: form.description.trim(),
        prizeNote: form.prizeNote.trim(),
      });
      setEditing(null);
      setForm(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save challenge.');
    } finally {
      setSaving(false);
    }
  };

  const toggleArr = <T extends string>(arr: T[], val: T): T[] =>
    arr.some((x) => x.toLowerCase() === val.toLowerCase())
      ? arr.filter((x) => x.toLowerCase() !== val.toLowerCase())
      : [...arr, val];

  const pendingPrizes = challengeAchievements.filter((a) => a.prizeStatus === 'pending');

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="type-section">Reseller Sales Challenges &amp; Bonus Rules</h2>
          <p className="type-caption">
            Reward resellers for weekly targets (e.g. 20 watches, 30 Arabic perfumes), daily targets, or multi-item single orders.
          </p>
        </div>
        <button type="button" className="btn-primary w-full sm:w-auto" onClick={openNew}>
          <Plus size={16} /> Create challenge
        </button>
      </div>

      {pendingPrizes.length > 0 && (
        <div className="rounded-xl border border-accent-border bg-accent-soft p-3.5 space-y-2.5">
          <div className="flex items-center gap-2 text-sm font-semibold text-ink">
            <Gift size={16} className="text-accent shrink-0" />
            <span>Unlocked challenge prizes awaiting handover ({pendingPrizes.length})</span>
          </div>
          <div className="space-y-2">
            {pendingPrizes.map((ach) => (
              <div
                key={ach.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-edge bg-surface px-3 py-2.5 text-sm"
              >
                <div className="min-w-0">
                  <p className="font-medium text-ink">
                    {ach.resellerName} · <span className="text-accent">{ach.challengeName}</span>
                  </p>
                  <p className="text-xs text-ink-muted">
                    Prize: {ach.prizeNoteSnapshot || 'Custom prize'} ({ach.progressQuantity} sold · period {ach.periodKey})
                  </p>
                </div>
                <button
                  type="button"
                  className="btn-primary btn-sm"
                  disabled={busyAchId === ach.id}
                  onClick={async () => {
                    setBusyAchId(ach.id);
                    try {
                      await fulfillChallengePrize(ach.id);
                    } finally {
                      setBusyAchId(null);
                    }
                  }}
                >
                  <CheckCircle2 size={14} /> {busyAchId === ach.id ? 'Updating...' : 'Mark prize fulfilled'}
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {challenges.length === 0 ? (
        <div className="card">
          <EmptyState
            icon={<Trophy size={28} />}
            title="No sales challenges yet"
            description="Create a weekly, daily, or single-order target with bonus points, multipliers, or custom prizes."
          />
        </div>
      ) : (
        <div className="grid md:grid-cols-2 gap-4">
          {challenges.map((c) => (
            <div key={c.id} className="card p-4 sm:p-5 flex flex-col gap-3 min-w-0">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <h3 className="font-semibold text-ink break-words">{c.name}</h3>
                    <Badge tone="blue">{TIMEFRAME_LABELS[c.timeframe]}</Badge>
                  </div>
                  <p className="text-xs text-ink-muted mt-0.5">
                    From {formatDate(c.startDate)}{c.endDate ? ` – ${formatDate(c.endDate)}` : ' (Ongoing)'}
                  </p>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <Badge tone={c.active ? 'green' : 'gray'}>{c.active ? 'Active' : 'Paused'}</Badge>
                  {c.rewardType === 'multiplier' ? (
                    <Badge tone="violet"><Flame size={11} /> {c.rewardSummary}</Badge>
                  ) : c.rewardType === 'prize' ? (
                    <Badge tone="amber"><Gift size={11} /> {c.rewardSummary}</Badge>
                  ) : (
                    <Badge tone="green"><Award size={11} /> {c.rewardSummary}</Badge>
                  )}
                </div>
              </div>

              <p className="text-sm text-ink-secondary break-words">
                Target: <strong className="text-ink">{challengeTargetLabel(c)}</strong>
              </p>

              {c.resellerProgress.length > 0 ? (
                <div className="rounded-lg bg-surface-muted border border-edge p-3 space-y-2">
                  <p className="text-[11px] font-semibold uppercase tracking-wide text-ink-muted">
                    Reseller Progress (Current Period)
                  </p>
                  {c.resellerProgress.map((row) => (
                    <div key={row.resellerId} className="space-y-1">
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <span className="font-medium text-ink truncate">{row.resellerName}</span>
                        <span className="tabular-nums text-ink-secondary shrink-0">
                          {row.currentValue}/{row.targetValue} ({row.percent}%)
                          {row.achieved && ' ✓'}
                        </span>
                      </div>
                      <div className="h-1.5 rounded-full bg-surface overflow-hidden">
                        <div
                          className={cn('h-full rounded-full', row.achieved ? 'bg-accent' : 'bg-primary')}
                          style={{ width: `${row.percent}%` }}
                        />
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="text-xs text-ink-muted rounded-lg bg-surface-muted border border-edge px-3 py-2">
                  No qualifying reseller progress recorded in this period yet.
                </p>
              )}

              <div className="mt-auto pt-3 border-t border-edge flex flex-wrap justify-between items-center gap-2">
                <button
                  type="button"
                  className="btn-ghost btn-sm"
                  onClick={() => void saveChallenge({ ...c, active: !c.active })}
                >
                  {c.active ? 'Pause' : 'Activate'}
                </button>
                <div className="flex gap-2">
                  <button
                    type="button"
                    className="btn-ghost btn-sm text-danger hover:bg-danger-soft"
                    onClick={() => setDeleteTarget(c)}
                  >
                    <Trash2 size={14} /> Delete
                  </button>
                  <button type="button" className="btn-secondary btn-sm" onClick={() => openEdit(c)}>
                    Edit
                  </button>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      <Dialog
        open={!!editing}
        onClose={() => { if (!saving) { setEditing(null); setForm(null); } }}
        closeDisabled={saving}
        title={form?.id ? 'Edit sales challenge' : 'Create sales challenge'}
        description="Set sales quantity targets by week, day, or single order and configure bonus rewards."
        wide
        footer={
          <FormActions>
            <button type="button" className="btn-secondary" disabled={saving} onClick={() => { setEditing(null); setForm(null); }}>
              Cancel
            </button>
            <button type="button" className="btn-primary" disabled={saving} onClick={() => void submit()}>
              <Save size={15} /> {saving ? 'Saving...' : 'Save challenge'}
            </button>
          </FormActions>
        }
      >
        {form && (
          <div className="space-y-4">
            <div className="flex items-center justify-between gap-2 rounded-lg border border-edge bg-surface-muted px-3.5 py-2.5">
              <div>
                <p className="text-sm font-medium text-ink">Challenge active</p>
                <p className="text-xs text-ink-muted">Resellers earn progress automatically on completed sales.</p>
              </div>
              <input
                type="checkbox"
                className="w-4 h-4 accent-primary"
                checked={form.active}
                onChange={(e) => setForm({ ...form, active: e.target.checked })}
              />
            </div>

            <Field label="Challenge title *">
              <input
                className="input"
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
                placeholder="e.g. Weekly 20 Watches Bonus / Arabic Perfume Sprint"
              />
            </Field>

            <Field label="Description (optional)">
              <textarea
                className="input min-h-[64px] py-2"
                value={form.description}
                onChange={(e) => setForm({ ...form, description: e.target.value })}
                placeholder="Details displayed on the reseller progress card..."
              />
            </Field>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <Field label="Target timeframe *">
                <select
                  className="input"
                  value={form.timeframe}
                  onChange={(e) => setForm({ ...form, timeframe: e.target.value as ChallengeTimeframe })}
                >
                  <option value="weekly">Weekly target (Mon–Sun)</option>
                  <option value="daily">Daily target (Per day)</option>
                  <option value="single-order">Single-order target (Per sale/order)</option>
                </select>
              </Field>
              <Field label="Target quantity (items) *">
                <input
                  className="input tabular-nums"
                  type="number"
                  min={1}
                  value={form.targetQuantity}
                  onChange={(e) => setForm({ ...form, targetQuantity: Math.max(1, Number(e.target.value) || 1) })}
                />
              </Field>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <Field label="Start date *">
                <input
                  className="input"
                  type="date"
                  value={form.startDate}
                  onChange={(e) => setForm({ ...form, startDate: e.target.value })}
                />
              </Field>
              <Field label="End date (optional)" hint="Leave empty for a standing challenge.">
                <input
                  className="input"
                  type="date"
                  value={form.endDate ?? ''}
                  onChange={(e) => setForm({ ...form, endDate: e.target.value || null })}
                />
              </Field>
            </div>

            <Field label="Qualifying products *">
              <select
                className="input"
                value={form.scope}
                onChange={(e) => setForm({ ...form, scope: e.target.value as ChallengeScope })}
              >
                <option value="all">All shop products</option>
                <option value="categories">By Category / Brand / Source Tag</option>
                <option value="single-product">One specific product</option>
                <option value="products">Selected multiple products</option>
              </select>
            </Field>

            {form.scope === 'categories' && (
              <div className="rounded-xl border border-edge bg-surface-muted/50 p-3.5 space-y-3">
                <div>
                  <span className="label">Categories</span>
                  <div className="flex flex-wrap gap-1.5">
                    {availableCategories.map((c) => {
                      const on = form.categories.includes(c);
                      return (
                        <button
                          key={c}
                          type="button"
                          onClick={() => setForm({ ...form, categories: toggleArr(form.categories, c) as ProductCategory[] })}
                          className={cn(
                            'rounded-full border px-3 py-1 text-xs font-medium transition-colors',
                            on ? 'bg-primary text-primary-fg border-primary' : 'bg-surface text-ink-secondary border-edge',
                          )}
                        >
                          {c}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div>
                  <span className="label">Source / Collection Tags (e.g. Arabic Perfumes, Original Perfumes)</span>
                  <div className="flex flex-wrap gap-1.5 mb-2">
                    {Array.from(new Set([...promotionTargetingOptions.tags, ...form.tags])).map((t) => {
                      const on = form.tags.some((x) => x.toLowerCase() === t.toLowerCase());
                      return (
                        <button
                          key={t}
                          type="button"
                          onClick={() => setForm({ ...form, tags: toggleArr(form.tags, t) })}
                          className={cn(
                            'rounded-full border px-3 py-1 text-xs font-medium transition-colors',
                            on ? 'bg-primary text-primary-fg border-primary' : 'bg-surface text-ink-secondary border-edge',
                          )}
                        >
                          {t}
                        </button>
                      );
                    })}
                  </div>
                  <div className="flex gap-2">
                    <input
                      className="input h-9 text-xs flex-1"
                      value={customTagInput}
                      onChange={(e) => setCustomTagInput(e.target.value)}
                      placeholder="Add custom source tag..."
                    />
                    <button
                      type="button"
                      className="btn-secondary btn-sm shrink-0"
                      onClick={() => {
                        const clean = customTagInput.trim();
                        if (!clean) return;
                        if (!form.tags.some((x) => x.toLowerCase() === clean.toLowerCase())) {
                          setForm({ ...form, tags: [...form.tags, clean] });
                        }
                        setCustomTagInput('');
                      }}
                    >
                      Add tag
                    </button>
                  </div>
                </div>

                <div>
                  <span className="label">Brands (optional)</span>
                  <div className="flex flex-wrap gap-1.5 mb-2">
                    {Array.from(new Set([...promotionTargetingOptions.brands, ...form.brands])).map((b) => {
                      const on = form.brands.some((x) => x.toLowerCase() === b.toLowerCase());
                      return (
                        <button
                          key={b}
                          type="button"
                          onClick={() => setForm({ ...form, brands: toggleArr(form.brands, b) })}
                          className={cn(
                            'rounded-full border px-3 py-1 text-xs font-medium transition-colors',
                            on ? 'bg-primary text-primary-fg border-primary' : 'bg-surface text-ink-secondary border-edge',
                          )}
                        >
                          {b}
                        </button>
                      );
                    })}
                  </div>
                  <div className="flex gap-2">
                    <input
                      className="input h-9 text-xs flex-1"
                      value={customBrandInput}
                      onChange={(e) => setCustomBrandInput(e.target.value)}
                      placeholder="Add brand filter..."
                    />
                    <button
                      type="button"
                      className="btn-secondary btn-sm shrink-0"
                      onClick={() => {
                        const clean = customBrandInput.trim();
                        if (!clean) return;
                        if (!form.brands.some((x) => x.toLowerCase() === clean.toLowerCase())) {
                          setForm({ ...form, brands: [...form.brands, clean] });
                        }
                        setCustomBrandInput('');
                      }}
                    >
                      Add brand
                    </button>
                  </div>
                </div>
              </div>
            )}

            {(form.scope === 'single-product' || form.scope === 'products') && (
              <div>
                <span className="label">
                  {form.scope === 'single-product' ? 'Select product *' : 'Select products *'}
                </span>
                <div className="max-h-40 overflow-y-auto rounded-lg border border-edge divide-y divide-edge">
                  {products.map((prod) => {
                    const checked = form.productIds.includes(prod.id);
                    return (
                      <label key={prod.id} className="flex items-center gap-2.5 px-3 py-2 text-sm text-ink cursor-pointer hover:bg-surface-muted">
                        <input
                          type={form.scope === 'single-product' ? 'radio' : 'checkbox'}
                          name="challenge-product-pick"
                          className="accent-primary"
                          checked={checked}
                          onChange={() =>
                            setForm({
                              ...form,
                              productIds:
                                form.scope === 'single-product'
                                  ? [prod.id]
                                  : checked
                                  ? form.productIds.filter((x) => x !== prod.id)
                                  : [...form.productIds, prod.id],
                            })
                          }
                        />
                        <span className="truncate flex-1">{prod.name}</span>
                        <span className="text-xs font-mono text-ink-muted shrink-0">{prod.code}</span>
                      </label>
                    );
                  })}
                </div>
              </div>
            )}

            <div className="rounded-xl border border-edge bg-surface-muted/50 p-3.5 space-y-3">
              <Field label="Reward type *">
                <select
                  className="input"
                  value={form.rewardType}
                  onChange={(e) => {
                    const rt = e.target.value as ChallengeRewardType;
                    setForm({
                      ...form,
                      rewardType: rt,
                      pointsMultiplier: rt === 'multiplier' ? Math.max(2, form.pointsMultiplier) : 1,
                    });
                  }}
                >
                  <option value="bonus-points">Bonus points (e.g. +5 or +50 pts)</option>
                  <option value="multiplier">Point multiplier (e.g. 2x points)</option>
                  <option value="prize">Physical / Custom prize (optional + bonus points)</option>
                </select>
              </Field>

              {form.rewardType === 'multiplier' && (
                <Field label="Points multiplier *" hint="Example: enter 2 for 2x points on all qualifying sales in this period.">
                  <input
                    className="input tabular-nums"
                    type="number"
                    min={1.1}
                    step={0.5}
                    value={form.pointsMultiplier}
                    onChange={(e) => setForm({ ...form, pointsMultiplier: Math.max(1, Number(e.target.value) || 1) })}
                  />
                </Field>
              )}

              {form.rewardType === 'prize' && (
                <Field label="Custom prize description *" hint='e.g. "Free watch" or "Free Arabic perfume + 50 bonus points"'>
                  <input
                    className="input"
                    value={form.prizeNote}
                    onChange={(e) => setForm({ ...form, prizeNote: e.target.value })}
                    placeholder="e.g. Free Arabic perfume"
                  />
                </Field>
              )}

              <Field
                label={form.rewardType === 'bonus-points' ? 'Bonus points *' : 'Extra bonus points (optional)'}
                hint="Awarded automatically into the reseller points ledger when unlocked."
              >
                <input
                  className="input tabular-nums"
                  type="number"
                  min={0}
                  step={1}
                  value={form.bonusPoints}
                  onChange={(e) => setForm({ ...form, bonusPoints: Math.max(0, Math.round(Number(e.target.value) || 0)) })}
                />
              </Field>
            </div>

            {error && <p className="alert-error" role="alert">{error}</p>}
          </div>
        )}
      </Dialog>

      <ConfirmDeleteDialog
        open={!!deleteTarget}
        onClose={() => setDeleteTarget(null)}
        title="Delete sales challenge"
        description={`Delete challenge "${deleteTarget?.name ?? ''}"? Past awarded points remain intact in the ledger.`}
        confirmLabel="Delete challenge"
        onConfirm={async () => {
          if (deleteTarget) await deleteChallenge(deleteTarget.id);
        }}
      />
    </div>
  );
}

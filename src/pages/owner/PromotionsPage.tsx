import React, { useState } from 'react';
import { Clock, Flame, Megaphone, Plus, Save, Tag, Trash2, Trophy } from 'lucide-react';
import { useStore } from '@/lib/store';
import { PageHeader, EmptyState } from '@/components/ui';
import { Badge } from '@/components/Badges';
import { ChallengesManager } from '@/components/ChallengesManager';
import { ConfirmDeleteDialog, Dialog, Field, FormActions } from '@/components/Dialog';
import { cn, formatDate, formatETB, uid } from '@/lib/format';
import type {
  DiscountTier,
  ProductCategory,
  Promotion,
  PromotionAudience,
  PromotionDiscountType,
  PromotionRule,
  PromotionRuleTargetType,
  PromotionScope,
} from '@/types';

type PromoTab = 'discounts' | 'challenges';

function defaultTiers(): DiscountTier[] {
  return [
    { id: uid('T'), minQty: 5, maxQty: 6, discount: 150 },
    { id: uid('T'), minQty: 7, maxQty: 10, discount: 300 },
    { id: uid('T'), minQty: 11, maxQty: null, discount: 400 },
  ];
}

function defaultRule(firstProductId: string | null): PromotionRule {
  return {
    id: uid('R'),
    targetType: firstProductId ? 'product' : 'category',
    productId: firstProductId,
    category: firstProductId ? '' : 'Perfumes',
    brand: '',
    sourceTag: '',
    discountType: 'fixed-off',
    discountValue: 500,
  };
}

function formatRuleSummary(dtype: PromotionDiscountType, val: number): string {
  if (dtype === 'percent-off') return `-${val}% off`;
  if (dtype === 'override-price') return `Flat ${formatETB(val)}`;
  if (dtype === 'fixed-off') return `-${formatETB(val)} off`;
  return 'Tiered';
}

export default function PromotionsPage() {
  const { promotions, challenges, products, promotionTargetingOptions, savePromotion, deletePromotion } = useStore();
  const [tab, setTab] = useState<PromoTab>('discounts');
  const [editing, setEditing] = useState<Promotion | null>(null);
  const [form, setForm] = useState<Promotion | null>(null);
  const [happyHourEnabled, setHappyHourEnabled] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<Promotion | null>(null);
  const [customTagInput, setCustomTagInput] = useState('');
  const [customBrandInput, setCustomBrandInput] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  const availableCategories = promotionTargetingOptions.categories.length > 0
    ? promotionTargetingOptions.categories
    : (['Watches', 'Perfumes', 'Glasses', 'Accessories', 'Other'] as ProductCategory[]);

  const openNew = () => {
    setError('');
    setCustomTagInput('');
    setCustomBrandInput('');
    const today = new Date().toISOString().slice(0, 10);
    const inTwoWeeks = new Date(Date.now() + 14 * 86400000).toISOString().slice(0, 10);
    const draft: Promotion = {
      id: '',
      name: '',
      description: '',
      startDate: today,
      endDate: inTwoWeeks,
      dailyStartTime: null,
      dailyEndTime: null,
      scope: 'categories',
      productIds: products[0] ? [products[0].id] : [],
      categories: [],
      brands: [],
      tags: ['Arabic Perfumes'],
      minQuantity: 1,
      tiers: defaultTiers(),
      rules: [defaultRule(products[0]?.id ?? null)],
      perItem: true,
      audience: 'customer-discount',
      discountType: 'fixed-off',
      discountValue: 500,
      active: true,
    };
    setHappyHourEnabled(false);
    setForm(draft);
    setEditing(draft);
  };

  const openEdit = (p: Promotion) => {
    setError('');
    setCustomTagInput('');
    setCustomBrandInput('');
    const hasWindow = Boolean(p.dailyStartTime && p.dailyEndTime);
    setHappyHourEnabled(hasWindow);
    setForm({
      ...p,
      productIds: [...p.productIds],
      categories: [...p.categories],
      brands: [...(p.brands ?? [])],
      tags: [...(p.tags ?? [])],
      tiers: p.tiers.map((t) => ({ ...t })),
      rules: (p.rules ?? []).length > 0 ? p.rules.map((r) => ({ ...r })) : [defaultRule(products[0]?.id ?? null)],
    });
    setEditing(p);
  };

  const toggleArr = <T extends string>(arr: T[], val: T): T[] =>
    arr.some((x) => x.toLowerCase() === val.toLowerCase())
      ? arr.filter((x) => x.toLowerCase() !== val.toLowerCase())
      : [...arr, val];

  const submit = async () => {
    if (!form || saving) return;
    setError('');
    if (!form.name.trim()) return setError('Promotion name is required.');
    if (!form.startDate || !form.endDate || form.endDate < form.startDate) {
      return setError('End date must be on or after start date.');
    }

    const startTime = happyHourEnabled ? (form.dailyStartTime || '10:45') : null;
    const endTime = happyHourEnabled ? (form.dailyEndTime || '11:30') : null;
    if (happyHourEnabled && (!startTime || !endTime)) {
      return setError('Provide both start and end time for a Happy Hour window.');
    }

    if (form.scope === 'single-product' && form.productIds.length !== 1) {
      return setError('Select 1 product for a single-product discount.');
    }
    if (form.scope === 'products' && form.productIds.length === 0) {
      return setError('Pick at least one product.');
    }
    if (
      form.scope === 'categories' &&
      form.categories.length === 0 &&
      (form.brands?.length ?? 0) === 0 &&
      (form.tags?.length ?? 0) === 0
    ) {
      return setError('Select at least one category, brand, or source tag.');
    }

    if (form.scope === 'custom-bundle') {
      if ((form.rules?.length ?? 0) === 0) {
        return setError('Add at least one bundle rule.');
      }
      for (const r of form.rules) {
        if (r.targetType === 'product' && !r.productId) return setError('Select a product for every product rule.');
        if (r.targetType === 'category' && !r.category.trim()) return setError('Select a category for every category rule.');
        if (r.targetType === 'brand' && !r.brand.trim()) return setError('Enter a brand for every brand rule.');
        if (r.targetType === 'tag' && !r.sourceTag.trim()) return setError('Enter a source tag for every tag rule.');
        if (r.discountType === 'percent-off' && (r.discountValue <= 0 || r.discountValue > 100)) {
          return setError('Percentage off in bundle rules must be between 1 and 100.');
        }
        if (r.discountType === 'fixed-off' && r.discountValue <= 0) {
          return setError('Fixed discount amount in bundle rules must be greater than 0.');
        }
        if (r.discountType === 'override-price' && r.discountValue < 0) {
          return setError('Override price cannot be negative.');
        }
      }
    } else if (form.audience === 'customer-discount') {
      if (form.discountType === 'none') {
        return setError('Choose Fixed Amount Off, Percentage Off, or Fixed Override Price.');
      }
      if (form.discountType === 'percent-off' && (form.discountValue <= 0 || form.discountValue > 100)) {
        return setError('Percentage off must be greater than 0 and at most 100.');
      }
      if (form.discountType === 'fixed-off' && form.discountValue <= 0) {
        return setError('Discount amount must be greater than 0 ETB.');
      }
      if (form.discountType === 'override-price' && form.discountValue < 0) {
        return setError('Override price cannot be negative.');
      }
    } else if (form.tiers.length === 0) {
      return setError('Add at least one discount tier.');
    }

    setSaving(true);
    try {
      await savePromotion({
        ...form,
        id: form.id || uid('PR').toUpperCase(),
        name: form.name.trim(),
        dailyStartTime: startTime,
        dailyEndTime: endTime,
      });
      setEditing(null);
      setForm(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save promotion.');
    } finally {
      setSaving(false);
    }
  };

  const setTier = (id: string, patch: Partial<DiscountTier>) => {
    if (!form) return;
    setForm((prev) => prev ? { ...prev, tiers: prev.tiers.map((t) => (t.id === id ? { ...t, ...patch } : t)) } : prev);
  };

  const setRule = (id: string, patch: Partial<PromotionRule>) => {
    if (!form) return;
    setForm((prev) => prev ? { ...prev, rules: prev.rules.map((r) => (r.id === id ? { ...r, ...patch } : r)) } : prev);
  };

  return (
    <div className="space-y-5">
      <PageHeader
        title="Promotions & Challenges"
        description="Configure customer discounts, Happy Hour flash windows, bundle campaigns, and reseller sales challenges."
        actions={
          tab === 'discounts' ? (
            <button type="button" className="btn-primary w-full sm:w-auto" onClick={openNew}>
              <Plus size={16} /> Create promotion
            </button>
          ) : undefined
        }
      />

      <div className="grid grid-cols-2 sm:inline-flex rounded-lg border border-edge bg-surface p-1 w-full sm:w-fit gap-1">
        <button
          type="button"
          className={cn(
            'px-3 sm:px-4 h-9 rounded-md text-xs sm:text-sm font-medium transition-colors flex items-center justify-center gap-1.5 whitespace-nowrap',
            tab === 'discounts' ? 'bg-primary text-primary-fg' : 'text-ink-secondary hover:text-ink',
          )}
          onClick={() => setTab('discounts')}
        >
          <Tag size={14} /> Discounts &amp; Happy Hour ({promotions.length})
        </button>
        <button
          type="button"
          className={cn(
            'px-3 sm:px-4 h-9 rounded-md text-xs sm:text-sm font-medium transition-colors flex items-center justify-center gap-1.5 whitespace-nowrap',
            tab === 'challenges' ? 'bg-primary text-primary-fg' : 'text-ink-secondary hover:text-ink',
          )}
          onClick={() => setTab('challenges')}
        >
          <Trophy size={14} /> Sales Challenges ({challenges.length})
        </button>
      </div>

      {tab === 'challenges' ? (
        <ChallengesManager />
      ) : promotions.length === 0 ? (
        <div className="card">
          <EmptyState
            icon={<Megaphone size={28} />}
            title="No promotions yet"
            description="Create a Happy Hour flash deal, source-tag discount, multi-product bundle, or bulk incentive."
          />
        </div>
      ) : (
        <div className="grid md:grid-cols-2 gap-4">
          {promotions.map((p) => {
            const isHappyHour = Boolean(p.dailyStartTime && p.dailyEndTime);
            const liveNow = p.isLiveNow ?? p.active;
            return (
              <div key={p.id} className="card p-4 sm:p-5 flex flex-col min-w-0">
                <div className="flex flex-wrap items-start justify-between gap-2.5">
                  <div className="min-w-0 flex-1">
                    <h3 className="font-semibold text-ink break-words">{p.name}</h3>
                    <p className="text-xs text-ink-muted mt-0.5">
                      {formatDate(p.startDate)} – {formatDate(p.endDate)}
                      {isHappyHour ? ` · ${p.dailyStartTime}–${p.dailyEndTime} daily` : ''}
                    </p>
                  </div>
                  <div className="flex flex-wrap sm:flex-col items-end gap-1.5 shrink-0">
                    {!p.active ? (
                      <Badge tone="gray">Paused</Badge>
                    ) : liveNow ? (
                      <Badge tone="green">Live now</Badge>
                    ) : (
                      <Badge tone="amber"><Clock size={11} /> Outside window</Badge>
                    )}
                    {isHappyHour && (
                      <Badge tone="amber"><Flame size={11} /> Happy Hour</Badge>
                    )}
                    <Badge tone={p.audience === 'customer-discount' ? 'green' : p.audience === 'reseller-incentive' ? 'blue' : 'amber'}>
                      {p.audience === 'customer-discount'
                        ? 'Customer discount'
                        : p.audience === 'reseller-incentive'
                        ? 'Reseller incentive'
                        : 'Owner reduction'}
                    </Badge>
                  </div>
                </div>

                {p.description && <p className="text-sm text-ink-secondary mt-3 leading-relaxed break-words">{p.description}</p>}

                <div className="mt-3 flex flex-wrap gap-1.5">
                  {p.matchingProductCount !== undefined && (
                    <Badge tone="gray">{p.matchingProductCount} item{p.matchingProductCount === 1 ? '' : 's'} matched</Badge>
                  )}
                  {p.categories.map((c) => <Badge key={`c-${c}`} tone="violet">{c}</Badge>)}
                  {(p.brands ?? []).map((b) => <Badge key={`b-${b}`} tone="blue">Brand: {b}</Badge>)}
                  {(p.tags ?? []).map((t) => <Badge key={`t-${t}`} tone="violet">{t}</Badge>)}
                  {(p.scope === 'single-product' || p.scope === 'products') &&
                    p.productIds.map((id) => {
                      const prod = products.find((x) => x.id === id);
                      return <Badge key={id} tone="violet">{prod ? `${prod.name} (${prod.code})` : id}</Badge>;
                    })}
                </div>

                {p.scope === 'custom-bundle' && p.rules.length > 0 ? (
                  <div className="mt-4 rounded-lg bg-surface-muted border border-edge p-3">
                    <p className="text-xs font-medium text-ink-muted mb-2">Custom bundle rules ({p.rules.length})</p>
                    <ul className="space-y-1 text-sm">
                      {p.rules.map((r) => {
                        const label =
                          r.targetType === 'product'
                            ? r.productName || products.find((x) => x.id === r.productId)?.name || 'Product'
                            : r.targetType === 'category'
                            ? `Category: ${r.category}`
                            : r.targetType === 'brand'
                            ? `Brand: ${r.brand}`
                            : `Tag: ${r.sourceTag}`;
                        return (
                          <li key={r.id} className="flex justify-between gap-2">
                            <span className="text-ink-secondary truncate">{label}</span>
                            <span className="font-semibold text-accent shrink-0">{formatRuleSummary(r.discountType, r.discountValue)}</span>
                          </li>
                        );
                      })}
                    </ul>
                  </div>
                ) : p.audience === 'customer-discount' && p.discountType !== 'none' ? (
                  <div className="mt-4 rounded-lg bg-accent-soft border border-accent-border px-3 py-2.5 flex items-center justify-between gap-2 text-sm">
                    <span className="text-ink-secondary">Pricing rule</span>
                    <span className="font-bold text-accent">{formatRuleSummary(p.discountType, p.discountValue)}</span>
                  </div>
                ) : (
                  <div className="mt-4 rounded-lg bg-surface-muted border border-edge p-3">
                    <p className="text-xs font-medium text-ink-muted mb-2">Discount tiers {p.perItem ? '(per item)' : '(on total)'}, min {p.minQuantity} items</p>
                    <ul className="space-y-1 text-sm">
                      {p.tiers.map((t) => (
                        <li key={t.id} className="flex justify-between gap-2">
                          <span className="text-ink-secondary">{t.minQty}{t.maxQty ? `–${t.maxQty}` : '+'} items</span>
                          <span className="font-semibold text-ink">{t.discount} ETB off</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}

                <div className="mt-4 pt-3 border-t border-edge flex flex-wrap justify-between items-center gap-2">
                  <button
                    type="button"
                    className="btn-ghost btn-sm"
                    onClick={() => void savePromotion({ ...p, active: !p.active })}
                  >
                    {p.active ? 'Pause' : 'Activate'}
                  </button>
                  <div className="flex gap-2">
                    <button type="button" className="btn-ghost btn-sm text-danger hover:bg-danger-soft" onClick={() => setDeleteTarget(p)}><Trash2 size={14} /> Delete</button>
                    <button type="button" className="btn-secondary btn-sm" onClick={() => openEdit(p)}>Edit</button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      <Dialog
        open={!!editing}
        onClose={() => { if (!saving) { setEditing(null); setForm(null); } }}
        closeDisabled={saving}
        title={form?.id ? 'Edit promotion' : 'Create promotion'}
        description="Configure Happy Hour flash discounts, category/source-tag sales, custom bundles, or bulk tiers."
        wide
        footer={
          <FormActions>
            <button type="button" className="btn-secondary" disabled={saving} onClick={() => { setEditing(null); setForm(null); }}>Cancel</button>
            <button type="button" className="btn-primary" disabled={saving} onClick={() => void submit()}><Save size={15} /> {saving ? 'Saving...' : 'Save promotion'}</button>
          </FormActions>
        }
      >
        {form && (
          <div className="space-y-4">
            <div className="flex items-center justify-between gap-2 rounded-lg border border-edge bg-surface-muted px-3.5 py-2.5">
              <div>
                <p className="text-sm font-medium text-ink">Promotion active</p>
                <p className="text-xs text-ink-muted">Pause anytime without losing configuration or history.</p>
              </div>
              <input
                type="checkbox"
                className="w-4 h-4 accent-primary"
                checked={form.active}
                onChange={(e) => setForm({ ...form, active: e.target.checked })}
              />
            </div>

            <Field label="Campaign name *">
              <input
                className="input"
                value={form.name}
                onChange={(e) => setForm((prev) => prev ? { ...prev, name: e.target.value } : prev)}
                placeholder="e.g. Arabic Perfumes Flash Hour / Flat 4500 Watches"
              />
            </Field>

            <Field label="Description (optional)">
              <textarea
                className="input min-h-[60px] py-2"
                value={form.description}
                onChange={(e) => setForm((prev) => prev ? { ...prev, description: e.target.value } : prev)}
              />
            </Field>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <Field label="Campaign mode *">
                <select
                  className="input"
                  value={form.audience}
                  onChange={(e) => {
                    const nextAud = e.target.value as PromotionAudience;
                    setForm((prev) => {
                      if (!prev) return prev;
                      return {
                        ...prev,
                        audience: nextAud,
                        discountType: nextAud === 'customer-discount'
                          ? (prev.discountType === 'none' ? 'fixed-off' : prev.discountType)
                          : 'none',
                        scope: nextAud !== 'customer-discount' && prev.scope === 'custom-bundle'
                          ? 'products'
                          : prev.scope,
                      };
                    });
                  }}
                >
                  <option value="customer-discount">Customer Discount / Happy Hour</option>
                  <option value="reseller-incentive">Reseller Bonus Tiers (Bulk Qty)</option>
                  <option value="owner-price-reduction">Owner Cost Reduction Tiers</option>
                </select>
              </Field>
              <Field label="Target scope *">
                <select
                  className="input"
                  value={form.scope}
                  onChange={(e) => {
                    const nextScope = e.target.value as PromotionScope;
                    setForm((prev) => {
                      if (!prev) return prev;
                      return {
                        ...prev,
                        scope: nextScope,
                        productIds: nextScope === 'single-product' ? prev.productIds.slice(0, 1) : prev.productIds,
                      };
                    });
                  }}
                >
                  <option value="categories">Category / Brand / Source Tag</option>
                  <option value="single-product">Single product</option>
                  <option value="products">Multiple specific products</option>
                  {form.audience === 'customer-discount' && (
                    <option value="custom-bundle">Custom bundle (mixed rules)</option>
                  )}
                </select>
              </Field>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <Field label="Start date"><input className="input" type="date" value={form.startDate} onChange={(e) => setForm((prev) => prev ? { ...prev, startDate: e.target.value } : prev)} /></Field>
              <Field label="End date"><input className="input" type="date" value={form.endDate} onChange={(e) => setForm((prev) => prev ? { ...prev, endDate: e.target.value } : prev)} /></Field>
            </div>

            <div className="rounded-xl border border-edge bg-surface-muted/60 p-3.5 space-y-3">
              <label className="flex items-center justify-between gap-2 cursor-pointer">
                <div className="flex items-center gap-2 text-sm font-medium text-ink">
                  <Flame size={15} className="text-warning shrink-0" />
                  <span>Happy Hour time-of-day window</span>
                </div>
                <input
                  type="checkbox"
                  className="w-4 h-4 accent-primary"
                  checked={happyHourEnabled}
                  onChange={(e) => {
                    const on = e.target.checked;
                    setHappyHourEnabled(on);
                    setForm((prev) => prev ? {
                      ...prev,
                      dailyStartTime: on ? (prev.dailyStartTime || '10:45') : null,
                      dailyEndTime: on ? (prev.dailyEndTime || '11:30') : null,
                    } : prev);
                  }}
                />
              </label>
              {happyHourEnabled && (
                <div className="grid grid-cols-2 gap-3 pt-1">
                  <Field label="Daily start time *">
                    <input
                      type="time"
                      className="input h-10 text-sm"
                      value={form.dailyStartTime ?? '10:45'}
                      onChange={(e) => setForm((prev) => prev ? { ...prev, dailyStartTime: e.target.value } : prev)}
                    />
                  </Field>
                  <Field label="Daily end time *">
                    <input
                      type="time"
                      className="input h-10 text-sm"
                      value={form.dailyEndTime ?? '11:30'}
                      onChange={(e) => setForm((prev) => prev ? { ...prev, dailyEndTime: e.target.value } : prev)}
                    />
                  </Field>
                </div>
              )}
            </div>

            {form.scope === 'categories' && (
              <div className="rounded-xl border border-edge bg-surface-muted/40 p-3.5 space-y-3">
                <div>
                  <span className="label">Categories</span>
                  <div className="flex flex-wrap gap-1.5">
                    {availableCategories.map((c) => {
                      const on = form.categories.includes(c);
                      return (
                        <button
                          key={c}
                          type="button"
                          className={cn(
                            'rounded-full border px-3 py-1 text-xs font-medium transition-colors',
                            on ? 'bg-primary text-primary-fg border-primary' : 'bg-surface text-ink-secondary border-edge',
                          )}
                          onClick={() => setForm((prev) => prev ? { ...prev, categories: toggleArr(prev.categories, c) as ProductCategory[] } : prev)}
                        >
                          {c}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div>
                  <span className="label">Source / Collection Tags (Turkey, Arabic, Original, Ibraq, Outsourced...)</span>
                  <div className="flex flex-wrap gap-1.5 mb-2">
                    {Array.from(new Set([...promotionTargetingOptions.tags, ...(form.tags ?? [])])).map((t) => {
                      const on = (form.tags ?? []).some((x) => x.toLowerCase() === t.toLowerCase());
                      return (
                        <button
                          key={t}
                          type="button"
                          className={cn(
                            'rounded-full border px-3 py-1 text-xs font-medium transition-colors',
                            on ? 'bg-primary text-primary-fg border-primary' : 'bg-surface text-ink-secondary border-edge',
                          )}
                          onClick={() => setForm((prev) => prev ? { ...prev, tags: toggleArr(prev.tags ?? [], t) } : prev)}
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
                        setForm((prev) => prev ? {
                          ...prev,
                          tags: (prev.tags ?? []).some((x) => x.toLowerCase() === clean.toLowerCase()) ? prev.tags : [...(prev.tags ?? []), clean],
                        } : prev);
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
                    {Array.from(new Set([...promotionTargetingOptions.brands, ...(form.brands ?? [])])).map((b) => {
                      const on = (form.brands ?? []).some((x) => x.toLowerCase() === b.toLowerCase());
                      return (
                        <button
                          key={b}
                          type="button"
                          className={cn(
                            'rounded-full border px-3 py-1 text-xs font-medium transition-colors',
                            on ? 'bg-primary text-primary-fg border-primary' : 'bg-surface text-ink-secondary border-edge',
                          )}
                          onClick={() => setForm((prev) => prev ? { ...prev, brands: toggleArr(prev.brands ?? [], b) } : prev)}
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
                        setForm((prev) => prev ? {
                          ...prev,
                          brands: (prev.brands ?? []).some((x) => x.toLowerCase() === clean.toLowerCase()) ? prev.brands : [...(prev.brands ?? []), clean],
                        } : prev);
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
                <span className="label">{form.scope === 'single-product' ? 'Select product *' : 'Products *'}</span>
                <div className="max-h-40 overflow-y-auto rounded-lg border border-edge divide-y divide-edge">
                  {products.map((prod) => {
                    const checked = form.productIds.includes(prod.id);
                    return (
                      <label key={prod.id} className="flex items-center gap-2.5 px-3 py-2 text-sm text-ink cursor-pointer hover:bg-surface-muted">
                        <input
                          type={form.scope === 'single-product' ? 'radio' : 'checkbox'}
                          name="promo-product-pick"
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
                  {products.length === 0 && <p className="p-3 text-xs text-ink-muted">No products available.</p>}
                </div>
              </div>
            )}

            {form.scope === 'custom-bundle' ? (
              <div className="space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="label mb-0">Bundle item/category rules *</span>
                  <button
                    type="button"
                    className="btn-secondary btn-sm"
                    onClick={() => setForm((prev) => prev ? { ...prev, rules: [...prev.rules, defaultRule(products[0]?.id ?? null)] } : prev)}
                  >
                    <Plus size={13} /> Add rule
                  </button>
                </div>
                <div className="space-y-2.5">
                  {form.rules.map((r) => (
                    <div key={r.id} className="rounded-xl border border-edge bg-surface-muted/50 p-3 space-y-2">
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        <select
                          className="input h-9 text-xs"
                          value={r.targetType}
                          onChange={(e) => setRule(r.id, { targetType: e.target.value as PromotionRuleTargetType })}
                        >
                          <option value="product">Specific product</option>
                          <option value="tag">Source tag</option>
                          <option value="category">Category</option>
                          <option value="brand">Brand</option>
                        </select>

                        {r.targetType === 'product' ? (
                          <select
                            className="input h-9 text-xs"
                            value={r.productId ?? ''}
                            onChange={(e) => setRule(r.id, { productId: e.target.value || null })}
                          >
                            <option value="">Select product...</option>
                            {products.map((prod) => (
                              <option key={prod.id} value={prod.id}>{prod.name} ({prod.code})</option>
                            ))}
                          </select>
                        ) : r.targetType === 'category' ? (
                          <select
                            className="input h-9 text-xs"
                            value={r.category}
                            onChange={(e) => setRule(r.id, { category: e.target.value })}
                          >
                            <option value="">Select category...</option>
                            {availableCategories.map((c) => <option key={c} value={c}>{c}</option>)}
                          </select>
                        ) : r.targetType === 'brand' ? (
                          <input
                            className="input h-9 text-xs"
                            value={r.brand}
                            onChange={(e) => setRule(r.id, { brand: e.target.value })}
                            placeholder="Brand name..."
                          />
                        ) : (
                          <select
                            className="input h-9 text-xs"
                            value={r.sourceTag}
                            onChange={(e) => setRule(r.id, { sourceTag: e.target.value })}
                          >
                            <option value="">Select source tag...</option>
                            {promotionTargetingOptions.tags.map((t) => <option key={t} value={t}>{t}</option>)}
                          </select>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        <select
                          className="input h-9 text-xs flex-1 min-w-[140px]"
                          value={r.discountType}
                          onChange={(e) => setRule(r.id, { discountType: e.target.value as PromotionDiscountType })}
                        >
                          <option value="fixed-off">Fixed amount off (ETB)</option>
                          <option value="percent-off">Percentage off (%)</option>
                          <option value="override-price">Flat override price (ETB)</option>
                        </select>
                        <input
                          className="input h-9 text-xs w-28 tabular-nums"
                          type="number"
                          min={0}
                          step="any"
                          value={r.discountValue || ''}
                          onChange={(e) => setRule(r.id, { discountValue: Number(e.target.value) || 0 })}
                          placeholder="Amount"
                        />
                        <button
                          type="button"
                          className="btn-ghost btn-sm text-danger hover:bg-danger-soft shrink-0"
                          onClick={() => setForm((prev) => prev ? { ...prev, rules: prev.rules.filter((x) => x.id !== r.id) } : prev)}
                          aria-label="Remove rule"
                        >
                          <Trash2 size={14} />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            ) : form.audience === 'customer-discount' ? (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 rounded-xl border border-edge bg-surface-muted/40 p-3.5">
                <Field label="Discount rule *">
                  <select
                    className="input"
                    value={form.discountType}
                    onChange={(e) => setForm((prev) => prev ? { ...prev, discountType: e.target.value as PromotionDiscountType } : prev)}
                  >
                    <option value="fixed-off">Fixed Amount Off (-ETB)</option>
                    <option value="percent-off">Percentage Off (-%)</option>
                    <option value="override-price">Fixed Override Price (Flat ETB)</option>
                  </select>
                </Field>
                <Field
                  label={
                    form.discountType === 'percent-off'
                      ? 'Percentage off (%) *'
                      : form.discountType === 'override-price'
                      ? 'Override customer price (ETB) *'
                      : 'Discount amount (ETB off) *'
                  }
                >
                  <input
                    className="input tabular-nums"
                    type="number"
                    min={0}
                    step="any"
                    value={form.discountValue || ''}
                    onChange={(e) => setForm((prev) => prev ? { ...prev, discountValue: Number(e.target.value) || 0 } : prev)}
                    placeholder={form.discountType === 'percent-off' ? '10' : form.discountType === 'override-price' ? '4500' : '500'}
                  />
                </Field>
              </div>
            ) : (
              <>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <Field label="Minimum quantity to qualify">
                    <input className="input" type="number" min={1} value={form.minQuantity} onChange={(e) => setForm((prev) => prev ? { ...prev, minQuantity: Number(e.target.value) } : prev)} />
                  </Field>
                  <Field label="Discount applies to">
                    <select className="input" value={form.perItem ? 'item' : 'total'} onChange={(e) => setForm((prev) => prev ? { ...prev, perItem: e.target.value === 'item' } : prev)}>
                      <option value="total">The order total</option>
                      <option value="item">Each item</option>
                    </select>
                  </Field>
                </div>

                <div>
                  <div className="flex items-center justify-between gap-2 mb-2">
                    <span className="label mb-0">Discount tiers</span>
                    <button type="button" className="btn-secondary btn-sm" onClick={() => setForm((prev) => prev ? { ...prev, tiers: [...prev.tiers, { id: uid('T'), minQty: 1, maxQty: null, discount: 0 }] } : prev)}>
                      <Plus size={13} /> Add tier
                    </button>
                  </div>
                  <div className="space-y-2.5">
                    {form.tiers.map((t) => (
                      <div key={t.id} className="grid grid-cols-[1fr_auto_1fr] sm:flex sm:items-center gap-2 rounded-lg border border-edge bg-surface-muted p-2 sm:border-0 sm:bg-transparent sm:p-0">
                        <input className="input h-9 sm:w-24 text-sm" type="number" min={1} value={t.minQty} onChange={(e) => setTier(t.id, { minQty: Number(e.target.value) })} aria-label="Minimum quantity" placeholder="Min" />
                        <span className="text-xs text-ink-muted self-center text-center">to</span>
                        <input className="input h-9 sm:w-24 text-sm" type="number" min={0} value={t.maxQty ?? ''} placeholder="∞" onChange={(e) => setTier(t.id, { maxQty: e.target.value ? Number(e.target.value) : null })} aria-label="Maximum quantity" />
                        <div className="col-span-3 sm:col-span-1 flex items-center gap-2 flex-1">
                          <span className="text-xs text-ink-muted shrink-0">items →</span>
                          <input className="input h-9 flex-1 sm:w-28 text-sm" type="number" min={0} value={t.discount || ''} onChange={(e) => setTier(t.id, { discount: Number(e.target.value) })} aria-label="Discount" placeholder="ETB off" />
                          <button type="button" className="btn-ghost btn-sm text-danger hover:bg-danger-soft shrink-0" onClick={() => setForm((prev) => prev ? { ...prev, tiers: prev.tiers.filter((x) => x.id !== t.id) } : prev)} aria-label="Remove tier"><Trash2 size={14} /></button>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              </>
            )}

            {error && <p className="alert-error" role="alert">{error}</p>}
          </div>
        )}
      </Dialog>

      <ConfirmDeleteDialog
        open={!!deleteTarget}
        onClose={() => setDeleteTarget(null)}
        title="Delete promotion"
        description={`Delete promotion "${deleteTarget?.name ?? ''}"? Past sales keep their recorded discounts.`}
        confirmLabel="Delete promotion"
        onConfirm={async () => {
          if (deleteTarget) await deletePromotion(deleteTarget.id);
        }}
      />
    </div>
  );
}

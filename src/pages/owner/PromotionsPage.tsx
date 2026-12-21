import React, { useState } from 'react';
import { Megaphone, Plus, Save, Trash2 } from 'lucide-react';
import { useStore } from '@/lib/store';
import { PageHeader, EmptyState } from '@/components/ui';
import { Badge } from '@/components/Badges';
import { ConfirmDeleteDialog, Dialog, Field, FormActions } from '@/components/Dialog';
import { formatDate, uid } from '@/lib/format';
import { PRODUCT_CATEGORIES, type DiscountTier, type ProductCategory, type Promotion, type PromotionAudience } from '@/types';

function defaultTiers(): DiscountTier[] {
  return [
    { id: uid('T'), minQty: 5, maxQty: 6, discount: 150 },
    { id: uid('T'), minQty: 7, maxQty: 10, discount: 300 },
    { id: uid('T'), minQty: 11, maxQty: null, discount: 400 },
  ];
}

export default function PromotionsPage() {
  const { promotions, products, savePromotion, deletePromotion } = useStore();
  const [editing, setEditing] = useState<Promotion | null>(null);
  const [form, setForm] = useState<Promotion | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Promotion | null>(null);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  const openNew = () => {
    setError('');
    const draft: Promotion = {
      id: '',
      name: '',
      description: '',
      startDate: new Date().toISOString().slice(0, 10),
      endDate: new Date(Date.now() + 30 * 86400000).toISOString().slice(0, 10),
      scope: 'categories',
      productIds: [],
      categories: [],
      minQuantity: 5,
      tiers: defaultTiers(),
      perItem: false,
      audience: 'reseller-incentive',
      active: true,
    };
    setForm(draft);
    setEditing(draft);
  };

  const openEdit = (p: Promotion) => {
    setError('');
    setForm({ ...p, tiers: p.tiers.map((t) => ({ ...t })) });
    setEditing(p);
  };

  const submit = async () => {
    if (!form || saving) return;
    if (!form.name.trim()) return setError('Promotion name is required.');
    if (form.tiers.length === 0) return setError('Add at least one discount tier.');
    if (form.scope === 'categories' && form.categories.length === 0) return setError('Pick at least one category.');
    if (form.scope === 'products' && form.productIds.length === 0) return setError('Pick at least one product.');
    setError('');
    setSaving(true);
    try {
      await savePromotion({ ...form, id: form.id || uid('PR').toUpperCase(), name: form.name.trim() });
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

  return (
    <div>
      <PageHeader
        title="Promotions"
        description="Tiered discount campaigns for bulk buyers and reseller incentives."
        actions={
          <button className="btn-primary" onClick={openNew}>
            <Plus size={16} /> Create promotion
          </button>
        }
      />

      {promotions.length === 0 ? (
        <div className="card"><EmptyState icon={<Megaphone size={28} />} title="No promotions yet" description="Create tiered discounts to reward bulk buyers." /></div>
      ) : (
        <div className="grid md:grid-cols-2 gap-4">
          {promotions.map((p) => (
            <div key={p.id} className="card p-4 sm:p-5 flex flex-col min-w-0">
              <div className="flex flex-wrap items-start justify-between gap-2.5">
                <div className="min-w-0 flex-1">
                  <h3 className="font-semibold break-words">{p.name}</h3>
                  <p className="text-xs text-neutral-500 mt-0.5">{formatDate(p.startDate)} – {formatDate(p.endDate)}</p>
                </div>
                <div className="flex flex-wrap sm:flex-col items-end gap-1.5 shrink-0">
                  {p.active ? <Badge tone="green">Active</Badge> : <Badge tone="gray">Ended</Badge>}
                  <Badge tone={p.audience === 'reseller-incentive' ? 'blue' : 'amber'}>
                    {p.audience === 'reseller-incentive' ? 'Reseller incentive' : 'Owner reduction'}
                  </Badge>
                </div>
              </div>
              {p.description && <p className="text-sm text-neutral-600 mt-3 leading-relaxed break-words">{p.description}</p>}
              <div className="mt-3 flex flex-wrap gap-1.5">
                {p.scope === 'categories'
                  ? p.categories.map((c) => <Badge key={c} tone="violet">{c}</Badge>)
                  : p.productIds.map((id) => {
                      const prod = products.find((x) => x.id === id);
                      return <Badge key={id} tone="violet">{prod ? `${prod.name} (${prod.code})` : id}</Badge>;
                    })}
              </div>
              <div className="mt-4 rounded-lg bg-neutral-50 border border-neutral-100 p-3">
                <p className="text-xs font-medium text-neutral-500 mb-2">Discount tiers {p.perItem ? '(per item)' : '(on total)'}, min {p.minQuantity} items</p>
                <ul className="space-y-1 text-sm">
                  {p.tiers.map((t) => (
                    <li key={t.id} className="flex justify-between gap-2">
                      <span className="text-neutral-600">{t.minQty}{t.maxQty ? `–${t.maxQty}` : '+'} items</span>
                      <span className="font-semibold">{t.discount} ETB off</span>
                    </li>
                  ))}
                </ul>
              </div>
              <div className="mt-4 pt-3 border-t border-neutral-100 flex flex-wrap justify-end gap-2">
                <button className="btn-ghost btn-sm text-red-600 hover:bg-red-50" onClick={() => setDeleteTarget(p)}><Trash2 size={14} /> Delete</button>
                <button className="btn-secondary btn-sm" onClick={() => openEdit(p)}>Edit</button>
              </div>
            </div>
          ))}
        </div>
      )}

      <Dialog
        open={!!editing}
        onClose={() => { if (!saving) { setEditing(null); setForm(null); } }}
        title={form?.id ? 'Edit promotion' : 'Create promotion'}
        description="Configure active dates, target products or categories, and tiered discounts."
        wide
        footer={
          <FormActions>
            <button type="button" className="btn-secondary" disabled={saving} onClick={() => { setEditing(null); setForm(null); }}>Cancel</button>
            <button type="button" className="btn-primary" disabled={saving} onClick={() => void submit()}><Save size={15} /> {saving ? 'Saving...' : 'Save promotion'}</button>
          </FormActions>
        }
      >
        {form && (
          <div className="space-y-5">
            <Field label="Promotion name">
              <input className="input" value={form.name} onChange={(e) => setForm((prev) => prev ? { ...prev, name: e.target.value } : prev)} placeholder="e.g. December Multi-Buy Discount" />
            </Field>
            <Field label="Description">
              <textarea className="input min-h-[70px] py-2" value={form.description} onChange={(e) => setForm((prev) => prev ? { ...prev, description: e.target.value } : prev)} />
            </Field>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <Field label="Start date"><input className="input" type="date" value={form.startDate} onChange={(e) => setForm((prev) => prev ? { ...prev, startDate: e.target.value } : prev)} /></Field>
              <Field label="End date"><input className="input" type="date" value={form.endDate} onChange={(e) => setForm((prev) => prev ? { ...prev, endDate: e.target.value } : prev)} /></Field>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <Field label="Applies to">
                <select className="input" value={form.scope} onChange={(e) => setForm((prev) => prev ? { ...prev, scope: e.target.value as Promotion['scope'] } : prev)}>
                  <option value="categories">Whole categories</option>
                  <option value="products">Specific products</option>
                </select>
              </Field>
              <Field label="Promotion type">
                <select className="input" value={form.audience} onChange={(e) => setForm((prev) => prev ? { ...prev, audience: e.target.value as PromotionAudience } : prev)}>
                  <option value="reseller-incentive">Reseller incentive (extra margin)</option>
                  <option value="owner-price-reduction">Reduction on amount payable to owner</option>
                </select>
              </Field>
            </div>
            {form.scope === 'categories' ? (
              <div>
                <span className="label">Categories</span>
                <div className="flex flex-wrap gap-2">
                  {PRODUCT_CATEGORIES.map((c) => {
                    const on = form.categories.includes(c);
                    return (
                      <button
                        key={c}
                        type="button"
                        className={`rounded-full border px-3 py-1.5 text-sm font-medium transition-colors ${on ? 'bg-brand-600 text-white border-brand-600' : 'bg-white text-neutral-600 border-neutral-300 hover:border-brand-400'}`}
                        onClick={() => setForm((prev) => {
                          if (!prev) return prev;
                          const active = prev.categories.includes(c);
                          return { ...prev, categories: active ? prev.categories.filter((x) => x !== c) : [...prev.categories, c as ProductCategory] };
                        })}
                      >
                        {c}
                      </button>
                    );
                  })}
                </div>
              </div>
            ) : (
              <div>
                <span className="label">Products</span>
                <div className="max-h-40 overflow-y-auto rounded-lg border border-neutral-200 divide-y divide-neutral-100">
                  {products.map((prod) => {
                    const checked = form.productIds.includes(prod.id);
                    return (
                      <label key={prod.id} className="flex items-center gap-2.5 px-3 py-2 text-sm cursor-pointer hover:bg-neutral-50">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() =>
                            setForm({
                              ...form,
                              productIds: checked
                                ? form.productIds.filter((x) => x !== prod.id)
                                : [...form.productIds, prod.id],
                            })
                          }
                        />
                        <span className="truncate flex-1">{prod.name}</span>
                        <span className="text-xs font-mono text-neutral-400 shrink-0">{prod.code}</span>
                      </label>
                    );
                  })}
                  {products.length === 0 && <p className="p-3 text-xs text-neutral-400">No products available.</p>}
                </div>
              </div>
            )}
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
                  <div key={t.id} className="grid grid-cols-[1fr_auto_1fr] sm:flex sm:items-center gap-2 rounded-lg border border-neutral-100 bg-neutral-50/50 p-2 sm:border-0 sm:bg-transparent sm:p-0">
                    <input className="input h-9 sm:w-24 text-sm" type="number" min={1} value={t.minQty} onChange={(e) => setTier(t.id, { minQty: Number(e.target.value) })} aria-label="Minimum quantity" placeholder="Min" />
                    <span className="text-xs text-neutral-400 self-center text-center">to</span>
                    <input className="input h-9 sm:w-24 text-sm" type="number" min={0} value={t.maxQty ?? ''} placeholder="∞" onChange={(e) => setTier(t.id, { maxQty: e.target.value ? Number(e.target.value) : null })} aria-label="Maximum quantity" />
                    <div className="col-span-3 sm:col-span-1 flex items-center gap-2 flex-1">
                      <span className="text-xs text-neutral-400 shrink-0">items →</span>
                      <input className="input h-9 flex-1 sm:w-28 text-sm" type="number" min={0} value={t.discount || ''} onChange={(e) => setTier(t.id, { discount: Number(e.target.value) })} aria-label="Discount" placeholder="ETB off" />
                      <button type="button" className="btn-ghost btn-sm text-red-600 shrink-0" onClick={() => setForm((prev) => prev ? { ...prev, tiers: prev.tiers.filter((x) => x.id !== t.id) } : prev)} aria-label="Remove tier"><Trash2 size={14} /></button>
                    </div>
                  </div>
                ))}
              </div>
              <p className="text-xs text-neutral-400 mt-2">Sample: 5–6 items → 150 ETB off, 7–10 items → 300 ETB off, 11+ items → 400 ETB off.</p>
            </div>

            {error && <p className="text-sm text-red-600 bg-red-50 border border-red-200 rounded-lg px-3 py-2">{error}</p>}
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

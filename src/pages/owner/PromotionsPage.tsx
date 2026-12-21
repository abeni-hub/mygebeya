import React, { useState } from 'react';
import { Megaphone, Plus, Save, Trash2 } from 'lucide-react';
import { useStore } from '@/lib/store';
import { PageHeader, EmptyState } from '@/components/ui';
import { Badge } from '@/components/Badges';
import { Dialog, Field } from '@/components/Dialog';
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
  const [error, setError] = useState('');

  const openNew = () => {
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
    setForm({ ...p, tiers: p.tiers.map((t) => ({ ...t })) });
    setEditing(p);
  };

  const submit = () => {
    if (!form) return;
    if (!form.name.trim()) return setError('Promotion name is required.');
    if (form.tiers.length === 0) return setError('Add at least one discount tier.');
    if (form.scope === 'categories' && form.categories.length === 0) return setError('Pick at least one category.');
    if (form.scope === 'products' && form.productIds.length === 0) return setError('Pick at least one product.');
    savePromotion({ ...form, id: form.id || uid('PR').toUpperCase(), name: form.name.trim() });
    setEditing(null);
    setForm(null);
    setError('');
  };

  const setTier = (id: string, patch: Partial<DiscountTier>) => {
    if (!form) return;
    setForm({ ...form, tiers: form.tiers.map((t) => (t.id === id ? { ...t, ...patch } : t)) });
  };

  return (
    <div>
      <PageHeader
        title="Promotions"
        description="Tiered discount configurations. The pre-filled tiers are a sample setup, not a permanent business rule."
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
            <div key={p.id} className="card p-5 flex flex-col">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h3 className="font-semibold">{p.name}</h3>
                  <p className="text-xs text-neutral-500 mt-0.5">{formatDate(p.startDate)} – {formatDate(p.endDate)}</p>
                </div>
                <div className="flex flex-col items-end gap-1.5">
                  {p.active ? <Badge tone="green">Active</Badge> : <Badge tone="gray">Ended</Badge>}
                  <Badge tone={p.audience === 'reseller-incentive' ? 'blue' : 'amber'}>
                    {p.audience === 'reseller-incentive' ? 'Reseller incentive' : 'Owner price reduction'}
                  </Badge>
                </div>
              </div>
              <p className="text-sm text-neutral-600 mt-3 leading-relaxed">{p.description}</p>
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
                    <li key={t.id} className="flex justify-between">
                      <span className="text-neutral-600">{t.minQty}{t.maxQty ? `–${t.maxQty}` : '+'} items</span>
                      <span className="font-semibold">{t.discount} ETB off</span>
                    </li>
                  ))}
                </ul>
              </div>
              <div className="mt-4 pt-3 border-t border-neutral-100 flex justify-end gap-2">
                <button className="btn-ghost btn-sm text-red-600 hover:bg-red-50" onClick={() => deletePromotion(p.id)}><Trash2 size={14} /> Delete</button>
                <button className="btn-secondary btn-sm" onClick={() => openEdit(p)}>Edit</button>
              </div>
            </div>
          ))}
        </div>
      )}

      <Dialog open={!!editing} onClose={() => { setEditing(null); setForm(null); }} title={form?.id ? 'Edit promotion' : 'Create promotion'} description="Sample configuration — preview how tiers will apply." wide>
        {form && (
          <div className="space-y-5">
            <Field label="Promotion name">
              <input className="input" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="e.g. December Multi-Buy Discount" />
            </Field>
            <Field label="Description">
              <textarea className="input min-h-[70px] py-2" value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} />
            </Field>
            <div className="grid sm:grid-cols-2 gap-4">
              <Field label="Start date"><input className="input" type="date" value={form.startDate} onChange={(e) => setForm({ ...form, startDate: e.target.value })} /></Field>
              <Field label="End date"><input className="input" type="date" value={form.endDate} onChange={(e) => setForm({ ...form, endDate: e.target.value })} /></Field>
            </div>
            <div className="grid sm:grid-cols-2 gap-4">
              <Field label="Applies to">
                <select className="input" value={form.scope} onChange={(e) => setForm({ ...form, scope: e.target.value as Promotion['scope'] })}>
                  <option value="categories">Whole categories</option>
                  <option value="products">Specific products</option>
                </select>
              </Field>
              <Field label="Promotion type">
                <select className="input" value={form.audience} onChange={(e) => setForm({ ...form, audience: e.target.value as PromotionAudience })}>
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
                        onClick={() => setForm({ ...form, categories: on ? form.categories.filter((x) => x !== c) : [...form.categories, c as ProductCategory] })}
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
                        <span className="text-xs font-mono text-neutral-400">{prod.code}</span>
                      </label>
                    );
                  })}
                  {products.length === 0 && <p className="p-3 text-xs text-neutral-400">No products available.</p>}
                </div>
              </div>
            )}
            <div className="grid sm:grid-cols-2 gap-4">
              <Field label="Minimum quantity to qualify">
                <input className="input" type="number" min={1} value={form.minQuantity} onChange={(e) => setForm({ ...form, minQuantity: Number(e.target.value) })} />
              </Field>
              <Field label="Discount applies to">
                <select className="input" value={form.perItem ? 'item' : 'total'} onChange={(e) => setForm({ ...form, perItem: e.target.value === 'item' })}>
                  <option value="total">The order total</option>
                  <option value="item">Each item</option>
                </select>
              </Field>
            </div>

            <div>
              <div className="flex items-center justify-between mb-2">
                <span className="label mb-0">Discount tiers</span>
                <button className="btn-secondary btn-sm" onClick={() => form && setForm({ ...form, tiers: [...form.tiers, { id: uid('T'), minQty: 1, maxQty: null, discount: 0 }] })}>
                  <Plus size={13} /> Add tier
                </button>
              </div>
              <div className="space-y-2">
                {form.tiers.map((t) => (
                  <div key={t.id} className="flex items-center gap-2">
                    <input className="input h-9 w-24 text-sm" type="number" min={1} value={t.minQty} onChange={(e) => setTier(t.id, { minQty: Number(e.target.value) })} aria-label="Minimum quantity" />
                    <span className="text-xs text-neutral-400">to</span>
                    <input className="input h-9 w-24 text-sm" type="number" min={0} value={t.maxQty ?? ''} placeholder="∞" onChange={(e) => setTier(t.id, { maxQty: e.target.value ? Number(e.target.value) : null })} aria-label="Maximum quantity" />
                    <span className="text-xs text-neutral-400">items →</span>
                    <input className="input h-9 w-28 text-sm" type="number" min={0} value={t.discount || ''} onChange={(e) => setTier(t.id, { discount: Number(e.target.value) })} aria-label="Discount" placeholder="ETB off" />
                    <button className="btn-ghost btn-sm text-red-600" onClick={() => form && setForm({ ...form, tiers: form.tiers.filter((x) => x.id !== t.id) })} aria-label="Remove tier"><Trash2 size={14} /></button>
                  </div>
                ))}
              </div>
              <p className="text-xs text-neutral-400 mt-2">Sample: 5–6 items → 150 ETB off, 7–10 items → 300 ETB off, 11+ items → 400 ETB off.</p>
            </div>

            {error && <p className="text-sm text-red-600 bg-red-50 border border-red-200 rounded-lg px-3 py-2">{error}</p>}
            <div className="flex justify-end gap-2 pt-2 border-t border-neutral-100">
              <button className="btn-secondary" onClick={() => { setEditing(null); setForm(null); }}>Cancel</button>
              <button className="btn-primary" onClick={submit}><Save size={15} /> Save promotion</button>
            </div>
          </div>
        )}
      </Dialog>
    </div>
  );
}

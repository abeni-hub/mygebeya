import React, { useState } from 'react';
import { Layers, Pencil, Plus, Sparkles, Trash2 } from 'lucide-react';
import { useStore } from '@/lib/store';
import { Dialog, ConfirmDeleteDialog, Field, FormActions } from '@/components/Dialog';
import { Badge } from '@/components/Badges';
import { EmptyState } from '@/components/ui';
import { PRODUCT_CATEGORIES, type ProductOptionGroup } from '@/types';
import { cn } from '@/lib/format';

interface EditableChoice {
  label: string;
  price: number;
  allowCustomPrice: boolean;
  trackedProductId: string;
  trackedQuantityPerUnit: number;
  active: boolean;
}

export function ProductOptionsDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { productOptionGroups, products, saveOptionGroup, deleteOptionGroup, seedDefaultOptionGroups } = useStore();
  const [editing, setEditing] = useState<ProductOptionGroup | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<ProductOptionGroup | null>(null);
  const [seeding, setSeeding] = useState(false);

  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [selectionMode, setSelectionMode] = useState<'single' | 'multiple'>('single');
  const [isRequired, setIsRequired] = useState(false);
  const [allowCustomNote, setAllowCustomNote] = useState(true);
  const [applyToAll, setApplyToAll] = useState(false);
  const [categories, setCategories] = useState<string[]>([]);
  const [productIds, setProductIds] = useState<string[]>([]);
  const [active, setActive] = useState(true);
  const [choices, setChoices] = useState<EditableChoice[]>([
    { label: '', price: 0, allowCustomPrice: false, trackedProductId: '', trackedQuantityPerUnit: 1, active: true },
  ]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const openEditor = (grp: ProductOptionGroup | null) => {
    setEditing(grp);
    setError('');
    if (grp) {
      setName(grp.name);
      setDescription(grp.description);
      setSelectionMode(grp.selectionMode);
      setIsRequired(grp.isRequired);
      setAllowCustomNote(grp.allowCustomNote);
      setApplyToAll(grp.applyToAll);
      setCategories(grp.categories);
      setProductIds(grp.productIds);
      setActive(grp.active);
      setChoices(
        grp.choices.length > 0
          ? grp.choices.map((c) => ({
              label: c.label,
              price: c.price ?? 0,
              allowCustomPrice: Boolean(c.allowCustomPrice),
              trackedProductId: c.trackedProductId ?? '',
              trackedQuantityPerUnit: c.trackedQuantityPerUnit || 1,
              active: c.active,
            }))
          : [{ label: '', price: 0, allowCustomPrice: false, trackedProductId: '', trackedQuantityPerUnit: 1, active: true }],
      );
    } else {
      setName('');
      setDescription('');
      setSelectionMode('single');
      setIsRequired(false);
      setAllowCustomNote(true);
      setApplyToAll(false);
      setCategories(['Watches']);
      setProductIds([]);
      setActive(true);
      setChoices([
        { label: 'Small Watch Box', price: 300, allowCustomPrice: true, trackedProductId: '', trackedQuantityPerUnit: 1, active: true },
        { label: 'Large Watch Box', price: 450, allowCustomPrice: true, trackedProductId: '', trackedQuantityPerUnit: 1, active: true },
        { label: 'Without original box', price: 0, allowCustomPrice: false, trackedProductId: '', trackedQuantityPerUnit: 1, active: true },
      ]);
    }
    setFormOpen(true);
  };

  const toggleCat = (cat: string) => {
    setCategories((prev) => (prev.includes(cat) ? prev.filter((c) => c !== cat) : [...prev, cat]));
  };

  const toggleProduct = (pid: string) => {
    setProductIds((prev) => (prev.includes(pid) ? prev.filter((x) => x !== pid) : [...prev, pid]));
  };

  const submitForm = async () => {
    if (saving) return;
    setError('');
    const validChoices = choices.map((c) => ({ ...c, label: c.label.trim() })).filter((c) => c.label.length > 0);
    if (!name.trim()) return setError('Option group name is required.');
    if (validChoices.length === 0) return setError('Add at least one choice.');
    if (!applyToAll && categories.length === 0 && productIds.length === 0) {
      return setError('Select at least one category, product, or enable "Apply to all products".');
    }

    setSaving(true);
    try {
      await saveOptionGroup({
        id: editing?.id,
        name: name.trim(),
        description: description.trim(),
        selectionMode,
        isRequired,
        allowCustomNote,
        applyToAll,
        categories,
        productIds,
        active,
        choices: validChoices.map((c) => ({
          label: c.label,
          price: Math.max(0, Number(c.price) || 0),
          allowCustomPrice: c.allowCustomPrice,
          trackedProductId: c.trackedProductId || null,
          trackedQuantityPerUnit: c.trackedQuantityPerUnit,
          active: c.active,
        })),
      });
      setFormOpen(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save option group.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <>
      <Dialog
        open={open}
        onClose={onClose}
        title="Packaging & Sale Option Groups"
        description="Reusable box, case, and gift-wrapping selections shown automatically during checkout."
        wide
        footer={
          <FormActions>
            <button type="button" className="btn-secondary" onClick={onClose}>Close</button>
            <button type="button" className="btn-primary" onClick={() => openEditor(null)}>
              <Plus size={15} /> New option group
            </button>
          </FormActions>
        }
      >
        <div className="space-y-4">
          {productOptionGroups.length === 0 ? (
            <EmptyState
              icon={<Layers size={28} />}
              title="No packaging option groups yet"
              description="Create custom box, case, and gift-wrapping rules, or load ready-made templates for Watches, Perfumes, Glasses, and Gift Wrapping."
              action={
                <button
                  type="button"
                  className="btn-primary"
                  disabled={seeding}
                  onClick={async () => {
                    setSeeding(true);
                    try { await seedDefaultOptionGroups(); } finally { setSeeding(false); }
                  }}
                >
                  <Sparkles size={15} /> {seeding ? 'Loading templates...' : 'Load default packaging templates'}
                </button>
              }
            />
          ) : (
            <div className="space-y-3">
              {productOptionGroups.map((grp) => (
                <div key={grp.id} className="rounded-xl border border-edge bg-surface-muted/60 p-3.5 space-y-2">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="font-semibold text-sm text-ink">{grp.name}</span>
                        <Badge tone={grp.active ? 'green' : 'gray'}>{grp.active ? 'Active' : 'Disabled'}</Badge>
                        {grp.isRequired && <Badge tone="amber">Required</Badge>}
                        {grp.applyToAll && <Badge tone="blue">All products</Badge>}
                      </div>
                      {grp.description && <p className="text-xs text-ink-secondary mt-0.5">{grp.description}</p>}
                    </div>
                    <div className="flex gap-1.5 shrink-0">
                      <button type="button" className="btn-secondary btn-sm" onClick={() => openEditor(grp)}>
                        <Pencil size={13} /> Edit
                      </button>
                      <button type="button" className="btn-danger btn-sm" onClick={() => setDeleteTarget(grp)} aria-label={`Delete ${grp.name}`}>
                        <Trash2 size={13} />
                      </button>
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {grp.categories.map((c) => (
                      <Badge key={c} tone="gray">Category: {c}</Badge>
                    ))}
                    {grp.productIds.length > 0 && <Badge tone="gray">{grp.productIds.length} product(s)</Badge>}
                  </div>
                  <div className="flex flex-wrap gap-1.5 pt-1">
                    {grp.choices.map((c) => (
                      <span key={c.id} className="text-xs rounded-md border border-edge bg-surface px-2 py-0.5 text-ink-secondary">
                        {c.label}
                        {c.price > 0 ? ` (+${c.price} ETB)` : ''}
                        {c.allowCustomPrice && c.price === 0 ? ' (custom ETB)' : ''}
                        {c.trackedProductName ? ` · tracks ${c.trackedQuantityPerUnit}× ${c.trackedProductName}` : ''}
                      </span>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </Dialog>

      <Dialog
        open={formOpen}
        onClose={() => !saving && setFormOpen(false)}
        closeDisabled={saving}
        title={editing ? `Edit "${editing.name}"` : 'New packaging option group'}
        description="Choices are saved as a snapshot on every sale without altering product creation."
        wide
        footer={
          <FormActions>
            <button type="button" className="btn-secondary" disabled={saving} onClick={() => setFormOpen(false)}>Cancel</button>
            <button type="button" className="btn-primary" disabled={saving} onClick={() => void submitForm()}>
              {saving ? 'Saving...' : 'Save option group'}
            </button>
          </FormActions>
        }
      >
        <div className="space-y-4">
          <div className="grid sm:grid-cols-2 gap-3">
            <Field label="Option group name *">
              <input className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Watch Packaging" />
            </Field>
            <Field label="Selection mode">
              <select className="input" value={selectionMode} onChange={(e) => setSelectionMode(e.target.value as 'single' | 'multiple')}>
                <option value="single">Single choice (radio)</option>
                <option value="multiple">Multiple choices (checkbox)</option>
              </select>
            </Field>
          </div>

          <Field label="Description (optional)">
            <input className="input" value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Short guidance shown or stored for staff..." />
          </Field>

          <div className="grid sm:grid-cols-2 gap-3">
            <label className="flex items-center gap-2.5 text-sm text-ink rounded-lg border border-edge bg-surface-muted px-3 py-2.5 cursor-pointer">
              <input type="checkbox" className="accent-primary w-4 h-4" checked={isRequired} onChange={(e) => setIsRequired(e.target.checked)} />
              Selection required before completing sale
            </label>
            <label className="flex items-center gap-2.5 text-sm text-ink rounded-lg border border-edge bg-surface-muted px-3 py-2.5 cursor-pointer">
              <input type="checkbox" className="accent-primary w-4 h-4" checked={active} onChange={(e) => setActive(e.target.checked)} />
              Group active in checkout
            </label>
          </div>

          <div className="space-y-2 rounded-xl border border-edge p-3.5">
            <p className="label">Applies to</p>
            <label className="flex items-center gap-2 text-sm text-ink cursor-pointer">
              <input type="checkbox" className="accent-primary w-4 h-4" checked={applyToAll} onChange={(e) => setApplyToAll(e.target.checked)} />
              All products regardless of category
            </label>
            {!applyToAll && (
              <>
                <div>
                  <p className="text-xs text-ink-muted mb-1.5">Categories</p>
                  <div className="flex flex-wrap gap-2">
                    {PRODUCT_CATEGORIES.map((cat) => (
                      <button
                        key={cat}
                        type="button"
                        onClick={() => toggleCat(cat)}
                        className={cn(
                          'px-3 py-1.5 rounded-lg border text-xs font-medium transition-colors',
                          categories.includes(cat) ? 'bg-primary text-primary-fg border-primary' : 'bg-surface border-edge text-ink-secondary',
                        )}
                      >
                        {cat}
                      </button>
                    ))}
                  </div>
                </div>
                {products.length > 0 && (
                  <div className="pt-1">
                    <p className="text-xs text-ink-muted mb-1.5">Or link specific products (optional)</p>
                    <div className="max-h-32 overflow-y-auto grid sm:grid-cols-2 gap-1.5 border border-edge rounded-lg p-2 bg-surface-muted">
                      {products.filter((p) => p.status !== 'sold-out').slice(0, 30).map((p) => (
                        <label key={p.id} className="flex items-center gap-2 text-xs text-ink cursor-pointer truncate">
                          <input
                            type="checkbox"
                            className="accent-primary w-3.5 h-3.5 shrink-0"
                            checked={productIds.includes(p.id)}
                            onChange={() => toggleProduct(p.id)}
                          />
                          <span className="truncate">{p.name}</span>
                        </label>
                      ))}
                    </div>
                  </div>
                )}
              </>
            )}
          </div>

          <div className="space-y-2.5">
            <div className="flex items-center justify-between">
              <p className="label">Available choices *</p>
              <button
                type="button"
                className="btn-secondary btn-sm"
                onClick={() =>
                  setChoices((prev) => [
                    ...prev,
                    { label: '', price: 0, allowCustomPrice: true, trackedProductId: '', trackedQuantityPerUnit: 1, active: true },
                  ])
                }
              >
                <Plus size={13} /> Add choice
              </button>
            </div>
            {choices.map((ch, idx) => (
              <div key={idx} className="rounded-lg border border-edge p-2.5 space-y-2 bg-surface-muted/50">
                <div className="flex gap-2 items-center">
                  <input
                    className="input h-9 flex-1"
                    value={ch.label}
                    onChange={(e) => setChoices((prev) => prev.map((x, i) => (i === idx ? { ...x, label: e.target.value } : x)))}
                    placeholder={`Choice #${idx + 1} (e.g. Small Watch Box)`}
                  />
                  <input
                    className="input h-9 w-24 text-right text-sm tabular-nums"
                    type="number"
                    min={0}
                    step="any"
                    value={ch.price === 0 ? '' : ch.price}
                    onChange={(e) =>
                      setChoices((prev) =>
                        prev.map((x, i) => (i === idx ? { ...x, price: e.target.value === '' ? 0 : Math.max(0, Number(e.target.value) || 0) } : x)),
                      )
                    }
                    placeholder="ETB"
                    aria-label="Default add-on price in ETB"
                    title="Default price added to total sale (ETB)"
                  />
                  {choices.length > 1 && (
                    <button
                      type="button"
                      className="btn-ghost btn-sm text-danger shrink-0"
                      onClick={() => setChoices((prev) => prev.filter((_, i) => i !== idx))}
                      aria-label="Remove choice"
                    >
                      <Trash2 size={14} />
                    </button>
                  )}
                </div>
                <label className="flex items-center gap-2 text-xs text-ink-secondary cursor-pointer">
                  <input
                    type="checkbox"
                    className="accent-primary w-3.5 h-3.5"
                    checked={ch.allowCustomPrice}
                    onChange={(e) =>
                      setChoices((prev) => prev.map((x, i) => (i === idx ? { ...x, allowCustomPrice: e.target.checked } : x)))
                    }
                  />
                  Show editable ETB price input during sale (for variable pricing like gift wrapping)
                </label>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  <select
                    className="input h-8 text-xs sm:col-span-2"
                    value={ch.trackedProductId}
                    onChange={(e) => setChoices((prev) => prev.map((x, i) => (i === idx ? { ...x, trackedProductId: e.target.value } : x)))}
                  >
                    <option value="">No inventory deduction (label snapshot only)</option>
                    {products.filter((p) => p.stockMode === 'exact').map((p) => (
                      <option key={p.id} value={p.id}>Deduct SKU: {p.name} ({p.code})</option>
                    ))}
                  </select>
                  {ch.trackedProductId && (
                    <input
                      className="input h-8 text-xs"
                      type="number"
                      min={1}
                      value={ch.trackedQuantityPerUnit}
                      onChange={(e) =>
                        setChoices((prev) => prev.map((x, i) => (i === idx ? { ...x, trackedQuantityPerUnit: Math.max(1, Number(e.target.value)) } : x)))
                      }
                      aria-label="Packaging units deducted per item"
                      title="Units deducted per sold item"
                    />
                  )}
                </div>
              </div>
            ))}
          </div>

          {error && <p className="alert-error" role="alert">{error}</p>}
        </div>
      </Dialog>

      <ConfirmDeleteDialog
        open={!!deleteTarget}
        onClose={() => setDeleteTarget(null)}
        title="Delete packaging option group"
        description={`Delete "${deleteTarget?.name ?? ''}"? Past sales keep their saved packaging snapshots unchanged.`}
        confirmLabel="Delete group"
        onConfirm={async () => {
          if (deleteTarget) await deleteOptionGroup(deleteTarget.id);
        }}
      />
    </>
  );
}

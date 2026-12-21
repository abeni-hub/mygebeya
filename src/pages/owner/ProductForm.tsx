import React, { useEffect, useMemo, useState } from 'react';
import type { Product, ProductCategory, StockMode } from '@/types';
import { PRODUCT_CATEGORIES } from '@/types';
import { Dialog, Field, FormActions, FormSection } from '@/components/Dialog';
import { ImageUploadGallery } from '@/components/ImageUploadGallery';
import { uid } from '@/lib/format';
import { generateProductCode, findSimilarProducts, productTitle } from '@/lib/product';
import { useStore } from '@/lib/store';
import { AlertTriangle } from 'lucide-react';

const BLANK = {
  name: '',
  brand: '',
  newBrand: '',
  model: '',
  variant: '',
  barcode: '',
  description: '',
  category: 'Watches' as ProductCategory,
  photos: [] as Product['photos'],
  wholesalePrice: 0,
  points: 0,
  quantity: 0,
  branchId: '',
  perBranch: {} as Record<string, number>,
  stockMode: 'exact' as StockMode,
  status: 'available' as Product['status'],
};

export const SAMPLE_PHOTOS = [
  { url: 'https://images.pexels.com/photos/8839887/pexels-photo-8839887.jpeg?auto=compress&cs=tinysrgb&h=650&w=940', alt: 'Black wristwatch' },
  { url: 'https://images.pexels.com/photos/9561297/pexels-photo-9561297.jpeg?auto=compress&cs=tinysrgb&h=650&w=940', alt: 'Rose gold watch' },
  { url: 'https://images.pexels.com/photos/14312717/pexels-photo-14312717.jpeg?auto=compress&cs=tinysrgb&h=650&w=940', alt: 'Roman numeral watch' },
  { url: 'https://images.pexels.com/photos/9261531/pexels-photo-9261531.jpeg?auto=compress&cs=tinysrgb&h=650&w=940', alt: 'Watch and jewelry' },
  { url: 'https://images.pexels.com/photos/28977357/pexels-photo-28977357.jpeg?auto=compress&cs=tinysrgb&h=650&w=940', alt: 'Chronograph on black' },
  { url: 'https://images.pexels.com/photos/11638635/pexels-photo-11638635.jpeg?auto=compress&cs=tinysrgb&h=650&w=940', alt: 'Silver chronograph' },
  { url: 'https://images.pexels.com/photos/13273980/pexels-photo-13273980.jpeg?auto=compress&cs=tinysrgb&h=650&w=940', alt: 'Chronograph brown strap' },
  { url: 'https://images.pexels.com/photos/13273982/pexels-photo-13273982.jpeg?auto=compress&cs=tinysrgb&h=650&w=940', alt: 'Watch on stone' },
  { url: 'https://images.pexels.com/photos/12835319/pexels-photo-12835319.jpeg?auto=compress&cs=tinysrgb&h=650&w=940', alt: 'Gold automatic watch' },
  { url: 'https://images.pexels.com/photos/36339051/pexels-photo-36339051.jpeg?auto=compress&cs=tinysrgb&h=650&w=940', alt: 'Black perfume bottle' },
  { url: 'https://images.pexels.com/photos/22589350/pexels-photo-22589350.jpeg?auto=compress&cs=tinysrgb&h=650&w=940', alt: 'Rose perfume' },
  { url: 'https://images.pexels.com/photos/12456259/pexels-photo-12456259.jpeg?auto=compress&cs=tinysrgb&h=650&w=940', alt: 'Golden perfume' },
  { url: 'https://images.pexels.com/photos/32677205/pexels-photo-32677205.jpeg?auto=compress&cs=tinysrgb&h=650&w=940', alt: 'Aviator sunglasses' },
  { url: 'https://images.pexels.com/photos/10237074/pexels-photo-10237074.jpeg?auto=compress&cs=tinysrgb&h=650&w=940', alt: 'Cat-eye sunglasses' },
  { url: 'https://images.pexels.com/photos/27046143/pexels-photo-27046143.jpeg?auto=compress&cs=tinysrgb&h=650&w=940', alt: 'Leather handbags' },
  { url: 'https://images.pexels.com/photos/27174573/pexels-photo-27174573.jpeg?auto=compress&cs=tinysrgb&h=650&w=940', alt: 'Brown handbag' },
  { url: 'https://images.pexels.com/photos/27204287/pexels-photo-27204287.jpeg?auto=compress&cs=tinysrgb&h=650&w=940', alt: 'Crossbody bag' },
];

export function ProductFormDialog({
  open,
  onClose,
  initial,
  onSave,
}: {
  open: boolean;
  onClose: () => void;
  initial: Product | null;
  onSave: (p: Product) => Promise<void> | void;
}) {
  const { products, branches } = useStore();
  const activeBranches = useMemo(() => branches.filter((b) => b.active), [branches]);
  const defaultBranchId = activeBranches[0]?.id ?? branches[0]?.id ?? '';
  const brands = useMemo(() => Array.from(new Set(products.map((p) => p.brand))).sort((a, b) => a.localeCompare(b)), [products]);
  const [form, setForm] = useState({ ...BLANK });
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    setError('');
    if (initial) {
      const perBranch = Object.fromEntries(
        branches.map((b) => [b.id, initial.branchStock.find((x) => x.branchId === b.id)?.quantity ?? 0]),
      );
      setForm({
        name: initial.name,
        brand: initial.brand,
        newBrand: '',
        model: initial.model ?? '',
        variant: initial.variant ?? '',
        barcode: initial.barcode ?? '',
        description: initial.description,
        category: initial.category,
        photos: initial.photos.map((ph) => ({ ...ph })),
        wholesalePrice: initial.wholesalePrice,
        points: initial.points,
        quantity: initial.quantity ?? 0,
        branchId: initial.branchStock[0]?.branchId ?? defaultBranchId,
        perBranch,
        stockMode: initial.stockMode,
        status: initial.status,
      });
    } else {
      setForm({ ...BLANK, branchId: defaultBranchId, perBranch: {} });
    }
  }, [open, initial, branches, defaultBranchId]);

  const set = <K extends keyof typeof BLANK>(key: K, value: (typeof BLANK)[K]) => {
    setForm((f) => ({ ...f, [key]: value }));
  };

  const effectiveBrand = form.brand === '__new__' ? form.newBrand.trim() : form.brand;

  const similar = useMemo(
    () => findSimilarProducts(products, { brand: effectiveBrand, model: form.model, variant: form.variant, excludeId: initial?.id }),
    [products, effectiveBrand, form.model, form.variant, initial?.id],
  );

  const codePreview = useMemo(
    () => (initial?.code ? initial.code : effectiveBrand ? generateProductCode(effectiveBrand) : ''),
    [initial?.code, effectiveBrand],
  );

  const submit = async () => {
    if (saving) return;
    if (!form.name.trim()) return setError('Product name is required.');
    if (!effectiveBrand) return setError('Brand is required — pick an existing one or create a new brand.');
    if (form.wholesalePrice <= 0) return setError('Owner wholesale price must be greater than zero.');
    if (form.photos.length === 0) return setError('Add at least one product photo.');

    const nextBranchStock =
      form.stockMode !== 'exact'
        ? []
        : initial
          ? Object.entries(form.perBranch).map(([branchId, quantity]) => ({ branchId, quantity: Math.max(0, Number(quantity) || 0) }))
          : form.branchId
            ? [{ branchId: form.branchId, quantity: Math.max(0, Number(form.quantity ?? 0)) }]
            : [];

    const totalQty =
      form.stockMode === 'exact'
        ? nextBranchStock.reduce((sum, x) => sum + x.quantity, 0)
        : null;

    const brand = effectiveBrand;
    const model = form.model.trim();
    const product: Product = {
      id: initial?.id ?? uid('PRD').toUpperCase(),
      name: form.name.trim(),
      brand,
      model: model || undefined,
      variant: form.variant.trim() || undefined,
      code: initial?.code ?? generateProductCode(brand),
      barcode: form.barcode.trim() || undefined,
      description: form.description.trim() || 'No description provided.',
      category: form.category,
      photos: form.photos,
      wholesalePrice: Number(form.wholesalePrice),
      points: Number(form.points) || 0,
      quantity: totalQty,
      branchStock: nextBranchStock,
      stockMode: form.stockMode,
      status: form.stockMode === 'exact' && totalQty === 0 ? 'sold-out' : form.status,
      createdAt: initial?.createdAt || new Date().toISOString(),
    };
    setError('');
    setSaving(true);
    try {
      await onSave(product);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save product.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog
      open={open}
      onClose={() => !saving && onClose()}
      title={initial ? 'Edit product' : 'Add product'}
      description="Register each sellable product separately. Optional fields can be left empty."
      wide
      footer={
        <FormActions>
          <button type="button" className="btn-secondary" disabled={saving} onClick={onClose}>
            Cancel
          </button>
          <button type="button" className="btn-primary" disabled={saving} onClick={() => void submit()}>
            {saving ? 'Saving...' : initial ? 'Save changes' : 'Add product'}
          </button>
        </FormActions>
      }
    >
      <div className="space-y-5">
        <FormSection title="Product identity" description="Brand, model, variant, and reseller catalog title.">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <Field label="Brand *" hint="Pick an existing brand or create a new one.">
              <select className="input" value={form.brand} onChange={(e) => set('brand', e.target.value)}>
                <option value="">Select brand...</option>
                {brands.map((b) => (
                  <option key={b} value={b}>{b}</option>
                ))}
                <option value="__new__">+ Create new brand</option>
              </select>
            </Field>
            <Field label="Category">
              <select className="input" value={form.category} onChange={(e) => set('category', e.target.value as ProductCategory)}>
                {PRODUCT_CATEGORIES.map((c) => (
                  <option key={c} value={c}>{c}</option>
                ))}
              </select>
            </Field>
            {form.brand === '__new__' && (
              <Field label="New brand name *">
                <input className="input" value={form.newBrand} onChange={(e) => set('newBrand', e.target.value)} placeholder="e.g. Casio" />
              </Field>
            )}
            <Field label="Model (optional)" hint="Leave empty if the official model is unknown.">
              <input className="input" value={form.model} onChange={(e) => set('model', e.target.value)} placeholder="e.g. Grant Chronograph" />
            </Field>
            <Field label="Variant (optional)" hint="Colour, size, or distinguishing style.">
              <input className="input" value={form.variant} onChange={(e) => set('variant', e.target.value)} placeholder="e.g. Black, 42mm" />
            </Field>
          </div>

          <Field label="Catalog name *" hint="Visible to resellers when browsing and selling.">
            <input className="input" value={form.name} onChange={(e) => set('name', e.target.value)} placeholder="e.g. Fossil Grant Chronograph" />
          </Field>

          <Field label="Description (optional)">
            <textarea className="input min-h-[76px] py-2" value={form.description} onChange={(e) => set('description', e.target.value)} placeholder="Short description resellers can share with customers..." />
          </Field>
        </FormSection>

        <FormSection title="Product photos *" description="Select a primary image, reorder angles, or add new photos.">
          <ImageUploadGallery
            photos={form.photos}
            onChange={(next) => set('photos', next)}
            samplePhotos={SAMPLE_PHOTOS}
            showAnglePicker
          />
        </FormSection>

        <FormSection title="Pricing & rewards">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <Field label="Owner wholesale price (ETB) *" hint="Amount a reseller pays per unit.">
              <input className="input" type="number" min={0} value={form.wholesalePrice || ''} onChange={(e) => set('wholesalePrice', Number(e.target.value))} placeholder="e.g. 4500" />
            </Field>
            <Field label="Reward points per unit" hint="Points earned per unit sold.">
              <input className="input" type="number" min={0} value={form.points || ''} onChange={(e) => set('points', Number(e.target.value))} placeholder="e.g. 3" />
            </Field>
          </div>
        </FormSection>

        <FormSection title="Inventory & branches">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <Field label="Stock tracking mode" hint="Availability-only hides exact counts from resellers.">
              <select className="input" value={form.stockMode} onChange={(e) => set('stockMode', e.target.value as StockMode)}>
                <option value="exact">Exact quantity tracking</option>
                <option value="availability-only">Availability only (quantity unknown)</option>
              </select>
            </Field>
            {form.stockMode !== 'exact' ? (
              <Field label="Availability status">
                <select className="input" value={form.status} onChange={(e) => set('status', e.target.value as Product['status'])}>
                  <option value="available">Available</option>
                  <option value="sold-out">Sold out</option>
                </select>
              </Field>
            ) : !initial ? (
              <>
                <Field label="Initial quantity">
                  <input className="input" type="number" min={0} value={form.quantity ?? 0} onChange={(e) => set('quantity', Number(e.target.value))} />
                </Field>
                <Field label="Initial branch" hint="Which branch holds this stock.">
                  <select className="input" value={form.branchId} onChange={(e) => set('branchId', e.target.value)}>
                    {activeBranches.map((b) => (
                      <option key={b.id} value={b.id}>{b.name}</option>
                    ))}
                  </select>
                </Field>
              </>
            ) : null}
          </div>

          {initial && form.stockMode === 'exact' && branches.length > 0 && (
            <div className="rounded-lg border border-neutral-200 p-3 space-y-2.5 bg-neutral-50/50">
              <p className="text-xs font-medium text-neutral-600">Quantity per branch (changes log stock movements automatically)</p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {branches.map((b) => (
                  <div key={b.id} className="flex items-center gap-2 bg-white rounded-lg border border-neutral-200 px-3 py-1.5">
                    <span className="text-sm text-neutral-700 flex-1 min-w-0 truncate">{b.name}</span>
                    <input
                      className="input h-8 w-20 text-sm text-right"
                      type="number"
                      min={0}
                      value={form.perBranch[b.id] ?? 0}
                      onChange={(e) =>
                        set('perBranch', {
                          ...form.perBranch,
                          [b.id]: Math.max(0, Number(e.target.value)),
                        })
                      }
                      aria-label={`Quantity at ${b.name}`}
                    />
                  </div>
                ))}
              </div>
            </div>
          )}
        </FormSection>

        <FormSection title="Catalog identifiers">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <Field label="Product code" hint={initial ? 'Existing SKU code.' : 'Generated automatically when saved.'}>
              <input className="input font-mono text-sm" value={codePreview} disabled placeholder="Generated automatically" />
            </Field>
            <Field label="Manufacturer barcode (optional)">
              <input className="input font-mono text-sm" value={form.barcode} onChange={(e) => set('barcode', e.target.value)} placeholder="e.g. 7612345678900" />
            </Field>
          </div>
        </FormSection>

        {similar.length > 0 && (
          <div className="rounded-lg border border-amber-200 bg-amber-50 px-3.5 py-3">
            <p className="text-sm font-medium text-amber-800 flex items-center gap-2">
              <AlertTriangle size={15} className="shrink-0" /> Possible duplicates found
            </p>
            <p className="text-xs text-amber-700 mt-1 break-words">
              You already have {similar.length} similar listing{similar.length > 1 ? 's' : ''} under {effectiveBrand}:{' '}
              {similar.map((s) => productTitle(s) + (s.variant ? ` (${s.variant})` : '')).join(', ')}. Saving creates a separate listing.
            </p>
          </div>
        )}

        {error && (
          <p className="text-sm text-red-600 bg-red-50 border border-red-200 rounded-lg px-3 py-2">{error}</p>
        )}
      </div>
    </Dialog>
  );
}

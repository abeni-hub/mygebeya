import React, { useEffect, useMemo, useState } from 'react';
import type { Product, ProductCategory, StockMode } from '@/types';
import { PRODUCT_CATEGORIES } from '@/types';
import { Dialog, Field } from '@/components/Dialog';
import { uid } from '@/lib/format';
import { generateProductCode, findSimilarProducts, productTitle } from '@/lib/product';
import { useStore } from '@/lib/store';
import { AlertTriangle, X, Upload } from 'lucide-react';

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
  stockMode: 'exact' as StockMode,
  status: 'available' as Product['status'],
};

// Sample gallery the user can pick from (simulates uploading photos).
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
  const defaultBranchId = branches[0]?.id ?? '';
  const brands = useMemo(() => Array.from(new Set(products.map((p) => p.brand))).sort((a, b) => a.localeCompare(b)), [products]);
  const [form, setForm] = useState({ ...BLANK });
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (open) {
      setError('');
      if (initial) {
        setForm({
          name: initial.name,
          brand: initial.brand,
          newBrand: '',
          model: initial.model ?? '',
          variant: initial.variant ?? '',
          barcode: initial.barcode ?? '',
          description: initial.description,
          category: initial.category,
          photos: initial.photos,
          wholesalePrice: initial.wholesalePrice,
          points: initial.points,
          quantity: initial.quantity ?? 0,
          branchId: initial.branchStock[0]?.branchId ?? '',
          stockMode: initial.stockMode,
          status: initial.status,
        });
      } else {
        setForm({ ...BLANK, branchId: defaultBranchId });
      }
    }
  }, [open, initial, defaultBranchId]);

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

  const addFiles = (files: FileList | null) => {
    if (!files) return;
    const added = Array.from(files).map((file) => ({
      id: uid('PH'),
      url: URL.createObjectURL(file),
      alt: file.name,
      file,
    }));
    setForm((f) => ({ ...f, photos: [...f.photos, ...added] }));
  };

  const addPhoto = (url: string, alt: string) => {
    setForm((f) => ({ ...f, photos: [...f.photos, { id: uid('PH'), url, alt }] }));
  };

  const removePhoto = (id: string) => {
    setForm((f) => ({ ...f, photos: f.photos.filter((p) => p.id !== id) }));
  };

  const submit = async () => {
    if (!form.name.trim()) return setError('Product name is required. You can enter the name exactly as you know it.');
    if (!effectiveBrand) return setError('Brand is required — pick an existing one or create a new brand.');
    if (form.wholesalePrice <= 0) return setError('Owner wholesale price must be greater than zero.');
    if (form.photos.length === 0) return setError('Add at least one product photo.');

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
      quantity: form.stockMode === 'exact' ? Number(form.quantity ?? 0) : null,
      branchStock: form.stockMode === 'exact' && form.branchId ? [{ branchId: form.branchId, quantity: Number(form.quantity ?? 0) }] : [],
      stockMode: form.stockMode,
      status: form.stockMode === 'exact' && Number(form.quantity ?? 0) === 0 ? 'sold-out' : form.status,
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
    <Dialog open={open} onClose={onClose} title={initial ? 'Edit product' : 'Add product'} description="Register each sellable product separately — even under the same brand. Optional fields can be left empty." wide>
      <div className="space-y-5">
        <div className="grid sm:grid-cols-2 gap-4">
          <Field label="Brand" hint="Pick an existing brand or create a new one.">
            <select className="input" value={form.brand} onChange={(e) => set('brand', e.target.value)}>
              <option value="">Select brand...</option>
              {brands.map((b) => (
                <option key={b} value={b}>{b}</option>
              ))}
              <option value="__new__">+ Create new brand</option>
            </select>
          </Field>
          {form.brand === '__new__' && (
            <Field label="New brand name">
              <input className="input" value={form.newBrand} onChange={(e) => set('newBrand', e.target.value)} placeholder="e.g. Casio" />
            </Field>
          )}
          <Field label="Product name / model" hint="Optional — leave empty if the official model is unknown.">
            <input className="input" value={form.model} onChange={(e) => set('model', e.target.value)} placeholder="e.g. Grant Chronograph" />
          </Field>
        </div>

        <Field label="Name shown in the catalog" hint="Pre-filled from the brand and model; edit it freely. This is the name resellers see.">
          <input className="input" value={form.name} onChange={(e) => set('name', e.target.value)} placeholder="e.g. Fossil Grant Chronograph" />
        </Field>

        <div className="grid sm:grid-cols-2 gap-4">
          <Field label="Variant (optional)" hint="Colour, size, design or anything that distinguishes it.">
            <input className="input" value={form.variant} onChange={(e) => set('variant', e.target.value)} placeholder="e.g. Black, silver, 42mm" />
          </Field>
          <Field label="Category">
            <select className="input" value={form.category} onChange={(e) => set('category', e.target.value as ProductCategory)}>
              {PRODUCT_CATEGORIES.map((c) => (
                <option key={c} value={c}>{c}</option>
              ))}
            </select>
          </Field>
        </div>

        <Field label="Description (optional)">
          <textarea className="input min-h-[80px] py-2" value={form.description} onChange={(e) => set('description', e.target.value)} placeholder="Short description resellers can read to customers..." />
        </Field>

        <div>
          <span className="label">Product photos</span>
          {form.photos.length > 0 && (
            <div className="flex flex-wrap gap-2 mb-2">
              {form.photos.map((p) => (
                <div key={p.id} className="relative w-20 h-20 rounded-lg overflow-hidden border border-neutral-200">
                  <img src={p.url} alt={p.alt} className="w-full h-full object-cover" />
                  <button
                    className="absolute top-1 right-1 bg-white/90 rounded-full p-0.5 text-neutral-700 hover:text-red-600 shadow"
                    onClick={() => removePhoto(p.id)}
                    aria-label={`Remove photo ${p.alt}`}
                  >
                    <X size={13} />
                  </button>
                </div>
              ))}
            </div>
          )}
          <div className="rounded-lg border border-dashed border-neutral-300 p-3 space-y-3">
            <label className="btn-secondary btn-sm w-fit cursor-pointer">
              <Upload size={14} /> Upload photo from device
              <input
                type="file"
                accept="image/jpeg,image/png,image/webp"
                multiple
                className="hidden"
                onChange={(e) => { addFiles(e.target.files); e.target.value = ''; }}
              />
            </label>
            <details>
              <summary className="text-xs text-neutral-500 cursor-pointer select-none">
                Or pick a sample catalog photo
              </summary>
              <div className="grid grid-cols-6 gap-1.5 mt-2">
                {SAMPLE_PHOTOS.map((s) => (
                  <button
                    key={s.url}
                    type="button"
                    className="aspect-square rounded-md overflow-hidden border border-neutral-200 hover:ring-2 hover:ring-brand-500 transition"
                    onClick={() => addPhoto(s.url, s.alt)}
                    aria-label={`Add photo ${s.alt}`}
                  >
                    <img src={s.url} alt={s.alt} className="w-full h-full object-cover" />
                  </button>
                ))}
              </div>
            </details>
          </div>
        </div>

        <div className="grid sm:grid-cols-2 gap-4">
          <Field label="Owner's wholesale price (ETB per unit)" hint="What a reseller pays you for one unit.">
            <input className="input" type="number" min={0} value={form.wholesalePrice || ''} onChange={(e) => set('wholesalePrice', Number(e.target.value))} placeholder="e.g. 4500" />
          </Field>
          <Field label="Reward points per unit" hint="Points a reseller earns per unit sold.">
            <input className="input" type="number" min={0} value={form.points || ''} onChange={(e) => set('points', Number(e.target.value))} placeholder="e.g. 3" />
          </Field>
        </div>

        <div className="grid sm:grid-cols-2 gap-4">
          <Field label="Stock tracking mode" hint="Availability-only hides exact counts from resellers.">
            <select className="input" value={form.stockMode} onChange={(e) => set('stockMode', e.target.value as StockMode)}>
              <option value="exact">Exact quantity tracking</option>
              <option value="availability-only">Availability only (quantity unknown)</option>
            </select>
          </Field>
          {form.stockMode === 'exact' ? (
            <Field label="Available quantity">
              <input className="input" type="number" min={0} value={form.quantity ?? 0} onChange={(e) => set('quantity', Number(e.target.value))} />
            </Field>
          ) : (
            <Field label="Availability status">
              <select className="input" value={form.status} onChange={(e) => set('status', e.target.value as Product['status'])}>
                <option value="available">Available</option>
                <option value="sold-out">Sold out</option>
              </select>
            </Field>
          )}
          <Field label="Stock located at" hint="Which branch holds this stock.">
            <select className="input" value={form.branchId} onChange={(e) => set('branchId', e.target.value)}>
              {branches.filter((b) => b.active).map((b) => (
                <option key={b.id} value={b.id}>{b.name}</option>
              ))}
            </select>
          </Field>
        </div>

        <div className="grid sm:grid-cols-2 gap-4">
          <Field label="Product code" hint={initial ? 'Existing code — kept for this listing.' : 'A unique code is generated automatically when you save.'}>
            <input className="input font-mono text-sm" value={codePreview} disabled placeholder="Generated automatically" />
          </Field>
          <Field label="Manufacturer barcode (optional)">
            <input className="input font-mono text-sm" value={form.barcode} onChange={(e) => set('barcode', e.target.value)} placeholder="e.g. 7612345678900" />
          </Field>
        </div>

        {similar.length > 0 && (
          <div className="rounded-lg border border-amber-200 bg-amber-50 px-3.5 py-3">
            <p className="text-sm font-medium text-amber-800 flex items-center gap-2">
              <AlertTriangle size={15} /> Possible duplicates found
            </p>
            <p className="text-xs text-amber-700 mt-1">
              You already have {similar.length} similar listing{similar.length > 1 ? 's' : ''} under {effectiveBrand}:
              {' '}{similar.map((s) => productTitle(s) + (s.variant ? ` (${s.variant})` : '')).join(', ')}. Saving will create a separate product — nothing is merged.
            </p>
          </div>
        )}

        {error && <p className="text-sm text-red-600 bg-red-50 border border-red-200 rounded-lg px-3 py-2">{error}</p>}

        <div className="flex justify-end gap-2 pt-2 border-t border-neutral-100">
          <button className="btn-secondary" onClick={onClose}>Cancel</button>
          <button className="btn-primary" disabled={saving} onClick={() => void submit()}>{saving ? 'Saving...' : initial ? 'Save changes' : 'Add product'}</button>
        </div>
      </div>
    </Dialog>
  );
}

import { useMemo, useState } from 'react';
import { AlertTriangle, Camera, CheckCircle2, Package, Plus, RotateCcw, Save, X } from 'lucide-react';
import { useStore } from '@/lib/store';
import { PageHeader, SectionCard } from '@/components/ui';
import { Field } from '@/components/Dialog';
import { cn, formatETB, uid } from '@/lib/format';
import { findSimilarProducts, generateProductCode, productTitle } from '@/lib/product';
import { SAMPLE_PHOTOS } from './ProductForm';
import { PHOTO_ANGLES, type PhotoAngle, type Product, type ProductCategory } from '@/types';

interface DraftPhoto {
  id: string;
  url: string;
  alt: string;
  angle: PhotoAngle;
  file?: File;
}

const BLANK = {
  name: '',
  brand: '',
  description: '',
  category: 'Watches' as ProductCategory,
  price: 0,
  points: 0,
  quantity: 1,
};

export default function QuickRegisterPage() {
  const { products, branches, currentBranchId, role, settings, saveProduct, pushToast } = useStore();

  const [form, setForm] = useState({ ...BLANK });
  const [photos, setPhotos] = useState<DraftPhoto[]>([]);
  const [selectedBranchId, setSelectedBranchId] = useState('');
  const [error, setError] = useState('');
  const [saved, setSaved] = useState<Product | null>(null);
  const [saving, setSaving] = useState(false);

  const branchId = selectedBranchId || currentBranchId || branches.find((b) => b.active)?.id || '';

  const brandSuggestions = useMemo(
    () => Array.from(new Set(products.map((p) => p.brand))).sort((a, b) => a.localeCompare(b)),
    [products],
  );

  const similar = useMemo(
    () =>
      form.name.trim() && form.brand.trim()
        ? findSimilarProducts(products, { brand: form.brand.trim(), model: form.name.trim(), variant: '', excludeId: undefined })
        : [],
    [products, form.name, form.brand],
  );

  const set = <K extends keyof typeof BLANK>(key: K, value: (typeof BLANK)[K]) => setForm((f) => ({ ...f, [key]: value }));

  const addFiles = (files: FileList | null) => {
    if (!files) return;
    setPhotos((prev) => [
      ...prev,
      ...Array.from(files).map((file, idx) => ({
        id: uid('PH'),
        url: URL.createObjectURL(file),
        alt: file.name,
        angle: (prev.length === 0 && idx === 0 ? 'Front' : 'Other') as PhotoAngle,
        file,
      })),
    ]);
  };

  const addPhoto = (url: string, alt: string) => {
    if (photos.some((p) => p.url === url)) return;
    setPhotos((prev) => [...prev, { id: uid('PH'), url, alt, angle: prev.length === 0 ? 'Front' : 'Other' }]);
  };

  const removePhoto = (id: string) => setPhotos((prev) => prev.filter((p) => p.id !== id));

  const setAngle = (id: string, angle: PhotoAngle) =>
    setPhotos((prev) => prev.map((p) => (p.id === id ? { ...p, angle } : p)));

  const reset = () => {
    setForm({ ...BLANK });
    setPhotos([]);
    setError('');
  };

  const save = async () => {
    if (!form.name.trim()) return setError('Give the product a name — even a short one works.');
    if (form.price <= 0) return setError('Enter the selling price (must be greater than zero).');
    if (photos.length === 0) return setError('Add at least one photo — take or pick a picture of the item.');
    if (!branchId) return setError('Choose the branch where this stock is located.');
    if (form.quantity < 0) return setError('Quantity cannot be negative.');

    const brand = form.brand.trim() || 'Unbranded';
    const quantity = Math.max(0, Number(form.quantity));
    const product: Product = {
      id: uid('PRD').toUpperCase(),
      name: form.name.trim(),
      brand,
      model: undefined,
      variant: undefined,
      code: generateProductCode(brand),
      description: form.description.trim() || 'Registered quickly at the branch. Details can be completed later.',
      category: form.category,
      photos: photos.map((p) => ({ id: p.id, url: p.url, alt: p.alt, angle: p.angle, isMain: p.angle === 'Front', file: p.file })),
      wholesalePrice: Number(form.price),
      points: Number(form.points) || 0,
      quantity,
      branchStock: [{ branchId, quantity }],
      stockMode: 'exact',
      status: quantity > 0 ? 'available' : 'sold-out',
      createdAt: new Date().toISOString(),
    };
    setError('');
    setSaving(true);
    try {
      await saveProduct(product);
      setSaved(product);
      reset();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save product.');
    } finally {
      setSaving(false);
    }
  };

  const branch = branches.find((b) => b.id === branchId);

  if (saved) {
    return (
      <div className="max-w-xl mx-auto">
        <div className="card p-8 text-center animate-fade-up">
          <div className="w-14 h-14 rounded-full bg-brand-50 text-brand-700 grid place-items-center mx-auto">
            <CheckCircle2 size={28} />
          </div>
          <h2 className="mt-4 text-xl font-display font-bold">Product registered</h2>
          <p className="text-sm text-neutral-500 mt-1">
            {productTitle(saved)} · <span className="font-mono">{saved.code}</span>
          </p>
          <div className="mt-4 grid grid-cols-3 gap-2 text-sm">
            <div className="rounded-lg bg-neutral-50 border border-neutral-100 py-2.5">
              <p className="font-semibold">{formatETB(saved.wholesalePrice)}</p>
              <p className="text-[11px] text-neutral-400">price</p>
            </div>
            <div className="rounded-lg bg-neutral-50 border border-neutral-100 py-2.5">
              <p className="font-semibold">{saved.quantity}</p>
              <p className="text-[11px] text-neutral-400">units at {branch?.name ?? 'branch'}</p>
            </div>
            <div className="rounded-lg bg-neutral-50 border border-neutral-100 py-2.5">
              <p className="font-semibold">{saved.photos.length}</p>
              <p className="text-[11px] text-neutral-400">photos</p>
            </div>
          </div>
          <div className="mt-6 flex flex-col sm:flex-row gap-2 justify-center">
            <button className="btn-primary" onClick={() => setSaved(null)}>
              <Plus size={16} /> Add another product
            </button>
            <button className="btn-secondary" onClick={() => { setSaved(null); pushToast('info', 'Ready — the product is in your catalog.'); }}>
              <RotateCcw size={16} /> Done for now
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="max-w-xl mx-auto pb-24">
      <PageHeader
        title="Quick register"
        description={
          role === 'branch-staff'
            ? 'Register a new item in under a minute — name, photos, price, done.'
            : `Register a new item in under a minute. Photos and stock are filed under ${settings.shopName}.`
        }
      />

      <div className="space-y-5">
        <SectionCard title="What is it?" description="Name is enough to start — brand is optional but helps resellers search.">
          <div className="space-y-4">
            <Field label="Product name">
              <input className="input" value={form.name} onChange={(e) => set('name', e.target.value)} placeholder="e.g. Leather crossbody bag" autoFocus />
            </Field>
            <Field label="Brand (optional)" hint="Start typing to pick from brands you already carry.">
              <input className="input" value={form.brand} onChange={(e) => set('brand', e.target.value)} placeholder="e.g. Fossil" list="brand-suggestions" />
              <datalist id="brand-suggestions">
                {brandSuggestions.map((b) => (
                  <option key={b} value={b} />
                ))}
              </datalist>
            </Field>
            <Field label="Category">
              <select className="input" value={form.category} onChange={(e) => set('category', e.target.value as ProductCategory)}>
                {(['Watches', 'Perfumes', 'Glasses', 'Accessories'] as ProductCategory[]).map((c) => (
                  <option key={c} value={c}>{c}</option>
                ))}
              </select>
            </Field>
            <Field label="Short description (optional)">
              <textarea className="input min-h-[70px] py-2" value={form.description} onChange={(e) => set('description', e.target.value)} placeholder="One or two lines resellers can read to customers..." />
            </Field>
          </div>
        </SectionCard>

        <SectionCard title="Photos" description="Add a few angles — label each so resellers know what they are looking at.">
          {photos.length > 0 && (
            <div className="grid grid-cols-2 gap-3 mb-4">
              {photos.map((p) => (
                <div key={p.id} className="rounded-xl border border-neutral-200 overflow-hidden">
                  <div className="relative">
                    <img src={p.url} alt={p.alt} className="w-full aspect-square object-cover" />
                    <button
                      className="absolute top-1.5 right-1.5 bg-white/90 rounded-full p-1 text-neutral-700 hover:text-red-600 shadow"
                      onClick={() => removePhoto(p.id)}
                      aria-label={`Remove ${p.angle} photo`}
                    >
                      <X size={14} />
                    </button>
                    {p.angle === 'Front' && (
                      <span className="absolute bottom-1.5 left-1.5 rounded-md bg-brand-600 text-white text-[10px] font-semibold px-1.5 py-0.5">
                        Main photo
                      </span>
                    )}
                  </div>
                  <select
                    className="w-full text-xs border-0 border-t border-neutral-100 py-2 px-2 bg-white focus:ring-0"
                    value={p.angle}
                    onChange={(e) => setAngle(p.id, e.target.value as PhotoAngle)}
                    aria-label={`Angle for ${p.alt}`}
                  >
                    {PHOTO_ANGLES.map((a) => (
                      <option key={a} value={a}>{a}</option>
                    ))}
                  </select>
                </div>
              ))}
            </div>
          )}
          <div className="rounded-lg border border-dashed border-neutral-300 p-3 space-y-3">
            <label className="btn-primary btn-sm w-fit cursor-pointer">
              <Camera size={14} /> Take or upload photos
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
              <div className="grid grid-cols-5 sm:grid-cols-6 gap-1.5 mt-2">
                {SAMPLE_PHOTOS.map((s) => (
                  <button
                    key={s.url}
                    type="button"
                    className={cn(
                      'aspect-square rounded-md overflow-hidden border transition',
                      photos.some((p) => p.url === s.url) ? 'border-brand-600 ring-2 ring-brand-500 opacity-60' : 'border-neutral-200 hover:ring-2 hover:ring-brand-500',
                    )}
                    onClick={() => addPhoto(s.url, s.alt)}
                    aria-label={`Add photo ${s.alt}`}
                  >
                    <img src={s.url} alt={s.alt} className="w-full h-full object-cover" />
                  </button>
                ))}
              </div>
            </details>
          </div>
        </SectionCard>

        <SectionCard title="Price & stock" description="Where is this stock, and how many units came in?">
          <div className="grid grid-cols-2 gap-4">
            <Field label="Selling price (ETB)" hint="What resellers pay per unit.">
              <input className="input" type="number" min={0} value={form.price || ''} onChange={(e) => set('price', Number(e.target.value))} placeholder="e.g. 4500" />
            </Field>
            <Field label="Points per unit" hint="Reward points for resellers.">
              <input className="input" type="number" min={0} value={form.points || ''} onChange={(e) => set('points', Number(e.target.value))} placeholder="e.g. 3" />
            </Field>
            <Field label="Quantity">
              <input className="input" type="number" min={0} value={form.quantity} onChange={(e) => set('quantity', Number(e.target.value))} />
            </Field>
            <Field label="Branch">
              <select className="input" value={branchId} onChange={(e) => setSelectedBranchId(e.target.value)}>
                {branches.filter((b) => b.active).map((b) => (
                  <option key={b.id} value={b.id}>{b.name}</option>
                ))}
              </select>
            </Field>
          </div>
        </SectionCard>

        {similar.length > 0 && (
          <div className="rounded-lg border border-amber-200 bg-amber-50 px-3.5 py-3">
            <p className="text-sm font-medium text-amber-800 flex items-center gap-2">
              <AlertTriangle size={15} /> Looks similar to an existing listing
            </p>
            <p className="text-xs text-amber-700 mt-1">
              {similar.map((s) => productTitle(s) + (s.variant ? ` (${s.variant})` : '')).join(', ')} — under the same brand.
              Saving keeps both as separate listings; nothing is merged.
            </p>
          </div>
        )}

        {error && <p className="text-sm text-red-600 bg-red-50 border border-red-200 rounded-lg px-3 py-2">{error}</p>}
      </div>

      {/* Sticky save bar — always reachable on mobile */}
      <div className="fixed bottom-16 lg:bottom-0 inset-x-0 lg:left-64 z-20 px-4 py-3 bg-white/95 backdrop-blur border-t border-neutral-200" style={{ paddingBottom: 'calc(0.75rem + var(--tg-safe-bottom, 0px))' }}>
        <div className="max-w-xl mx-auto flex items-center gap-3">
          <div className="min-w-0 flex-1 text-sm">
            {form.name.trim() ? (
              <p className="font-medium truncate">{form.name.trim()}</p>
            ) : (
              <p className="text-neutral-400">Name your product to save</p>
            )}
            <p className="text-xs text-neutral-500 flex items-center gap-1">
              <Package size={12} /> {photos.length} photo{photos.length === 1 ? '' : 's'}
              {form.price > 0 ? ` · ${formatETB(form.price)}` : ''}
              {branch ? ` · ${branch.name}` : ''}
            </p>
          </div>
          <button className="btn-primary shrink-0" disabled={saving} onClick={() => void save()}>
            <Save size={16} /> {saving ? 'Saving...' : 'Save product'}
          </button>
        </div>
      </div>
    </div>
  );
}

import { useState } from 'react';
import { CheckCircle2, Package, Plus, RotateCcw, Save } from 'lucide-react';
import { useStore } from '@/lib/store';
import { PageHeader, SectionCard } from '@/components/ui';
import { Field } from '@/components/Dialog';
import { ImageUploadGallery } from '@/components/ImageUploadGallery';
import { formatETB, uid } from '@/lib/format';
import { generateProductCode } from '@/lib/product';
import { SAMPLE_PHOTOS } from './ProductForm';
import type { Product, ProductPhoto } from '@/types';

const BLANK = {
  name: '',
  description: '',
  price: 0,
  points: 0,
  quantity: 1,
};

export default function QuickRegisterPage() {
  const { branches, currentBranchId, role, settings, saveProduct, pushToast } = useStore();

  const [form, setForm] = useState({ ...BLANK });
  const [photos, setPhotos] = useState<ProductPhoto[]>([]);
  const [selectedBranchId, setSelectedBranchId] = useState('');
  const [error, setError] = useState('');
  const [saved, setSaved] = useState<Product | null>(null);
  const [saving, setSaving] = useState(false);

  const branchId = selectedBranchId || currentBranchId || branches.find((b) => b.active)?.id || '';

  const set = <K extends keyof typeof BLANK>(key: K, value: (typeof BLANK)[K]) => setForm((f) => ({ ...f, [key]: value }));

  const reset = () => {
    setForm({ ...BLANK });
    setPhotos([]);
    setError('');
  };

  const save = async () => {
    if (saving) return;
    if (!form.name.trim()) return setError('Give the product a name — even a short one works.');
    if (form.price <= 0) return setError('Enter the selling price (must be greater than zero).');
    if (photos.length === 0) return setError('Add at least one photo — take or pick a picture of the item.');
    if (!branchId) return setError('Choose the branch where this stock is located.');
    if (form.quantity < 0) return setError('Quantity cannot be negative.');

    const quantity = Math.max(0, Number(form.quantity));
    const product: Product = {
      id: uid('PRD').toUpperCase(),
      name: form.name.trim(),
      code: generateProductCode(form.name.trim()),
      description: form.description.trim() || 'Registered quickly at the branch.',
      photos,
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
        <div className="card p-6 sm:p-8 text-center animate-fade-up">
          <div className="w-14 h-14 rounded-full bg-brand-50 text-brand-700 grid place-items-center mx-auto">
            <CheckCircle2 size={28} />
          </div>
          <h2 className="mt-4 text-xl font-display font-bold">Product registered</h2>
          <p className="text-sm text-neutral-600 mt-1 break-words">
            {saved.name} · <span className="font-mono">{saved.code}</span>
          </p>
          <div className="mt-4 grid grid-cols-1 sm:grid-cols-3 gap-2 text-sm">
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
    <div className="max-w-xl mx-auto pb-20 lg:pb-24">
      <PageHeader
        title="Quick register"
        description={
          role === 'branch-staff'
            ? 'Register a new item in under a minute — name, photos, price, done.'
            : `Register a new item in under a minute. Photos and stock are filed under ${settings.shopName}.`
        }
      />

      <div className="space-y-5">
        <SectionCard title="What is it?" description="Enter the product name and an optional description.">
          <div className="space-y-4">
            <Field label="Product name">
              <input className="input" value={form.name} onChange={(e) => set('name', e.target.value)} placeholder="e.g. Leather crossbody bag" autoFocus />
            </Field>
            <Field label="Short description (optional)">
              <textarea className="input min-h-[70px] py-2" value={form.description} onChange={(e) => set('description', e.target.value)} placeholder="One or two lines resellers can read to customers..." />
            </Field>
          </div>
        </SectionCard>

        <SectionCard title="Photos" description="Select cover image and reorder photos.">
          <ImageUploadGallery
            photos={photos}
            onChange={setPhotos}
            samplePhotos={SAMPLE_PHOTOS}
            showAnglePicker={false}
            uploadLabel="Take or upload photos"
            uploadVariant="primary"
          />
        </SectionCard>

        <SectionCard title="Price & stock" description="Where is this stock, and how many units came in?">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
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

        {error && <p className="text-sm text-red-700 bg-red-50 border border-red-200 rounded-lg px-3 py-2">{error}</p>}
      </div>

      {/* Sticky save bar — sits cleanly above mobile bottom nav and Telegram safe-area */}
      <div className="fixed bottom-[var(--mobile-nav-height)] lg:bottom-0 inset-x-0 lg:left-64 z-20 px-4 py-3 bg-white/95 backdrop-blur border-t border-neutral-200 lg:pb-[max(0.75rem,var(--tg-safe-bottom,0px))]">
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

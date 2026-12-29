import { useEffect, useState } from 'react';
import { CheckCircle2, Lock, Package, Plus, RotateCcw, Save, Users } from 'lucide-react';
import { useStore } from '@/lib/store';
import { PageHeader, SectionCard } from '@/components/ui';
import { Field } from '@/components/Dialog';
import { AiDraftAssistant } from '@/components/AiDraftAssistant';
import { ImageUploadGallery } from '@/components/ImageUploadGallery';
import { ProductTagsInput } from '@/components/ProductTagsInput';
import {
  buildAutoProductPostCaption,
  createInitialTelegramPostState,
  TelegramPostSection,
  validateTelegramPostInput,
} from '@/components/TelegramPostSection';
import { cn, formatETB, uid } from '@/lib/format';
import { generateProductCode, SAMPLE_PHOTOS } from '@/lib/product';
import type { Product, ProductPhoto, ProductTelegramPostInput } from '@/types';

const BLANK = {
  name: '',
  description: '',
  buyingPrice: 0,
  sellingPrice: 0,
  points: 0,
  quantity: 1,
};

export default function QuickRegisterPage() {
  const { branches, resellers, currentBranchId, role, settings, telegramDeliveryStatus, saveProduct, pushToast } = useStore();

  const savedChannelId = (settings.telegramPostingChannelId || telegramDeliveryStatus?.channelId || '').trim();
  const [form, setForm] = useState({ ...BLANK });
  const [photos, setPhotos] = useState<ProductPhoto[]>([]);
  const [brand, setBrand] = useState('');
  const [tags, setTags] = useState<string[]>([]);
  const [selectedBranchId, setSelectedBranchId] = useState('');
  const [assignedResellerIds, setAssignedResellerIds] = useState<string[]>([]);
  const [isResellerExclusive, setIsResellerExclusive] = useState(false);
  const [telegramPost, setTelegramPost] = useState<ProductTelegramPostInput>(() => createInitialTelegramPostState(savedChannelId));
  const [captionCustomized, setCaptionCustomized] = useState(false);
  const [aiPrevSnapshot, setAiPrevSnapshot] = useState<{
    name: string;
    description: string;
    brand: string;
    tags: string[];
    caption: string;
    captionCustomized: boolean;
  } | null>(null);
  const [error, setError] = useState('');
  const [saved, setSaved] = useState<Product | null>(null);
  const [saving, setSaving] = useState(false);

  const branchId = selectedBranchId || currentBranchId || branches.find((b) => b.active)?.id || '';
  const activeResellers = resellers.filter((r) => r.status === 'active');
  const autoCaption = buildAutoProductPostCaption({
    name: form.name,
    code: '',
    sellingPrice: Number(form.sellingPrice) || 0,
    description: form.description,
    quantity: Math.max(0, Number(form.quantity)),
  });

  useEffect(() => {
    if (captionCustomized) return;
    setTelegramPost((prev) => ({
      ...prev,
      targetChatId: prev.targetChatId || savedChannelId,
      caption: autoCaption,
    }));
  }, [captionCustomized, autoCaption, savedChannelId]);

  const set = <K extends keyof typeof BLANK>(key: K, value: (typeof BLANK)[K]) => setForm((f) => ({ ...f, [key]: value }));

  const toggleReseller = (id: string) => {
    setAssignedResellerIds((prev) => {
      const next = prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id];
      if (next.length === 0) setIsResellerExclusive(false);
      return next;
    });
  };

  const reset = () => {
    setForm({ ...BLANK });
    setPhotos([]);
    setBrand('');
    setTags([]);
    setAssignedResellerIds([]);
    setIsResellerExclusive(false);
    setCaptionCustomized(false);
    setAiPrevSnapshot(null);
    setTelegramPost(createInitialTelegramPostState(savedChannelId));
    setError('');
  };

  const save = async () => {
    if (saving) return;
    if (!form.name.trim()) return setError('Give the product a name — even a short one works.');
    if (form.buyingPrice < 0) return setError('Buying price cannot be negative.');
    if (form.sellingPrice <= 0) return setError('Enter the selling price (must be greater than zero).');
    if (photos.length === 0) return setError('Add at least one photo — take or pick a picture of the item.');
    if (!branchId) return setError('Choose the branch where this stock is located.');
    if (form.quantity < 0) return setError('Quantity cannot be negative.');
    const tgErr = validateTelegramPostInput(telegramPost);
    if (tgErr) return setError(tgErr);

    const quantity = Math.max(0, Number(form.quantity));
    const buyingPrice = Math.max(0, Number(form.buyingPrice) || 0);
    const sellingPrice = Number(form.sellingPrice);
    const product: Product = {
      id: uid('PRD').toUpperCase(),
      name: form.name.trim(),
      code: generateProductCode(form.name.trim()),
      description: form.description.trim() || 'Registered quickly at the branch.',
      brand: brand.trim() || undefined,
      tags,
      photos,
      buyingPrice,
      sellingPrice,
      wholesalePrice: sellingPrice,
      ownerProfit: Math.round((sellingPrice - buyingPrice) * 100) / 100,
      points: Number(form.points) || 0,
      quantity,
      branchStock: [{ branchId, quantity }],
      stockMode: 'exact',
      status: quantity > 0 ? 'available' : 'sold-out',
      assignedResellerIds,
      isResellerExclusive: assignedResellerIds.length > 0 ? isResellerExclusive : false,
      createdAt: new Date().toISOString(),
    };
    setError('');
    setSaving(true);
    try {
      await saveProduct(product, telegramPost.enabled ? telegramPost : undefined);
      setSaved(product);
      reset();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save product.');
    } finally {
      setSaving(false);
    }
  };

  const branch = branches.find((b) => b.id === branchId);
  const liveProfit = form.sellingPrice > 0 ? Math.round((form.sellingPrice - Math.max(0, form.buyingPrice)) * 100) / 100 : null;

  if (saved) {
    return (
      <div className="max-w-xl mx-auto">
        <div className="card p-6 sm:p-8 text-center animate-fade-up">
          <div className="w-14 h-14 rounded-full bg-accent-soft text-accent grid place-items-center mx-auto">
            <CheckCircle2 size={28} />
          </div>
          <h2 className="mt-4 text-xl font-display font-bold text-ink">Product registered</h2>
          <p className="text-sm text-ink-secondary mt-1 break-words">
            {saved.name} · <span className="font-mono">{saved.code}</span>
          </p>
          <div className="mt-4 grid grid-cols-2 sm:grid-cols-4 gap-2 text-sm">
            <div className="rounded-lg bg-surface-muted border border-edge py-2.5 px-2">
              <p className="font-semibold text-ink">{formatETB(saved.sellingPrice ?? saved.wholesalePrice)}</p>
              <p className="text-[11px] text-ink-muted">selling price</p>
            </div>
            <div className="rounded-lg bg-surface-muted border border-edge py-2.5 px-2">
              <p className="font-semibold text-accent">{formatETB(saved.ownerProfit ?? 0)}</p>
              <p className="text-[11px] text-ink-muted">owner profit</p>
            </div>
            <div className="rounded-lg bg-surface-muted border border-edge py-2.5 px-2">
              <p className="font-semibold text-ink">{saved.quantity}</p>
              <p className="text-[11px] text-ink-muted">units at {branch?.name ?? 'branch'}</p>
            </div>
            <div className="rounded-lg bg-surface-muted border border-edge py-2.5 px-2">
              <p className="font-semibold text-ink">{saved.photos.length}</p>
              <p className="text-[11px] text-ink-muted">photos</p>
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
            <ProductTagsInput
              brand={brand}
              onBrandChange={setBrand}
              tags={tags}
              onTagsChange={setTags}
            />
          </div>
        </SectionCard>

        <SectionCard title="Photos" description="Select cover image and reorder photos.">
          <div className="space-y-4">
            <ImageUploadGallery
              photos={photos}
              onChange={setPhotos}
              samplePhotos={SAMPLE_PHOTOS}
              showAnglePicker={false}
              uploadLabel="Take or upload photos"
              uploadVariant="primary"
            />
            <AiDraftAssistant
              photos={photos}
              hintName={form.name}
              sellingPrice={form.sellingPrice > 0 ? form.sellingPrice : undefined}
              canUndo={aiPrevSnapshot !== null}
              onBeforeApply={() =>
                setAiPrevSnapshot({
                  name: form.name,
                  description: form.description,
                  brand,
                  tags,
                  caption: telegramPost.caption,
                  captionCustomized,
                })
              }
              onApply={(draft) => {
                setForm((prev) => ({
                  ...prev,
                  name: draft.name || prev.name,
                  description: draft.description || prev.description,
                }));
                if (draft.brand) setBrand(draft.brand);
                if (draft.tags.length > 0) {
                  setTags((prev) => Array.from(new Set([...prev, ...draft.tags])));
                }
                if (draft.telegramCaption) {
                  setCaptionCustomized(true);
                  setTelegramPost((prev) => ({ ...prev, caption: draft.telegramCaption }));
                }
              }}
              onUndo={() => {
                if (!aiPrevSnapshot) return;
                setForm((prev) => ({
                  ...prev,
                  name: aiPrevSnapshot.name,
                  description: aiPrevSnapshot.description,
                }));
                setBrand(aiPrevSnapshot.brand);
                setTags(aiPrevSnapshot.tags);
                setCaptionCustomized(aiPrevSnapshot.captionCustomized);
                setTelegramPost((prev) => ({ ...prev, caption: aiPrevSnapshot.caption }));
                setAiPrevSnapshot(null);
              }}
            />
          </div>
        </SectionCard>

        <SectionCard title="Price & stock" description="Set buying cost, selling price, branch, and opening quantity.">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Field label="Buying price (ETB)" hint="Owner cost per unit.">
              <input className="input tabular-nums" type="number" min={0} value={form.buyingPrice || ''} onChange={(e) => set('buyingPrice', Math.max(0, Number(e.target.value) || 0))} placeholder="e.g. 3200" />
            </Field>
            <Field label="Selling price (ETB) *" hint="Owner selling price per unit.">
              <input className="input tabular-nums" type="number" min={0} value={form.sellingPrice || ''} onChange={(e) => set('sellingPrice', Math.max(0, Number(e.target.value) || 0))} placeholder="e.g. 4500" />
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
          {liveProfit !== null && (
            <div className="mt-3 rounded-lg bg-accent-soft border border-accent-border px-3 py-2 flex items-center justify-between text-xs sm:text-sm">
              <span className="text-ink-secondary">Owner profit / unit (Selling − Buying)</span>
              <span className={cn('font-bold tabular-nums', liveProfit < 0 ? 'text-danger' : 'text-accent')}>{formatETB(liveProfit)}</span>
            </div>
          )}
        </SectionCard>

        {activeResellers.length > 0 && (
          <SectionCard title="Reseller assignment (optional)" description="Tag resellers who primarily or exclusively manage this item.">
            <div className="space-y-3">
              <div className="flex flex-wrap gap-2">
                {activeResellers.map((r) => {
                  const selected = assignedResellerIds.includes(r.id);
                  return (
                    <button
                      key={r.id}
                      type="button"
                      onClick={() => toggleReseller(r.id)}
                      className={cn(
                        'min-h-[36px] px-3 py-1 rounded-lg border text-xs font-medium transition-colors flex items-center gap-1',
                        selected
                          ? 'bg-primary text-primary-fg border-primary'
                          : 'bg-surface text-ink-secondary border-edge hover:border-edge-strong hover:text-ink',
                      )}
                    >
                      <Users size={12} /> {r.name}
                    </button>
                  );
                })}
              </div>
              {assignedResellerIds.length > 0 && (
                <label className="flex items-center gap-2 text-xs sm:text-sm text-ink cursor-pointer">
                  <input
                    type="checkbox"
                    checked={isResellerExclusive}
                    onChange={(e) => setIsResellerExclusive(e.target.checked)}
                  />
                  <Lock size={14} className="text-accent shrink-0" />
                  <span>Exclusive access (only selected resellers can view &amp; sell)</span>
                </label>
              )}
            </div>
          </SectionCard>
        )}

        <SectionCard title="Telegram channel posting (optional)" description="Post right after saving or schedule a future drop.">
          <TelegramPostSection
            value={telegramPost}
            autoCaption={autoCaption}
            onChange={(next) => {
              if (next.caption !== telegramPost.caption && next.caption !== autoCaption) {
                setCaptionCustomized(true);
              }
              setTelegramPost(next);
            }}
            onResetCaption={() => {
              setCaptionCustomized(false);
              setTelegramPost((prev) => ({ ...prev, caption: autoCaption }));
            }}
          />
        </SectionCard>

        {error && <p className="alert-error" role="alert">{error}</p>}
      </div>

      {/* Sticky save bar — sits cleanly above mobile bottom nav and Telegram safe-area */}
      <div className="fixed bottom-[var(--mobile-nav-height)] lg:bottom-0 inset-x-0 lg:left-64 z-20 px-4 py-3 bg-surface/95 backdrop-blur border-t border-edge lg:pb-[max(0.75rem,var(--tg-safe-bottom,0px))]">
        <div className="max-w-xl mx-auto flex items-center gap-3">
          <div className="min-w-0 flex-1 text-sm">
            {form.name.trim() ? (
              <p className="font-medium text-ink truncate">{form.name.trim()}</p>
            ) : (
              <p className="text-ink-muted">Name your product to save</p>
            )}
            <p className="text-xs text-ink-muted flex items-center gap-1">
              <Package size={12} /> {photos.length} photo{photos.length === 1 ? '' : 's'}
              {form.sellingPrice > 0 ? ` · ${formatETB(form.sellingPrice)}` : ''}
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

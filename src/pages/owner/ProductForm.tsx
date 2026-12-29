import React, { useEffect, useState } from 'react';
import { Lock, Users } from 'lucide-react';
import { PRODUCT_CATEGORIES, type Product, type ProductCategory, type ProductTelegramPostInput } from '@/types';
import { Dialog, Field, FormActions } from '@/components/Dialog';
import { AiDraftAssistant } from '@/components/AiDraftAssistant';
import { ImageUploadGallery } from '@/components/ImageUploadGallery';
import { ProductTagsInput } from '@/components/ProductTagsInput';
import { PromoBadge } from '@/components/PromoPriceTag';
import {
  buildAutoProductPostCaption,
  createInitialTelegramPostState,
  TelegramPostSection,
  validateTelegramPostInput,
} from '@/components/TelegramPostSection';
import { useStore } from '@/lib/store';
import { cn, formatETB, uid } from '@/lib/format';
import {
  generateProductCode,
  productBuyingPriceOf,
  productSellingPriceOf,
  SAMPLE_PHOTOS,
} from '@/lib/product';

export function ProductFormDialog({
  open,
  onClose,
  initial,
  onSave,
}: {
  open: boolean;
  onClose: () => void;
  initial: Product | null;
  onSave: (p: Product, telegramPost?: ProductTelegramPostInput) => Promise<void> | void;
}) {
  const { resellers, settings, telegramDeliveryStatus } = useStore();
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [category, setCategory] = useState<string>('');
  const [brand, setBrand] = useState('');
  const [tags, setTags] = useState<string[]>([]);
  const [buyingPriceInput, setBuyingPriceInput] = useState('0');
  const [sellingPriceInput, setSellingPriceInput] = useState('');
  const [pointsInput, setPointsInput] = useState('0');
  const [photos, setPhotos] = useState<Product['photos']>([]);
  const [assignedResellerIds, setAssignedResellerIds] = useState<string[]>([]);
  const [isResellerExclusive, setIsResellerExclusive] = useState(false);
  const [telegramPost, setTelegramPost] = useState<ProductTelegramPostInput>(() => createInitialTelegramPostState());
  const [captionCustomized, setCaptionCustomized] = useState(false);
  const [aiPrevSnapshot, setAiPrevSnapshot] = useState<{
    name: string;
    description: string;
    category: string;
    brand: string;
    tags: string[];
    caption: string;
    captionCustomized: boolean;
  } | null>(null);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  const selectableResellers = resellers.filter(
    (r) => r.status === 'active' || assignedResellerIds.includes(r.id),
  );
  const savedChannelId = (settings.telegramPostingChannelId || telegramDeliveryStatus?.channelId || '').trim();

  useEffect(() => {
    if (!open) return;
    setError('');
    setCaptionCustomized(false);
    setAiPrevSnapshot(null);
    if (initial) {
      setName(initial.name);
      setDescription(initial.description ?? '');
      setCategory(initial.category ?? '');
      setBrand(initial.brand ?? '');
      setTags(initial.tags ?? []);
      const bp = productBuyingPriceOf(initial);
      const sp = productSellingPriceOf(initial);
      setBuyingPriceInput(String(bp));
      setSellingPriceInput(sp > 0 ? String(sp) : '');
      setPointsInput(String(initial.points ?? 0));
      setPhotos(initial.photos.map((ph) => ({ ...ph })));
      setAssignedResellerIds(initial.assignedResellerIds ?? []);
      setIsResellerExclusive(Boolean(initial.isResellerExclusive));
      setTelegramPost(
        createInitialTelegramPostState(
          savedChannelId,
          buildAutoProductPostCaption({
            name: initial.name,
            code: initial.code,
            sellingPrice: sp,
            description: initial.description,
            quantity: initial.stockMode === 'exact' ? initial.quantity : null,
            activePromotion: initial.activePromotion,
          }),
        ),
      );
    } else {
      setName('');
      setDescription('');
      setCategory('');
      setBrand('');
      setTags([]);
      setBuyingPriceInput('0');
      setSellingPriceInput('');
      setPointsInput('0');
      setPhotos([]);
      setAssignedResellerIds([]);
      setIsResellerExclusive(false);
      setTelegramPost(createInitialTelegramPostState(savedChannelId));
    }
  }, [open, initial, savedChannelId]);

  const parsedBuying = buyingPriceInput.trim() === '' ? 0 : Number(buyingPriceInput);
  const parsedSelling = Number(sellingPriceInput);
  const hasValidPrices = Number.isFinite(parsedBuying) && parsedBuying >= 0 && Number.isFinite(parsedSelling) && sellingPriceInput.trim() !== '';
  const liveOwnerProfit = hasValidPrices ? Math.round((parsedSelling - parsedBuying) * 100) / 100 : null;
  const autoCaption = buildAutoProductPostCaption({
    name,
    code: initial?.code ?? '',
    sellingPrice: Number.isFinite(parsedSelling) && parsedSelling > 0 ? parsedSelling : 0,
    description,
    quantity: initial ? (initial.stockMode === 'exact' ? initial.quantity : null) : null,
    activePromotion: initial?.activePromotion,
  });

  useEffect(() => {
    if (!open || captionCustomized) return;
    setTelegramPost((prev) => (prev.caption === autoCaption ? prev : { ...prev, caption: autoCaption }));
  }, [open, captionCustomized, autoCaption]);

  const toggleReseller = (id: string) => {
    setAssignedResellerIds((prev) => {
      const next = prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id];
      if (next.length === 0) setIsResellerExclusive(false);
      return next;
    });
  };

  const submit = async () => {
    if (saving) return;
    const trimmedName = name.trim();
    const trimmedPoints = pointsInput.trim();
    const parsedPoints = Number(trimmedPoints);

    if (photos.length === 0) return setError('Please add at least one product photo.');
    if (!trimmedName) return setError('Product name is required.');
    if (!Number.isFinite(parsedBuying) || parsedBuying < 0) {
      return setError('Buying price must be 0 or greater in ETB.');
    }
    if (!sellingPriceInput.trim() || !Number.isFinite(parsedSelling) || parsedSelling <= 0) {
      return setError('Selling price must be a positive number in ETB.');
    }
    if (trimmedPoints === '' || !Number.isInteger(parsedPoints) || parsedPoints < 0) {
      return setError('Points must be a whole number (0 or more).');
    }
    if (isResellerExclusive && assignedResellerIds.length === 0) {
      return setError('Select at least one assigned reseller for an exclusive item.');
    }
    const tgErr = validateTelegramPostInput(telegramPost);
    if (tgErr) return setError(tgErr);

    const normalizedPhotos = photos.map((ph, idx) => ({
      ...ph,
      isMain: photos.some((x) => x.isMain) ? Boolean(ph.isMain) : idx === 0,
    }));

    const product: Product = {
      id: initial?.id ?? uid('PRD').toUpperCase(),
      name: trimmedName,
      code: initial?.code ?? generateProductCode(trimmedName),
      description: description.trim(),
      category: (category || undefined) as ProductCategory | undefined,
      brand: brand.trim() || undefined,
      tags,
      photos: normalizedPhotos,
      buyingPrice: parsedBuying,
      sellingPrice: parsedSelling,
      wholesalePrice: parsedSelling,
      ownerProfit: Math.round((parsedSelling - parsedBuying) * 100) / 100,
      points: parsedPoints,
      quantity: initial ? initial.quantity : 0,
      branchStock: initial ? initial.branchStock : [],
      stockMode: initial ? initial.stockMode : 'exact',
      status: initial ? initial.status : 'sold-out',
      assignedResellerIds,
      isResellerExclusive: assignedResellerIds.length > 0 ? isResellerExclusive : false,
      createdAt: initial?.createdAt || new Date().toISOString(),
    };

    setError('');
    setSaving(true);
    try {
      await onSave(product, telegramPost.enabled ? telegramPost : undefined);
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
      closeDisabled={saving}
      title={initial ? 'Edit product' : 'Add product'}
      description="Set product photos, buying & selling prices, reward points, and optional reseller assignment."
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
      <div className="space-y-4">
        <Field label="Product photos *" hint="Select one or more photos and pick a cover image (defaults to the first).">
          <ImageUploadGallery
            photos={photos}
            onChange={setPhotos}
            samplePhotos={SAMPLE_PHOTOS}
            showAnglePicker={false}
            uploadLabel="Upload photos"
          />
        </Field>

        <AiDraftAssistant
          photos={photos}
          hintName={name}
          sellingPrice={Number.isFinite(parsedSelling) && parsedSelling > 0 ? parsedSelling : undefined}
          canUndo={aiPrevSnapshot !== null}
          onBeforeApply={() =>
            setAiPrevSnapshot({
              name,
              description,
              category,
              brand,
              tags,
              caption: telegramPost.caption,
              captionCustomized,
            })
          }
          onApply={(draft) => {
            if (draft.name) setName(draft.name);
            if (draft.category) setCategory(draft.category);
            if (draft.brand) setBrand(draft.brand);
            if (draft.tags.length > 0) {
              setTags((prev) => Array.from(new Set([...prev, ...draft.tags])));
            }
            if (draft.description) setDescription(draft.description);
            if (draft.telegramCaption) {
              setCaptionCustomized(true);
              setTelegramPost((prev) => ({ ...prev, caption: draft.telegramCaption }));
            }
          }}
          onUndo={() => {
            if (!aiPrevSnapshot) return;
            setName(aiPrevSnapshot.name);
            setDescription(aiPrevSnapshot.description);
            setCategory(aiPrevSnapshot.category);
            setBrand(aiPrevSnapshot.brand);
            setTags(aiPrevSnapshot.tags);
            setCaptionCustomized(aiPrevSnapshot.captionCustomized);
            setTelegramPost((prev) => ({ ...prev, caption: aiPrevSnapshot.caption }));
            setAiPrevSnapshot(null);
          }}
        />

        <Field label="Product name *">
          <input
            className="input"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="e.g. Classic Chronograph Watch"
          />
        </Field>

        <Field label="Category (optional)" hint="Used to show matching box or gift-wrapping options during sales.">
          <select className="input" value={category} onChange={(e) => setCategory(e.target.value)}>
            <option value="">General / Unspecified</option>
            {PRODUCT_CATEGORIES.map((c) => (
              <option key={c} value={c}>{c}</option>
            ))}
          </select>
        </Field>

        <ProductTagsInput
          brand={brand}
          onBrandChange={setBrand}
          tags={tags}
          onTagsChange={setTags}
        />

        {initial?.activePromotion && (
          <div className="rounded-xl border border-accent-border bg-accent-soft px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs sm:text-sm">
            <PromoBadge promo={initial.activePromotion} />
            <span className="font-semibold text-accent tabular-nums">
              Active customer price: {formatETB(initial.activePromotion.discountedPrice)}
            </span>
          </div>
        )}

        <Field label="Description (optional)">
          <textarea
            className="input min-h-[84px] py-2"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Optional description resellers can share with customers..."
          />
        </Field>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <Field label="Buying price (ETB)" hint="What the owner paid per unit (hidden from resellers).">
            <input
              id="product-buying-price"
              className="input tabular-nums"
              type="number"
              min={0}
              step="any"
              value={buyingPriceInput}
              onChange={(e) => setBuyingPriceInput(e.target.value)}
              placeholder="e.g. 3200"
            />
          </Field>
          <Field label="Selling price (ETB) *" hint="Owner selling price per unit (base price for resellers).">
            <input
              id="product-selling-price"
              className="input tabular-nums"
              type="number"
              min={0.01}
              step="any"
              value={sellingPriceInput}
              onChange={(e) => setSellingPriceInput(e.target.value)}
              placeholder="e.g. 4500"
            />
          </Field>
        </div>

        <div className="rounded-xl border border-accent-border bg-accent-soft px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-sm">
          <div>
            <p className="font-medium text-ink">Owner profit per unit</p>
            <p className="text-xs text-ink-muted">Strictly Selling price − Buying price (excludes any reseller share).</p>
          </div>
          <span
            className={cn(
              'font-bold text-base tabular-nums',
              liveOwnerProfit !== null && liveOwnerProfit < 0 ? 'text-danger' : 'text-accent',
            )}
          >
            {liveOwnerProfit !== null ? formatETB(liveOwnerProfit) : '—'}
          </span>
        </div>

        <Field label="Points *" hint="Whole number earned per unit sold (0 or more).">
          <input
            className="input"
            type="number"
            min={0}
            step={1}
            value={pointsInput}
            onChange={(e) => setPointsInput(e.target.value)}
            placeholder="e.g. 3"
          />
        </Field>

        {selectableResellers.length > 0 && (
          <div className="rounded-xl border border-edge bg-surface-muted/60 p-3.5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 text-sm font-medium text-ink">
                <Users size={15} className="text-accent shrink-0" />
                Reseller assignment (optional)
              </div>
              {assignedResellerIds.length > 0 && (
                <button
                  type="button"
                  className="text-xs font-medium text-ink-muted hover:text-ink"
                  onClick={() => {
                    setAssignedResellerIds([]);
                    setIsResellerExclusive(false);
                  }}
                >
                  Clear ({assignedResellerIds.length})
                </button>
              )}
            </div>
            <p className="text-xs text-ink-muted">
              Tag this item as primarily or exclusively managed by specific resellers for fast filtering and stock control.
            </p>
            <div className="flex flex-wrap gap-2">
              {selectableResellers.map((r) => {
                const selected = assignedResellerIds.includes(r.id);
                return (
                  <button
                    key={r.id}
                    type="button"
                    onClick={() => toggleReseller(r.id)}
                    className={cn(
                      'min-h-[36px] px-3 py-1 rounded-lg border text-xs font-medium transition-colors',
                      selected
                        ? 'bg-primary text-primary-fg border-primary'
                        : 'bg-surface text-ink-secondary border-edge hover:border-edge-strong hover:text-ink',
                    )}
                  >
                    {r.name}
                  </button>
                );
              })}
            </div>

            {assignedResellerIds.length > 0 && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setIsResellerExclusive(false)}
                  className={cn(
                    'rounded-lg border p-2.5 text-left transition-colors',
                    !isResellerExclusive
                      ? 'border-accent bg-surface ring-1 ring-accent'
                      : 'border-edge bg-surface/60 text-ink-muted',
                  )}
                >
                  <p className="text-xs font-semibold text-ink">Primary management</p>
                  <p className="text-[11px] text-ink-muted mt-0.5">Tagged to selected resellers; visible to all resellers.</p>
                </button>
                <button
                  type="button"
                  onClick={() => setIsResellerExclusive(true)}
                  className={cn(
                    'rounded-lg border p-2.5 text-left transition-colors',
                    isResellerExclusive
                      ? 'border-accent bg-surface ring-1 ring-accent'
                      : 'border-edge bg-surface/60 text-ink-muted',
                  )}
                >
                  <p className="text-xs font-semibold text-ink flex items-center gap-1">
                    <Lock size={12} className="text-accent" /> Exclusive access
                  </p>
                  <p className="text-[11px] text-ink-muted mt-0.5">Only selected resellers can see, reserve &amp; sell this item.</p>
                </button>
              </div>
            )}
          </div>
        )}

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

        {error && (
          <p className="alert-error" role="alert">{error}</p>
        )}
      </div>
    </Dialog>
  );
}

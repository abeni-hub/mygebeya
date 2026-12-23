import React, { useEffect, useState } from 'react';
import { PRODUCT_CATEGORIES, type Product, type ProductCategory } from '@/types';
import { Dialog, Field, FormActions } from '@/components/Dialog';
import { ImageUploadGallery } from '@/components/ImageUploadGallery';
import { uid } from '@/lib/format';
import { generateProductCode } from '@/lib/product';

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
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [category, setCategory] = useState<string>('');
  const [priceInput, setPriceInput] = useState('');
  const [pointsInput, setPointsInput] = useState('0');
  const [photos, setPhotos] = useState<Product['photos']>([]);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    setError('');
    if (initial) {
      setName(initial.name);
      setDescription(initial.description ?? '');
      setCategory(initial.category ?? '');
      setPriceInput(initial.wholesalePrice > 0 ? String(initial.wholesalePrice) : '');
      setPointsInput(String(initial.points ?? 0));
      setPhotos(initial.photos.map((ph) => ({ ...ph })));
    } else {
      setName('');
      setDescription('');
      setCategory('');
      setPriceInput('');
      setPointsInput('0');
      setPhotos([]);
    }
  }, [open, initial]);

  const submit = async () => {
    if (saving) return;
    const trimmedName = name.trim();
    const parsedPrice = Number(priceInput);
    const trimmedPoints = pointsInput.trim();
    const parsedPoints = Number(trimmedPoints);

    if (photos.length === 0) return setError('Please add at least one product photo.');
    if (!trimmedName) return setError('Product name is required.');
    if (!priceInput.trim() || !Number.isFinite(parsedPrice) || parsedPrice <= 0) {
      return setError('Price must be a positive number in ETB.');
    }
    if (trimmedPoints === '' || !Number.isInteger(parsedPoints) || parsedPoints < 0) {
      return setError('Points must be a whole number (0 or more).');
    }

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
      photos: normalizedPhotos,
      wholesalePrice: parsedPrice,
      points: parsedPoints,
      quantity: initial ? initial.quantity : 0,
      branchStock: initial ? initial.branchStock : [],
      stockMode: initial ? initial.stockMode : 'exact',
      status: initial ? initial.status : 'sold-out',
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
      closeDisabled={saving}
      title={initial ? 'Edit product' : 'Add product'}
      description="Add photos, product details, owner price, and reward points."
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

        <Field label="Description (optional)">
          <textarea
            className="input min-h-[84px] py-2"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Optional description resellers can share with customers..."
          />
        </Field>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <Field label="Price (ETB) *" hint="Owner price per unit.">
            <input
              className="input"
              type="number"
              min={0.01}
              step="any"
              value={priceInput}
              onChange={(e) => setPriceInput(e.target.value)}
              placeholder="e.g. 4500"
            />
          </Field>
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
        </div>

        {error && (
          <p className="alert-error" role="alert">{error}</p>
        )}
      </div>
    </Dialog>
  );
}

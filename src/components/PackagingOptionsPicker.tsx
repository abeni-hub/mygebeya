import React from 'react';
import { Package } from 'lucide-react';
import { Badge } from '@/components/Badges';
import { cn, formatETB } from '@/lib/format';
import {
  computePackagingTotal,
  getApplicableOptionGroups,
  type PackagingSelectionState,
} from '@/lib/packaging';
import type { Product, ProductOptionChoice, ProductOptionGroup, SelectedProductOption } from '@/types';

export function PackagingOptionsList({
  options,
  notes,
  packagingFee,
}: {
  options?: SelectedProductOption[];
  notes?: string;
  packagingFee?: number;
}) {
  const items = options ?? [];
  const hasNotes = Boolean(notes && notes.trim());
  const optionPriceSum = items.reduce((s, o) => s + (o.price ?? 0), 0);
  const extraOnly = packagingFee && packagingFee > optionPriceSum ? packagingFee - optionPriceSum : 0;
  if (items.length === 0 && !hasNotes && !(packagingFee && packagingFee > 0)) return null;
  return (
    <div className="space-y-1.5">
      {(items.length > 0 || extraOnly > 0) && (
        <div className="flex flex-wrap gap-1.5">
          {items.map((opt) => (
            <Badge key={`${opt.groupId}-${opt.choiceId}`} tone="blue">
              {opt.groupName}: {opt.choiceLabel}
              {opt.price && opt.price > 0 ? ` (−${formatETB(opt.price)})` : ''}
            </Badge>
          ))}
          {extraOnly > 0 && <Badge tone="blue">Other packaging (−{formatETB(extraOnly)})</Badge>}
        </div>
      )}
      {hasNotes && <p className="text-xs text-ink-secondary italic break-words">Note: “{notes}”</p>}
    </div>
  );
}

export function PackagingOptionsPicker({
  product,
  groups,
  value,
  onChange,
  compact = false,
}: {
  product: Product;
  groups: ProductOptionGroup[];
  value: PackagingSelectionState;
  onChange: (updater: (prev: PackagingSelectionState) => PackagingSelectionState) => void;
  compact?: boolean;
}) {
  const applicable = getApplicableOptionGroups(product, groups);
  const packagingTotal = computePackagingTotal(product, groups, value);

  const toggleChoice = (grp: ProductOptionGroup, ch: ProductOptionChoice) => {
    onChange((prev) => {
      const current = prev.choices[grp.id] ?? [];
      let nextIds: string[];
      const nextPrices = { ...prev.choicePrices };
      if (grp.selectionMode === 'single') {
        const deselecting = current.includes(ch.id) && !grp.isRequired;
        nextIds = deselecting ? [] : [ch.id];
        if (!deselecting && nextPrices[ch.id] === undefined) {
          nextPrices[ch.id] = ch.price;
        }
      } else {
        const exists = current.includes(ch.id);
        nextIds = exists ? current.filter((x) => x !== ch.id) : [...current, ch.id];
        if (!exists && nextPrices[ch.id] === undefined) {
          nextPrices[ch.id] = ch.price;
        }
      }
      return {
        ...prev,
        choices: { ...prev.choices, [grp.id]: nextIds },
        choicePrices: nextPrices,
      };
    });
  };

  const setChoicePrice = (choiceId: string, price: number) => {
    onChange((prev) => ({
      ...prev,
      choicePrices: { ...prev.choicePrices, [choiceId]: Math.max(0, Number.isFinite(price) ? price : 0) },
    }));
  };

  return (
    <div className={cn('rounded-xl border border-edge bg-surface-muted/60 space-y-3', compact ? 'p-3' : 'p-4')}>
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-semibold uppercase tracking-wide text-ink-secondary flex items-center gap-1.5">
          <Package size={14} className="text-accent shrink-0" />
          Packaging &amp; gift options
        </span>
        {packagingTotal > 0 ? (
          <span className="text-xs font-bold text-warning">−{formatETB(packagingTotal)} (deducted from earnings)</span>
        ) : applicable.length === 0 ? (
          <span className="text-xs text-ink-muted">Custom packaging</span>
        ) : null}
      </div>

      {applicable.map((grp) => {
        const pickedIds = value.choices[grp.id] ?? [];
        const activeChoices = grp.choices.filter((c) => c.active);
        const pickedPricedChoices = activeChoices.filter(
          (ch) => pickedIds.includes(ch.id) && (ch.price > 0 || ch.allowCustomPrice),
        );

        return (
          <div key={grp.id} className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-1">
              <span className="text-sm font-medium text-ink">
                {grp.name}
                {grp.isRequired && <span className="text-danger ml-1">*</span>}
              </span>
              <span className="text-[11px] text-ink-muted">
                {grp.isRequired ? 'Required' : 'Optional'} · {grp.selectionMode === 'multiple' ? 'Multi-select' : 'Single'}
              </span>
            </div>

            <div className="flex flex-wrap gap-2">
              {activeChoices.map((ch) => {
                const selected = pickedIds.includes(ch.id);
                return (
                  <button
                    key={ch.id}
                    type="button"
                    onClick={() => toggleChoice(grp, ch)}
                    className={cn(
                      'min-h-[38px] px-3 py-1.5 rounded-lg border text-xs sm:text-sm font-medium transition-colors text-left',
                      selected
                        ? 'bg-primary text-primary-fg border-primary'
                        : 'bg-surface text-ink-secondary border-edge hover:border-edge-strong hover:text-ink',
                    )}
                  >
                    <span>{ch.label}</span>
                    {ch.price > 0 && (
                      <span className={cn('ml-1.5 text-[11px] font-semibold', selected ? 'text-primary-fg/90' : 'text-ink-muted')}>
                        {formatETB(ch.price)}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>

            {pickedPricedChoices.length > 0 && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-0.5">
                {pickedPricedChoices.map((ch) => {
                  const val = value.choicePrices[ch.id] ?? ch.price ?? 0;
                  return (
                    <div key={ch.id} className="flex items-center gap-2 rounded-lg border border-edge bg-surface px-2.5 py-1.5">
                      <label className="text-xs text-ink-secondary flex-1 min-w-0 truncate" htmlFor={`pkg-price-${ch.id}`}>
                        {ch.label} (ETB)
                      </label>
                      <input
                        id={`pkg-price-${ch.id}`}
                        className="input h-8 w-24 text-right text-sm tabular-nums"
                        type="number"
                        min={0}
                        step="any"
                        placeholder="0"
                        value={val === 0 ? '' : val}
                        onChange={(e) => setChoicePrice(ch.id, e.target.value === '' ? 0 : Number(e.target.value))}
                      />
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        );
      })}

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
        <div className="sm:col-span-2">
          <label className="text-xs font-medium text-ink-secondary block mb-1">
            Packaging / gift note (optional)
          </label>
          <input
            className="input h-9 text-sm"
            value={value.notes}
            onChange={(e) => onChange((prev) => ({ ...prev, notes: e.target.value }))}
            placeholder="e.g. Small box, special gift ribbon, card..."
          />
        </div>
        <div>
          <label className="text-xs font-medium text-ink-secondary block mb-1">
            Other packaging (ETB)
          </label>
          <input
            className="input h-9 text-sm tabular-nums"
            type="number"
            min={0}
            step="any"
            placeholder="0"
            value={value.extraPrice === 0 ? '' : value.extraPrice}
            onChange={(e) =>
              onChange((prev) => ({
                ...prev,
                extraPrice: e.target.value === '' ? 0 : Math.max(0, Number(e.target.value) || 0),
              }))
            }
          />
        </div>
      </div>
    </div>
  );
}

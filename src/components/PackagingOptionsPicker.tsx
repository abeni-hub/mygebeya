import React from 'react';
import { Package } from 'lucide-react';
import { Badge } from '@/components/Badges';
import { cn } from '@/lib/format';
import type { Product, ProductOptionGroup, SelectedProductOption } from '@/types';

export function getApplicableOptionGroups(product: Product, groups: ProductOptionGroup[]): ProductOptionGroup[] {
  return groups
    .filter((g) => {
      if (!g.active) return false;
      if (g.applyToAll) return true;
      if (g.productIds.includes(product.id)) return true;
      if (product.category && g.categories.includes(product.category)) return true;
      return false;
    })
    .sort((a, b) => a.displayOrder - b.displayOrder || a.name.localeCompare(b.name));
}

export function validatePackagingSelections(
  product: Product,
  groups: ProductOptionGroup[],
  selections: Record<string, string[]>,
): string | null {
  const applicable = getApplicableOptionGroups(product, groups);
  for (const grp of applicable) {
    const picked = (selections[grp.id] ?? []).filter(Boolean);
    if (grp.isRequired && picked.length === 0) {
      return `Please select an option for "${grp.name}".`;
    }
  }
  return null;
}

export function serializePackagingSelections(
  product: Product,
  groups: ProductOptionGroup[],
  selections: Record<string, string[]>,
): { groupId: string; choiceId: string }[] {
  const applicable = getApplicableOptionGroups(product, groups);
  const out: { groupId: string; choiceId: string }[] = [];
  for (const grp of applicable) {
    for (const cid of selections[grp.id] ?? []) {
      if (cid) out.push({ groupId: grp.id, choiceId: cid });
    }
  }
  return out;
}

export function formatPackagingSummary(selectedOptions?: SelectedProductOption[], notes?: string): string {
  const parts = (selectedOptions ?? []).map((o) => `${o.groupName}: ${o.choiceLabel}`);
  if (notes && notes.trim()) parts.push(notes.trim());
  return parts.join(' · ');
}

export function PackagingOptionsList({
  options,
  notes,
}: {
  options?: SelectedProductOption[];
  notes?: string;
}) {
  const items = options ?? [];
  const hasNotes = Boolean(notes && notes.trim());
  if (items.length === 0 && !hasNotes) return null;
  return (
    <div className="space-y-1.5">
      {items.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {items.map((opt) => (
            <Badge key={`${opt.groupId}-${opt.choiceId}`} tone="blue">
              {opt.groupName}: {opt.choiceLabel}
            </Badge>
          ))}
        </div>
      )}
      {hasNotes && (
        <p className="text-xs text-ink-secondary italic break-words">Note: “{notes}”</p>
      )}
    </div>
  );
}

export function PackagingOptionsPicker({
  product,
  groups,
  value,
  notes,
  onChange,
  onNotesChange,
  compact = false,
}: {
  product: Product;
  groups: ProductOptionGroup[];
  value: Record<string, string[]>;
  notes: string;
  onChange: (updater: (prev: Record<string, string[]>) => Record<string, string[]>) => void;
  onNotesChange: (next: string) => void;
  compact?: boolean;
}) {
  const applicable = getApplicableOptionGroups(product, groups);

  const toggleChoice = (grp: ProductOptionGroup, choiceId: string) => {
    onChange((prev) => {
      const current = prev[grp.id] ?? [];
      if (grp.selectionMode === 'single') {
        const nextIds = current.includes(choiceId) && !grp.isRequired ? [] : [choiceId];
        return { ...prev, [grp.id]: nextIds };
      }
      const exists = current.includes(choiceId);
      const nextIds = exists ? current.filter((x) => x !== choiceId) : [...current, choiceId];
      return { ...prev, [grp.id]: nextIds };
    });
  };

  if (applicable.length === 0 && compact) {
    return (
      <div>
        <label className="text-xs font-medium text-ink-secondary block mb-1">Special instructions / packaging notes (optional)</label>
        <input
          className="input h-9 text-sm"
          value={notes}
          onChange={(e) => onNotesChange(e.target.value)}
          placeholder="e.g. Include warranty card, plain bag..."
        />
      </div>
    );
  }

  return (
    <div className={cn('rounded-xl border border-edge bg-surface-muted/60 space-y-3', compact ? 'p-3' : 'p-4')}>
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-semibold uppercase tracking-wide text-ink-secondary flex items-center gap-1.5">
          <Package size={14} className="text-accent shrink-0" />
          Packaging & gift options
        </span>
        {applicable.length === 0 && <span className="text-xs text-ink-muted">No preset option groups</span>}
      </div>

      {applicable.map((grp) => {
        const picked = value[grp.id] ?? [];
        const activeChoices = grp.choices.filter((c) => c.active);
        return (
          <div key={grp.id} className="space-y-1.5">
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
                const selected = picked.includes(ch.id);
                return (
                  <button
                    key={ch.id}
                    type="button"
                    onClick={() => toggleChoice(grp, ch.id)}
                    className={cn(
                      'min-h-[38px] px-3 py-1.5 rounded-lg border text-xs sm:text-sm font-medium transition-colors text-left',
                      selected
                        ? 'bg-primary text-primary-fg border-primary'
                        : 'bg-surface text-ink-secondary border-edge hover:border-edge-strong hover:text-ink',
                    )}
                  >
                    {ch.label}
                  </button>
                );
              })}
            </div>
          </div>
        );
      })}

      <div>
        <label className="text-xs font-medium text-ink-secondary block mb-1">
          Packaging / special instructions (optional)
        </label>
        <input
          className="input h-9 text-sm"
          value={notes}
          onChange={(e) => onNotesChange(e.target.value)}
          placeholder="e.g. With box, gift ribbon, card inside..."
        />
      </div>
    </div>
  );
}

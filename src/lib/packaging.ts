import type { Product, ProductOptionGroup, SelectedProductOption } from '@/types';

export interface PackagingSelectionState {
  choices: Record<string, string[]>;
  choicePrices: Record<string, number>;
  extraPrice: number;
  notes: string;
}

export function createEmptyPackagingState(): PackagingSelectionState {
  return {
    choices: {},
    choicePrices: {},
    extraPrice: 0,
    notes: '',
  };
}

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
  state: PackagingSelectionState,
): string | null {
  const applicable = getApplicableOptionGroups(product, groups);
  for (const grp of applicable) {
    const picked = (state.choices[grp.id] ?? []).filter(Boolean);
    if (grp.isRequired && picked.length === 0) {
      return `Please select an option for "${grp.name}".`;
    }
  }
  return null;
}

export function serializePackagingSelections(
  product: Product,
  groups: ProductOptionGroup[],
  state: PackagingSelectionState,
): { groupId: string; choiceId: string; price?: number }[] {
  const applicable = getApplicableOptionGroups(product, groups);
  const out: { groupId: string; choiceId: string; price?: number }[] = [];
  for (const grp of applicable) {
    for (const cid of state.choices[grp.id] ?? []) {
      if (!cid) continue;
      const choice = grp.choices.find((c) => c.id === cid);
      const price = Math.max(0, state.choicePrices[cid] ?? choice?.price ?? 0);
      out.push({ groupId: grp.id, choiceId: cid, price });
    }
  }
  return out;
}

export function computePackagingTotal(
  product: Product,
  groups: ProductOptionGroup[],
  state: PackagingSelectionState,
): number {
  const applicable = getApplicableOptionGroups(product, groups);
  let sum = Math.max(0, Number(state.extraPrice) || 0);
  for (const grp of applicable) {
    for (const cid of state.choices[grp.id] ?? []) {
      if (!cid) continue;
      const choice = grp.choices.find((c) => c.id === cid);
      const val = state.choicePrices[cid] ?? choice?.price ?? 0;
      sum += Math.max(0, Number(val) || 0);
    }
  }
  return Math.round(sum * 100) / 100;
}

export function formatPackagingSummary(selectedOptions?: SelectedProductOption[], notes?: string): string {
  const parts = (selectedOptions ?? []).map((o) =>
    o.price && o.price > 0 ? `${o.groupName}: ${o.choiceLabel} (+${o.price} ETB)` : `${o.groupName}: ${o.choiceLabel}`,
  );
  if (notes && notes.trim()) parts.push(notes.trim());
  return parts.join(' · ');
}

import { productTitle, primaryPhotoOf } from './product';
import type {
  Branch,
  DeliveryFeeMethod,
  DeliveryMethod,
  DeliveryZone,
  Order,
  Product,
  Reseller,
  Sale,
  SalesChannel,
  SelectedProductOption,
} from '@/types';

export interface CaptionOrderItemInput {
  name: string;
  code?: string;
  quantity: number;
  unitPrice: number;
  selectedOptions?: SelectedProductOption[];
  packagingNotes?: string;
  packagingFee?: number;
}

export interface StandardOrderCaptionInput {
  orderCode?: string;
  items: CaptionOrderItemInput[];
  customerName?: string;
  customerPhone?: string;
  customerAddress?: string;
  deliveryMethod?: DeliveryMethod;
  deliveryFeeMethod?: DeliveryFeeMethod;
  deliveryZoneName?: string;
  deliveryFee?: number;
  resellerName?: string;
  salesChannel?: SalesChannel;
  branchName?: string;
  customerReference?: string;
}

export function formatCaptionETB(amount: number): string {
  const num = Number(amount || 0);
  if (Math.abs(num - Math.round(num)) < 0.005) {
    return `${Math.round(num).toLocaleString('en-US')} ETB`;
  }
  return `${num.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ETB`;
}

export function formatPackagingSummary(
  selectedOptions?: SelectedProductOption[],
  packagingNotes?: string,
  packagingFee?: number,
): string {
  const parts: string[] = [];
  let optionSum = 0;
  for (const opt of selectedOptions ?? []) {
    if (!opt?.choiceLabel) continue;
    let lbl = opt.groupName ? `${opt.groupName}: ${opt.choiceLabel}` : opt.choiceLabel;
    if (opt.price && Number(opt.price) > 0) {
      const p = Number(opt.price);
      optionSum += p;
      lbl += ` (${formatCaptionETB(p)})`;
    }
    parts.push(lbl);
  }
  const totalPkg = Number(packagingFee ?? 0);
  if (totalPkg > optionSum + 0.005) {
    parts.push(`Other packaging (${formatCaptionETB(totalPkg - optionSum)})`);
  }
  if (packagingNotes?.trim()) {
    parts.push(packagingNotes.trim());
  }
  return parts.join(' · ');
}

export function formatOrderCaption(input: StandardOrderCaptionInput): string {
  const lines: string[] = [];
  const items = input.items.length > 0 ? input.items : [];
  let itemTotal = 0;
  const packagingSnippets: string[] = [];

  if (items.length <= 1) {
    const it = items[0];
    if (it) {
      const qty = Math.max(1, it.quantity || 1);
      itemTotal = Number(it.unitPrice || 0) * qty;
      lines.push(`🛍️ ${it.name} ×${qty}`);
      const pkgText = formatPackagingSummary(it.selectedOptions, it.packagingNotes, it.packagingFee);
      if (pkgText) packagingSnippets.push(pkgText);
    }
  } else {
    lines.push('🛍️ Items:');
    for (const it of items) {
      const qty = Math.max(1, it.quantity || 1);
      const lineTotal = Number(it.unitPrice || 0) * qty;
      itemTotal += lineTotal;
      const pkgText = formatPackagingSummary(it.selectedOptions, it.packagingNotes, it.packagingFee);
      lines.push(`• ${it.name} ×${qty} — ${formatCaptionETB(lineTotal)}${pkgText ? ` (${pkgText})` : ''}`);
    }
  }

  const phoneClean = input.customerPhone?.trim() || '';
  if (phoneClean) {
    lines.push(`📞 Phone: ${phoneClean}`);
  }

  const feeNum = Number(input.deliveryFee ?? 0);
  const addrClean = input.customerAddress?.trim() || '';
  const zoneClean = input.deliveryZoneName?.trim() || '';
  const method = input.deliveryMethod ?? (addrClean ? 'delivery' : 'pickup');
  const hasDeliveryFee = method === 'delivery' && feeNum > 0;
  const isIncludedDelivery = hasDeliveryFee && input.deliveryFeeMethod === 'included';
  const collectTotal = itemTotal + (hasDeliveryFee && !isIncludedDelivery ? feeNum : 0);

  const priceParts: string[] = [];
  if (items.length > 1) {
    if (hasDeliveryFee || packagingSnippets.length > 0) {
      priceParts.push(`Items: ${formatCaptionETB(itemTotal)}`);
    }
  } else if (hasDeliveryFee || packagingSnippets.length > 0) {
    priceParts.push(`Item: ${formatCaptionETB(itemTotal)}`);
  }
  if (packagingSnippets.length > 0) {
    priceParts.push(`Box/Packaging: ${packagingSnippets.join(' | ')}`);
  }
  if (hasDeliveryFee) {
    priceParts.push(
      isIncludedDelivery
        ? `Delivery: ${formatCaptionETB(feeNum)} included`
        : `Delivery: ${formatCaptionETB(feeNum)}`,
    );
  }
  lines.push(
    priceParts.length > 0
      ? `💰 Price: ${formatCaptionETB(collectTotal)} (${priceParts.join(' · ')})`
      : `💰 Price: ${formatCaptionETB(collectTotal)}`,
  );

  if (method === 'delivery') {
    const baseAddr = addrClean || zoneClean || 'Address not provided';
    const addrLine =
      zoneClean && !baseAddr.toLowerCase().includes(zoneClean.toLowerCase())
        ? `${baseAddr} (${zoneClean})`
        : baseAddr;
    lines.push(`📍 Address: ${addrLine}`);
  } else {
    const pickupAddr = addrClean || (input.branchName ? `Shop pickup — ${input.branchName}` : 'Shop pickup');
    lines.push(`📍 Address: ${pickupAddr}`);
  }

  return lines.join('\n');
}

export function resolveOrderCaption(
  order: Order,
  products: Product[],
  resellers: Reseller[],
  branches: Branch[],
): string {
  if (order.standardCaption) return order.standardCaption;
  const fallbackProduct = products.find((p) => p.id === order.productId);
  const reseller = order.resellerId ? resellers.find((r) => r.id === order.resellerId) : undefined;
  const branch = order.branchId ? branches.find((b) => b.id === order.branchId) : undefined;
  const items: CaptionOrderItemInput[] =
    order.items && order.items.length > 0
      ? order.items.map((it) => ({
          name: it.productName,
          code: it.productCode,
          quantity: it.quantity,
          unitPrice: it.unitPrice,
          selectedOptions: it.selectedOptions,
          packagingNotes: it.packagingNotes,
          packagingFee: it.packagingFee,
        }))
      : [
          {
            name: fallbackProduct?.name ?? 'Product',
            code: fallbackProduct?.code,
            quantity: order.quantity,
            unitPrice: order.unitPrice,
          },
        ];

  return formatOrderCaption({
    orderCode: order.code || order.id,
    items,
    customerName: order.customerName,
    customerPhone: order.customerPhone,
    customerAddress: order.customerAddress,
    deliveryMethod: order.deliveryMethod,
    deliveryZoneName: order.deliveryZoneName,
    deliveryFee: order.deliveryFee,
    resellerName: order.resellerName || reseller?.name || '',
    salesChannel: order.salesChannel,
    branchName: order.branchName || branch?.name || '',
    customerReference: order.customerReference,
  });
}

export function resolveSaleCaption(
  sale: Sale,
  products: Product[],
  resellers: Reseller[],
  zones: DeliveryZone[],
  branches: Branch[],
): string {
  if (sale.standardCaption) return sale.standardCaption;
  const product = products.find((p) => p.id === sale.productId);
  const reseller = sale.resellerId ? resellers.find((r) => r.id === sale.resellerId) : undefined;
  const zone = sale.deliveryZoneId ? zones.find((z) => z.id === sale.deliveryZoneId) : undefined;
  const branch = sale.branchId ? branches.find((b) => b.id === sale.branchId) : undefined;

  return formatOrderCaption({
    orderCode: sale.orderCode || sale.code || sale.id,
    items: [
      {
        name: product?.name ?? sale.productName ?? 'Product',
        code: product?.code,
        quantity: sale.quantity,
        unitPrice: sale.unitPrice,
        selectedOptions: sale.selectedOptions,
        packagingNotes: sale.packagingNotes,
        packagingFee: sale.packagingFee,
      },
    ],
    customerName: sale.customerName,
    customerPhone: sale.customerPhone,
    customerAddress: sale.customerAddress ?? '',
    deliveryMethod: sale.deliveryMethod,
    deliveryFeeMethod: sale.deliveryFeeMethod,
    deliveryZoneName: sale.deliveryZoneName || zone?.name || '',
    deliveryFee: sale.deliveryFee,
    resellerName: sale.resellerName || reseller?.name || '',
    salesChannel: sale.salesChannel,
    branchName: sale.branchName || branch?.name || '',
    customerReference: sale.customerReference,
  });
}

export function formatProductPhotoCaption(
  product: Product,
  opts?: {
    customPrice?: number;
    customerName?: string;
    customerPhone?: string;
    customerAddress?: string;
  },
): string {
  const basePrice = product.sellingPrice ?? product.wholesalePrice;
  const promo = product.activePromotion;
  const displayPrice =
    opts?.customPrice !== undefined && opts.customPrice > 0
      ? opts.customPrice
      : promo
      ? promo.discountedPrice
      : basePrice;

  let priceLine = `💰 Price: ${formatCaptionETB(displayPrice)}`;
  if (!opts?.customPrice && promo) {
    if (promo.isHappyHour && promo.dailyStartTime && promo.dailyEndTime) {
      priceLine = `🔥 Happy Hour (${promo.dailyStartTime}–${promo.dailyEndTime}): ${formatCaptionETB(promo.discountedPrice)}`;
    } else {
      priceLine = `🏷️ Promo Price: ${formatCaptionETB(promo.discountedPrice)}`;
    }
    if (promo.originalPrice > promo.discountedPrice && promo.savingsAmount > 0) {
      priceLine += ` (was ${formatCaptionETB(promo.originalPrice)} · Save ${formatCaptionETB(promo.savingsAmount)})`;
    }
  }

  const lines: string[] = [
    `🛍️ ${productTitle(product)} (${product.code})`,
    priceLine,
  ];
  if (product.description?.trim()) {
    lines.push(product.description.trim());
  }
  lines.push(
    product.status === 'available'
      ? product.stockMode === 'exact' && product.quantity !== null
        ? `✅ Available (${product.quantity} in stock)`
        : '✅ Currently Available'
      : '❌ Currently Sold Out',
  );
  if (opts?.customerPhone?.trim()) lines.push(`📞 Phone: ${opts.customerPhone.trim()}`);
  if (opts?.customerAddress?.trim()) lines.push(`📍 Address: ${opts.customerAddress.trim()}`);
  return lines.join('\n');
}

export function resolveProductPhotoUrl(product?: Product | null, overrideUrl?: string): string {
  if (overrideUrl) return overrideUrl;
  if (!product) return '';
  const ph = primaryPhotoOf(product);
  return ph?.url || '';
}

export function normalizeTelegramPhoneUrl(phone?: string | null): string | null {
  if (!phone) return null;
  const digits = phone.replace(/[^\d+]/g, '');
  if (!digits) return null;
  let normalized = '';
  if (digits.startsWith('+')) {
    normalized = digits;
  } else if (digits.startsWith('251') && digits.length >= 12) {
    normalized = `+${digits}`;
  } else if (digits.startsWith('0') && digits.length === 10) {
    normalized = `+251${digits.slice(1)}`;
  } else if (digits.length >= 9 && (digits.startsWith('9') || digits.startsWith('7'))) {
    normalized = `+251${digits}`;
  } else if (digits.length >= 9) {
    normalized = `+${digits}`;
  } else {
    return null;
  }
  return `https://t.me/${normalized}`;
}

export async function copyTextToClipboard(text: string): Promise<boolean> {
  if (!text) return false;
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fall back to execCommand below for restricted mobile WebViews
  }
  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.position = 'fixed';
    ta.style.left = '-9999px';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(ta);
    return ok;
  } catch {
    return false;
  }
}

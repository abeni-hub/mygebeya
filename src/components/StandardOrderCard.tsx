import React, { useState } from 'react';
import { Check, Copy, MapPin, Package, Phone, Send } from 'lucide-react';
import { Badge } from './Badges';
import { PackagingOptionsList } from './PackagingOptionsPicker';
import { useStore } from '@/lib/store';
import { copyTextToClipboard, formatCaptionETB } from '@/lib/orderCaption';
import { cn } from '@/lib/format';
import type { DeliveryMethod, SelectedProductOption } from '@/types';

export function CopyOrderCaptionButton({
  caption,
  label = 'Copy Order Caption',
  size = 'action',
  className,
}: {
  caption: string;
  label?: string;
  size?: 'sm' | 'action';
  className?: string;
}) {
  const { pushToast } = useStore();
  const [copied, setCopied] = useState(false);

  const onCopy = async () => {
    const ok = await copyTextToClipboard(caption);
    if (ok) {
      setCopied(true);
      pushToast('success', 'Order caption copied to clipboard.');
      setTimeout(() => setCopied(false), 1800);
    } else {
      pushToast('error', 'Could not access clipboard in this browser.');
    }
  };

  return (
    <button
      type="button"
      className={cn(
        'btn-secondary',
        size === 'sm' ? 'btn-sm' : 'btn-action',
        className,
      )}
      onClick={() => void onCopy()}
    >
      {copied ? <Check size={14} className="text-accent shrink-0" /> : <Copy size={14} className="shrink-0" />}
      <span>{copied ? 'Copied caption' : label}</span>
    </button>
  );
}

export interface StandardOrderCardItem {
  id?: string;
  productName: string;
  productCode?: string;
  quantity: number;
  unitPrice: number;
  selectedOptions?: SelectedProductOption[];
  packagingNotes?: string;
  packagingFee?: number;
}

export function StandardOrderCard({
  code,
  photoUrl,
  itemTitle,
  items,
  totalAmount,
  customerPhone,
  customerAddress,
  deliveryMethod,
  deliveryFeeMethod,
  deliveryZoneName,
  deliveryFee,
  branchName,
  resellerLabel,
  caption,
  statusBadge,
  channelBadge,
  metaText,
  noteText,
  onSendPhoto,
  onViewDetails,
  extraActions,
  className,
}: {
  code?: string;
  photoUrl?: string;
  itemTitle: string;
  items?: StandardOrderCardItem[];
  totalAmount: number;
  customerName?: string;
  customerPhone?: string;
  customerAddress?: string;
  deliveryMethod?: DeliveryMethod;
  deliveryFeeMethod?: 'included' | 'separate' | 'custom';
  deliveryZoneName?: string;
  deliveryFee?: number;
  branchName?: string;
  resellerLabel?: string;
  caption: string;
  statusBadge?: React.ReactNode;
  channelBadge?: React.ReactNode;
  metaText?: string;
  noteText?: string;
  onSendPhoto?: () => void;
  onViewDetails?: () => void;
  extraActions?: React.ReactNode;
  className?: string;
}) {
  const isDelivery = deliveryMethod === 'delivery' || Boolean(customerAddress?.trim());
  const displayAddress = isDelivery
    ? customerAddress?.trim() || deliveryZoneName?.trim() || 'Address not provided'
    : customerAddress?.trim() || (branchName ? `Shop pickup — ${branchName}` : 'Shop pickup');
  const pkgTotal = (items ?? []).reduce((s, it) => s + Number(it.packagingFee ?? 0), 0);
  const feeNum = Number(deliveryFee ?? 0);
  const collectTotal = totalAmount + (isDelivery && feeNum > 0 && deliveryFeeMethod !== 'included' ? feeNum : 0);

  return (
    <div className={cn('rounded-xl border border-edge bg-surface p-3.5 sm:p-4 space-y-3', className)}>
      <div className="flex items-start gap-3">
        {photoUrl ? (
          <img
            src={photoUrl}
            alt={itemTitle}
            className="w-16 h-16 sm:w-20 sm:h-20 rounded-xl object-cover border border-edge shrink-0 bg-surface-muted"
            loading="lazy"
            decoding="async"
          />
        ) : (
          <div className="w-16 h-16 sm:w-20 sm:h-20 rounded-xl bg-surface-muted border border-edge grid place-items-center text-ink-muted shrink-0">
            <Package size={20} />
          </div>
        )}

        <div className="min-w-0 flex-1 space-y-1">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div className="min-w-0">
              {code && (
                <p className="font-mono text-[11px] font-semibold text-accent">{code}</p>
              )}
              {onViewDetails ? (
                <button
                  type="button"
                  onClick={onViewDetails}
                  className="text-left font-semibold text-sm text-ink hover:text-accent break-words"
                >
                  {itemTitle}
                </button>
              ) : (
                <p className="font-semibold text-sm text-ink break-words">{itemTitle}</p>
              )}
            </div>
            <div className="text-right shrink-0">
              <p className="font-bold text-sm text-ink tabular-nums">{formatCaptionETB(collectTotal)}</p>
              {statusBadge && <div className="mt-0.5 flex justify-end">{statusBadge}</div>}
            </div>
          </div>

          {(channelBadge || resellerLabel || metaText) && (
            <div className="flex flex-wrap items-center gap-1.5 text-xs text-ink-muted">
              {channelBadge}
              {resellerLabel && <span>{resellerLabel}</span>}
              {metaText && <span>· {metaText}</span>}
            </div>
          )}

          {items?.map((it, idx) => (
            <PackagingOptionsList
              key={it.id ?? `${it.productName}-${idx}`}
              options={it.selectedOptions}
              notes={it.packagingNotes}
              packagingFee={it.packagingFee}
            />
          ))}
        </div>
      </div>

      {/* Standardized 4-Point Order Summary Block: Phone (delivery), Price breakdown, Address */}
      <div className="rounded-lg bg-surface-muted/70 border border-edge px-3 py-2.5 space-y-1.5 text-xs">
        {customerPhone?.trim() ? (
          <div className="flex items-center gap-1.5 font-semibold text-ink tabular-nums">
            <Phone size={12} className="text-accent shrink-0" />
            <span>{customerPhone.trim()}</span>
          </div>
        ) : isDelivery ? (
          <div className="flex items-center gap-1.5 text-warning font-medium">
            <Phone size={12} className="shrink-0" />
            <span>Phone required for delivery</span>
          </div>
        ) : null}

        <div className="text-ink-secondary flex flex-wrap items-center gap-x-2 gap-y-0.5 tabular-nums">
          <span className="font-semibold text-ink">Price: {formatCaptionETB(collectTotal)}</span>
          {(pkgTotal > 0 || (isDelivery && feeNum > 0)) && (
            <span className="text-[11px] text-ink-muted">
              (Item {formatCaptionETB(totalAmount)}
              {pkgTotal > 0 ? ` · Box/Pkg ${formatCaptionETB(pkgTotal)}` : ''}
              {isDelivery && feeNum > 0
                ? deliveryFeeMethod === 'included'
                  ? ` · Delivery ${formatCaptionETB(feeNum)} incl.`
                  : ` · Delivery ${formatCaptionETB(feeNum)}`
                : ''})
            </span>
          )}
        </div>

        <div className="flex items-start gap-1.5 text-ink-secondary">
          <MapPin size={13} className="text-accent shrink-0 mt-0.5" />
          <span className="break-words">
            {displayAddress}
            {isDelivery && deliveryZoneName && !displayAddress.toLowerCase().includes(deliveryZoneName.toLowerCase())
              ? ` · ${deliveryZoneName}`
              : ''}
          </span>
        </div>
        {noteText?.trim() && (
          <p className="text-[11px] text-ink-muted italic break-words pt-0.5 border-t border-edge/60">
            Note: {noteText.trim()}
          </p>
        )}
      </div>

      {/* Actions: 1-Click Copy Order Caption + Direct Send Photo */}
      <div className="flex flex-wrap items-center gap-2 justify-end">
        <CopyOrderCaptionButton caption={caption} className="flex-1 sm:flex-none" />
        {onSendPhoto && (
          <button
            type="button"
            className="btn-primary btn-action flex-1 sm:flex-none"
            onClick={onSendPhoto}
          >
            <Send size={14} /> Send photo
          </button>
        )}
        {extraActions}
      </div>
    </div>
  );
}

export function OrderDeliveryChannelBadge({
  salesChannel,
  assistedByName,
}: {
  salesChannel?: string;
  assistedByName?: string;
}) {
  if (!salesChannel || salesChannel === 'reseller-direct') return null;
  return (
    <div className="flex flex-wrap gap-1">
      <Badge tone={salesChannel === 'in-shop-assisted' ? 'blue' : 'gray'}>
        {salesChannel === 'in-shop-assisted' ? 'In-Shop Assisted' : 'Direct Shop'}
      </Badge>
      {assistedByName && <Badge tone="gray">By {assistedByName}</Badge>}
    </div>
  );
}

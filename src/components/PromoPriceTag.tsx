import React from 'react';
import { Flame, Tag } from 'lucide-react';
import { Badge } from './Badges';
import { cn, formatETB } from '@/lib/format';
import type { ActiveCustomerPromotion } from '@/types';

function formatPromoRuleBadge(promo: ActiveCustomerPromotion): string {
  if (promo.discountType === 'percent-off') return `-${promo.discountValue}%`;
  if (promo.discountType === 'override-price') return `Flat ${formatETB(promo.discountedPrice)}`;
  return `-${formatETB(promo.savingsAmount || promo.discountValue)}`;
}

export function PromoBadge({ promo }: { promo: ActiveCustomerPromotion }) {
  return (
    <Badge tone={promo.isHappyHour ? 'amber' : 'green'} className="normal-case">
      {promo.isHappyHour ? <Flame size={11} /> : <Tag size={11} />}
      <span>
        {promo.isHappyHour && promo.dailyStartTime && promo.dailyEndTime
          ? `Happy Hour ${promo.dailyStartTime}–${promo.dailyEndTime}`
          : promo.name}
        {' · '}
        {formatPromoRuleBadge(promo)}
      </span>
    </Badge>
  );
}

export function PromoPriceText({
  basePrice,
  promo,
  size = 'md',
  className,
}: {
  basePrice: number;
  promo?: ActiveCustomerPromotion | null;
  size?: 'sm' | 'md' | 'lg';
  className?: string;
}) {
  if (!promo) {
    return (
      <span
        className={cn(
          'font-bold text-accent tabular-nums',
          size === 'lg' ? 'text-lg' : size === 'sm' ? 'text-xs sm:text-sm' : 'text-base',
          className,
        )}
      >
        {formatETB(basePrice)}
      </span>
    );
  }

  return (
    <span className={cn('inline-flex flex-wrap items-baseline gap-1.5', className)}>
      <span
        className={cn(
          'font-bold text-accent tabular-nums',
          size === 'lg' ? 'text-lg' : size === 'sm' ? 'text-xs sm:text-sm' : 'text-base',
        )}
      >
        {formatETB(promo.discountedPrice)}
      </span>
      {promo.originalPrice > promo.discountedPrice && (
        <span className="text-xs text-ink-muted line-through tabular-nums">
          {formatETB(promo.originalPrice)}
        </span>
      )}
    </span>
  );
}

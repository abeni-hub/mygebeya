import React from 'react';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Clock,
  PackageCheck,
  Truck,
  XCircle,
} from 'lucide-react';
import { cn, splitMoneyETB } from '@/lib/format';
import type { DeliveryStatus, OrderStatus, ReservationStatus, SaleStatus, SettlementStatus } from '@/types';

export type BadgeTone = 'green' | 'amber' | 'red' | 'gray' | 'blue' | 'violet' | 'dark';

const TONES: Record<BadgeTone, string> = {
  green: 'bg-success-soft text-success border-success-border',
  amber: 'bg-warning-soft text-warning border-warning-border',
  red: 'bg-danger-soft text-danger border-danger-border',
  gray: 'bg-surface-muted text-ink-secondary border-edge',
  blue: 'bg-info-soft text-info border-info-border',
  violet: 'bg-violet-soft text-violet border-violet-border',
  dark: 'bg-surface-muted text-ink border-edge-strong',
};

export function Badge({ tone = 'gray', children, className }: { tone?: BadgeTone; children: React.ReactNode; className?: string }) {
  return (
    <span className={cn('inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-xs font-medium whitespace-nowrap', TONES[tone], className)}>
      {children}
    </span>
  );
}

export function AvailabilityBadge({ status }: { status: 'available' | 'sold-out' }) {
  return status === 'available' ? (
    <Badge tone="green">
      <CheckCircle2 size={12} /> Available
    </Badge>
  ) : (
    <Badge tone="red">
      <XCircle size={12} /> Sold out
    </Badge>
  );
}

const RESERVATION_META: Record<ReservationStatus, { tone: BadgeTone; icon: React.ReactNode; label: string }> = {
  pending: { tone: 'amber', icon: <Clock size={12} />, label: 'Pending' },
  approved: { tone: 'green', icon: <CheckCircle2 size={12} />, label: 'Approved' },
  rejected: { tone: 'red', icon: <XCircle size={12} />, label: 'Rejected' },
  expired: { tone: 'gray', icon: <Clock size={12} />, label: 'Expired' },
};

export function ReservationBadge({ status }: { status: ReservationStatus }) {
  const m = RESERVATION_META[status];
  return (
    <Badge tone={m.tone}>
      {m.icon} {m.label}
    </Badge>
  );
}

const ORDER_META: Record<OrderStatus, { tone: BadgeTone; label: string }> = {
  confirmed: { tone: 'green', label: 'Confirmed order' },
  cancelled: { tone: 'gray', label: 'Cancelled' },
};

export function OrderBadge({ status }: { status: OrderStatus }) {
  const m = ORDER_META[status];
  return <Badge tone={m.tone}>{m.label}</Badge>;
}

export function SaleStatusBadge({ status }: { status: SaleStatus }) {
  return status === 'completed' ? (
    <Badge tone="green">
      <CheckCircle2 size={12} /> Completed
    </Badge>
  ) : (
    <Badge tone="amber">
      <Clock size={12} /> Pending approval
    </Badge>
  );
}

const DELIVERY_META: Record<DeliveryStatus, { tone: BadgeTone; icon: React.ReactNode; label: string }> = {
  pending: { tone: 'amber', icon: <Clock size={12} />, label: 'Pending' },
  'in-transit': { tone: 'blue', icon: <Truck size={12} />, label: 'In transit' },
  delivered: { tone: 'green', icon: <PackageCheck size={12} />, label: 'Delivered' },
  failed: { tone: 'red', icon: <AlertTriangle size={12} />, label: 'Failed' },
  returned: { tone: 'gray', icon: <ArrowRight size={12} />, label: 'Returned' },
};

export function DeliveryStatusBadge({ status }: { status: DeliveryStatus }) {
  const m = DELIVERY_META[status];
  return (
    <Badge tone={m.tone}>
      {m.icon} {m.label}
    </Badge>
  );
}

const SETTLEMENT_META: Record<SettlementStatus, { tone: BadgeTone; label: string }> = {
  draft: { tone: 'gray', label: 'Draft' },
  approved: { tone: 'blue', label: 'Approved' },
  'partially-paid': { tone: 'amber', label: 'Partially paid' },
  paid: { tone: 'green', label: 'Paid' },
};

export function SettlementBadge({ status }: { status: SettlementStatus }) {
  const m = SETTLEMENT_META[status];
  return <Badge tone={m.tone}>{m.label}</Badge>;
}

export function Money({ amount, className }: { amount: number; className?: string }) {
  const { num, unit } = splitMoneyETB(amount);
  return (
    <span className={cn('font-semibold tabular-nums', className)}>
      {num}
      <span className="ml-1 text-[0.75em] font-normal text-ink-muted">{unit}</span>
    </span>
  );
}

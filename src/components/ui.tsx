import React from 'react';
import { AlertTriangle, Search, X } from 'lucide-react';
import { cn } from '@/lib/format';

export function PageHeader({
  title,
  description,
  actions,
}: {
  title: string;
  description?: string;
  actions?: React.ReactNode;
}) {
  return (
    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-4 sm:mb-6">
      <div className="min-w-0">
        <h1 className="type-page-title break-words">{title}</h1>
        {description && <p className="type-caption mt-1">{description}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2 shrink-0 max-w-full">{actions}</div>}
    </div>
  );
}

export function StatGrid({
  children,
  className,
}: {
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={cn('grid grid-cols-2 xl:grid-cols-4 gap-3 auto-rows-fr items-stretch mb-5 sm:mb-6', className)}>
      {children}
    </div>
  );
}

function renderStatValue(value: React.ReactNode) {
  if (typeof value === 'string') {
    const m = value.match(/^(-?[\d,]+(?:\.\d+)?)\s+(ETB)$/i);
    if (m) {
      return (
        <span className="type-card-value inline-flex items-baseline flex-wrap gap-x-1">
          <span>{m[1]}</span>
          <span className="text-[0.68em] font-normal text-[var(--app-text-muted)]">{m[2]}</span>
        </span>
      );
    }
    return <span className="type-card-value block whitespace-nowrap truncate">{value}</span>;
  }
  if (typeof value === 'number') {
    return <span className="type-card-value block whitespace-nowrap">{value}</span>;
  }
  return <div className="min-w-0">{value}</div>;
}

export function StatCard({
  label,
  value,
  mobileValue,
  sub,
  icon,
  tone = 'default',
}: {
  label: string;
  value: React.ReactNode;
  mobileValue?: React.ReactNode;
  sub?: string;
  icon?: React.ReactNode;
  tone?: 'default' | 'good' | 'warn' | 'bad';
}) {
  const toneCls = {
    default: 'bg-neutral-100 text-neutral-700',
    good: 'bg-emerald-50 text-emerald-700',
    warn: 'bg-amber-50 text-amber-700',
    bad: 'bg-red-50 text-red-700',
  }[tone];
  return (
    <div className="card h-full min-h-[116px] sm:min-h-[128px] p-3 sm:p-4 flex flex-col justify-between gap-2 hover:shadow-pop transition-shadow min-w-0">
      <div className="flex items-start justify-between gap-2 min-w-0">
        <p className="type-card-label text-[var(--app-text-muted)] truncate min-w-0 flex-1 pt-1" title={label}>
          {label}
        </p>
        {icon && (
          <div className={cn('w-8 h-8 rounded-lg grid place-items-center shrink-0', toneCls)} aria-hidden="true">
            {icon}
          </div>
        )}
      </div>
      <div className="min-w-0">
        {mobileValue !== undefined ? (
          <>
            <div className="sm:hidden">{renderStatValue(mobileValue)}</div>
            <div className="hidden sm:block">{renderStatValue(value)}</div>
          </>
        ) : (
          renderStatValue(value)
        )}
        {sub && <p className="type-caption mt-1 leading-snug break-words">{sub}</p>}
      </div>
    </div>
  );
}

export function SearchInput({
  value,
  onChange,
  placeholder,
  className,
}: {
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
  className?: string;
}) {
  return (
    <div className={cn('relative w-full min-w-0 lg:min-w-[220px]', className)}>
      <span
        className="pointer-events-none absolute inset-y-0 left-0 flex items-center pl-3.5 text-neutral-500 bg-transparent"
        aria-hidden="true"
      >
        <Search size={16} />
      </span>
      <input
        className="input pl-10 pr-9"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder ?? 'Search...'}
        aria-label={placeholder ?? 'Search'}
      />
      {value && (
        <button
          type="button"
          className="absolute right-2 top-1/2 -translate-y-1/2 text-neutral-400 hover:text-neutral-600 p-1 bg-transparent"
          onClick={() => onChange('')}
          aria-label="Clear search"
        >
          <X size={14} />
        </button>
      )}
    </div>
  );
}

export function Select({
  value,
  onChange,
  options,
  className,
  ariaLabel,
}: {
  value: string;
  onChange: (v: string) => void;
  options: { value: string; label: string }[];
  className?: string;
  ariaLabel?: string;
}) {
  return (
    <select
      className={cn(
        'input w-full lg:w-auto lg:min-w-[9.5rem] lg:shrink-0 appearance-none pr-8 bg-[url("data:image/svg+xml;charset=utf-8,%3Csvg xmlns=%27http://www.w3.org/2000/svg%27 width=%2712%27 height=%2712%27 viewBox=%270 0 24 24%27 fill=%27none%27 stroke=%27%23737373%27 stroke-width=%272%27%3E%3Cpath d=%27m6 9 6 6 6-6%27/%3E%3C/svg%3E")] bg-no-repeat bg-[right_0.75rem_center]',
        className,
      )}
      value={value}
      onChange={(e) => onChange(e.target.value)}
      aria-label={ariaLabel}
    >
      {options.map((o) => (
        <option key={o.value} value={o.value}>
          {o.label}
        </option>
      ))}
    </select>
  );
}

export function EmptyState({
  icon,
  title,
  description,
  action,
}: {
  icon: React.ReactNode;
  title: string;
  description?: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="flex flex-col items-center justify-center text-center py-12 px-4 sm:px-6">
      <div className="rounded-2xl bg-neutral-100 text-neutral-400 p-4 mb-4">{icon}</div>
      <h3 className="font-semibold text-neutral-800">{title}</h3>
      {description && <p className="text-sm text-neutral-500 mt-1 max-w-sm">{description}</p>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

export function Skeleton({ className }: { className?: string }) {
  return <div className={cn('skeleton rounded-lg', className)} />;
}

export function LoadingCards({ count = 4 }: { count?: number }) {
  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
      {Array.from({ length: count }).map((_, i) => (
        <div key={i} className="card p-5 space-y-3">
          <Skeleton className="h-3 w-24" />
          <Skeleton className="h-7 w-32" />
          <Skeleton className="h-3 w-20" />
        </div>
      ))}
    </div>
  );
}

export function LoadingState({ label = 'Loading...' }: { label?: string }) {
  return (
    <div className="card p-8 flex flex-col items-center justify-center gap-3 text-center">
      <div className="w-7 h-7 border-2 border-brand-600 border-t-transparent rounded-full animate-spin" />
      <p className="text-sm text-neutral-500">{label}</p>
    </div>
  );
}

export function ErrorState({
  message,
  onRetry,
}: {
  message: string;
  onRetry?: () => void;
}) {
  return (
    <div className="card p-6 border-red-200 bg-red-50/50 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
      <div className="flex items-start gap-3 min-w-0">
        <AlertTriangle size={18} className="text-red-600 shrink-0 mt-0.5" />
        <p className="text-sm text-red-800 break-words">{message}</p>
      </div>
      {onRetry && (
        <button type="button" className="btn-secondary btn-sm shrink-0" onClick={onRetry}>
          Retry
        </button>
      )}
    </div>
  );
}

export function ResponsiveTable({
  children,
  className,
}: {
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={cn('w-full overflow-x-auto overscroll-x-contain', className)}>
      {children}
    </div>
  );
}

export function ResponsiveDataCard({
  children,
  className,
}: {
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={cn('p-3 sm:p-4 space-y-2.5 bg-[var(--app-surface)] min-w-0', className)}>
      {children}
    </div>
  );
}

export function Field({ label, children, hint }: { label: string; children: React.ReactNode; hint?: string }) {
  return (
    <div className="min-w-0">
      <label className="label">{label}</label>
      {children}
      {hint && <p className="type-caption mt-1">{hint}</p>}
    </div>
  );
}

export function SectionCard({
  title,
  description,
  actions,
  children,
  className,
  bodyClassName,
}: {
  title: string;
  description?: string;
  actions?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
  bodyClassName?: string;
}) {
  return (
    <div className={cn('card overflow-hidden', className)}>
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 sm:gap-3 px-3.5 sm:px-5 py-3 sm:py-4 border-b border-neutral-100">
        <div className="min-w-0">
          <h2 className="type-section-title break-words">{title}</h2>
          {description && <p className="type-caption mt-0.5">{description}</p>}
        </div>
        {actions && <div className="flex flex-wrap items-center gap-2 shrink-0">{actions}</div>}
      </div>
      <div className={cn('p-3.5 sm:p-5 min-w-0', bodyClassName)}>{children}</div>
    </div>
  );
}

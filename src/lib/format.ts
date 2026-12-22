import { clsx, type ClassValue } from 'clsx';

export function cn(...inputs: ClassValue[]) {
  return clsx(inputs);
}

const etb = new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 });
export function formatETB(amount: number): string {
  const sign = amount < 0 ? '-' : '';
  return `${sign}${etb.format(Math.abs(amount))} ETB`;
}

export function splitMoneyETB(amount: number): { num: string; unit: string } {
  const sign = amount < 0 ? '-' : '';
  return { num: `${sign}${etb.format(Math.abs(amount))}`, unit: 'ETB' };
}

export function formatNumber(n: number): string {
  return etb.format(n);
}

export function formatDate(iso: string): string {
  return new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
}

export function formatCompactDateRange(
  startIso: string,
  endIso: string,
  opts: { includeYear?: boolean } = {},
): string {
  const { includeYear = true } = opts;
  const start = new Date(startIso);
  const end = new Date(endIso);
  const sameYear = start.getFullYear() === end.getFullYear();
  const sameMonth = sameYear && start.getMonth() === end.getMonth();
  const endMonth = end.toLocaleDateString('en-GB', { month: 'short' });
  const yr = includeYear ? ` ${end.getFullYear()}` : '';
  if (sameMonth) {
    return `${start.getDate()}–${end.getDate()} ${endMonth}${yr}`;
  }
  const startMonth = start.toLocaleDateString('en-GB', { month: 'short' });
  if (sameYear) {
    return `${start.getDate()} ${startMonth}–${end.getDate()} ${endMonth}${yr}`;
  }
  return `${start.getDate()} ${startMonth}–${end.getDate()} ${endMonth}${yr}`;
}

export function formatDateTime(iso: string): string {
  return new Date(iso).toLocaleString('en-GB', {
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function relativeTime(iso: string): string {
  const then = new Date(iso).getTime();
  const now = Date.now();
  const diff = Math.max(0, now - then);
  const mins = Math.floor(diff / 60000);
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins}m ago`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  if (days < 7) return `${days}d ago`;
  const weeks = Math.floor(days / 7);
  if (weeks < 5) return `${weeks}w ago`;
  return formatDate(iso);
}

export function initials(name: string): string {
  return name
    .split(' ')
    .map((p) => p[0])
    .filter(Boolean)
    .slice(0, 2)
    .join('')
    .toUpperCase();
}

// Fixed "now" so the prototype's mock data always reads consistently.
export const MOCK_NOW = new Date('2026-12-13T10:00:00');

/** Monday-based week key like 2026-W49 */
export function weekKeyOf(date: Date): string {
  const d = new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()));
  const dayNum = d.getUTCDay() || 7;
  d.setUTCDate(d.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
  const week = Math.ceil(((d.getTime() - yearStart.getTime()) / 86400000 + 1) / 7);
  return `${d.getUTCFullYear()}-W${String(week).padStart(2, '0')}`;
}

export function weekRange(week: string): { start: string; end: string } {
  const [y, w] = week.split('-W').map(Number);
  const simple = new Date(Date.UTC(y, 0, 1 + (w - 1) * 7));
  const dow = simple.getUTCDay() || 7;
  const monday = new Date(simple);
  if (dow <= 4) monday.setUTCDate(simple.getUTCDate() - dow + 1);
  else monday.setUTCDate(simple.getUTCDate() + 8 - dow);
  const sunday = new Date(monday);
  sunday.setUTCDate(monday.getUTCDate() + 6);
  return { start: monday.toISOString().slice(0, 10), end: sunday.toISOString().slice(0, 10) };
}

export function uid(prefix: string): string {
  return `${prefix}-${Math.random().toString(36).slice(2, 8)}${Date.now().toString(36).slice(-4)}`;
}

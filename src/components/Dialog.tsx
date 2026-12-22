import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { AlertTriangle, X } from 'lucide-react';
import { cn } from '@/lib/format';

// Ref-count body scroll lock so nested confirmation dialogs keep scroll locked behind them.
let openDialogLocks = 0;

function useBodyScrollLock(active: boolean) {
  useEffect(() => {
    if (!active) return undefined;
    openDialogLocks += 1;
    document.documentElement.style.overflow = 'hidden';
    document.body.style.overflow = 'hidden';
    return () => {
      openDialogLocks = Math.max(0, openDialogLocks - 1);
      if (openDialogLocks === 0) {
        document.documentElement.style.overflow = '';
        document.body.style.overflow = '';
      }
    };
  }, [active]);
}

export function Dialog({
  open,
  onClose,
  title,
  description,
  children,
  footer,
  wide,
  nested,
  closeDisabled = false,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  description?: string;
  children: React.ReactNode;
  footer?: React.ReactNode;
  wide?: boolean;
  nested?: boolean;
  closeDisabled?: boolean;
}) {
  useBodyScrollLock(open);

  useEffect(() => {
    if (!open || closeDisabled) return undefined;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose, closeDisabled]);

  if (!open || typeof document === 'undefined') return null;

  return createPortal(
    <div
      className={cn(
        'fixed inset-0 flex items-end sm:items-center justify-center p-0 sm:p-6',
        nested ? 'z-[110]' : 'z-[100]',
      )}
      role="dialog"
      aria-modal="true"
      aria-label={title}
    >
      <div
        className="fixed inset-0 bg-neutral-900/50 backdrop-blur-[2px]"
        onClick={() => {
          if (!closeDisabled) onClose();
        }}
      />
      <div
        className={cn(
          'relative z-10 w-full rounded-t-2xl sm:rounded-2xl shadow-pop border border-neutral-200 max-h-[92dvh] sm:max-h-[90dvh] flex flex-col min-w-0 overflow-hidden bg-[var(--app-surface)]',
          wide ? 'sm:max-w-3xl' : 'sm:max-w-lg',
        )}
      >
        <div className="flex items-start justify-between gap-3 px-4 sm:px-6 pt-4 sm:pt-5 pb-3.5 border-b border-neutral-100 shrink-0 bg-[var(--app-surface)]">
          <div className="min-w-0 flex-1">
            <h2 className="type-section-title break-words">{title}</h2>
            {description && <p className="type-caption mt-0.5 break-words">{description}</p>}
          </div>
          <button
            type="button"
            className="btn-ghost btn-sm shrink-0 -mr-1 -mt-0.5 min-w-[2.25rem] min-h-[2.25rem]"
            disabled={closeDisabled}
            onClick={onClose}
            aria-label="Close dialog"
          >
            <X size={16} />
          </button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 sm:px-6 py-4 sm:py-5">
          {children}
        </div>
        {footer && (
          <div
            className="shrink-0 border-t border-neutral-100 bg-[var(--app-surface)] px-4 sm:px-6 py-3 flex flex-wrap items-center justify-end gap-2"
            style={{ paddingBottom: 'max(0.75rem, var(--safe-bottom))' }}
          >
            {footer}
          </div>
        )}
      </div>
    </div>,
    document.body,
  );
}

export const ResponsiveModal = Dialog;

export function ResponsiveDrawer({
  open,
  onClose,
  title,
  side = 'left',
  children,
}: {
  open: boolean;
  onClose: () => void;
  title?: string;
  side?: 'left' | 'right';
  children: React.ReactNode;
}) {
  useBodyScrollLock(open);

  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open || typeof document === 'undefined') return null;

  return createPortal(
    <div className="fixed inset-0 z-[100]" role="dialog" aria-modal="true" aria-label={title ?? 'Navigation menu'}>
      <div className="fixed inset-0 bg-neutral-900/50 backdrop-blur-[1px]" onClick={onClose} />
      <aside
        className={cn(
          'fixed inset-y-0 z-10 w-72 max-w-[85vw] bg-[var(--app-surface)] shadow-pop flex flex-col overflow-hidden',
          side === 'left' ? 'left-0' : 'right-0',
        )}
        style={{
          paddingTop: 'var(--safe-top)',
          paddingBottom: 'var(--safe-bottom)',
        }}
      >
        {children}
      </aside>
    </div>,
    document.body,
  );
}

export function FormSection({
  title,
  description,
  children,
  className,
}: {
  title: string;
  description?: string;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <section className={cn('space-y-3 pt-1', className)}>
      <div className="border-b border-neutral-100 pb-2">
        <h3 className="text-sm font-semibold text-neutral-900">{title}</h3>
        {description && <p className="type-caption mt-0.5">{description}</p>}
      </div>
      <div className="space-y-3.5">{children}</div>
    </section>
  );
}

export function FormActions({
  children,
  className,
}: {
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={cn('flex flex-wrap items-center justify-end gap-2 w-full sm:w-auto', className)}>
      {children}
    </div>
  );
}

export function ConfirmDeleteDialog({
  open,
  onClose,
  onConfirm,
  title,
  description,
  confirmLabel = 'Confirm',
  tone = 'danger',
}: {
  open: boolean;
  onClose: () => void;
  onConfirm: () => Promise<void> | void;
  title: string;
  description: string;
  confirmLabel?: string;
  tone?: 'danger' | 'primary';
}) {
  const [busy, setBusy] = useState(false);

  const handleConfirm = async () => {
    setBusy(true);
    try {
      await onConfirm();
      onClose();
    } catch {
      // Error toast already reported by store
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog
      open={open}
      onClose={() => !busy && onClose()}
      closeDisabled={busy}
      title={title}
      nested
      footer={
        <>
          <button type="button" className="btn-secondary" disabled={busy} onClick={onClose}>
            Cancel
          </button>
          <button
            type="button"
            className={tone === 'danger' ? 'btn-danger' : 'btn-primary'}
            disabled={busy}
            onClick={() => void handleConfirm()}
          >
            {busy ? 'Working...' : confirmLabel}
          </button>
        </>
      }
    >
      <div className="flex items-start gap-3">
        <span
          className={cn(
            'w-9 h-9 rounded-lg grid place-items-center shrink-0',
            tone === 'danger' ? 'bg-red-50 text-red-600' : 'bg-brand-50 text-brand-700',
          )}
        >
          <AlertTriangle size={18} />
        </span>
        <p className="text-sm text-neutral-600 leading-relaxed break-words">{description}</p>
      </div>
    </Dialog>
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

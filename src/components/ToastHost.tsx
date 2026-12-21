import React from 'react';
import { Info, X, CheckCircle2, AlertTriangle } from 'lucide-react';
import { useStore } from '@/lib/store';
import { cn } from '@/lib/format';

export function ToastHost() {
  const { toasts, dismissToast } = useStore();
  if (toasts.length === 0) return null;
  return (
    <div className="fixed bottom-20 sm:bottom-6 right-4 sm:right-6 z-[70] flex flex-col gap-2 max-w-[calc(100vw-2rem)] sm:max-w-sm" role="status" aria-live="polite">
      {toasts.map((t) => (
        <div
          key={t.id}
          className={cn(
            'animate-toast-in flex items-start gap-2.5 rounded-lg border px-4 py-3 shadow-pop bg-white text-sm',
            t.kind === 'success' && 'border-emerald-200',
            t.kind === 'error' && 'border-red-200',
            t.kind === 'info' && 'border-sky-200',
          )}
        >
          {t.kind === 'success' && <CheckCircle2 size={17} className="text-emerald-600 shrink-0 mt-0.5" />}
          {t.kind === 'error' && <AlertTriangle size={17} className="text-red-600 shrink-0 mt-0.5" />}
          {t.kind === 'info' && <Info size={17} className="text-sky-600 shrink-0 mt-0.5" />}
          <p className="text-neutral-700 flex-1">{t.message}</p>
          <button onClick={() => dismissToast(t.id)} className="text-neutral-400 hover:text-neutral-600" aria-label="Dismiss">
            <X size={15} />
          </button>
        </div>
      ))}
    </div>
  );
}

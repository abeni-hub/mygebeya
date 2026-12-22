import { Monitor, Moon, Sun } from 'lucide-react';
import { useTheme } from '@/lib/useTheme';
import type { ThemeMode } from '@/lib/themeContext';
import { cn } from '@/lib/format';

const OPTIONS: { id: ThemeMode; label: string; icon: typeof Sun }[] = [
  { id: 'light', label: 'Light', icon: Sun },
  { id: 'dark', label: 'Dark', icon: Moon },
  { id: 'system', label: 'System', icon: Monitor },
];

export function ThemeSwitch({
  compact = false,
  className,
}: {
  compact?: boolean;
  className?: string;
}) {
  const { mode, resolved, setMode } = useTheme();

  return (
    <div className={cn('space-y-1.5 min-w-0', className)}>
      <div
        className={cn('segmented grid-cols-3', compact && 'p-0.5')}
        role="radiogroup"
        aria-label="Theme preference"
      >
        {OPTIONS.map((opt) => {
          const Icon = opt.icon;
          const active = mode === opt.id;
          return (
            <button
              key={opt.id}
              type="button"
              role="radio"
              aria-checked={active}
              onClick={() => setMode(opt.id)}
              className={cn(
                'segmented-btn',
                compact && 'min-h-[2rem] px-2 py-1 text-[11px]',
                active && 'segmented-btn-active font-semibold',
              )}
            >
              <Icon size={compact ? 13 : 14} className={active ? 'text-accent' : undefined} aria-hidden="true" />
              <span>{opt.label}</span>
            </button>
          );
        })}
      </div>
      {!compact && mode === 'system' && (
        <p className="type-caption">
          Following system theme (currently {resolved}).
        </p>
      )}
    </div>
  );
}

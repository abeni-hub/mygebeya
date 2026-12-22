import React, { useState } from 'react';
import { Eye, EyeOff } from 'lucide-react';
import { cn } from '@/lib/format';

export function PasswordInput({
  id,
  value,
  onChange,
  placeholder,
  autoComplete,
  leftIcon,
  className,
  disabled,
  required,
}: {
  id?: string;
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  autoComplete?: 'current-password' | 'new-password' | string;
  leftIcon?: React.ReactNode;
  className?: string;
  disabled?: boolean;
  required?: boolean;
}) {
  const [visible, setVisible] = useState(false);

  return (
    <div className="relative w-full min-w-0">
      {leftIcon && (
        <span
          className="pointer-events-none absolute inset-y-0 left-0 flex items-center pl-3 text-ink-muted bg-transparent"
          aria-hidden="true"
        >
          {leftIcon}
        </span>
      )}
      <input
        id={id}
        type={visible ? 'text' : 'password'}
        className={cn('input pr-11', leftIcon && 'pl-10', className)}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        autoComplete={autoComplete}
        disabled={disabled}
        required={required}
      />
      <button
        type="button"
        onClick={() => setVisible((v) => !v)}
        disabled={disabled}
        aria-label={visible ? 'Hide password' : 'Show password'}
        aria-pressed={visible}
        className="absolute right-0.5 top-1/2 -translate-y-1/2 w-10 h-10 flex items-center justify-center rounded-md text-ink-muted hover:text-ink transition-colors bg-transparent disabled:opacity-40"
      >
        {visible ? <EyeOff size={16} /> : <Eye size={16} />}
      </button>
    </div>
  );
}

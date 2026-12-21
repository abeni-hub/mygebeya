import React, { useState } from 'react';
import { Boxes, Lock, LogIn, Phone } from 'lucide-react';

export function LoginScreen({
  title = 'Sign in to StockHub',
  subtitle = 'Enter your phone number or email and password to continue.',
  banner,
  onSubmit,
}: {
  title?: string;
  subtitle?: string;
  banner?: string;
  onSubmit: (identifier: string, password: string) => Promise<void>;
}) {
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!identifier.trim() || !password) {
      setError('Phone/email and password are required.');
      return;
    }
    setError('');
    setSubmitting(true);
    try {
      await onSubmit(identifier.trim(), password);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to sign in.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen flex items-center justify-center bg-neutral-50 p-4">
      <div className="w-full max-w-md card p-6 sm:p-8 space-y-6">
        <div className="flex items-center gap-3">
          <span className="w-10 h-10 rounded-xl bg-brand-600 text-white grid place-items-center shrink-0">
            <Boxes size={20} />
          </span>
          <div>
            <h1 className="text-xl font-display font-bold text-neutral-900">{title}</h1>
            <p className="text-xs text-neutral-500">{subtitle}</p>
          </div>
        </div>

        {banner && (
          <div className="rounded-lg bg-amber-50 border border-amber-200 px-3.5 py-2.5 text-xs text-amber-900">
            {banner}
          </div>
        )}

        <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
          <div>
            <label className="label" htmlFor="login-identifier">Phone or email</label>
            <div className="relative">
              <Phone size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-neutral-400" />
              <input
                id="login-identifier"
                className="input pl-9"
                value={identifier}
                onChange={(e) => setIdentifier(e.target.value)}
                placeholder="e.g. +251911100100 or owner@aurora.et"
                autoComplete="username"
              />
            </div>
          </div>

          <div>
            <label className="label" htmlFor="login-password">Password</label>
            <div className="relative">
              <Lock size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-neutral-400" />
              <input
                id="login-password"
                type="password"
                className="input pl-9"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Enter your password"
                autoComplete="current-password"
              />
            </div>
          </div>

          {error && (
            <p className="text-sm text-red-600 bg-red-50 border border-red-200 rounded-lg px-3 py-2">
              {error}
            </p>
          )}

          <button type="submit" className="btn-primary w-full justify-center" disabled={submitting}>
            <LogIn size={16} /> {submitting ? 'Signing in...' : 'Sign in'}
          </button>
        </form>
      </div>
    </div>
  );
}

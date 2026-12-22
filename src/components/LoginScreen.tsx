import React, { useEffect, useState } from 'react';
import { AtSign, Boxes, Lock, LogIn, MapPin, Phone, User, UserPlus } from 'lucide-react';
import { formatTelegramHandle, getCachedLoginIdentifier, registerReseller } from '@/lib/api';
import { PasswordInput } from '@/components/PasswordInput';
import { ThemeSwitch } from '@/components/ThemeSwitch';

export interface TelegramPrefill {
  username?: string;
  firstName?: string;
  initData?: string;
}

export function LoginScreen({
  title = 'Sign in to MyGebeya',
  subtitle = 'Use your Telegram username, phone number, or email and password.',
  banner,
  allowRegister = true,
  defaultIdentifier,
  telegramPrefill,
  onSubmit,
}: {
  title?: string;
  subtitle?: string;
  banner?: string;
  allowRegister?: boolean;
  defaultIdentifier?: string;
  telegramPrefill?: TelegramPrefill;
  onSubmit: (identifier: string, password: string) => Promise<void>;
}) {
  const prefilledHandle = formatTelegramHandle(telegramPrefill?.username) || defaultIdentifier || getCachedLoginIdentifier();

  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [identifier, setIdentifier] = useState(prefilledHandle);
  const [touchedId, setTouchedId] = useState(false);
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState<{ kind: 'info' | 'success'; text: string } | null>(
    banner ? { kind: 'info', text: banner } : null,
  );

  // Registration form fields
  const [regUsername, setRegUsername] = useState(formatTelegramHandle(telegramPrefill?.username));
  const [regName, setRegName] = useState(telegramPrefill?.firstName ?? '');
  const [regPhone, setRegPhone] = useState('');
  const [regTown, setRegTown] = useState('');
  const [regPassword, setRegPassword] = useState('');

  useEffect(() => {
    const handle = formatTelegramHandle(telegramPrefill?.username);
    if (handle) {
      if (!touchedId) setIdentifier(handle);
      setRegUsername((prev) => prev || handle);
    }
    if (telegramPrefill?.firstName) {
      setRegName((prev) => prev || telegramPrefill.firstName || '');
    }
  }, [telegramPrefill?.username, telegramPrefill?.firstName, touchedId]);

  useEffect(() => {
    if (banner) setNotice({ kind: 'info', text: banner });
  }, [banner]);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!identifier.trim() || !password) {
      setError('Telegram username, phone, or email and password are required.');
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

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!regName.trim()) return setError('Full name is required.');
    if (!regPhone.trim()) return setError('Phone number is required.');
    if (regPassword.length < 8) return setError('Password must be at least 8 characters.');

    setError('');
    setSubmitting(true);
    try {
      const res = await registerReseller({
        full_name: regName.trim(),
        phone: regPhone.trim(),
        town: regTown.trim(),
        telegram_username: regUsername.trim().replace(/^@+/, ''),
        password: regPassword,
        init_data: telegramPrefill?.initData ?? '',
      });
      const cachedHandle =
        formatTelegramHandle(res.user.telegram_username || res.user.telegram?.username || regUsername) ||
        regPhone.trim();

      setIdentifier(cachedHandle);
      setPassword('');
      setRegPassword('');
      setMode('login');
      setNotice({
        kind: 'success',
        text: `${res.detail} Your username (${cachedHandle}) is filled in below — once the shop Owner approves your account, enter your password to sign in.`,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to register.');
    } finally {
      setSubmitting(false);
    }
  };

  const hasDetectedTgUsername = Boolean(formatTelegramHandle(telegramPrefill?.username));

  return (
    <div className="min-h-[100dvh] flex flex-col items-center justify-center bg-canvas p-3 sm:p-4">
      <div className="w-full max-w-md space-y-3">
        <div className="flex justify-end">
          <div className="w-56">
            <ThemeSwitch compact />
          </div>
        </div>
        <div className="w-full card p-6 sm:p-8 space-y-5">
          <div className="flex items-center gap-3">
            <span className="w-10 h-10 rounded-xl bg-primary text-primary-fg grid place-items-center shrink-0">
              <Boxes size={20} />
            </span>
            <div className="min-w-0">
              <h1 className="text-xl font-display font-bold text-ink">
                {mode === 'register' ? 'Register as Partner Reseller' : title}
              </h1>
              <p className="text-xs text-ink-muted">
                {mode === 'register'
                  ? 'Submit your details once. Approval is confirmed by the shop Owner.'
                  : subtitle}
              </p>
            </div>
          </div>

          {allowRegister && (
            <div className="segmented grid-cols-2">
              <button
                type="button"
                onClick={() => {
                  setMode('login');
                  setError('');
                }}
                className={`segmented-btn ${mode === 'login' ? 'segmented-btn-active' : ''}`}
              >
                Sign in
              </button>
              <button
                type="button"
                onClick={() => {
                  setMode('register');
                  setError('');
                }}
                className={`segmented-btn ${mode === 'register' ? 'segmented-btn-active' : ''}`}
              >
                New reseller
              </button>
            </div>
          )}

          {notice && (
            <div className={notice.kind === 'success' ? 'alert-success' : 'alert-warning'}>
              {notice.text}
            </div>
          )}

          {mode === 'login' ? (
            <form onSubmit={(e) => void handleLogin(e)} className="space-y-4">
              <div>
                <label className="label" htmlFor="login-identifier">
                  Telegram username, phone, or email
                </label>
                <div className="relative">
                  <AtSign size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink-muted" />
                  <input
                    id="login-identifier"
                    className="input pl-10"
                    value={identifier}
                    onChange={(e) => { setTouchedId(true); setIdentifier(e.target.value); }}
                    placeholder="e.g. @username, +251911100100, or email"
                    autoComplete="username"
                  />
                </div>
                {hasDetectedTgUsername && (
                  <p className="mt-1 text-[11px] text-ink-muted">
                    Telegram username cached automatically — just enter your password.
                  </p>
                )}
              </div>

              <div>
                <label className="label" htmlFor="login-password">Password</label>
                <PasswordInput
                  id="login-password"
                  value={password}
                  onChange={setPassword}
                  placeholder="Enter your password"
                  autoComplete="current-password"
                  leftIcon={<Lock size={15} />}
                />
              </div>

              {error && (
                <p className="alert-error" role="alert">
                  {error}
                </p>
              )}

              <button type="submit" className="btn-primary w-full justify-center" disabled={submitting}>
                <LogIn size={16} /> {submitting ? 'Signing in...' : 'Sign in'}
              </button>
            </form>
          ) : (
            <form onSubmit={(e) => void handleRegister(e)} className="space-y-3.5">
              <div>
                <label className="label" htmlFor="reg-tg-username">
                  Telegram username {hasDetectedTgUsername ? '(from Telegram)' : '(optional)'}
                </label>
                <div className="relative">
                  <AtSign size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink-muted" />
                  <input
                    id="reg-tg-username"
                    className="input pl-10"
                    value={regUsername}
                    onChange={(e) => setRegUsername(e.target.value)}
                    readOnly={hasDetectedTgUsername}
                    placeholder="@your_telegram_username"
                  />
                </div>
              </div>

              <div>
                <label className="label" htmlFor="reg-name">Full name</label>
                <div className="relative">
                  <User size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink-muted" />
                  <input
                    id="reg-name"
                    className="input pl-10"
                    value={regName}
                    onChange={(e) => setRegName(e.target.value)}
                    placeholder="e.g. Selam Bekele"
                  />
                </div>
              </div>

              <div>
                <label className="label" htmlFor="reg-phone">Phone number</label>
                <div className="relative">
                  <Phone size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink-muted" />
                  <input
                    id="reg-phone"
                    className="input pl-10"
                    value={regPhone}
                    onChange={(e) => setRegPhone(e.target.value)}
                    placeholder="+251911000000"
                  />
                </div>
              </div>

              <div>
                <label className="label" htmlFor="reg-town">Area / town (optional)</label>
                <div className="relative">
                  <MapPin size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink-muted" />
                  <input
                    id="reg-town"
                    className="input pl-10"
                    value={regTown}
                    onChange={(e) => setRegTown(e.target.value)}
                    placeholder="e.g. Bole, Addis Ababa"
                  />
                </div>
              </div>

              <div>
                <label className="label" htmlFor="reg-password">Password (min 8 characters)</label>
                <PasswordInput
                  id="reg-password"
                  value={regPassword}
                  onChange={setRegPassword}
                  placeholder="Create a password"
                  autoComplete="new-password"
                  leftIcon={<Lock size={15} />}
                />
              </div>

              {error && (
                <p className="alert-error" role="alert">
                  {error}
                </p>
              )}

              <button type="submit" className="btn-primary w-full justify-center" disabled={submitting}>
                <UserPlus size={16} /> {submitting ? 'Submitting...' : 'Create reseller account'}
              </button>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}

import React, { useCallback, useEffect, useState } from 'react';
import { useTelegram } from './useTelegram';
import {
  API_BASE,
  formatTelegramHandle,
  linkTelegramIdentity,
  loginWithPassword,
  setCachedLoginIdentifier,
  setTokens,
  type ApiUser,
} from '@/lib/api';
import { LoginScreen } from '@/components/LoginScreen';

interface AuthState {
  status: 'loading' | 'authenticated' | 'unlinked' | 'inactive' | 'error';
  message?: string;
  tgUser?: { id?: number; username?: string; first_name?: string };
}

export function TelegramAuthGuard({
  children,
  onAuthenticatedUser,
  skipAutoAuth = false,
}: {
  children: React.ReactNode;
  onAuthenticatedUser?: (user: ApiUser) => Promise<void> | void;
  skipAutoAuth?: boolean;
}) {
  const { isTelegram, isReady, initData, telegramUser } = useTelegram();
  const [auth, setAuth] = useState<AuthState>({
    status: isTelegram && !skipAutoAuth ? 'loading' : 'authenticated',
  });

  const authenticate = useCallback(async () => {
    if (!isTelegram || skipAutoAuth) {
      setAuth({ status: 'authenticated' });
      return;
    }
    setAuth({ status: 'loading' });
    try {
      const resp = await fetch(`${API_BASE}/auth/telegram/`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ init_data: initData }),
      });
      const data = await resp.json();

      if (resp.ok && data.access && data.user) {
        setTokens(data.access, data.refresh);
        await onAuthenticatedUser?.(data.user as ApiUser);
        setAuth({ status: 'authenticated' });
        return;
      }

      if (data.code === 'telegram_not_linked') {
        const tgUser = (data.telegram_user as AuthState['tgUser'] | undefined) ?? telegramUser ?? undefined;
        const cached = formatTelegramHandle(tgUser?.username);
        if (cached) setCachedLoginIdentifier(cached);
        setAuth({ status: 'unlinked', message: data.detail, tgUser });
      } else if (data.code === 'account_inactive') {
        setAuth({ status: 'inactive', message: data.detail });
      } else {
        setAuth({ status: 'error', message: data.detail ?? 'Telegram authentication failed.' });
      }
    } catch {
      setAuth({
        status: 'error',
        message: 'Unable to reach server. Please check your connection and try again.',
      });
    }
  }, [isTelegram, skipAutoAuth, initData, telegramUser, onAuthenticatedUser]);

  useEffect(() => {
    if (isReady && isTelegram && !skipAutoAuth) {
      void authenticate();
    }
  }, [isReady, isTelegram, skipAutoAuth, authenticate]);

  if (!isTelegram || skipAutoAuth) {
    return <>{children}</>;
  }

  if (auth.status === 'loading') {
    return (
      <div className="min-h-screen flex items-center justify-center p-6 text-center bg-slate-50">
        <div className="space-y-2">
          <div className="w-8 h-8 border-2 border-slate-900 border-t-transparent rounded-full animate-spin mx-auto" />
          <p className="text-sm font-medium text-slate-700">Verifying Telegram session…</p>
        </div>
      </div>
    );
  }

  if (auth.status === 'unlinked') {
    const detectedUser = auth.tgUser ?? telegramUser ?? undefined;
    return (
      <LoginScreen
        title="Sign in or Register"
        subtitle="Sign in with your password to link Telegram, or register as a new partner reseller."
        banner={auth.message}
        defaultIdentifier={formatTelegramHandle(detectedUser?.username)}
        telegramPrefill={{
          username: detectedUser?.username,
          firstName: detectedUser?.first_name,
          initData,
        }}
        onSubmit={async (identifier, password) => {
          const res = await loginWithPassword(identifier, password);
          await linkTelegramIdentity(initData);
          await onAuthenticatedUser?.(res.user);
          setAuth({ status: 'authenticated' });
        }}
      />
    );
  }

  if (auth.status === 'inactive' || auth.status === 'error') {
    return (
      <div className="min-h-screen flex items-center justify-center p-6 bg-slate-50">
        <div className="max-w-sm w-full bg-white rounded-xl border border-slate-200 p-6 space-y-4 text-center shadow-sm">
          <h1 className="text-lg font-semibold text-slate-900">
            {auth.status === 'inactive' ? 'Account Pending Approval' : 'Authentication Error'}
          </h1>
          <p className="text-sm text-slate-600">{auth.message}</p>
          <button
            type="button"
            onClick={() => void authenticate()}
            className="w-full py-2.5 px-4 rounded-lg bg-slate-900 text-white text-sm font-medium hover:bg-slate-800"
          >
            Retry Verification
          </button>
          <button
            type="button"
            onClick={() => setAuth({ status: 'unlinked', tgUser: telegramUser ?? undefined })}
            className="w-full py-2 px-4 rounded-lg border border-slate-200 text-slate-700 text-sm font-medium hover:bg-slate-50"
          >
            Sign in with password
          </button>
        </div>
      </div>
    );
  }

  return <>{children}</>;
}

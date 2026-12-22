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
      <div className="min-h-[100dvh] flex items-center justify-center p-6 text-center bg-canvas">
        <div className="space-y-2">
          <div className="w-8 h-8 border-2 border-accent border-t-transparent rounded-full animate-spin mx-auto" />
          <p className="text-sm font-medium text-ink-secondary">Verifying Telegram session…</p>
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
      <div className="min-h-[100dvh] flex items-center justify-center p-6 bg-canvas">
        <div className="max-w-sm w-full card p-6 space-y-4 text-center">
          <h1 className="text-lg font-semibold text-ink">
            {auth.status === 'inactive' ? 'Account Pending Approval' : 'Authentication Error'}
          </h1>
          <p className="text-sm text-ink-secondary">{auth.message}</p>
          <button
            type="button"
            onClick={() => void authenticate()}
            className="btn-primary w-full justify-center"
          >
            Retry Verification
          </button>
          <button
            type="button"
            onClick={() => setAuth({ status: 'unlinked', tgUser: telegramUser ?? undefined })}
            className="btn-secondary w-full justify-center"
          >
            Sign in with password
          </button>
        </div>
      </div>
    );
  }

  return <>{children}</>;
}

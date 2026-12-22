import React, { createContext, useCallback, useEffect, useMemo, useState } from 'react';
import { formatTelegramHandle, setCachedLoginIdentifier } from '@/lib/api';
import {
  applySafeAreaInsets,
  applyTelegramTheme,
  getTelegramWebApp,
  isRunningInTelegram,
  type TelegramWebApp,
} from './telegram';

export interface TelegramWebUser {
  id: number;
  first_name?: string;
  username?: string;
}

export interface TelegramContextValue {
  webApp: TelegramWebApp | null;
  isTelegram: boolean;
  isReady: boolean;
  colorScheme: 'light' | 'dark';
  initData: string;
  startParam: string;
  telegramUser: TelegramWebUser | null;
  setClosingConfirmation: (enabled: boolean) => void;
  bindBackButton: (visible: boolean, onBack: () => void) => () => void;
}

export const TelegramContext = createContext<TelegramContextValue | null>(null);

export function TelegramProvider({ children }: { children: React.ReactNode }) {
  const webApp = getTelegramWebApp();
  const isTelegram = isRunningInTelegram();
  const telegramUser = webApp?.initDataUnsafe?.user ?? null;
  const [isReady, setIsReady] = useState(false);
  const [colorScheme, setColorScheme] = useState<'light' | 'dark'>(webApp?.colorScheme ?? 'light');

  useEffect(() => {
    const cached = formatTelegramHandle(telegramUser?.username);
    if (cached) setCachedLoginIdentifier(cached);
  }, [telegramUser?.username]);

  useEffect(() => {
    if (!webApp) {
      setIsReady(true);
      return;
    }

    webApp.ready();
    webApp.expand();
    applyTelegramTheme(webApp);
    applySafeAreaInsets(webApp);
    setColorScheme(webApp.colorScheme ?? 'light');
    setIsReady(true);

    const onThemeChanged = () => {
      applyTelegramTheme(webApp);
      setColorScheme(webApp.colorScheme ?? 'light');
    };
    const onViewportChanged = () => {
      applySafeAreaInsets(webApp);
    };

    const events = ['viewportChanged', 'safeAreaChanged', 'contentSafeAreaChanged'] as const;
    webApp.onEvent?.('themeChanged', onThemeChanged);
    for (const ev of events) webApp.onEvent?.(ev, onViewportChanged);
    return () => {
      webApp.offEvent?.('themeChanged', onThemeChanged);
      for (const ev of events) webApp.offEvent?.(ev, onViewportChanged);
    };
  }, [webApp, isTelegram]);

  const setClosingConfirmation = useCallback(
    (enabled: boolean) => {
      if (!webApp) return;
      if (enabled) webApp.enableClosingConfirmation();
      else webApp.disableClosingConfirmation();
    },
    [webApp],
  );

  const bindBackButton = useCallback(
    (visible: boolean, onBack: () => void) => {
      if (!webApp?.BackButton) return () => {};
      if (visible) {
        webApp.BackButton.show();
        webApp.BackButton.onClick(onBack);
      } else {
        webApp.BackButton.hide();
      }
      return () => {
        webApp.BackButton.offClick(onBack);
      };
    },
    [webApp],
  );

  const value = useMemo<TelegramContextValue>(
    () => ({
      webApp,
      isTelegram,
      isReady,
      colorScheme,
      initData: webApp?.initData ?? '',
      startParam: webApp?.initDataUnsafe?.start_param ?? '',
      telegramUser,
      setClosingConfirmation,
      bindBackButton,
    }),
    [webApp, isTelegram, isReady, colorScheme, telegramUser, setClosingConfirmation, bindBackButton],
  );

  return <TelegramContext.Provider value={value}>{children}</TelegramContext.Provider>;
}

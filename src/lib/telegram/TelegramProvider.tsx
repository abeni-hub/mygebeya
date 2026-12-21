import React, { createContext, useCallback, useEffect, useMemo, useState } from 'react';
import {
  applySafeAreaInsets,
  applyTelegramTheme,
  getTelegramWebApp,
  isRunningInTelegram,
  type TelegramWebApp,
} from './telegram';

export interface TelegramContextValue {
  webApp: TelegramWebApp | null;
  isTelegram: boolean;
  isReady: boolean;
  colorScheme: 'light' | 'dark';
  initData: string;
  startParam: string;
  setClosingConfirmation: (enabled: boolean) => void;
  bindBackButton: (visible: boolean, onBack: () => void) => () => void;
}

export const TelegramContext = createContext<TelegramContextValue | null>(null);

export function TelegramProvider({ children }: { children: React.ReactNode }) {
  const webApp = getTelegramWebApp();
  const isTelegram = isRunningInTelegram();
  const [isReady, setIsReady] = useState(false);
  const [colorScheme, setColorScheme] = useState<'light' | 'dark'>(webApp?.colorScheme ?? 'light');

  useEffect(() => {
    if (!webApp) {
      setIsReady(true);
      return;
    }

    webApp.ready();
    if (isTelegram) {
      webApp.expand();
    }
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

    webApp.onEvent('themeChanged', onThemeChanged);
    webApp.onEvent('viewportChanged', onViewportChanged);
    return () => {
      webApp.offEvent('themeChanged', onThemeChanged);
      webApp.offEvent('viewportChanged', onViewportChanged);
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
      setClosingConfirmation,
      bindBackButton,
    }),
    [webApp, isTelegram, isReady, colorScheme, setClosingConfirmation, bindBackButton],
  );

  return <TelegramContext.Provider value={value}>{children}</TelegramContext.Provider>;
}

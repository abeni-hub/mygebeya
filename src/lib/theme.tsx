import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useTelegram } from '@/lib/telegram/useTelegram';
import { syncTelegramChromeColors } from '@/lib/telegram/telegram';
import { useStore } from '@/lib/store';
import { ThemeContext, type ResolvedTheme, type ThemeMode } from './themeContext';

const DEVICE_THEME_KEY = 'mygebeya_theme_mode';
const LAST_USER_KEY = 'mygebeya_last_user_id';

function userThemeKey(userId?: string | null): string {
  return userId ? `${DEVICE_THEME_KEY}_${userId}` : DEVICE_THEME_KEY;
}

function readLocalTheme(userId?: string | null): ThemeMode {
  try {
    const val = (userId && localStorage.getItem(userThemeKey(userId))) || localStorage.getItem(DEVICE_THEME_KEY);
    return val === 'light' || val === 'dark' || val === 'system' ? val : 'system';
  } catch {
    return 'system';
  }
}

function writeLocalTheme(mode: ThemeMode, userId?: string | null): void {
  try {
    localStorage.setItem(DEVICE_THEME_KEY, mode);
    if (userId) {
      localStorage.setItem(LAST_USER_KEY, userId);
      localStorage.setItem(userThemeKey(userId), mode);
    }
  } catch {
    // ignore storage errors in restricted webviews
  }
}

function readMediaDark(): boolean {
  if (typeof window === 'undefined' || !window.matchMedia) return false;
  return window.matchMedia('(prefers-color-scheme: dark)').matches;
}

function applyRootTheme(resolved: ResolvedTheme): void {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  root.classList.toggle('dark', resolved === 'dark');
  root.classList.toggle('light', resolved === 'light');
  root.dataset.theme = resolved;
  root.style.colorScheme = resolved;
  root.style.backgroundColor = resolved === 'dark' ? '#0B1110' : '#F6F8F7';
}

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const { currentUser } = useStore();
  const { webApp, isTelegram, colorScheme } = useTelegram();
  const userId = currentUser?.id ?? null;

  const [mode, setModeState] = useState<ThemeMode>(() => readLocalTheme(userId));
  const [mediaDark, setMediaDark] = useState<boolean>(readMediaDark);

  useEffect(() => {
    if (userId) {
      try {
        localStorage.setItem(LAST_USER_KEY, userId);
        const perUser = localStorage.getItem(userThemeKey(userId));
        if (perUser === 'light' || perUser === 'dark' || perUser === 'system') {
          setModeState(perUser);
          localStorage.setItem(DEVICE_THEME_KEY, perUser);
        }
      } catch {
        // ignore storage errors
      }
    }
  }, [userId]);

  useEffect(() => {
    if (!isTelegram || !webApp?.CloudStorage) return;
    try {
      webApp.CloudStorage.getItem(userThemeKey(userId), (err, value) => {
        if (!err && (value === 'light' || value === 'dark' || value === 'system')) {
          setModeState(value);
          writeLocalTheme(value, userId);
        }
      });
    } catch {
      // CloudStorage unsupported
    }
  }, [isTelegram, webApp, userId]);

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const onChange = (e: MediaQueryListEvent) => setMediaDark(e.matches);
    setMediaDark(mq.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  const systemResolved: ResolvedTheme = isTelegram
    ? colorScheme
    : mediaDark
      ? 'dark'
      : 'light';

  const resolved: ResolvedTheme = mode === 'system' ? systemResolved : mode;

  useEffect(() => {
    applyRootTheme(resolved);
    if (isTelegram) syncTelegramChromeColors(webApp, resolved);
  }, [resolved, isTelegram, webApp]);

  const setMode = useCallback(
    (next: ThemeMode) => {
      setModeState(next);
      writeLocalTheme(next, userId);
      if (isTelegram && webApp?.CloudStorage) {
        try {
          webApp.CloudStorage.setItem(userThemeKey(userId), next);
        } catch {
          // ignore CloudStorage write error
        }
      }
    },
    [userId, isTelegram, webApp],
  );

  const value = useMemo(
    () => ({ mode, resolved, setMode }),
    [mode, resolved, setMode],
  );

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

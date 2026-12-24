export interface TelegramThemeParams {
  bg_color?: string;
  text_color?: string;
  hint_color?: string;
  link_color?: string;
  button_color?: string;
  button_text_color?: string;
  secondary_bg_color?: string;
}

export interface TelegramSafeAreaInset {
  top: number;
  bottom: number;
  left: number;
  right: number;
}

export interface TelegramWebApp {
  initData: string;
  initDataUnsafe?: {
    start_param?: string;
    user?: {
      id: number;
      first_name?: string;
      username?: string;
    };
  };
  version: string;
  platform: string;
  colorScheme: 'light' | 'dark';
  themeParams: TelegramThemeParams;
  isExpanded: boolean;
  viewportHeight: number;
  viewportStableHeight: number;
  safeAreaInset?: TelegramSafeAreaInset;
  contentSafeAreaInset?: TelegramSafeAreaInset;
  BackButton: {
    isVisible: boolean;
    show: () => void;
    hide: () => void;
    onClick: (cb: () => void) => void;
    offClick: (cb: () => void) => void;
  };
  MainButton: {
    text: string;
    isVisible: boolean;
    show: () => void;
    hide: () => void;
    onClick: (cb: () => void) => void;
    offClick: (cb: () => void) => void;
    showProgress: (leaveActive?: boolean) => void;
    hideProgress: () => void;
  };
  ready: () => void;
  expand: () => void;
  close: () => void;
  openTelegramLink?: (url: string) => void;
  openLink?: (url: string) => void;
  enableClosingConfirmation: () => void;
  disableClosingConfirmation: () => void;
  onEvent: (eventType: string, cb: () => void) => void;
  offEvent: (eventType: string, cb: () => void) => void;
  setHeaderColor?: (color: string) => void;
  setBackgroundColor?: (color: string) => void;
  setBottomBarColor?: (color: string) => void;
  CloudStorage?: {
    getItem: (key: string, cb: (error: unknown, value?: string) => void) => void;
    setItem: (key: string, value: string, cb?: (error: unknown, stored?: boolean) => void) => void;
  };
}

declare global {
  interface Window {
    Telegram?: {
      WebApp?: TelegramWebApp;
    };
  }
}

export function getTelegramWebApp(): TelegramWebApp | null {
  if (typeof window === 'undefined') return null;
  return window.Telegram?.WebApp ?? null;
}

export function isRunningInTelegram(): boolean {
  const wa = getTelegramWebApp();
  return Boolean(wa && wa.initData && wa.initData.length > 0);
}

/**
 * Sync Telegram's WebApp header, background and bottom bar colors with the active theme.
 * Does NOT let Telegram themeParams override brand colors.
 */
export function syncTelegramChromeColors(wa: TelegramWebApp | null, resolved: 'light' | 'dark'): void {
  if (!wa) return;
  const surfaceHex = resolved === 'dark' ? '#121A18' : '#FFFFFF';
  const bgHex = resolved === 'dark' ? '#0B1110' : '#F6F8F7';
  try {
    wa.setBackgroundColor?.(bgHex);
    wa.setHeaderColor?.(surfaceHex);
    wa.setBottomBarColor?.(surfaceHex);
  } catch {
    // Older Telegram client versions ignore setBottomBarColor or custom hexes
  }
}

export function applyTelegramTheme(wa: TelegramWebApp | null): void {
  if (typeof document === 'undefined' || !wa) return;
  document.documentElement.dataset.tgTheme = wa.colorScheme || 'light';
}

export function applySafeAreaInsets(wa: TelegramWebApp | null): void {
  if (typeof document === 'undefined' || !wa) return;
  const root = document.documentElement;
  const sides: (keyof TelegramSafeAreaInset)[] = ['top', 'bottom', 'left', 'right'];
  for (const side of sides) {
    const val = (wa.safeAreaInset?.[side] ?? 0) + (wa.contentSafeAreaInset?.[side] ?? 0);
    root.style.setProperty(`--tg-safe-${side}`, `${val}px`);
  }
}

export function buildTelegramDirectUrl(username: string, message: string): string {
  const cleanHandle = username.trim().replace(/^@+/, '');
  return `https://t.me/${encodeURIComponent(cleanHandle)}?text=${encodeURIComponent(message)}`;
}

export function openTelegramChatWithMessage(
  wa: TelegramWebApp | null,
  username: string,
  message: string,
): string {
  const url = buildTelegramDirectUrl(username, message);
  const inMiniApp = Boolean(wa && wa.initData && wa.initData.length > 0);
  try {
    // Only invoke Telegram WebApp bridge inside an actual Mini App session; outside Telegram
    // telegram-web-app.js falls back to navigating window.location and hijacks the SPA tab.
    if (inMiniApp && wa?.openTelegramLink) {
      wa.openTelegramLink(url);
      return url;
    }
  } catch {
    // Fallback to standard browser navigation outside or on older Telegram WebViews
  }
  if (typeof window !== 'undefined') {
    window.open(url, '_blank', 'noopener,noreferrer');
  }
  return url;
}

export function parseDeepLinkStartParam(startParam: string | undefined): { page?: string; entityId?: string } {
  if (!startParam) return {};
  if (startParam.startsWith('product_')) return { page: 'find-products', entityId: startParam.slice(8) };
  if (startParam.startsWith('reservation_')) return { page: 'activities', entityId: startParam.slice(12) };
  if (startParam === 'sales') return { page: 'earnings' };
  if (startParam === 'notifications') return { page: 'notifications' };
  return {};
}

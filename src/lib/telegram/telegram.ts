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
  enableClosingConfirmation: () => void;
  disableClosingConfirmation: () => void;
  onEvent: (eventType: string, cb: () => void) => void;
  offEvent: (eventType: string, cb: () => void) => void;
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

export function applyTelegramTheme(wa: TelegramWebApp | null): void {
  if (typeof document === 'undefined' || !wa) return;
  const root = document.documentElement;
  root.dataset.tgTheme = wa.colorScheme || 'light';
  const tp = wa.themeParams || {};
  const vars: [string, string | undefined][] = [
    ['--tg-bg-color', tp.bg_color],
    ['--tg-text-color', tp.text_color],
    ['--tg-hint-color', tp.hint_color],
    ['--tg-link-color', tp.link_color],
    ['--tg-secondary-bg-color', tp.secondary_bg_color],
    ['--tg-button-color', tp.button_color],
    ['--tg-button-text-color', tp.button_text_color],
  ];
  for (const [name, value] of vars) {
    if (value) root.style.setProperty(name, value);
  }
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

export function parseDeepLinkStartParam(startParam: string | undefined): { page?: string; entityId?: string } {
  if (!startParam) return {};
  if (startParam.startsWith('product_')) return { page: 'find-products', entityId: startParam.slice(8) };
  if (startParam.startsWith('reservation_')) return { page: 'activities', entityId: startParam.slice(12) };
  if (startParam === 'sales') return { page: 'earnings' };
  if (startParam === 'notifications') return { page: 'notifications' };
  return {};
}

import { useContext } from 'react';
import { TelegramContext, type TelegramContextValue } from './TelegramProvider';

export function useTelegram(): TelegramContextValue {
  const ctx = useContext(TelegramContext);
  if (!ctx) {
    throw new Error('useTelegram must be used inside TelegramProvider');
  }
  return ctx;
}

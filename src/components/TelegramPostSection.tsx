import React, { useState } from 'react';
import { CalendarClock, CheckCircle2, Clock, Radio, RefreshCw, Send, ShieldAlert } from 'lucide-react';
import { Field } from './Dialog';
import { Badge } from './Badges';
import { useStore } from '@/lib/store';
import { formatCaptionETB } from '@/lib/orderCaption';
import { cn } from '@/lib/format';
import type {
  ActiveCustomerPromotion,
  ProductTelegramPostInput,
  TelegramPostDestination,
} from '@/types';

export function defaultTomorrowScheduleLocal(): string {
  const d = new Date();
  d.setDate(d.getDate() + 1);
  d.setHours(9, 0, 0, 0);
  return toLocalDateTimeInputValue(d);
}

export function toLocalDateTimeInputValue(d: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function buildAutoProductPostCaption(input: {
  name: string;
  code: string;
  sellingPrice: number;
  description?: string;
  quantity?: number | null;
  activePromotion?: ActiveCustomerPromotion | null;
}): string {
  const title = input.name.trim() || 'New Product';
  const codePart = input.code ? ` (${input.code})` : '';
  const promo = input.activePromotion;
  let priceLine: string;
  if (promo && promo.discountedPrice >= 0) {
    if (promo.isHappyHour && promo.dailyStartTime && promo.dailyEndTime) {
      priceLine = `🔥 Happy Hour (${promo.dailyStartTime}–${promo.dailyEndTime}): ${formatCaptionETB(promo.discountedPrice)}`;
    } else {
      priceLine = `🏷️ Promo Price: ${formatCaptionETB(promo.discountedPrice)}`;
    }
    if (promo.originalPrice > promo.discountedPrice && promo.savingsAmount > 0) {
      priceLine += ` (was ${formatCaptionETB(promo.originalPrice)} · Save ${formatCaptionETB(promo.savingsAmount)})`;
    }
  } else {
    priceLine =
      input.sellingPrice > 0
        ? `💰 Price: ${formatCaptionETB(input.sellingPrice)}`
        : '💰 Price: Contact for price';
  }
  const lines = [`🛍️ ${title}${codePart}`, priceLine];
  if (input.description?.trim()) {
    lines.push(input.description.trim());
  }
  if (input.quantity !== undefined && input.quantity !== null) {
    lines.push(input.quantity > 0 ? `✅ Available (${input.quantity} in stock)` : '🕒 Coming / Restocking');
  } else {
    lines.push('✅ Available now');
  }
  return lines.join('\n');
}

export function createInitialTelegramPostState(
  defaultChannelId?: string,
  caption = '',
): ProductTelegramPostInput {
  return {
    enabled: false,
    destination: 'channel',
    targetChatId: defaultChannelId?.trim() || '',
    caption,
    mode: 'now',
    scheduledFor: defaultTomorrowScheduleLocal(),
  };
}

export function validateTelegramPostInput(post: ProductTelegramPostInput): string | null {
  if (!post.enabled) return null;
  if (post.destination === 'channel' && !post.targetChatId.trim()) {
    return 'Enter your Telegram channel @username or chat ID (or save a default in Settings).';
  }
  if (post.mode === 'scheduled') {
    if (!post.scheduledFor) return 'Select a date and time for the scheduled Telegram post.';
    const parsed = new Date(post.scheduledFor);
    if (Number.isNaN(parsed.getTime())) return 'Enter a valid scheduled date and time.';
    if (parsed.getTime() <= Date.now()) return 'Scheduled Telegram post time must be in the future.';
  }
  return null;
}

export function TelegramPostSection({
  value,
  onChange,
  autoCaption,
  onResetCaption,
}: {
  value: ProductTelegramPostInput;
  onChange: (next: ProductTelegramPostInput) => void;
  autoCaption: string;
  onResetCaption: () => void;
}) {
  const { settings, telegramDeliveryStatus, role, detectTelegramChats } = useStore();
  const savedChannel = (settings.telegramPostingChannelId || telegramDeliveryStatus?.channelId || '').trim();
  const discoveredChats = telegramDeliveryStatus?.discoveredChats ?? [];
  const [detecting, setDetecting] = useState(false);
  const [verifyMsg, setVerifyMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const runDetect = async (saveInput = false) => {
    if (detecting) return;
    setDetecting(true);
    setVerifyMsg(null);
    try {
      const res = await detectTelegramChats({
        chatInput: saveInput ? value.targetChatId.trim() : undefined,
        saveAsDefault: saveInput && role === 'owner',
      });
      if (res.verification) {
        const v = res.verification;
        setVerifyMsg({
          ok: v.can_send_messages,
          text: `${v.chat_title ? `${v.chat_title}: ` : ''}${v.detail}`,
        });
        if (v.can_send_messages && v.chat_id) {
          const nextHandle = v.username ? `@${v.username}` : v.chat_id;
          const nextDest: TelegramPostDestination =
            v.chat_type === 'group' || v.chat_type === 'supergroup' ? 'owner-group' : 'channel';
          onChange({
            ...value,
            destination: nextDest,
            targetChatId: nextDest === 'channel' ? nextHandle : v.chat_id,
          });
        }
      } else if (res.discoveredChats.length > 0) {
        const firstReady = res.discoveredChats.find((c) => c.chatType === 'channel' && c.canPostMessages) ?? res.discoveredChats[0];
        if (firstReady && !value.targetChatId.trim()) {
          const handle = firstReady.username ? `@${firstReady.username}` : firstReady.chatId;
          onChange({
            ...value,
            destination: firstReady.chatType === 'channel' ? 'channel' : 'owner-group',
            targetChatId: firstReady.chatType === 'channel' ? handle : firstReady.chatId,
          });
        }
        setVerifyMsg({
          ok: true,
          text: `Detected ${res.discoveredChats.length} Telegram chat${res.discoveredChats.length === 1 ? '' : 's'}. Tap one below to select it.`,
        });
      } else {
        const botHandle = telegramDeliveryStatus?.botUsername
          ? `@${telegramDeliveryStatus.botUsername.replace(/^@/, '')}`
          : 'your shop bot';
        setVerifyMsg({
          ok: false,
          text: `No channels or groups detected yet. Add ${botHandle} as Admin to your channel/group (or enter @channel_username / -100... and tap Test & save).`,
        });
      }
    } catch (err) {
      setVerifyMsg({
        ok: false,
        text: err instanceof Error ? err.message : 'Unable to detect Telegram chats.',
      });
    } finally {
      setDetecting(false);
    }
  };

  const applyQuickSchedule = (kind: 'tomorrow-morning' | 'tomorrow-afternoon' | 'in-one-hour') => {
    const d = new Date();
    if (kind === 'in-one-hour') {
      d.setHours(d.getHours() + 1);
      d.setMinutes(0, 0, 0);
    } else if (kind === 'tomorrow-morning') {
      d.setDate(d.getDate() + 1);
      d.setHours(9, 0, 0, 0);
    } else {
      d.setDate(d.getDate() + 1);
      d.setHours(14, 0, 0, 0);
    }
    onChange({
      ...value,
      mode: 'scheduled',
      scheduledFor: toLocalDateTimeInputValue(d),
    });
  };

  return (
    <div className="rounded-xl border border-edge bg-surface-muted/60 p-3.5 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <label className="flex items-center gap-2.5 text-sm font-medium text-ink cursor-pointer">
          <input
            type="checkbox"
            className="w-4 h-4 accent-primary"
            checked={value.enabled}
            onChange={(e) => {
              const checked = e.target.checked;
              onChange({
                ...value,
                enabled: checked,
                targetChatId: value.targetChatId || (value.destination === 'channel' ? savedChannel : ''),
                caption: value.caption || autoCaption,
                scheduledFor: value.scheduledFor || defaultTomorrowScheduleLocal(),
              });
            }}
          />
          <Send size={15} className="text-accent shrink-0" />
          <span>Also post to Telegram</span>
        </label>
        {savedChannel ? (
          <Badge tone="blue">{savedChannel}</Badge>
        ) : (
          <span className="text-[11px] text-ink-muted">Cover photo + formatted caption</span>
        )}
      </div>

      {value.enabled && (
        <div className="space-y-3 pt-2 border-t border-edge">
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-edge bg-surface p-2.5">
            <div className="min-w-0 text-xs text-ink-secondary">
              <span className="font-semibold text-ink inline-flex items-center gap-1">
                <Radio size={12} className="text-accent shrink-0" /> Auto-detect &amp; add channel/group
              </span>
              <span className="block text-[11px] text-ink-muted">
                Add the bot as Admin in your channel, then tap Detect chats or test a @handle below.
              </span>
            </div>
            <button
              type="button"
              className="btn-secondary btn-sm shrink-0"
              disabled={detecting}
              onClick={() => void runDetect(false)}
            >
              <RefreshCw size={12} className={detecting ? 'animate-spin' : ''} />
              {detecting ? 'Detecting...' : 'Detect chats'}
            </button>
          </div>

          {discoveredChats.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {discoveredChats.map((ch) => {
                const handleOrId = ch.username ? `@${ch.username}` : ch.chatId;
                const isSelected = value.targetChatId === handleOrId || value.targetChatId === ch.chatId;
                const nextDest: TelegramPostDestination = ch.chatType === 'channel' ? 'channel' : 'owner-group';
                return (
                  <button
                    key={ch.chatId}
                    type="button"
                    onClick={() => {
                      setVerifyMsg({
                        ok: ch.canPostMessages,
                        text: ch.canPostMessages
                          ? `Selected ${ch.title} (${handleOrId}).`
                          : `${ch.title}: grant bot Post Messages Admin permission.`,
                      });
                      onChange({
                        ...value,
                        destination: nextDest,
                        targetChatId: nextDest === 'channel' ? handleOrId : ch.chatId,
                      });
                    }}
                    className={cn(
                      'inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs transition-colors',
                      isSelected
                        ? 'border-accent bg-accent-soft text-ink font-semibold'
                        : 'border-edge bg-surface text-ink-secondary hover:text-ink',
                    )}
                  >
                    <span>{ch.title}</span>
                    {ch.username && <span className="font-mono text-[11px] text-ink-muted">@{ch.username}</span>}
                    {ch.canPostMessages ? (
                      <CheckCircle2 size={11} className="text-success shrink-0" />
                    ) : (
                      <ShieldAlert size={11} className="text-warning shrink-0" />
                    )}
                  </button>
                );
              })}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Field label="Destination">
              <select
                className="input h-10 text-sm"
                value={value.destination}
                onChange={(e) => {
                  const dest = e.target.value as TelegramPostDestination;
                  setVerifyMsg(null);
                  onChange({
                    ...value,
                    destination: dest,
                    targetChatId: dest === 'channel' ? value.targetChatId || savedChannel : '',
                  });
                }}
              >
                <option value="channel">Telegram channel</option>
                <option value="owner-group">Owner Telegram group</option>
                <option value="my-telegram">My Telegram chat</option>
              </select>
            </Field>

            {value.destination === 'channel' ? (
              <Field
                label="Channel @username or chat ID *"
                hint={savedChannel ? `Default: ${savedChannel}` : 'Supports @channel, t.me/channel, or -100... chat ID.'}
              >
                <div className="flex gap-2">
                  <input
                    className="input h-10 text-sm font-mono flex-1 min-w-0"
                    value={value.targetChatId}
                    onChange={(e) => onChange({ ...value, targetChatId: e.target.value })}
                    placeholder="@mygebeya_channel"
                  />
                  <button
                    type="button"
                    className="btn-secondary btn-sm h-10 px-3 shrink-0"
                    disabled={detecting || !value.targetChatId.trim()}
                    onClick={() => void runDetect(true)}
                  >
                    {detecting ? '...' : role === 'owner' ? 'Test & save' : 'Verify'}
                  </button>
                </div>
              </Field>
            ) : (
              <Field label="Delivery note">
                <p className="text-xs text-ink-muted pt-2">
                  {value.destination === 'owner-group'
                    ? 'Posts directly into the Owner Telegram group configured in Settings.'
                    : 'Posts directly to your linked private Telegram chat with the bot.'}
                </p>
              </Field>
            )}
          </div>

          {verifyMsg && (
            <p className={cn('text-xs font-medium rounded-lg border px-3 py-2', verifyMsg.ok ? 'text-success border-accent-border bg-accent-soft' : 'text-danger border-edge bg-danger-soft')}>
              {verifyMsg.text}
            </p>
          )}

          <div className="space-y-2">
            <span className="label">When to post</span>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => onChange({ ...value, mode: 'now' })}
                className={cn(
                  'rounded-lg border px-3 py-2.5 text-left text-xs font-medium transition-colors flex items-center gap-2',
                  value.mode === 'now'
                    ? 'border-accent bg-accent-soft text-ink ring-1 ring-accent'
                    : 'border-edge bg-surface text-ink-secondary hover:text-ink',
                )}
              >
                <Send size={14} className="text-accent shrink-0" />
                <span>Post Now</span>
              </button>
              <button
                type="button"
                onClick={() =>
                  onChange({
                    ...value,
                    mode: 'scheduled',
                    scheduledFor: value.scheduledFor || defaultTomorrowScheduleLocal(),
                  })
                }
                className={cn(
                  'rounded-lg border px-3 py-2.5 text-left text-xs font-medium transition-colors flex items-center gap-2',
                  value.mode === 'scheduled'
                    ? 'border-accent bg-accent-soft text-ink ring-1 ring-accent'
                    : 'border-edge bg-surface text-ink-secondary hover:text-ink',
                )}
              >
                <CalendarClock size={14} className="text-accent shrink-0" />
                <span>Schedule for Later</span>
              </button>
            </div>
          </div>

          {value.mode === 'scheduled' && (
            <div className="space-y-2 rounded-lg border border-edge bg-surface p-3">
              <Field label="Scheduled date & time *" hint="Select when the bot should publish this post automatically.">
                <input
                  type="datetime-local"
                  className="input h-10 text-sm tabular-nums"
                  min={toLocalDateTimeInputValue(new Date())}
                  value={value.scheduledFor}
                  onChange={(e) => onChange({ ...value, scheduledFor: e.target.value })}
                />
              </Field>
              <div className="flex flex-wrap gap-1.5">
                <button
                  type="button"
                  className="btn-secondary btn-sm h-7 px-2.5 text-[11px]"
                  onClick={() => applyQuickSchedule('tomorrow-morning')}
                >
                  <Clock size={11} /> Tomorrow 9:00 AM
                </button>
                <button
                  type="button"
                  className="btn-secondary btn-sm h-7 px-2.5 text-[11px]"
                  onClick={() => applyQuickSchedule('tomorrow-afternoon')}
                >
                  <Clock size={11} /> Tomorrow 2:00 PM
                </button>
                <button
                  type="button"
                  className="btn-secondary btn-sm h-7 px-2.5 text-[11px]"
                  onClick={() => applyQuickSchedule('in-one-hour')}
                >
                  <Clock size={11} /> In 1 hour
                </button>
              </div>
            </div>
          )}

          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <label className="label mb-0">Telegram post caption</label>
              {value.caption !== autoCaption && (
                <button
                  type="button"
                  className="text-xs font-medium text-accent hover:underline"
                  onClick={onResetCaption}
                >
                  Reset to auto caption
                </button>
              )}
            </div>
            <textarea
              className="input min-h-[100px] py-2 text-xs sm:text-sm leading-relaxed"
              value={value.caption}
              onChange={(e) => onChange({ ...value, caption: e.target.value })}
              placeholder={autoCaption}
            />
          </div>
        </div>
      )}
    </div>
  );
}

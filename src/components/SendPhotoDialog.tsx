import React, { useEffect, useState } from 'react';
import {
  Check,
  Copy,
  Download,
  ExternalLink,
  Image as ImageIcon,
  Send,
  Share2,
} from 'lucide-react';
import { Dialog, Field, FormActions } from './Dialog';
import { Badge } from './Badges';
import { useStore } from '@/lib/store';
import { useTelegram } from '@/lib/telegram/useTelegram';
import {
  copyTextToClipboard,
  formatProductPhotoCaption,
  normalizeTelegramPhoneUrl,
} from '@/lib/orderCaption';
import {
  buildTelegramShareUrl,
  copyImageToClipboard,
  downloadPhotoFile,
  prepareProductImageFile,
  sendPhotoToTelegramViaBot,
} from '@/lib/share';
import { cn } from '@/lib/format';
import { orderedPhotos, productTitle } from '@/lib/product';
import type { Product, ProductPhoto } from '@/types';

export interface SendPhotoTarget {
  product: Product | null;
  fallbackPhotoUrl?: string;
  orderId?: string;
  saleId?: string;
  customerName?: string;
  customerPhone?: string;
  customerAddress?: string;
  defaultCaption?: string;
  title?: string;
}

export function SendPhotoDialog({
  target,
  open,
  onClose,
}: {
  target: SendPhotoTarget | null;
  open: boolean;
  onClose: () => void;
}) {
  const { pushToast, role, telegramDeliveryStatus } = useStore();
  const { webApp, isTelegram } = useTelegram();

  const photos: ProductPhoto[] = target?.product ? orderedPhotos(target.product) : [];
  const primaryId = photos[0]?.id ?? '';

  const [selectedImageId, setSelectedImageId] = useState('');
  const [caption, setCaption] = useState('');
  const [recipientInput, setRecipientInput] = useState('');
  const [destination, setDestination] = useState<'my-telegram' | 'owner-group' | 'chat'>('my-telegram');
  const [chatHandle, setChatHandle] = useState('');
  const [sharingNative, setSharingNative] = useState(false);
  const [sendingBot, setSendingBot] = useState(false);
  const [copiedCaption, setCopiedCaption] = useState(false);
  const [copiedPhoto, setCopiedPhoto] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!open || !target) return;
    setSelectedImageId(primaryId);
    const initialCaption =
      target.defaultCaption?.trim() ||
      (target.product
        ? formatProductPhotoCaption(target.product, {
            customerPhone: target.customerPhone,
            customerAddress: target.customerAddress,
          })
        : '');
    setCaption(initialCaption);
    setRecipientInput(target.customerPhone || '');
    setDestination('my-telegram');
    setChatHandle('');
    setCopiedCaption(false);
    setCopiedPhoto(false);
    setError('');
  }, [open, target, primaryId]);

  if (!target) return null;

  const activePhoto = photos.find((ph) => ph.id === selectedImageId) ?? photos[0] ?? null;
  const activeUrl = activePhoto?.url || target.fallbackPhotoUrl || '';
  const productLabel = target.product ? productTitle(target.product) : 'Product photo';
  const rawRecipient = recipientInput.trim();
  const customerTgUrl = (() => {
    if (!rawRecipient) return null;
    if (rawRecipient.startsWith('@')) return `https://t.me/${rawRecipient.slice(1)}`;
    const byPhone = normalizeTelegramPhoneUrl(rawRecipient);
    if (byPhone) return byPhone;
    const clean = rawRecipient.replace(/^https?:\/\/(t|telegram)\.me\//i, '').replace(/^@+/, '').split('/')[0];
    return clean ? `https://t.me/${clean}` : null;
  })();
  const canUseGroup = role === 'owner' || role === 'stock-operator' || role === 'branch-staff';
  const discoveredChannels = (telegramDeliveryStatus?.discoveredChats ?? []).filter((c) => c.canPostMessages);

  const handleCopyCaption = async () => {
    const ok = await copyTextToClipboard(caption);
    if (ok) {
      setCopiedCaption(true);
      pushToast('success', 'Caption copied to clipboard.');
      setTimeout(() => setCopiedCaption(false), 1800);
    } else {
      pushToast('error', 'Unable to copy caption automatically.');
    }
  };

  const handleCopyPhoto = async () => {
    if (!activeUrl) return;
    setError('');
    const ok = await copyImageToClipboard(activeUrl);
    await copyTextToClipboard(caption);
    if (ok) {
      setCopiedPhoto(true);
      pushToast('success', 'Photo & caption copied — paste (Ctrl+V) into customer Telegram chat.');
      setTimeout(() => setCopiedPhoto(false), 2000);
    } else {
      pushToast('info', 'Direct image copy is not supported in this browser — use Download or Send via Bot.');
    }
  };

  const handleShareNative = async () => {
    if (!activeUrl || sharingNative) return;
    setError('');
    setSharingNative(true);
    try {
      const file = await prepareProductImageFile(activeUrl, target.product?.code || productLabel);
      const navShare = typeof navigator !== 'undefined' && typeof navigator.share === 'function';
      if (navShare && file && navigator.canShare?.({ files: [file] })) {
        await navigator.share({
          files: [file],
          title: productLabel,
          text: caption,
        });
        pushToast('success', 'Photo and caption shared.');
        return;
      }

      // Desktop / WebView fallback: copy photo + caption and open Telegram Share sheet
      const [imgCopied, textCopied] = await Promise.all([
        copyImageToClipboard(activeUrl),
        copyTextToClipboard(caption),
      ]);
      const shareUrl = customerTgUrl || buildTelegramShareUrl(activeUrl, caption);
      if (isTelegram && webApp?.openTelegramLink && shareUrl.startsWith('https://t.me/')) {
        webApp.openTelegramLink(shareUrl);
      } else {
        window.open(shareUrl, '_blank', 'noopener,noreferrer');
      }
      if (imgCopied) {
        pushToast('success', 'Photo & caption copied — paste straight into Telegram.');
      } else if (textCopied) {
        pushToast('info', 'Caption copied and Telegram opened. Use "Send to My Telegram" to forward the photo directly.');
      }
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') return;
      setError(err instanceof Error ? err.message : 'Unable to share photo right now.');
    } finally {
      setSharingNative(false);
    }
  };

  const handleSendViaBot = async () => {
    if (!target.product || sendingBot) return;
    setError('');
    if (destination === 'chat' && !chatHandle.trim()) {
      return setError('Enter the recipient Telegram @username, @channel, or chat ID.');
    }
    setSendingBot(true);
    try {
      await sendPhotoToTelegramViaBot({
        productId: target.product.id,
        imageId: activePhoto?.id,
        orderId: target.orderId,
        saleId: target.saleId,
        destination,
        chatId: destination === 'chat' ? chatHandle.trim() : undefined,
        caption,
      });
      pushToast(
        'success',
        destination === 'my-telegram'
          ? 'Photo + caption sent to your Telegram chat. Forward it to your customer in one tap.'
          : destination === 'owner-group'
          ? 'Photo + caption posted to the Owner Telegram group.'
          : `Photo + caption sent to ${chatHandle.trim()}.`,
      );
      onClose();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to send photo through Telegram bot.';
      setError(msg);
      pushToast('error', msg);
    } finally {
      setSendingBot(false);
    }
  };

  const openCustomerTelegramChat = async () => {
    if (!customerTgUrl) return;
    await Promise.all([
      copyImageToClipboard(activeUrl).catch(() => false),
      copyTextToClipboard(caption),
    ]);
    if (isTelegram && webApp?.openTelegramLink) {
      webApp.openTelegramLink(customerTgUrl);
    } else {
      window.open(customerTgUrl, '_blank', 'noopener,noreferrer');
    }
    pushToast('info', 'Customer Telegram opened (caption copied to clipboard).');
  };

  return (
    <Dialog
      open={open}
      onClose={() => !sendingBot && onClose()}
      closeDisabled={sendingBot}
      title={target.title || 'Send photo & caption'}
      description={productLabel}
      wide
      footer={
        <FormActions>
          <button type="button" className="btn-secondary" disabled={sendingBot} onClick={onClose}>
            Close
          </button>
          <button
            type="button"
            className="btn-secondary"
            disabled={!activeUrl}
            onClick={() => void handleShareNative()}
          >
            <Share2 size={15} /> {sharingNative ? 'Preparing...' : 'Share photo'}
          </button>
          {target.product && (
            <button
              type="button"
              className="btn-primary"
              disabled={!activeUrl || sendingBot}
              onClick={() => void handleSendViaBot()}
            >
              <Send size={15} /> {sendingBot ? 'Sending...' : 'Send via Telegram bot'}
            </button>
          )}
        </FormActions>
      }
    >
      <div className="space-y-4">
        {/* Telegram-style preview bubble: photo + caption together */}
        <div className="rounded-2xl border border-edge bg-surface-muted/60 overflow-hidden">
          {activeUrl ? (
            <div className="relative bg-surface-muted flex justify-center">
              <img
                src={activeUrl}
                alt={productLabel}
                className="w-full max-h-72 object-contain"
              />
            </div>
          ) : (
            <div className="h-44 grid place-items-center text-ink-muted">
              <div className="text-center space-y-1">
                <ImageIcon size={28} className="mx-auto" />
                <p className="text-xs">No product photo uploaded yet.</p>
              </div>
            </div>
          )}

          {photos.length > 1 && (
            <div className="p-2.5 border-t border-edge bg-surface flex gap-2 overflow-x-auto">
              {photos.map((ph, idx) => (
                <button
                  key={ph.id}
                  type="button"
                  onClick={() => setSelectedImageId(ph.id)}
                  className={cn(
                    'relative w-14 h-14 rounded-lg overflow-hidden border shrink-0 transition-all',
                    (activePhoto?.id ?? '') === ph.id
                      ? 'border-accent ring-2 ring-accent'
                      : 'border-edge opacity-75 hover:opacity-100',
                  )}
                  aria-label={`Select photo ${idx + 1}`}
                >
                  <img src={ph.thumbnailUrl || ph.url} alt={ph.angle || `Photo ${idx + 1}`} className="w-full h-full object-cover" />
                </button>
              ))}
            </div>
          )}

          <div className="p-3.5 space-y-2 border-t border-edge bg-surface">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-semibold text-ink">Message caption</span>
              <div className="flex flex-wrap gap-1.5">
                <button
                  type="button"
                  className="btn-secondary btn-sm h-7 px-2.5 text-xs"
                  onClick={() => void handleCopyCaption()}
                >
                  {copiedCaption ? <Check size={12} className="text-accent" /> : <Copy size={12} />}
                  {copiedCaption ? 'Copied' : 'Copy caption'}
                </button>
                {activeUrl && (
                  <>
                    <button
                      type="button"
                      className="btn-secondary btn-sm h-7 px-2.5 text-xs"
                      onClick={() => void handleCopyPhoto()}
                    >
                      {copiedPhoto ? <Check size={12} className="text-accent" /> : <ImageIcon size={12} />}
                      {copiedPhoto ? 'Copied photo' : 'Copy photo'}
                    </button>
                    <button
                      type="button"
                      className="btn-secondary btn-sm h-7 px-2.5 text-xs"
                      onClick={() => void downloadPhotoFile(activeUrl, target.product?.code || 'watch-photo')}
                    >
                      <Download size={12} /> Save
                    </button>
                  </>
                )}
              </div>
            </div>
            <textarea
              className="input min-h-[140px] py-2 font-sans text-xs sm:text-sm leading-relaxed"
              value={caption}
              onChange={(e) => setCaption(e.target.value)}
            />
          </div>
        </div>

        {/* Direct Customer Telegram chat launcher (avoids bot DM chat-not-found limits) */}
        <div className="rounded-xl border border-accent-border bg-accent-soft p-3 space-y-2.5">
          <div className="min-w-0">
            <p className="text-xs font-semibold text-ink">Send directly to customer in Telegram</p>
            <p className="text-xs text-ink-secondary">
              Copies photo &amp; caption cleanly, then opens Telegram so you can send straight to the customer without needing them to start the shop bot.
            </p>
          </div>
          <div className="flex flex-col sm:flex-row gap-2">
            <input
              className="input h-9 text-sm flex-1"
              value={recipientInput}
              onChange={(e) => setRecipientInput(e.target.value)}
              placeholder="Customer phone (+251 9...) or @username"
              aria-label="Customer phone or Telegram username"
            />
            <button
              type="button"
              className="btn-secondary btn-sm h-9 shrink-0"
              disabled={!customerTgUrl}
              onClick={() => void openCustomerTelegramChat()}
            >
              <ExternalLink size={13} /> Open Telegram DM
            </button>
          </div>
        </div>

        {/* Telegram Bot delivery destination */}
        {target.product && (
          <div className="rounded-xl border border-edge bg-surface p-3.5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs font-semibold text-ink">Deliver photo via shop Telegram bot</p>
              {telegramDeliveryStatus?.botUsername && (
                <Badge tone="blue">@{telegramDeliveryStatus.botUsername.replace(/^@/, '')}</Badge>
              )}
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              <button
                type="button"
                onClick={() => setDestination('my-telegram')}
                className={cn(
                  'rounded-lg border px-3 py-2 text-left text-xs transition-colors',
                  destination === 'my-telegram'
                    ? 'border-accent bg-accent-soft font-semibold text-ink'
                    : 'border-edge text-ink-secondary hover:text-ink',
                )}
              >
                My Telegram chat
                <span className="block text-[11px] font-normal text-ink-muted mt-0.5">Forward to customer in 1 tap</span>
              </button>
              {canUseGroup && (
                <button
                  type="button"
                  onClick={() => setDestination('owner-group')}
                  className={cn(
                    'rounded-lg border px-3 py-2 text-left text-xs transition-colors',
                    destination === 'owner-group'
                      ? 'border-accent bg-accent-soft font-semibold text-ink'
                      : 'border-edge text-ink-secondary hover:text-ink',
                  )}
                >
                  Owner Telegram group
                  <span className="block text-[11px] font-normal text-ink-muted mt-0.5">Post directly to team group</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => setDestination('chat')}
                className={cn(
                  'rounded-lg border px-3 py-2 text-left text-xs transition-colors',
                  destination === 'chat'
                    ? 'border-accent bg-accent-soft font-semibold text-ink'
                    : 'border-edge text-ink-secondary hover:text-ink',
                )}
              >
                Channel / Bot-linked chat
                <span className="block text-[11px] font-normal text-ink-muted mt-0.5">Channels or users who ran /start</span>
              </button>
            </div>
            {destination === 'chat' && (
              <div className="space-y-2">
                {discoveredChannels.length > 0 && (
                  <div className="flex flex-wrap gap-1.5">
                    {discoveredChannels.map((ch) => {
                      const val = ch.username ? `@${ch.username}` : ch.chatId;
                      return (
                        <button
                          key={ch.chatId}
                          type="button"
                          onClick={() => setChatHandle(val)}
                          className={cn(
                            'rounded-md border px-2 py-1 text-[11px] transition-colors',
                            chatHandle === val
                              ? 'border-accent bg-accent-soft font-semibold text-ink'
                              : 'border-edge bg-surface-muted text-ink-secondary hover:text-ink',
                          )}
                        >
                          {ch.title} ({val})
                        </button>
                      );
                    })}
                  </div>
                )}
                <Field
                  label="Channel @username or bot chat ID"
                  hint="Public @channels require bot Admin rights. Customers who haven't started the bot should use 'Open Telegram DM' or 'My Telegram chat' above."
                >
                  <input
                    className="input h-9 text-sm"
                    value={chatHandle}
                    onChange={(e) => setChatHandle(e.target.value)}
                    placeholder="e.g. @my_channel or -100..."
                  />
                </Field>
              </div>
            )}
          </div>
        )}

        {error && <p className="alert-error" role="alert">{error}</p>}
      </div>
    </Dialog>
  );
}

import { useEffect, useState } from 'react';
import { CheckCircle2, Radio, RefreshCw, Save, Send, ShieldAlert } from 'lucide-react';
import { useStore } from '@/lib/store';
import { PageHeader, SectionCard, Field } from '@/components/ui';
import { Badge } from '@/components/Badges';
import { ThemeSwitch } from '@/components/ThemeSwitch';
import { ChangePasswordCard } from '@/components/ChangePasswordCard';
import type { AppSettings as SettingsData, TelegramVerifyGroupResult } from '@/types';

export default function SettingsPage() {
  const {
    settings,
    updateSettings,
    telegramDeliveryStatus,
    verifyOwnerTelegramGroup,
    verifyTelegramPostingChannel,
    verifyOwnerPrivateTelegram,
    detectTelegramChats,
    role,
  } = useStore();
  const [form, setForm] = useState<SettingsData>(settings);
  const [saving, setSaving] = useState(false);
  const [verifying, setVerifying] = useState(false);
  const [verifyResult, setVerifyResult] = useState<TelegramVerifyGroupResult | null>(null);
  const [verifyingChannel, setVerifyingChannel] = useState(false);
  const [channelVerifyResult, setChannelVerifyResult] = useState<TelegramVerifyGroupResult | null>(null);
  const [verifyingPrivate, setVerifyingPrivate] = useState(false);
  const [privateResult, setPrivateResult] = useState<{ ok: boolean; detail: string } | null>(null);
  const [detecting, setDetecting] = useState(false);
  const [detectMsg, setDetectMsg] = useState('');

  useEffect(() => {
    setForm(settings);
  }, [settings]);

  const set = <K extends keyof SettingsData>(k: K, v: SettingsData[K]) => setForm({ ...form, [k]: v });

  const save = async () => {
    if (saving) return;
    setSaving(true);
    try {
      await updateSettings(form);
    } catch {
      // Toast handled by store
    } finally {
      setSaving(false);
    }
  };

  const checkGroup = async () => {
    if (verifying) return;
    setVerifying(true);
    try {
      const res = await verifyOwnerTelegramGroup(form.telegramOwnerGroupId);
      setVerifyResult(res);
      if (res.chat_title && !form.telegramOwnerGroupTitle) {
        setForm((prev) => ({ ...prev, telegramOwnerGroupTitle: res.chat_title }));
      }
    } catch {
      // Toast handled by store
    } finally {
      setVerifying(false);
    }
  };

  const checkPrivate = async () => {
    if (verifyingPrivate) return;
    setVerifyingPrivate(true);
    try {
      const res = await verifyOwnerPrivateTelegram();
      setPrivateResult({ ok: res.ok, detail: res.detail });
    } catch {
      // Toast handled by store
    } finally {
      setVerifyingPrivate(false);
    }
  };

  const checkChannel = async () => {
    if (verifyingChannel) return;
    setVerifyingChannel(true);
    try {
      const res = await verifyTelegramPostingChannel(form.telegramPostingChannelId);
      setChannelVerifyResult(res);
      if (res.chat_title && !form.telegramPostingChannelTitle) {
        setForm((prev) => ({ ...prev, telegramPostingChannelTitle: res.chat_title }));
      }
    } catch {
      // Toast handled by store
    } finally {
      setVerifyingChannel(false);
    }
  };

  const scanTelegramChats = async () => {
    if (detecting) return;
    setDetecting(true);
    setDetectMsg('');
    try {
      const res = await detectTelegramChats({
        chatInput: form.telegramPostingChannelId.trim() || undefined,
        saveAsDefault: false,
      });
      if (res.discoveredChats.length > 0) {
        setDetectMsg(`Detected ${res.discoveredChats.length} Telegram chat${res.discoveredChats.length === 1 ? '' : 's'}. Pick a Group or Channel below.`);
      } else {
        setDetectMsg('No channels or groups detected yet. Add the bot as Admin in your channel/group, then retry or paste its @handle.');
      }
    } catch (err) {
      setDetectMsg(err instanceof Error ? err.message : 'Unable to detect Telegram chats.');
    } finally {
      setDetecting(false);
    }
  };

  return (
    <div className="space-y-5">
      <PageHeader
        title="Settings"
        description="Shop profile, appearance, security, and default business rules."
      />

      <SectionCard
        title="Appearance"
        description="Choose Light, Dark, or match your device and Telegram theme."
      >
        <div className="max-w-sm">
          <ThemeSwitch />
        </div>
      </SectionCard>

      <div className="grid lg:grid-cols-2 gap-5">
        <SectionCard title="Shop profile" description="Shown to resellers on their dashboard.">
          <div className="space-y-4">
            <Field label="Shop name"><input className="input" value={form.shopName} onChange={(e) => set('shopName', e.target.value)} /></Field>
            <Field label="Owner name"><input className="input" value={form.ownerName} onChange={(e) => set('ownerName', e.target.value)} /></Field>
            <Field label="Contact phone"><input className="input" value={form.phone} onChange={(e) => set('phone', e.target.value)} /></Field>
          </div>
        </SectionCard>

        <SectionCard title="Business rules" description="Defaults used across sales, reservations and rewards.">
          <div className="space-y-4">
            <Field label="Low-stock threshold (units)" hint="Products at or below this count raise alerts.">
              <input className="input" type="number" min={1} value={form.lowStockThreshold} onChange={(e) => set('lowStockThreshold', Number(e.target.value))} />
            </Field>
            <Field label="Reservation expiry (days)" hint="Pending reservations expire automatically after this many days.">
              <input className="input" type="number" min={1} value={form.reservationExpiryDays} onChange={(e) => set('reservationExpiryDays', Number(e.target.value))} />
            </Field>
            <Field label="Points rule: 1 point per X ETB of product value">
              <input className="input" type="number" min={1} value={form.pointsPerBirr} onChange={(e) => set('pointsPerBirr', Number(e.target.value))} />
            </Field>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <Field label="Weekly bonus points" hint="Added when reseller meets minimum points.">
                <input className="input" type="number" min={0} value={form.weeklyBonusPoints} onChange={(e) => set('weeklyBonusPoints', Math.max(0, Number(e.target.value)))} />
              </Field>
              <Field label="Min weekly points for bonus">
                <input className="input" type="number" min={0} value={form.weeklyBonusMinPoints} onChange={(e) => set('weeklyBonusMinPoints', Math.max(0, Number(e.target.value)))} />
              </Field>
            </div>
            <Field label="Weekly settlement day">
              <select className="input" value={form.weeklySettlementDay} onChange={(e) => set('weeklySettlementDay', e.target.value)}>
                {['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'].map((d) => (
                  <option key={d} value={d}>{d}</option>
                ))}
              </select>
            </Field>
          </div>
        </SectionCard>
      </div>

      {role === 'owner' && (
        <SectionCard
          title="Telegram Weekly Commission Delivery"
          description="Configure where resellers send their Monday commission reports."
          actions={
            telegramDeliveryStatus?.botConfigured ? (
              <Badge tone="green">Bot configured</Badge>
            ) : (
              <Badge tone="amber">Bot token missing</Badge>
            )
          }
        >
          <div className="space-y-4">
            <Field
              label="Owner Telegram Username (Direct Send Redirect)"
              hint="Resellers tap Send to Owner on their Weekly Commission Report to open Telegram directly to this account with the formatted report pre-filled."
            >
              <div className="relative">
                <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-sm text-ink-muted">@</span>
                <input
                  className="input pl-7 font-mono text-sm"
                  value={form.telegramOwnerUsername}
                  onChange={(e) => set('telegramOwnerUsername', e.target.value.replace(/^@+/, ''))}
                  placeholder="Aben14i"
                />
              </div>
            </Field>

            <div className="rounded-lg border border-edge bg-surface-muted p-3.5 text-sm space-y-1.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-medium text-ink flex items-center gap-2">
                  <Send size={15} className="text-accent shrink-0" />
                  Owner private chat delivery
                </span>
                {telegramDeliveryStatus?.ownerPrivateReady ? (
                  <Badge tone="green"><CheckCircle2 size={12} /> Ready</Badge>
                ) : (
                  <Badge tone="amber"><ShieldAlert size={12} /> Action needed</Badge>
                )}
              </div>
              <p className="text-xs text-ink-secondary">
                {telegramDeliveryStatus?.ownerPrivateReady
                  ? `Your private Telegram chat is linked and started${telegramDeliveryStatus.botUsername ? ` with @${telegramDeliveryStatus.botUsername.replace(/^@/, '')}` : ''}.`
                  : telegramDeliveryStatus?.ownerInstruction || 'Open your shop Telegram bot in a private chat, send /start, and open the Mini App while signed in to link your account.'}
              </p>
              <p className="text-[11px] text-ink-muted">
                You only need one bot for both the Mini App and report delivery. Note: this handle comes from the server&apos;s <code className="font-mono">TELEGRAM_BOT_USERNAME</code> setting.
              </p>
              <div className="flex flex-wrap items-center gap-2 pt-1">
                {telegramDeliveryStatus?.botUsername && (
                  <a
                    href={`https://t.me/${telegramDeliveryStatus.botUsername.replace(/^@/, '')}?start=owner`}
                    target="_blank"
                    rel="noreferrer"
                    className="btn-secondary btn-sm"
                  >
                    Open @{telegramDeliveryStatus.botUsername.replace(/^@/, '')}
                  </a>
                )}
                <button
                  type="button"
                  className="btn-secondary btn-sm"
                  disabled={verifyingPrivate}
                  onClick={() => void checkPrivate()}
                >
                  {verifyingPrivate ? 'Testing private chat...' : 'Test private bot chat'}
                </button>
              </div>
              {privateResult && (
                <p className={`text-xs font-medium ${privateResult.ok ? 'text-success' : 'text-danger'}`}>
                  {privateResult.detail}
                </p>
              )}
            </div>

            <div className="rounded-lg border border-edge bg-surface-muted p-3.5 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="min-w-0">
                  <p className="text-sm font-medium text-ink flex items-center gap-1.5">
                    <Radio size={15} className="text-accent shrink-0" /> Auto-detect Telegram channels &amp; groups
                  </p>
                  <p className="text-xs text-ink-muted">Add the bot as Admin in your channel or group, then click Detect.</p>
                </div>
                <button
                  type="button"
                  className="btn-secondary btn-sm shrink-0"
                  disabled={detecting}
                  onClick={() => void scanTelegramChats()}
                >
                  <RefreshCw size={12} className={detecting ? 'animate-spin' : ''} />
                  {detecting ? 'Detecting...' : 'Detect chats'}
                </button>
              </div>
              {detectMsg && <p className="text-xs text-ink-secondary">{detectMsg}</p>}
              {(telegramDeliveryStatus?.discoveredChats ?? []).length > 0 && (
                <div className="flex flex-wrap gap-2 pt-1">
                  {(telegramDeliveryStatus?.discoveredChats ?? []).map((ch) => {
                    const isChannel = ch.chatType === 'channel';
                    const handle = ch.username ? `@${ch.username}` : ch.chatId;
                    return (
                      <button
                        key={ch.chatId}
                        type="button"
                        onClick={() => {
                          if (isChannel) {
                            setForm((prev) => ({
                              ...prev,
                              telegramPostingChannelId: handle,
                              telegramPostingChannelTitle: ch.title || prev.telegramPostingChannelTitle,
                            }));
                          } else {
                            setForm((prev) => ({
                              ...prev,
                              telegramOwnerGroupId: ch.chatId,
                              telegramOwnerGroupTitle: ch.title || prev.telegramOwnerGroupTitle,
                            }));
                          }
                        }}
                        className="btn-secondary btn-sm h-auto py-1.5 text-left"
                      >
                        <span className="text-xs font-medium text-ink">{ch.title}</span>
                        <span className="text-[11px] font-mono text-ink-muted">
                          {isChannel ? `Use Channel (${handle})` : `Use Group (${ch.chatId})`}
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            <div className="grid sm:grid-cols-2 gap-4">
              <Field
                label="Owner Telegram Group Chat ID"
                hint="Add the bot to your owner group, send /chatid in that group, and paste the negative ID (e.g. -100...)."
              >
                <input
                  className="input font-mono text-sm"
                  value={form.telegramOwnerGroupId}
                  onChange={(e) => set('telegramOwnerGroupId', e.target.value)}
                  placeholder="-1001234567890"
                />
              </Field>
              <Field label="Owner group name (optional)">
                <input
                  className="input"
                  value={form.telegramOwnerGroupTitle}
                  onChange={(e) => set('telegramOwnerGroupTitle', e.target.value)}
                  placeholder="e.g. Aurora Owners & Resellers"
                />
              </Field>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <button
                type="button"
                className="btn-secondary btn-sm"
                disabled={verifying || !form.telegramOwnerGroupId.trim()}
                onClick={() => void checkGroup()}
              >
                {verifying ? 'Checking permissions...' : 'Check bot group permissions'}
              </button>
              {verifyResult && (
                <span className={`text-xs font-medium ${verifyResult.can_send_messages ? 'text-success' : 'text-danger'}`}>
                  {verifyResult.chat_title ? `${verifyResult.chat_title}: ` : ''}{verifyResult.detail}
                </span>
              )}
            </div>

            <div className="pt-3 border-t border-edge space-y-3">
              <div className="grid sm:grid-cols-2 gap-4">
                <Field
                  label="Default Product Posting Channel"
                  hint="Add your shop bot as a channel Administrator with Post Messages permission, then enter @channel_username or -100... chat ID."
                >
                  <input
                    className="input font-mono text-sm"
                    value={form.telegramPostingChannelId}
                    onChange={(e) => set('telegramPostingChannelId', e.target.value)}
                    placeholder="@mygebeya_channel"
                  />
                </Field>
                <Field label="Channel name (optional)">
                  <input
                    className="input"
                    value={form.telegramPostingChannelTitle}
                    onChange={(e) => set('telegramPostingChannelTitle', e.target.value)}
                    placeholder="e.g. MyGebeya Catalog"
                  />
                </Field>
              </div>
              <div className="flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  className="btn-secondary btn-sm"
                  disabled={verifyingChannel || !form.telegramPostingChannelId.trim()}
                  onClick={() => void checkChannel()}
                >
                  {verifyingChannel ? 'Checking channel...' : 'Check bot channel permissions'}
                </button>
                {channelVerifyResult && (
                  <span className={`text-xs font-medium ${channelVerifyResult.can_send_messages ? 'text-success' : 'text-danger'}`}>
                    {channelVerifyResult.chat_title ? `${channelVerifyResult.chat_title}: ` : ''}{channelVerifyResult.detail}
                  </span>
                )}
              </div>
            </div>
          </div>
        </SectionCard>
      )}

      <SectionCard
        title="Image storage"
        description="Product photos upload directly to Cloudflare R2 when configured, or to local server storage otherwise."
      >
        <div className="grid sm:grid-cols-2 gap-4">
          <Field label="Storage provider">
            <select className="input" value={form.imageStorage.provider} onChange={(e) => set('imageStorage', { ...form.imageStorage, provider: e.target.value })}>
              <option value="Cloudflare R2">Cloudflare R2</option>
              <option value="Local">Local server media</option>
            </select>
          </Field>
          <Field label="Max photo size (KB)">
            <input
              className="input"
              type="number"
              min={100}
              step={50}
              value={form.imageStorage.maxPhotoKb}
              onChange={(e) => set('imageStorage', { ...form.imageStorage, maxPhotoKb: Number(e.target.value) })}
            />
          </Field>
          <label className="flex items-center gap-2.5 text-sm text-ink-secondary rounded-lg border border-edge bg-surface-muted px-3.5 py-3 cursor-pointer hover:border-edge-strong">
            <input
              type="checkbox"
              className="accent-primary w-4 h-4"
              checked={form.imageStorage.optimizeImages}
              onChange={(e) => set('imageStorage', { ...form.imageStorage, optimizeImages: e.target.checked })}
            />
            Optimize photos on upload
          </label>
          <label className="flex items-center gap-2.5 text-sm text-ink-secondary rounded-lg border border-edge bg-surface-muted px-3.5 py-3 cursor-pointer hover:border-edge-strong">
            <input
              type="checkbox"
              className="accent-primary w-4 h-4"
              checked={form.imageStorage.generateThumbnails}
              onChange={(e) => set('imageStorage', { ...form.imageStorage, generateThumbnails: e.target.checked })}
            />
            Generate thumbnails
          </label>
        </div>
        <p className="mt-3 text-xs text-ink-muted">
          Upload size limit applies to both Cloudflare R2 presigned uploads and direct server media uploads.
        </p>
      </SectionCard>

      <div className="flex justify-end">
        <button className="btn-primary w-full sm:w-auto" disabled={saving} onClick={() => void save()}>
          <Save size={16} /> {saving ? 'Saving...' : 'Save settings'}
        </button>
      </div>

      <ChangePasswordCard />
    </div>
  );
}

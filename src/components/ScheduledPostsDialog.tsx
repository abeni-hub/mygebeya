import React, { useMemo, useState } from 'react';
import {
  CalendarClock,
  CheckCircle2,
  Package,
  Pencil,
  RefreshCw,
  Send,
  X,
} from 'lucide-react';
import { ConfirmDeleteDialog, Dialog, Field, FormActions } from './Dialog';
import { Badge } from './Badges';
import { EmptyState, ResponsiveDataCard } from './ui';
import { useStore } from '@/lib/store';
import { cn, formatDateTime } from '@/lib/format';
import { orderedPhotos } from '@/lib/product';
import { defaultTomorrowScheduleLocal, toLocalDateTimeInputValue } from './TelegramPostSection';
import type {
  ScheduledTelegramPost,
  TelegramPostDestination,
  TelegramPostStatus,
} from '@/types';

type PostFilter = 'queue' | 'all' | 'sent' | 'failed';

function PostStatusBadge({ status }: { status: TelegramPostStatus }) {
  if (status === 'pending') return <Badge tone="amber">Pending</Badge>;
  if (status === 'processing') return <Badge tone="blue">Sending...</Badge>;
  if (status === 'sent') return <Badge tone="green">Sent</Badge>;
  if (status === 'failed') return <Badge tone="red">Failed</Badge>;
  return <Badge tone="gray">Cancelled</Badge>;
}

function destLabel(p: ScheduledTelegramPost): string {
  if (p.destination === 'channel') return p.targetChatId ? `Channel ${p.targetChatId}` : 'Telegram channel';
  if (p.destination === 'owner-group') return 'Owner group';
  return 'My Telegram';
}

export function ScheduledPostsDialog({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  const {
    scheduledTelegramPosts,
    products,
    settings,
    refreshScheduledPosts,
    updateScheduledPost,
    sendScheduledPostNow,
    cancelScheduledPost,
  } = useStore();

  const [filter, setFilter] = useState<PostFilter>('queue');
  const [refreshing, setRefreshing] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [cancelTarget, setCancelTarget] = useState<ScheduledTelegramPost | null>(null);
  const [editing, setEditing] = useState<ScheduledTelegramPost | null>(null);

  const [editDest, setEditDest] = useState<TelegramPostDestination>('channel');
  const [editTarget, setEditTarget] = useState('');
  const [editImageId, setEditImageId] = useState<string>('');
  const [editCaption, setEditCaption] = useState('');
  const [editWhen, setEditWhen] = useState('');
  const [editSaving, setEditSaving] = useState(false);
  const [editError, setEditError] = useState('');

  const counts = useMemo(() => ({
    queue: scheduledTelegramPosts.filter((p) => p.status === 'pending' || p.status === 'failed' || p.status === 'processing').length,
    sent: scheduledTelegramPosts.filter((p) => p.status === 'sent').length,
    failed: scheduledTelegramPosts.filter((p) => p.status === 'failed').length,
    all: scheduledTelegramPosts.length,
  }), [scheduledTelegramPosts]);

  const visible = useMemo(() => {
    if (filter === 'queue') {
      return scheduledTelegramPosts.filter((p) => p.status === 'pending' || p.status === 'failed' || p.status === 'processing');
    }
    if (filter === 'sent') return scheduledTelegramPosts.filter((p) => p.status === 'sent');
    if (filter === 'failed') return scheduledTelegramPosts.filter((p) => p.status === 'failed');
    return scheduledTelegramPosts;
  }, [scheduledTelegramPosts, filter]);

  const handleRefresh = async () => {
    if (refreshing) return;
    setRefreshing(true);
    try {
      await refreshScheduledPosts();
    } finally {
      setRefreshing(false);
    }
  };

  const openEditor = (post: ScheduledTelegramPost) => {
    const dt = post.scheduledFor ? new Date(post.scheduledFor) : new Date();
    const isFuture = !Number.isNaN(dt.getTime()) && dt.getTime() > Date.now();
    setEditing(post);
    setEditDest(post.destination);
    setEditTarget(post.targetChatId || settings.telegramPostingChannelId || '');
    setEditImageId(post.imageId || '');
    setEditCaption(post.caption);
    setEditWhen(isFuture ? toLocalDateTimeInputValue(dt) : defaultTomorrowScheduleLocal());
    setEditError('');
  };

  const saveEdit = async () => {
    if (!editing || editSaving) return;
    setEditError('');
    if (editDest === 'channel' && !editTarget.trim()) {
      return setEditError('Enter a Telegram channel @username or chat ID.');
    }
    const parsed = new Date(editWhen);
    if (!editWhen || Number.isNaN(parsed.getTime()) || parsed.getTime() <= Date.now()) {
      return setEditError('Scheduled date and time must be in the future.');
    }
    setEditSaving(true);
    try {
      await updateScheduledPost(editing.id, {
        destination: editDest,
        targetChatId: editDest === 'channel' ? editTarget.trim() : '',
        imageId: editImageId || null,
        caption: editCaption.trim(),
        mode: 'scheduled',
        scheduledFor: editWhen,
      });
      setEditing(null);
    } catch (err) {
      setEditError(err instanceof Error ? err.message : 'Unable to update scheduled post.');
    } finally {
      setEditSaving(false);
    }
  };

  const editProduct = editing ? products.find((p) => p.id === editing.productId) : null;
  const editPhotos = editProduct ? orderedPhotos(editProduct) : [];

  return (
    <>
      <Dialog
        open={open}
        onClose={onClose}
        title="Scheduled Telegram Posts"
        description="View, edit, publish immediately, or cancel queued Telegram product posts."
        wide
        footer={
          <FormActions>
            <button type="button" className="btn-secondary" disabled={refreshing} onClick={() => void handleRefresh()}>
              <RefreshCw size={14} className={cn(refreshing && 'animate-spin')} />
              {refreshing ? 'Checking...' : 'Check due & refresh'}
            </button>
            <button type="button" className="btn-primary" onClick={onClose}>
              Close
            </button>
          </FormActions>
        }
      >
        <div className="space-y-4">
          <div className="grid grid-cols-4 sm:inline-flex rounded-lg border border-edge bg-surface p-1 w-full sm:w-fit gap-1">
            {([
              ['queue', `Queued (${counts.queue})`],
              ['sent', `Sent (${counts.sent})`],
              ['failed', `Failed (${counts.failed})`],
              ['all', `All (${counts.all})`],
            ] as [PostFilter, string][]).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setFilter(key)}
                className={cn(
                  'px-2.5 sm:px-3 h-8 rounded-md text-xs font-medium transition-colors whitespace-nowrap truncate',
                  filter === key ? 'bg-primary text-primary-fg' : 'text-ink-secondary hover:text-ink',
                )}
              >
                {label}
              </button>
            ))}
          </div>

          {visible.length === 0 ? (
            <div className="rounded-xl border border-edge bg-surface-muted/40">
              <EmptyState
                icon={<CalendarClock size={26} />}
                title={filter === 'queue' ? 'No pending Telegram posts' : 'No Telegram posts here'}
                description={'Enable "Also post to Telegram" when adding or editing any product to post now or schedule for later.'}
              />
            </div>
          ) : (
            <div className="divide-y divide-edge rounded-xl border border-edge bg-surface overflow-hidden">
              {visible.map((post) => {
                const canModify = post.status === 'pending' || post.status === 'failed';
                const isBusy = busyId === post.id;
                return (
                  <ResponsiveDataCard key={post.id} className="space-y-2.5">
                    <div className="flex items-start gap-3">
                      {post.imageUrl || post.productImageUrl ? (
                        <img
                          src={post.imageUrl || post.productImageUrl}
                          alt={post.productName}
                          className="w-14 h-14 rounded-lg object-cover border border-edge shrink-0"
                          loading="lazy"
                          decoding="async"
                        />
                      ) : (
                        <div className="w-14 h-14 rounded-lg bg-surface-muted border border-edge grid place-items-center text-ink-muted shrink-0">
                          <Package size={18} />
                        </div>
                      )}
                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <div className="min-w-0">
                            <p className="font-semibold text-sm text-ink break-words">{post.productName}</p>
                            <p className="text-[11px] text-ink-muted font-mono">{post.productCode} · {destLabel(post)}</p>
                          </div>
                          <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                            <Badge tone="gray">{post.mode === 'scheduled' ? 'Scheduled' : 'Immediate'}</Badge>
                            <PostStatusBadge status={post.status} />
                          </div>
                        </div>

                        <p className="text-xs text-ink-secondary">
                          {post.status === 'sent' && post.sentAt
                            ? `Sent ${formatDateTime(post.sentAt)}`
                            : post.status === 'cancelled' && post.cancelledAt
                            ? `Cancelled ${formatDateTime(post.cancelledAt)}`
                            : `Scheduled for ${formatDateTime(post.scheduledFor)}`}
                          {post.createdByName ? ` · by ${post.createdByName}` : ''}
                        </p>
                      </div>
                    </div>

                    <p className="text-xs text-ink bg-surface-muted/60 rounded-lg border border-edge px-3 py-2 whitespace-pre-line break-words line-clamp-3">
                      {post.caption}
                    </p>

                    {post.status === 'failed' && post.errorMessage && (
                      <p className="text-xs text-danger break-words">{post.errorMessage}</p>
                    )}

                    {canModify && (
                      <div className="flex flex-wrap gap-2 justify-end pt-1">
                        <button
                          type="button"
                          className="btn-secondary btn-action"
                          disabled={isBusy}
                          onClick={() => openEditor(post)}
                        >
                          <Pencil size={13} /> Edit
                        </button>
                        <button
                          type="button"
                          className="btn-primary btn-action"
                          disabled={isBusy}
                          onClick={async () => {
                            setBusyId(post.id);
                            try {
                              await sendScheduledPostNow(post.id);
                            } finally {
                              setBusyId(null);
                            }
                          }}
                        >
                          <Send size={13} /> {post.status === 'failed' ? 'Retry now' : 'Post now'}
                        </button>
                        <button
                          type="button"
                          className="btn-danger btn-action"
                          disabled={isBusy}
                          onClick={() => setCancelTarget(post)}
                        >
                          <X size={13} /> Cancel
                        </button>
                      </div>
                    )}
                    {post.status === 'sent' && post.telegramMessageId && (
                      <p className="text-[11px] text-accent flex items-center gap-1 justify-end">
                        <CheckCircle2 size={12} /> Telegram message #{post.telegramMessageId}
                      </p>
                    )}
                  </ResponsiveDataCard>
                );
              })}
            </div>
          )}
        </div>
      </Dialog>

      <Dialog
        open={!!editing}
        onClose={() => !editSaving && setEditing(null)}
        closeDisabled={editSaving}
        title={`Edit scheduled post — ${editing?.productName ?? ''}`}
        description="Update photo, destination channel, scheduled date/time, or caption."
        footer={
          editing && (
            <FormActions>
              <button type="button" className="btn-secondary" disabled={editSaving} onClick={() => setEditing(null)}>
                Cancel
              </button>
              <button type="button" className="btn-primary" disabled={editSaving} onClick={() => void saveEdit()}>
                {editSaving ? 'Saving...' : 'Save schedule'}
              </button>
            </FormActions>
          )
        }
      >
        {editing && (
          <div className="space-y-4">
            {editPhotos.length > 1 && (
              <div>
                <p className="label mb-1.5">Photo to post</p>
                <div className="flex gap-2 overflow-x-auto pb-1">
                  {editPhotos.map((ph, idx) => (
                    <button
                      key={ph.id}
                      type="button"
                      onClick={() => setEditImageId(ph.id)}
                      className={cn(
                        'w-14 h-14 rounded-lg overflow-hidden border shrink-0',
                        editImageId === ph.id ? 'border-accent ring-2 ring-accent' : 'border-edge opacity-75 hover:opacity-100',
                      )}
                      aria-label={`Select photo ${idx + 1}`}
                    >
                      <img src={ph.thumbnailUrl || ph.url} alt="" className="w-full h-full object-cover" />
                    </button>
                  ))}
                </div>
              </div>
            )}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <Field label="Destination">
                <select
                  className="input h-10 text-sm"
                  value={editDest}
                  onChange={(e) => setEditDest(e.target.value as TelegramPostDestination)}
                >
                  <option value="channel">Telegram channel</option>
                  <option value="owner-group">Owner Telegram group</option>
                  <option value="my-telegram">My Telegram chat</option>
                </select>
              </Field>
              {editDest === 'channel' && (
                <Field label="Channel @username or chat ID *">
                  <input
                    className="input h-10 text-sm font-mono"
                    value={editTarget}
                    onChange={(e) => setEditTarget(e.target.value)}
                    placeholder="@mygebeya_channel"
                  />
                </Field>
              )}
            </div>
            <Field label="Scheduled date & time *">
              <input
                type="datetime-local"
                className="input h-10 text-sm tabular-nums"
                min={toLocalDateTimeInputValue(new Date())}
                value={editWhen}
                onChange={(e) => setEditWhen(e.target.value)}
              />
            </Field>
            <Field label="Post caption">
              <textarea
                className="input min-h-[120px] py-2 text-sm"
                value={editCaption}
                onChange={(e) => setEditCaption(e.target.value)}
              />
            </Field>
            {editError && <p className="alert-error" role="alert">{editError}</p>}
          </div>
        )}
      </Dialog>

      <ConfirmDeleteDialog
        open={!!cancelTarget}
        onClose={() => setCancelTarget(null)}
        title="Cancel scheduled Telegram post"
        description={`Cancel posting "${cancelTarget?.productName ?? ''}" (${cancelTarget ? destLabel(cancelTarget) : ''})? The product listing itself stays untouched.`}
        confirmLabel="Cancel post"
        onConfirm={async () => {
          if (cancelTarget) await cancelScheduledPost(cancelTarget.id);
        }}
      />
    </>
  );
}

import React from 'react';
import { Bell, BellOff, CheckCheck } from 'lucide-react';
import { useStore } from '@/lib/store';
import { PageHeader, EmptyState } from '@/components/ui';
import { cn, relativeTime } from '@/lib/format';

export default function NotificationsPage({ audience }: { audience: 'owner' | 'reseller' }) {
  const { notifications, currentResellerId, markNotificationRead, markAllNotificationsRead } = useStore();
  const mine = notifications.filter((n) => n.audience === audience && (audience === 'owner' || n.resellerId === currentResellerId || n.resellerId === null));
  const unread = mine.filter((n) => !n.read).length;

  return (
    <div>
      <PageHeader
        title="Notifications"
        description={unread ? `${unread} unread notification${unread > 1 ? 's' : ''}` : 'You are all caught up.'}
        actions={
          <button className="btn-secondary" disabled={unread === 0} onClick={() => markAllNotificationsRead(audience)}>
            <CheckCheck size={16} /> Mark all read
          </button>
        }
      />

      {mine.length === 0 ? (
        <div className="card"><EmptyState icon={<BellOff size={28} />} title="No notifications" description="Important updates will appear here." /></div>
      ) : (
        <div className="space-y-2">
          {mine.map((n) => (
            <button
              key={n.id}
              className={cn(
                'w-full text-left card p-4 flex gap-3 hover:shadow-pop transition-shadow',
                !n.read && 'border-l-4 border-l-brand-600',
              )}
              onClick={() => markNotificationRead(n.id)}
            >
              <span className={cn(
                'w-9 h-9 rounded-lg grid place-items-center shrink-0',
                n.kind === 'success' && 'bg-emerald-50 text-emerald-600',
                n.kind === 'warning' && 'bg-amber-50 text-amber-600',
                n.kind === 'error' && 'bg-red-50 text-red-600',
                n.kind === 'info' && 'bg-sky-50 text-sky-600',
              )}>
                <Bell size={16} />
              </span>
              <div className="min-w-0 flex-1">
                <p className="text-sm font-semibold flex flex-wrap items-center gap-2 break-words">
                  <span>{n.title}</span>
                  {!n.read && <span className="w-2 h-2 rounded-full bg-brand-600 shrink-0" aria-label="Unread" />}
                </p>
                <p className="text-sm text-neutral-600 mt-0.5 break-words">{n.body}</p>
                <p className="text-xs text-neutral-400 mt-1">{relativeTime(n.createdAt)}</p>
              </div>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

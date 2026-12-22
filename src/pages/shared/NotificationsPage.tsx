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
                'w-full text-left card p-4 flex gap-3 hover:border-edge-strong transition-colors',
                !n.read && 'border-l-4 border-l-accent',
              )}
              onClick={() => markNotificationRead(n.id)}
            >
              <span className={cn(
                'w-9 h-9 rounded-lg grid place-items-center shrink-0',
                n.kind === 'success' && 'bg-success-soft text-success',
                n.kind === 'warning' && 'bg-warning-soft text-warning',
                n.kind === 'error' && 'bg-danger-soft text-danger',
                n.kind === 'info' && 'bg-info-soft text-info',
              )}>
                <Bell size={16} />
              </span>
              <div className="min-w-0 flex-1">
                <p className="text-sm font-semibold text-ink flex flex-wrap items-center gap-2 break-words">
                  <span>{n.title}</span>
                  {!n.read && <span className="w-2 h-2 rounded-full bg-accent shrink-0" aria-label="Unread" />}
                </p>
                <p className="text-sm text-ink-secondary mt-0.5 break-words">{n.body}</p>
                <p className="text-xs text-ink-muted mt-1">{relativeTime(n.createdAt)}</p>
              </div>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

import React from 'react';
import { Phone, MapPin, CalendarDays, Wallet, Gift, Send } from 'lucide-react';
import { useStore, resellerEarningsOf } from '@/lib/store';
import { PageHeader, SectionCard, StatCard } from '@/components/ui';
import { Badge } from '@/components/Badges';
import { formatDate, formatETB, initials } from '@/lib/format';

export default function ProfilePage() {
  const {
    currentUser,
    resellers,
    sales,
    pointsLedger,
    currentResellerId,
    settings,
    toggleTelegramNotifications,
    unlinkTelegram,
  } = useStore();
  const me = resellers.find((r) => r.id === currentResellerId);
  if (!me) return null;
  const mySales = sales.filter((s) => s.resellerId === currentResellerId && s.status === 'completed');
  const points = pointsLedger.filter((p) => p.resellerId === currentResellerId).reduce((s, p) => s + p.points, 0);
  const earnings = mySales.reduce((s, x) => s + resellerEarningsOf(x), 0);
  const tg = currentUser?.telegram;

  return (
    <div>
      <PageHeader title="Profile" description="Your reseller account with the shop." />

      <div className="card p-6 flex flex-col sm:flex-row items-start sm:items-center gap-5 mb-6">
        <span className="w-16 h-16 rounded-2xl bg-brand-600 text-white grid place-items-center text-xl font-bold">{initials(me.name)}</span>
        <div className="flex-1">
          <h2 className="text-lg font-bold">{me.name}</h2>
          <div className="flex flex-wrap gap-x-4 gap-y-1 mt-2 text-sm text-neutral-600">
            <span className="flex items-center gap-1.5"><Phone size={14} className="text-neutral-400" /> {me.phone}</span>
            {me.town && <span className="flex items-center gap-1.5"><MapPin size={14} className="text-neutral-400" /> {me.town}</span>}
            <span className="flex items-center gap-1.5"><CalendarDays size={14} className="text-neutral-400" /> Joined {formatDate(me.joinedAt)}</span>
          </div>
        </div>
        {me.status === 'active' ? <Badge tone="green">Active reseller</Badge> : <Badge tone="gray">Inactive</Badge>}
      </div>

      <div className="grid grid-cols-2 xl:grid-cols-4 gap-4 mb-6">
        <StatCard label="Completed sales" value={mySales.length} />
        <StatCard label="Total earnings" value={formatETB(earnings)} tone="good" />
        <StatCard label="Current points" value={points} tone="good" />
        <StatCard label="Settlement day" value={settings.weeklySettlementDay} />
      </div>

      <div className="grid lg:grid-cols-2 gap-5">
        <SectionCard title="How it works" description="Program terms from your shop.">
          <ul className="space-y-3 text-sm text-neutral-600">
            <li className="flex gap-2.5"><Wallet size={17} className="text-brand-600 shrink-0 mt-0.5" /> Buy at the shop's wholesale price, sell at your own price — the margin is yours.</li>
            <li className="flex gap-2.5"><Gift size={17} className="text-brand-600 shrink-0 mt-0.5" /> Earn reward points on completed sales (rule: 1 point per {settings.pointsPerBirr} ETB).</li>
            <li className="flex gap-2.5"><CalendarDays size={17} className="text-brand-600 shrink-0 mt-0.5" /> Weekly settlements are approved by the owner and paid every {settings.weeklySettlementDay}.</li>
            <li className="flex gap-2.5"><Phone size={17} className="text-brand-600 shrink-0 mt-0.5" /> For questions, contact the shop at {settings.phone}.</li>
          </ul>
        </SectionCard>

        <SectionCard title="Telegram Mini App" description="Manage your linked Telegram identity and bot alerts.">
          {tg?.linked ? (
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <span className="text-sm text-neutral-700 flex items-center gap-2">
                  <Send size={15} className="text-brand-600" />
                  {tg.username ? `@${tg.username}` : 'Telegram account linked'}
                </span>
                <Badge tone="green">Linked</Badge>
              </div>
              <label className="flex items-center justify-between rounded-lg border border-neutral-200 px-3.5 py-3 text-sm cursor-pointer">
                <span>Receive Telegram bot notifications</span>
                <input
                  type="checkbox"
                  className="accent-brand-600 w-4 h-4"
                  checked={tg.notifications_enabled}
                  onChange={(e) => void toggleTelegramNotifications(e.target.checked)}
                />
              </label>
              <button className="btn-danger btn-sm" onClick={() => void unlinkTelegram()}>
                Unlink Telegram account
              </button>
            </div>
          ) : (
            <p className="text-sm text-neutral-500">
              Not linked yet. Open this app inside Telegram using your shop bot and sign in once to link automatically.
            </p>
          )}
        </SectionCard>
      </div>
    </div>
  );
}

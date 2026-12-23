import { useEffect, useState } from 'react';
import { Phone, MapPin, CalendarDays, Wallet, Gift, Send, Landmark, Save } from 'lucide-react';
import { useStore, resellerEarningsOf } from '@/lib/store';
import { PageHeader, SectionCard, StatCard, StatGrid } from '@/components/ui';
import { Badge } from '@/components/Badges';
import { ConfirmDeleteDialog, Field } from '@/components/Dialog';
import { ThemeSwitch } from '@/components/ThemeSwitch';
import { ChangePasswordCard } from '@/components/ChangePasswordCard';
import { formatTelegramHandle } from '@/lib/api';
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
    saveBankDetails,
  } = useStore();
  const [unlinkOpen, setUnlinkOpen] = useState(false);
  const me = resellers.find((r) => r.id === currentResellerId);
  const [bankName, setBankName] = useState('');
  const [bankAccountNumber, setBankAccountNumber] = useState('');
  const [bankAccountName, setBankAccountName] = useState('');
  const [savingBank, setSavingBank] = useState(false);

  useEffect(() => {
    setBankName(currentUser?.reseller_profile?.bank_name ?? me?.bankName ?? '');
    setBankAccountNumber(currentUser?.reseller_profile?.bank_account_number ?? me?.bankAccountNumber ?? '');
    setBankAccountName(currentUser?.reseller_profile?.bank_account_name ?? me?.bankAccountName ?? me?.name ?? '');
  }, [currentUser, me]);

  if (!me) return null;

  const submitBank = async (e: React.FormEvent) => {
    e.preventDefault();
    if (savingBank) return;
    setSavingBank(true);
    try {
      await saveBankDetails({
        bankName: bankName.trim(),
        bankAccountNumber: bankAccountNumber.trim(),
        bankAccountName: bankAccountName.trim(),
      });
    } catch {
      // Toast handled by store
    } finally {
      setSavingBank(false);
    }
  };
  const mySales = sales.filter((s) => s.resellerId === currentResellerId && s.status === 'completed');
  const points = pointsLedger.filter((p) => p.resellerId === currentResellerId).reduce((s, p) => s + p.points, 0);
  const earnings = mySales.reduce((s, x) => s + resellerEarningsOf(x), 0);
  const tg = currentUser?.telegram;

  return (
    <div className="space-y-5">
      <PageHeader title="Profile" description="Your reseller account, appearance, and security settings." />

      <div className="card p-4 sm:p-6 flex flex-col sm:flex-row items-start sm:items-center gap-4 sm:gap-5">
        <span className="w-14 h-14 sm:w-16 sm:h-16 rounded-2xl bg-primary text-primary-fg grid place-items-center text-xl font-bold shrink-0">{initials(me.name)}</span>
        <div className="flex-1 min-w-0">
          <h2 className="text-lg font-bold text-ink break-words">{me.name}</h2>
          <div className="flex flex-wrap gap-x-4 gap-y-1 mt-2 text-sm text-ink-secondary">
            <span className="flex items-center gap-1.5"><Phone size={14} className="text-ink-muted shrink-0" /> {me.phone}</span>
            {me.telegramUsername && (
              <span className="flex items-center gap-1.5"><Send size={14} className="text-ink-muted shrink-0" /> {formatTelegramHandle(me.telegramUsername)}</span>
            )}
            {me.town && <span className="flex items-center gap-1.5"><MapPin size={14} className="text-ink-muted shrink-0" /> {me.town}</span>}
            <span className="flex items-center gap-1.5"><CalendarDays size={14} className="text-ink-muted shrink-0" /> Joined {formatDate(me.joinedAt)}</span>
          </div>
        </div>
        {me.status === 'active' ? <Badge tone="green">Active reseller</Badge> : <Badge tone="amber">Pending / Inactive</Badge>}
      </div>

      <StatGrid className="mb-0">
        <StatCard label="Completed sales" value={mySales.length} />
        <StatCard label="Total earnings" value={formatETB(earnings)} tone="good" />
        <StatCard label="Current points" value={points} tone="good" />
        <StatCard label="Settlement day" value={settings.weeklySettlementDay} />
      </StatGrid>

      <SectionCard
        title="Appearance"
        description="Choose Light, Dark, or match your device and Telegram theme."
      >
        <div className="max-w-sm">
          <ThemeSwitch />
        </div>
      </SectionCard>

      <div className="grid lg:grid-cols-2 gap-5">
        <SectionCard
          title="Bank account for Monday payouts"
          description="Used automatically in your Weekly Commission Report. Private to you and the shop owner."
        >
          <form onSubmit={(e) => void submitBank(e)} className="space-y-3.5">
            <Field label="Bank / wallet name">
              <div className="relative">
                <Landmark size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-ink-muted pointer-events-none" />
                <input
                  className="input pl-9"
                  value={bankName}
                  onChange={(e) => setBankName(e.target.value)}
                  placeholder="e.g. CBE, Awash, Telebirr"
                />
              </div>
            </Field>
            <Field label="Account number">
              <input
                className="input font-mono"
                value={bankAccountNumber}
                onChange={(e) => setBankAccountNumber(e.target.value)}
                placeholder="e.g. 1000123456789"
              />
            </Field>
            <Field label="Full account holder name">
              <input
                className="input"
                value={bankAccountName}
                onChange={(e) => setBankAccountName(e.target.value)}
                placeholder="Name registered on the bank account"
              />
            </Field>
            <button type="submit" className="btn-primary w-full sm:w-auto" disabled={savingBank}>
              <Save size={15} /> {savingBank ? 'Saving...' : 'Save bank details'}
            </button>
          </form>
        </SectionCard>

        <SectionCard title="How it works" description="Program terms from your shop.">
          <ul className="space-y-3 text-sm text-ink-secondary">
            <li className="flex gap-2.5"><Wallet size={17} className="text-accent shrink-0 mt-0.5" /> Buy at the shop's wholesale price, sell at your own price — the margin is yours.</li>
            <li className="flex gap-2.5"><Gift size={17} className="text-accent shrink-0 mt-0.5" /> Earn reward points on completed sales (rule: 1 point per {settings.pointsPerBirr} ETB).</li>
            <li className="flex gap-2.5"><CalendarDays size={17} className="text-accent shrink-0 mt-0.5" /> Weekly settlements are approved by the owner and paid every {settings.weeklySettlementDay}.</li>
            <li className="flex gap-2.5"><Phone size={17} className="text-accent shrink-0 mt-0.5" /> For questions, contact the shop at {settings.phone}.</li>
          </ul>
        </SectionCard>

        <SectionCard title="Telegram Mini App" description="Manage your linked Telegram identity and bot alerts.">
          {tg?.linked ? (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-sm text-ink flex items-center gap-2 min-w-0">
                  <Send size={15} className="text-accent shrink-0" />
                  <span className="truncate">{tg.username ? `@${tg.username}` : 'Telegram account linked'}</span>
                </span>
                <Badge tone="green">Linked</Badge>
              </div>
              <label className="flex items-center justify-between gap-3 rounded-lg border border-edge bg-surface-muted px-3.5 py-3 text-sm text-ink cursor-pointer">
                <span>Receive Telegram bot notifications</span>
                <input
                  type="checkbox"
                  className="accent-primary w-4 h-4 shrink-0"
                  checked={tg.notifications_enabled}
                  onChange={(e) => void toggleTelegramNotifications(e.target.checked)}
                />
              </label>
              <button className="btn-danger btn-sm" onClick={() => setUnlinkOpen(true)}>
                Unlink Telegram account
              </button>
            </div>
          ) : (
            <p className="text-sm text-ink-muted">
              Not linked yet. Open this app inside Telegram using your shop bot and sign in once to link automatically.
            </p>
          )}
        </SectionCard>
      </div>

      <ChangePasswordCard />

      <ConfirmDeleteDialog
        open={unlinkOpen}
        onClose={() => setUnlinkOpen(false)}
        title="Unlink Telegram account"
        description="Unlink Telegram from your account? Automatic one-tap login inside Telegram and bot alerts will stop until you sign in and link again."
        confirmLabel="Unlink Telegram"
        onConfirm={async () => {
          await unlinkTelegram();
        }}
      />
    </div>
  );
}

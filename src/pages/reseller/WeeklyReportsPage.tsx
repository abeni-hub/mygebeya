import React, { useEffect, useMemo, useState } from 'react';
import {
  CalendarCheck,
  CheckCircle2,
  Copy,
  Download,
  ExternalLink,
  History,
  Landmark,
  RefreshCw,
  Send,
  ShieldAlert,
  Users,
} from 'lucide-react';
import { useStore } from '@/lib/store';
import { useTelegram } from '@/lib/telegram/useTelegram';
import { openTelegramChatWithMessage } from '@/lib/telegram/telegram';
import {
  PageHeader,
  SectionCard,
  EmptyState,
  Select,
  StatCard,
  StatGrid,
  ResponsiveTable,
  ResponsiveDataCard,
} from '@/components/ui';
import { Badge } from '@/components/Badges';
import { Dialog, Field, FormActions } from '@/components/Dialog';
import { formatETB, formatDate, formatDateTime, cn } from '@/lib/format';
import type { CommissionReportStatus, WeeklyCommissionReport } from '@/types';

interface WeekPeriodOption {
  start: string;
  end: string;
  label: string;
  isCurrent: boolean;
}

function isoDateLocal(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

const inFlightReportRequests = new Map<string, Promise<WeeklyCommissionReport>>();

function recentReportWeeks(count = 10): WeekPeriodOption[] {
  const now = new Date();
  const day = now.getDay(); // 0 Sun .. 1 Mon .. 6 Sat
  const diffToCurrentMonday = day === 0 ? 6 : day - 1;
  const currentMonday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - diffToCurrentMonday);

  const list: WeekPeriodOption[] = [];
  for (let i = 0; i <= count; i++) {
    const start = new Date(currentMonday);
    start.setDate(currentMonday.getDate() - i * 7);
    const end = new Date(start);
    end.setDate(start.getDate() + 6);
    const startIso = isoDateLocal(start);
    const endIso = isoDateLocal(end);
    const prefix = i === 0 ? 'This week (in progress) · ' : i === 1 ? 'Last week · ' : '';
    list.push({
      start: startIso,
      end: endIso,
      label: `${prefix}${formatDate(startIso)} – ${formatDate(endIso)} (Mon–Sun)`,
      isCurrent: i === 0,
    });
  }
  return list;
}

function ReportStatusBadge({ status }: { status: CommissionReportStatus }) {
  if (status === 'sent') return <Badge tone="green">Sent</Badge>;
  if (status === 'ready') return <Badge tone="blue">Ready to send</Badge>;
  if (status === 'failed') return <Badge tone="red">Delivery failed</Badge>;
  return <Badge tone="gray">Draft</Badge>;
}

export default function WeeklyReportsPage() {
  const {
    currentUser,
    sales,
    settings,
    weeklyReports,
    currentResellerId,
    telegramDeliveryStatus,
    generateCommissionReport,
    submitCommissionReport,
    reviseCommissionReport,
    saveBankDetails,
    pushToast,
  } = useStore();
  const { webApp, isTelegram } = useTelegram();
  const ownerUsername = (settings.telegramOwnerUsername || telegramDeliveryStatus?.ownerUsername || 'Aben14i').trim().replace(/^@+/, '');

  const weeks = useMemo(() => recentReportWeeks(10), []);
  const currentWeekOption = weeks[0];
  const lastWeekOption = weeks[1];

  const myCompletedSalesByWeek = useMemo(() => {
    const completed = sales.filter((s) => s.resellerId === currentResellerId && s.status === 'completed');
    const inRange = (startIso: string, endIso: string) =>
      completed.filter((s) => {
        const d = isoDateLocal(new Date(s.completedAt || s.createdAt));
        return d >= startIso && d <= endIso;
      }).length;
    return {
      currentCount: inRange(currentWeekOption.start, currentWeekOption.end),
      lastCount: inRange(lastWeekOption.start, lastWeekOption.end),
    };
  }, [sales, currentResellerId, currentWeekOption.start, currentWeekOption.end, lastWeekOption.start, lastWeekOption.end]);

  const userPickedRef = React.useRef(false);
  const [selectedStart, setSelectedStart] = useState(() => {
    const isMonday = new Date().getDay() === 1;
    return !isMonday && myCompletedSalesByWeek.lastCount === 0 && myCompletedSalesByWeek.currentCount > 0
      ? currentWeekOption.start
      : lastWeekOption.start;
  });

  useEffect(() => {
    if (userPickedRef.current) return;
    const isMonday = new Date().getDay() === 1;
    if (!isMonday && myCompletedSalesByWeek.lastCount === 0 && myCompletedSalesByWeek.currentCount > 0) {
      setSelectedStart(currentWeekOption.start);
    }
  }, [myCompletedSalesByWeek.lastCount, myCompletedSalesByWeek.currentCount, currentWeekOption.start]);

  const selectedPeriod = weeks.find((w) => w.start === selectedStart) ?? lastWeekOption;

  const [activeReport, setActiveReport] = useState<WeeklyCommissionReport | null>(null);
  const [loading, setLoading] = useState(false);
  const [sendingTarget, setSendingTarget] = useState<string | null>(null);

  const [bankOpen, setBankOpen] = useState(false);
  const [bankName, setBankName] = useState('');
  const [bankAccountNumber, setBankAccountNumber] = useState('');
  const [bankAccountName, setBankAccountName] = useState('');
  const [savingBank, setSavingBank] = useState(false);

  const [reviseOpen, setReviseOpen] = useState(false);
  const [reviseReason, setReviseReason] = useState('');
  const [revising, setRevising] = useState(false);

  const myHistory = useMemo(
    () =>
      weeklyReports.filter(
        (r) =>
          r.resellerId === currentResellerId &&
          r.periodStart === selectedPeriod.start &&
          r.periodEnd === selectedPeriod.end,
      ),
    [weeklyReports, currentResellerId, selectedPeriod],
  );

  const loadPeriod = async (refresh = false) => {
    const reqKey = `${currentResellerId}:${selectedPeriod.start}:${refresh ? '1' : '0'}`;
    setLoading(true);
    try {
      let promise = inFlightReportRequests.get(reqKey);
      if (!promise) {
        promise = generateCommissionReport({
          periodStart: selectedPeriod.start,
          periodEnd: selectedPeriod.end,
          refresh,
        }).finally(() => {
          inFlightReportRequests.delete(reqKey);
        });
        inFlightReportRequests.set(reqKey, promise);
      }
      const rpt = await promise;
      setActiveReport(rpt);
    } catch {
      // Toast handled by store
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    const latestFromStore = myHistory.find((r) => r.isLatest) ?? null;
    if (latestFromStore) {
      setActiveReport(latestFromStore);
    }
    void loadPeriod(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedPeriod.start, selectedPeriod.end]);

  useEffect(() => {
    const match = myHistory.find((r) => r.isLatest);
    if (match) setActiveReport(match);
  }, [myHistory]);

  const openBankModal = () => {
    setBankName(currentUser?.reseller_profile?.bank_name ?? activeReport?.bankName ?? '');
    setBankAccountNumber(currentUser?.reseller_profile?.bank_account_number ?? activeReport?.bankAccountNumber ?? '');
    setBankAccountName(currentUser?.reseller_profile?.bank_account_name ?? activeReport?.bankAccountName ?? currentUser?.full_name ?? '');
    setBankOpen(true);
  };

  const handleSaveBank = async () => {
    if (savingBank) return;
    setSavingBank(true);
    try {
      await saveBankDetails({
        bankName: bankName.trim(),
        bankAccountNumber: bankAccountNumber.trim(),
        bankAccountName: bankAccountName.trim(),
      });
      setBankOpen(false);
      if (activeReport && activeReport.status !== 'sent') {
        await loadPeriod(true);
      }
    } finally {
      setSavingBank(false);
    }
  };

  const handleSend = async (destination: 'owner-username' | 'owner-group' | 'owner-private' | 'both') => {
    if (!activeReport || sendingTarget) return;
    setSendingTarget(destination);
    if (destination === 'owner-username' && !isTelegram) {
      openTelegramChatWithMessage(webApp, ownerUsername, activeReport.renderedMessage);
    }
    try {
      const updated = await submitCommissionReport(activeReport.id, destination);
      setActiveReport(updated);
      if (destination === 'owner-username' && isTelegram) {
        openTelegramChatWithMessage(webApp, ownerUsername, updated.renderedMessage);
      }
    } catch {
      const refreshed = weeklyReports.find((r) => r.id === activeReport.id);
      if (refreshed) setActiveReport(refreshed);
    } finally {
      setSendingTarget(null);
    }
  };

  const handleRevise = async () => {
    if (!activeReport || revising || reviseReason.trim().length < 3) return;
    setRevising(true);
    try {
      const nextRev = await reviseCommissionReport(activeReport.id, reviseReason.trim());
      setActiveReport(nextRev);
      setReviseOpen(false);
      setReviseReason('');
    } finally {
      setRevising(false);
    }
  };

  const copyReport = async () => {
    if (!activeReport) return;
    try {
      await navigator.clipboard.writeText(activeReport.renderedMessage);
      pushToast('success', 'Commission report copied to clipboard.');
    } catch {
      pushToast('error', 'Could not access clipboard in this browser.');
    }
  };

  const downloadReport = () => {
    if (!activeReport) return;
    const blob = new Blob([activeReport.renderedMessage], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `commission-report-${activeReport.weekKey}-rev${activeReport.revisionNumber}.txt`;
    a.click();
    URL.revokeObjectURL(url);
    pushToast('success', 'Report downloaded.');
  };

  const report = activeReport;
  const isSent = report?.status === 'sent';
  const hasBank = Boolean((currentUser?.reseller_profile?.bank_account_number || report?.bankAccountNumber)?.trim());

  return (
    <div className="space-y-5">
      <PageHeader
        title="Weekly Commission Report"
        description="Monday–Sunday payday summary. Monday sales are automatically excluded from the previous week's report."
        actions={
          <div className="flex flex-col sm:flex-row gap-2 w-full sm:w-auto">
            <Select
              className="w-full sm:w-80"
              value={selectedStart}
              onChange={(v) => {
                userPickedRef.current = true;
                setSelectedStart(v);
              }}
              ariaLabel="Select Monday–Sunday reporting week"
              options={weeks.map((w) => ({ value: w.start, label: w.label }))}
            />
            {!isSent && (
              <button
                type="button"
                className="btn-secondary btn-sm shrink-0 h-10 sm:h-auto"
                disabled={loading}
                onClick={() => void loadPeriod(true)}
              >
                <RefreshCw size={15} className={cn(loading && 'animate-spin')} /> Refresh
              </button>
            )}
          </div>
        }
      />

      <StatGrid>
        <StatCard
          label="Reporting week"
          value={`${formatDate(selectedPeriod.start)} – ${formatDate(selectedPeriod.end)}`}
          mobileValue={`${selectedPeriod.start.slice(5)} – ${selectedPeriod.end.slice(5)}`}
          sub={report ? `${report.weekKey} · Rev ${report.revisionNumber}` : 'Monday – Sunday'}
        />
        <StatCard
          label="Weekly commission"
          value={formatETB(report?.totalCommission ?? 0)}
          tone="good"
          sub={report ? `${report.salesCount} completed sale${report.salesCount === 1 ? '' : 's'}` : 'Loading...'}
        />
        <StatCard
          label="Total weekly points"
          value={report?.totalWeeklyPoints ?? 0}
          sub={report ? `${report.earnedPoints} earned + ${report.bonusPoints} bonus` : '—'}
        />
        <StatCard
          label="Submission status"
          value={report ? <ReportStatusBadge status={report.status} /> : <Badge tone="gray">Loading</Badge>}
          sub={report?.submittedAt ? `Updated ${formatDateTime(report.submittedAt)}` : 'Not submitted yet'}
        />
      </StatGrid>

      {!hasBank && (
        <div className="rounded-xl border border-warning bg-warning-soft p-3.5 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-start gap-2.5 min-w-0">
            <Landmark size={18} className="text-warning shrink-0 mt-0.5" />
            <div className="text-xs sm:text-sm text-ink">
              <p className="font-semibold">Add your bank account details</p>
              <p className="text-ink-secondary">Saved bank details appear automatically at the bottom of your Monday commission message.</p>
            </div>
          </div>
          <button type="button" className="btn-secondary btn-sm shrink-0" onClick={openBankModal}>
            Save bank info
          </button>
        </div>
      )}

      {selectedPeriod.isCurrent && (
        <div className="rounded-xl border border-edge bg-surface-muted p-3 text-xs text-ink-secondary flex flex-wrap items-center justify-between gap-2">
          <span>
            Viewing <strong>this week in progress</strong> ({formatDate(selectedPeriod.start)} – {formatDate(selectedPeriod.end)}). Next Monday&apos;s sales will automatically stay excluded from this period&apos;s Monday report.
          </span>
          <button
            type="button"
            className="text-accent font-semibold hover:underline shrink-0"
            onClick={() => {
              userPickedRef.current = true;
              setSelectedStart(lastWeekOption.start);
            }}
          >
            Switch to last week
          </button>
        </div>
      )}

      {report && report.salesCount === 0 && selectedStart !== currentWeekOption.start && myCompletedSalesByWeek.currentCount > 0 && (
        <div className="rounded-xl border border-accent-border bg-accent-soft p-3.5 flex flex-wrap items-center justify-between gap-3">
          <div className="text-xs sm:text-sm text-ink">
            <p className="font-semibold">
              You have {myCompletedSalesByWeek.currentCount} completed sale{myCompletedSalesByWeek.currentCount === 1 ? '' : 's'} in the current week ({formatDate(currentWeekOption.start)} – {formatDate(currentWeekOption.end)})
            </p>
            <p className="text-ink-secondary">Switch to view your running weekly commission summary now.</p>
          </div>
          <button
            type="button"
            className="btn-primary btn-sm shrink-0"
            onClick={() => {
              userPickedRef.current = true;
              setSelectedStart(currentWeekOption.start);
            }}
          >
            View this week&apos;s report
          </button>
        </div>
      )}

      {report?.status === 'failed' && report.deliveryError && (
        <div className="rounded-xl border border-danger bg-danger-soft p-3.5 text-sm text-danger flex items-start gap-2.5">
          <ShieldAlert size={18} className="shrink-0 mt-0.5" />
          <div className="min-w-0">
            <p className="font-semibold">Last Telegram delivery failed</p>
            <p className="text-xs mt-0.5 break-words">{report.deliveryError}</p>
          </div>
        </div>
      )}

      {!report || loading && !activeReport ? (
        <div className="card p-6"><div className="skeleton h-40 rounded-lg" /></div>
      ) : (
        <div className="grid lg:grid-cols-12 gap-5 items-start">
          {/* Left: Breakdown & bank summary */}
          <div className="lg:col-span-7 space-y-5">
            <SectionCard
              title={`Included completed sales (${report.salesCount})`}
              description={`${formatDate(report.periodStart)} (00:00) through ${formatDate(report.periodEnd)} (23:59)`}
              actions={<ReportStatusBadge status={report.status} />}
              bodyClassName="p-0"
            >
              {report.items.length === 0 ? (
                <div className="p-4">
                  <EmptyState
                    icon={<CalendarCheck size={28} />}
                    title="No eligible completed sales in this week"
                    description="Only completed sales inside this Monday–Sunday window are included. You can still preview or copy the zero-activity summary."
                  />
                </div>
              ) : (
                <>
                  <div className="md:hidden divide-y divide-edge">
                    {report.items.map((it) => (
                      <ResponsiveDataCard key={it.id}>
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <p className="font-semibold text-sm text-ink break-words">
                              {it.productName}{it.quantity > 1 ? ` ×${it.quantity}` : ''}
                            </p>
                            <p className="text-xs text-ink-muted">{formatDate(it.saleDate)} · {it.productCode}</p>
                            {it.packagingSummary && <p className="text-xs text-ink-secondary mt-0.5">{it.packagingSummary}</p>}
                          </div>
                          <div className="text-right shrink-0">
                            <p className="font-bold text-sm text-accent">{formatETB(it.commissionAmount)}</p>
                            <p className="text-xs text-ink-muted">+{it.pointsEarned} pts</p>
                          </div>
                        </div>
                        <p className="text-xs text-ink-secondary tabular-nums">
                          Sell {formatETB(it.sellingTotal)} − Cost {formatETB(it.costTotal)}
                          {it.deductionTotal > 0 ? ` − Ded ${formatETB(it.deductionTotal)}` : ''}
                          {it.promotionBonus > 0 ? ` + Bonus ${formatETB(it.promotionBonus)}` : ''}
                        </p>
                      </ResponsiveDataCard>
                    ))}
                  </div>

                  <div className="hidden md:block">
                    <ResponsiveTable>
                      <table className="w-full min-w-[620px]">
                        <thead>
                          <tr>
                            <th className="table-th">Date</th>
                            <th className="table-th">Product</th>
                            <th className="table-th">Sell − Cost − Ded</th>
                            <th className="table-th">Commission</th>
                            <th className="table-th text-right">Points</th>
                          </tr>
                        </thead>
                        <tbody>
                          {report.items.map((it) => (
                            <tr key={it.id}>
                              <td className="table-td whitespace-nowrap">{formatDate(it.saleDate)}</td>
                              <td className="table-td">
                                <p className="font-medium text-ink">{it.productName}{it.quantity > 1 ? ` ×${it.quantity}` : ''}</p>
                                {it.packagingSummary && <p className="text-xs text-ink-muted">{it.packagingSummary}</p>}
                              </td>
                              <td className="table-td text-xs tabular-nums whitespace-nowrap">
                                {formatETB(it.sellingTotal)} − {formatETB(it.costTotal)}
                                {it.deductionTotal > 0 ? ` − ${formatETB(it.deductionTotal)}` : ''}
                                {it.promotionBonus > 0 ? ` + ${formatETB(it.promotionBonus)}` : ''}
                              </td>
                              <td className="table-td font-bold text-accent whitespace-nowrap">{formatETB(it.commissionAmount)}</td>
                              <td className="table-td text-right">+{it.pointsEarned}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </ResponsiveTable>
                  </div>
                </>
              )}

              <div className="p-4 border-t border-edge grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs bg-surface-muted/40">
                <div>
                  <span className="text-ink-muted block">Total sales</span>
                  <span className="font-semibold text-sm text-ink">{formatETB(report.grossSalesTotal)}</span>
                </div>
                <div>
                  <span className="text-ink-muted block">Total cost + ded.</span>
                  <span className="font-semibold text-sm text-ink">{formatETB(report.wholesaleCostTotal + report.deductionsTotal)}</span>
                </div>
                <div>
                  <span className="text-ink-muted block">Points + bonus</span>
                  <span className="font-semibold text-sm text-ink">{report.earnedPoints} + {report.bonusPoints} = {report.totalWeeklyPoints}</span>
                </div>
                <div>
                  <span className="text-ink-muted block">Net commission</span>
                  <span className="font-bold text-sm text-accent">{formatETB(report.totalCommission)}</span>
                </div>
              </div>
            </SectionCard>

            <SectionCard
              title="Saved bank payout info"
              description="Included automatically in this report; private to you and the shop owner."
              actions={
                !isSent && (
                  <button type="button" className="btn-secondary btn-sm" onClick={openBankModal}>
                    Edit bank info
                  </button>
                )
              }
            >
              <div className="grid sm:grid-cols-3 gap-3 text-sm">
                <div>
                  <span className="text-xs text-ink-muted block">Bank</span>
                  <span className="font-medium text-ink">{report.bankName || '—'}</span>
                </div>
                <div>
                  <span className="text-xs text-ink-muted block">Account Number</span>
                  <span className="font-mono font-medium text-ink">{report.bankAccountNumber || 'Not set'}</span>
                </div>
                <div>
                  <span className="text-xs text-ink-muted block">Account Holder</span>
                  <span className="font-medium text-ink">{report.bankAccountName || '—'}</span>
                </div>
              </div>
            </SectionCard>

            {myHistory.length > 1 && (
              <SectionCard title="Revision history" description="Submitted snapshots stay locked when revisions are created.">
                <div className="space-y-2 text-xs">
                  {myHistory.map((h) => (
                    <div key={h.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-edge p-2.5">
                      <div className="flex items-center gap-2">
                        <History size={14} className="text-ink-muted" />
                        <span className="font-semibold text-ink">Revision {h.revisionNumber}</span>
                        <ReportStatusBadge status={h.status} />
                        {h.revisionReason && <span className="text-ink-muted">· {h.revisionReason}</span>}
                      </div>
                      <span className="font-semibold text-ink">{formatETB(h.totalCommission)}</span>
                    </div>
                  ))}
                </div>
              </SectionCard>
            )}
          </div>

          {/* Right: Exact Telegram preview & submission actions */}
          <div className="lg:col-span-5 space-y-4">
            <SectionCard
              title="Telegram Report Preview"
              description="Review the exact formatted message before sending."
              actions={<Badge tone="gray">Rev {report.revisionNumber}</Badge>}
            >
              <pre className="rounded-xl border border-edge bg-surface-muted p-3.5 text-xs sm:text-sm text-ink font-sans whitespace-pre-wrap break-words leading-relaxed">
                {report.renderedMessage}
              </pre>

              {isSent ? (
                <div className="mt-4 space-y-2.5">
                  <div className="rounded-xl border border-accent-border bg-accent-soft p-3 text-xs sm:text-sm flex items-start gap-2.5">
                    <CheckCircle2 size={18} className="text-accent shrink-0 mt-0.5" />
                    <div>
                      <p className="font-semibold text-ink">
                        Submitted via {report.submissionDestination === 'owner-username' ? `@${ownerUsername}` : report.submissionDestination.replace('-', ' ')}
                      </p>
                      <p className="text-ink-secondary">
                        Sent {report.submittedAt ? formatDateTime(report.submittedAt) : ''}. Duplicate re-submission is locked to prevent double payouts.
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    className="btn-primary w-full min-h-[44px]"
                    onClick={() => openTelegramChatWithMessage(webApp, ownerUsername, report.renderedMessage)}
                  >
                    <ExternalLink size={15} /> Open @{ownerUsername} in Telegram
                  </button>
                  <button type="button" className="btn-secondary w-full" onClick={() => setReviseOpen(true)}>
                    <RefreshCw size={15} /> Create controlled revision (after sales correction)
                  </button>
                </div>
              ) : (
                <div className="mt-4 space-y-2.5">
                  <button
                    type="button"
                    className="btn-primary w-full min-h-[44px]"
                    disabled={Boolean(sendingTarget)}
                    onClick={() => void handleSend('owner-username')}
                  >
                    <Send size={16} />
                    {sendingTarget === 'owner-username' ? `Opening @${ownerUsername}...` : `Send to Owner (@${ownerUsername})`}
                  </button>

                  {telegramDeliveryStatus?.groupConfigured && (
                    <button
                      type="button"
                      className="btn-secondary w-full min-h-[44px]"
                      disabled={Boolean(sendingTarget)}
                      onClick={() => void handleSend('owner-group')}
                    >
                      <Users size={16} />
                      {sendingTarget === 'owner-group' ? 'Sending to Owner Group...' : 'Send to Owner Telegram Group'}
                    </button>
                  )}

                  <p className="text-[11px] text-ink-muted">
                    Opens Telegram chat with <strong className="text-ink">@{ownerUsername}</strong> with your formatted report ready to send.
                  </p>
                </div>
              )}

              <div className="grid grid-cols-2 gap-2 mt-3 pt-3 border-t border-edge">
                <button type="button" className="btn-secondary btn-action w-full" onClick={() => void copyReport()}>
                  <Copy size={15} /> Copy Report
                </button>
                <button type="button" className="btn-secondary btn-action w-full" onClick={downloadReport}>
                  <Download size={15} /> Download .txt
                </button>
              </div>
            </SectionCard>
          </div>
        </div>
      )}

      {/* Bank details modal */}
      <Dialog
        open={bankOpen}
        onClose={() => !savingBank && setBankOpen(false)}
        closeDisabled={savingBank}
        title="Bank account for payouts"
        description="Visible only to you and the shop owner. Automatically placed at the end of your weekly report."
        footer={
          <FormActions>
            <button type="button" className="btn-secondary" disabled={savingBank} onClick={() => setBankOpen(false)}>Cancel</button>
            <button type="button" className="btn-primary" disabled={savingBank} onClick={() => void handleSaveBank()}>
              {savingBank ? 'Saving...' : 'Save bank details'}
            </button>
          </FormActions>
        }
      >
        <div className="space-y-3">
          <Field label="Bank / wallet name">
            <input className="input" value={bankName} onChange={(e) => setBankName(e.target.value)} placeholder="e.g. CBE, Awash, Telebirr" />
          </Field>
          <Field label="Account number">
            <input className="input font-mono" value={bankAccountNumber} onChange={(e) => setBankAccountNumber(e.target.value)} placeholder="e.g. 1000123456789" />
          </Field>
          <Field label="Full account holder name">
            <input className="input" value={bankAccountName} onChange={(e) => setBankAccountName(e.target.value)} placeholder="Account holder full name" />
          </Field>
        </div>
      </Dialog>

      {/* Controlled revision modal */}
      <Dialog
        open={reviseOpen}
        onClose={() => !revising && setReviseOpen(false)}
        closeDisabled={revising}
        title="Create controlled report revision"
        description="Your previously sent report snapshot remains preserved for audit. A new draft revision will be generated from current sales."
        footer={
          <FormActions>
            <button type="button" className="btn-secondary" disabled={revising} onClick={() => setReviseOpen(false)}>Cancel</button>
            <button
              type="button"
              className="btn-primary"
              disabled={revising || reviseReason.trim().length < 3}
              onClick={() => void handleRevise()}
            >
              {revising ? 'Creating revision...' : 'Create revision'}
            </button>
          </FormActions>
        }
      >
        <Field label="Reason for revision *" hint="Explain what changed (e.g. returned item or corrected sale attribution).">
          <textarea
            className="input min-h-[84px] py-2"
            value={reviseReason}
            onChange={(e) => setReviseReason(e.target.value)}
            placeholder="Reason for creating a revised weekly commission report..."
          />
        </Field>
      </Dialog>
    </div>
  );
}

import React, { useMemo, useState } from 'react';
import { AlertTriangle, CalendarCheck, CheckCircle2, FileText, RefreshCw, Wallet } from 'lucide-react';
import { useStore, settlementLineFor, resellerEarningsOf } from '@/lib/store';
import { PageHeader, SectionCard, EmptyState, StatCard, StatGrid, Select, ResponsiveTable, ResponsiveDataCard } from '@/components/ui';
import { Badge, SettlementBadge } from '@/components/Badges';
import { ConfirmDeleteDialog, Dialog, Field, FormActions } from '@/components/Dialog';
import { cn, formatCompactDateRange, formatETB, formatDate, formatDateTime, weekKeyOf, weekRange } from '@/lib/format';
import type { Settlement, WeeklyCommissionReport } from '@/types';

function recentWeeks(count = 8): string[] {
  const keys: string[] = [];
  const d = new Date();
  for (let i = 0; i < count; i++) {
    keys.push(weekKeyOf(d));
    d.setDate(d.getDate() - 7);
  }
  return keys;
}

export default function SettlementsPage() {
  const {
    settlements,
    weeklyReports,
    resellers,
    products,
    sales,
    adjustments,
    pointsLedger,
    createSettlement,
    approveSettlement,
    recordPayment,
    reconcileCommissionReport,
    reviseCommissionReport,
  } = useStore();
  const [tab, setTab] = useState<'settlements' | 'commission-reports'>('settlements');
  const [selectedWeek, setSelectedWeek] = useState(() => weekKeyOf(new Date()));
  const [payTarget, setPayTarget] = useState<{ line: ReturnType<typeof settlementLineFor>; settlement: Settlement } | null>(null);
  const [payAmount, setPayAmount] = useState(0);
  const [payNote, setPayNote] = useState('');
  const [saving, setSaving] = useState(false);
  const [approveTarget, setApproveTarget] = useState<Settlement | null>(null);
  const [inspectReport, setInspectReport] = useState<WeeklyCommissionReport | null>(null);
  const [reconcileNotes, setReconcileNotes] = useState('');
  const [reconciling, setReconciling] = useState(false);

  const weeks = recentWeeks();
  const settlement = settlements.find((s) => s.weekKey === selectedWeek) ?? null;
  const range = weekRange(selectedWeek);

  const previewLines = useMemo(
    () =>
      resellers
        .filter((r) => r.status === 'active')
        .map((r) => settlementLineFor(r.id, selectedWeek, sales, adjustments, pointsLedger))
        .filter((l) => l.salesCount > 0 || l.adjustmentsTotal !== 0),
    [resellers, selectedWeek, sales, adjustments, pointsLedger],
  );

  const paidFor = (s: Settlement, resellerId: string) =>
    s.payments.filter((p) => p.resellerId === resellerId).reduce((sum, p) => sum + p.amount, 0);

  const openPay = (line: ReturnType<typeof settlementLineFor>) => {
    if (!settlement) return;
    const due = line.resellerEarnings + line.adjustmentsTotal - paidFor(settlement, line.resellerId);
    setPayAmount(Math.max(0, due));
    setPayNote('');
    setPayTarget({ line, settlement });
  };

  const submitPay = async () => {
    if (!payTarget || saving) return;
    setSaving(true);
    try {
      const due = payTarget.line.resellerEarnings + payTarget.line.adjustmentsTotal - paidFor(payTarget.settlement, payTarget.line.resellerId);
      await recordPayment(payTarget.settlement.id, payTarget.line.resellerId, payAmount, payAmount >= due ? 'full' : 'partial', payNote);
      setPayTarget(null);
    } catch {
      // Toast handled by store
    } finally {
      setSaving(false);
    }
  };

  const weekSales = sales.filter((s) => s.weekKey === selectedWeek && s.status === 'completed');

  return (
    <div>
      <PageHeader
        title="Weekly Settlements"
        description="Review weekly reseller payouts and reconcile submitted Monday commission reports."
        actions={
          <div className="flex flex-col sm:flex-row gap-2 w-full sm:w-auto">
            <div className="grid grid-cols-2 sm:inline-flex rounded-lg border border-edge bg-surface p-1 shrink-0">
              <button
                type="button"
                className={cn(
                  'px-3 h-8 rounded-md text-xs sm:text-sm font-medium transition-colors whitespace-nowrap',
                  tab === 'settlements' ? 'bg-primary text-primary-fg' : 'text-ink-secondary hover:text-ink',
                )}
                onClick={() => setTab('settlements')}
              >
                Settlements
              </button>
              <button
                type="button"
                className={cn(
                  'px-3 h-8 rounded-md text-xs sm:text-sm font-medium transition-colors whitespace-nowrap',
                  tab === 'commission-reports' ? 'bg-primary text-primary-fg' : 'text-ink-secondary hover:text-ink',
                )}
                onClick={() => setTab('commission-reports')}
              >
                Commission reports ({weeklyReports.filter((r) => r.isLatest).length})
              </button>
            </div>
            {tab === 'settlements' && (
              <Select
                className="w-full sm:w-auto"
                value={selectedWeek}
                onChange={setSelectedWeek}
                ariaLabel="Select settlement period"
                options={weeks.map((w) => {
                  const r = weekRange(w);
                  return { value: w, label: `${w} (${formatDate(r.start)} – ${formatDate(r.end)})` };
                })}
              />
            )}
          </div>
        }
      />

      {tab === 'commission-reports' ? (
        <SectionCard
          title="Submitted & Draft Weekly Commission Reports"
          description="Reconcile reseller Monday reports against live shop records without altering historical snapshots."
          bodyClassName="p-0"
        >
          {weeklyReports.length === 0 ? (
            <EmptyState
              icon={<FileText size={28} />}
              title="No weekly commission reports yet"
              description="Reports appear here when resellers generate or submit their Monday–Sunday commission reports."
            />
          ) : (
            <div className="divide-y divide-edge">
              {weeklyReports.map((r) => (
                <div key={r.id} className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="font-semibold text-sm text-ink">{r.resellerName}</span>
                      <Badge tone={r.status === 'sent' ? 'green' : r.status === 'failed' ? 'red' : 'gray'}>{r.status}</Badge>
                      <Badge
                        tone={
                          r.reconciliationStatus === 'matched'
                            ? 'green'
                            : r.reconciliationStatus === 'discrepancy'
                              ? 'red'
                              : r.reconciliationStatus === 'revised'
                                ? 'amber'
                                : 'gray'
                        }
                      >
                        {r.reconciliationStatus}
                      </Badge>
                      <Badge tone="gray">Rev {r.revisionNumber}</Badge>
                      {r.liveComparison?.hasDrift && (
                        <Badge tone="amber"><AlertTriangle size={11} /> Live drift</Badge>
                      )}
                    </div>
                    <p className="text-xs text-ink-muted">
                      {formatDate(r.periodStart)} – {formatDate(r.periodEnd)} ({r.weekKey}) · {r.salesCount} sales · Commission {formatETB(r.totalCommission)} · {r.totalWeeklyPoints} pts
                    </p>
                    {r.bankAccountNumber && (
                      <p className="text-xs text-ink-secondary font-mono">
                        Payout: {r.bankName ? `${r.bankName} · ` : ''}{r.bankAccountNumber} ({r.bankAccountName})
                      </p>
                    )}
                    {r.deliveryError && <p className="text-xs text-danger">{r.deliveryError}</p>}
                  </div>
                  <div className="flex gap-2 shrink-0">
                    <button
                      type="button"
                      className="btn-secondary btn-action"
                      onClick={() => {
                        setInspectReport(r);
                        setReconcileNotes(r.reconciliationNotes);
                      }}
                    >
                      Inspect & reconcile
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </SectionCard>
      ) : (
        <>

      <StatGrid>
        <StatCard
          label="Period"
          value={formatCompactDateRange(range.start, range.end)}
          mobileValue={formatCompactDateRange(range.start, range.end, { includeYear: false })}
          sub={selectedWeek}
          icon={<CalendarCheck size={16} />}
        />
        <StatCard
          label="Completed sales"
          value={weekSales.length}
          sub={`${weekSales.reduce((s, x) => s + x.quantity, 0)} units`}
          icon={<CheckCircle2 size={16} />}
        />
        <StatCard
          label="Wholesale due"
          value={formatETB(weekSales.reduce((s, x) => s + x.wholesalePrice * x.quantity, 0))}
          sub="Owed to shop"
          icon={<Wallet size={16} />}
        />
        <StatCard
          label="Status"
          value={settlement ? <SettlementBadge status={settlement.status} /> : <Badge tone="gray">Not generated</Badge>}
          sub={settlement ? `${settlement.payments.length} recorded` : 'Create a draft below'}
          icon={<CheckCircle2 size={16} />}
        />
      </StatGrid>

      {!settlement ? (
        <SectionCard title="Reseller totals" description="Preview from live sales data, then generate the settlement." bodyClassName="p-0">
          <ResellerLines
            lines={previewLines}
            payments={[]}
            mode="preview"
            onPay={() => {}}
          />
          <div className="p-4 sm:p-5 border-t border-edge flex justify-end">
            <button
              className="btn-primary w-full sm:w-auto"
              disabled={saving || previewLines.length === 0}
              onClick={async () => {
                setSaving(true);
                try { await createSettlement(selectedWeek); } catch { /* toast handled by store */ } finally { setSaving(false); }
              }}
            >
              <CalendarCheck size={16} /> {saving ? 'Generating...' : 'Generate draft settlement'}
            </button>
          </div>
        </SectionCard>
      ) : (
        <SectionCard
          title={`Settlement ${settlement.weekKey}`}
          description={`Created ${formatDate(settlement.createdAt)}`}
          actions={<SettlementBadge status={settlement.status} />}
          bodyClassName="p-0"
        >
          <ResellerLines
            lines={settlement.lines}
            payments={settlement.payments}
            mode={settlement.status === 'draft' ? 'draft' : 'live'}
            onPay={(line) => openPay(line)}
          />
          {settlement.status === 'draft' && (
            <div className="px-4 sm:px-5 py-4 border-t border-edge flex justify-end">
              <button className="btn-primary w-full sm:w-auto" onClick={() => setApproveTarget(settlement)}>
                <CheckCircle2 size={16} /> Approve settlement
              </button>
            </div>
          )}
          {settlement.payments.length > 0 && (
            <div className="px-4 sm:px-5 py-4 border-t border-edge">
              <h3 className="text-sm font-semibold text-ink mb-2">Payment history</h3>
              <ul className="space-y-1.5 text-sm">
                {settlement.payments.map((p) => (
                  <li key={p.id} className="flex flex-wrap justify-between gap-2 text-ink-secondary">
                    <span className="min-w-0 break-words">{resellers.find((r) => r.id === p.resellerId)?.name} · {formatDate(p.paidAt)} {p.note && `· ${p.note}`}</span>
                    <span className="font-semibold text-ink shrink-0">{formatETB(p.amount)}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </SectionCard>
      )}

      {weekSales.length > 0 && (
        <SectionCard title="Completed sales in this period" bodyClassName="p-0" className="mt-5">
          <div className="md:hidden divide-y divide-edge">
            {weekSales.map((s) => (
              <ResponsiveDataCard key={s.id}>
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="font-medium text-sm text-ink truncate">{products.find((p) => p.id === s.productId)?.name ?? s.productId}</p>
                    <p className="text-xs text-ink-muted">{resellers.find((r) => r.id === s.resellerId)?.name ?? '—'} · Qty {s.quantity}</p>
                  </div>
                  <div className="text-right shrink-0">
                    <p className="font-semibold text-sm text-ink">{formatETB(s.unitPrice * s.quantity)}</p>
                    <p className="text-xs text-ink-muted">Earns {formatETB(resellerEarningsOf(s))}</p>
                  </div>
                </div>
              </ResponsiveDataCard>
            ))}
          </div>

          <div className="hidden md:block">
            <ResponsiveTable>
              <table className="w-full min-w-[680px]">
                <thead>
                  <tr>
                    <th className="table-th">Sale</th>
                    <th className="table-th">Reseller</th>
                    <th className="table-th">Product</th>
                    <th className="table-th">Qty</th>
                    <th className="table-th">Total</th>
                    <th className="table-th">Reseller earns</th>
                  </tr>
                </thead>
                <tbody>
                  {weekSales.map((s) => (
                    <tr key={s.id}>
                      <td className="table-td font-medium">{s.id}</td>
                      <td className="table-td">{resellers.find((r) => r.id === s.resellerId)?.name}</td>
                      <td className="table-td">{products.find((p) => p.id === s.productId)?.name ?? s.productId}</td>
                      <td className="table-td">{s.quantity}</td>
                      <td className="table-td font-semibold">{formatETB(s.unitPrice * s.quantity)}</td>
                      <td className="table-td">{formatETB(resellerEarningsOf(s))}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </ResponsiveTable>
          </div>
        </SectionCard>
      )}

      <Dialog
        open={!!payTarget}
        onClose={() => !saving && setPayTarget(null)}
        closeDisabled={saving}
        title="Record payment"
        description={`Paying ${resellers.find((r) => r.id === payTarget?.line.resellerId)?.name ?? 'reseller'}.`}
        footer={
          <FormActions>
            <button type="button" className="btn-secondary" disabled={saving} onClick={() => setPayTarget(null)}>Cancel</button>
            <button type="button" className="btn-primary" disabled={saving} onClick={() => void submitPay()}>
              <Wallet size={15} /> {saving ? 'Recording...' : 'Record payment'}
            </button>
          </FormActions>
        }
      >
        {payTarget && (
          <div className="space-y-4">
            <div className="rounded-lg bg-surface-muted border border-edge p-3 text-sm">
              <p className="flex justify-between"><span className="text-ink-muted">Earnings</span><span className="font-semibold text-ink">{formatETB(payTarget.line.resellerEarnings)}</span></p>
              <p className="flex justify-between"><span className="text-ink-muted">Approved adjustments</span><span className="font-semibold text-ink">{formatETB(payTarget.line.adjustmentsTotal)}</span></p>
              <p className="flex justify-between mt-1 pt-1 border-t border-edge"><span className="text-ink-muted">Already paid</span><span className="font-semibold text-ink">{formatETB(paidFor(payTarget.settlement, payTarget.line.resellerId))}</span></p>
            </div>
            <Field label="Payment amount (ETB)">
              <input className="input" type="number" min={0} value={payAmount} onChange={(e) => setPayAmount(Number(e.target.value))} />
            </Field>
            <Field label="Note (optional)"><input className="input" value={payNote} onChange={(e) => setPayNote(e.target.value)} placeholder="e.g. Paid via telebirr" /></Field>
          </div>
        )}
      </Dialog>

      <ConfirmDeleteDialog
        open={!!approveTarget}
        onClose={() => setApproveTarget(null)}
        title="Approve weekly settlement"
        description={`Approve settlement ${approveTarget?.weekKey ?? ''}? Totals are locked in and payouts can be recorded afterward.`}
        confirmLabel="Approve settlement"
        tone="primary"
        onConfirm={async () => {
          if (approveTarget) await approveSettlement(approveTarget.id);
        }}
      />
        </>
      )}

      <Dialog
        open={!!inspectReport}
        onClose={() => !reconciling && setInspectReport(null)}
        closeDisabled={reconciling}
        title={inspectReport ? `${inspectReport.resellerName} · ${inspectReport.weekKey} (Rev ${inspectReport.revisionNumber})` : ''}
        description={inspectReport ? `${formatDate(inspectReport.periodStart)} – ${formatDate(inspectReport.periodEnd)} · Submitted ${inspectReport.submittedAt ? formatDateTime(inspectReport.submittedAt) : 'Draft'}` : ''}
        wide
        footer={
          inspectReport && (
            <FormActions>
              <button
                type="button"
                className="btn-secondary"
                disabled={reconciling}
                onClick={async () => {
                  setReconciling(true);
                  try {
                    const updated = await reconcileCommissionReport(inspectReport.id, 'discrepancy', reconcileNotes);
                    setInspectReport(updated);
                  } finally {
                    setReconciling(false);
                  }
                }}
              >
                Flag discrepancy
              </button>
              <button
                type="button"
                className="btn-primary"
                disabled={reconciling}
                onClick={async () => {
                  setReconciling(true);
                  try {
                    const updated = await reconcileCommissionReport(inspectReport.id, 'matched', reconcileNotes);
                    setInspectReport(updated);
                  } finally {
                    setReconciling(false);
                  }
                }}
              >
                Mark matched
              </button>
            </FormActions>
          )
        }
      >
        {inspectReport && (
          <div className="space-y-4">
            {inspectReport.liveComparison?.hasDrift && (
              <div className="rounded-xl border border-warning bg-warning-soft p-3 text-xs space-y-1">
                <p className="font-semibold text-ink flex items-center gap-1.5">
                  <AlertTriangle size={14} className="text-warning" /> Live shop sales differ from this submitted snapshot
                </p>
                <p className="text-ink-secondary">
                  Live totals: {inspectReport.liveComparison.liveSalesCount} sales · {formatETB(inspectReport.liveComparison.liveTotalCommission)} · {inspectReport.liveComparison.liveTotalWeeklyPoints} pts (Δ {formatETB(inspectReport.liveComparison.commissionDifference)}).
                </p>
                {inspectReport.isLatest && (
                  <button
                    type="button"
                    className="btn-secondary btn-sm mt-1"
                    disabled={reconciling}
                    onClick={async () => {
                      setReconciling(true);
                      try {
                        const rev = await reviseCommissionReport(inspectReport.id, reconcileNotes.trim() || 'Reconciled against updated live sales');
                        setInspectReport(rev);
                      } finally {
                        setReconciling(false);
                      }
                    }}
                  >
                    <RefreshCw size={13} /> Generate next revision from live data
                  </button>
                )}
              </div>
            )}

            <pre className="rounded-xl border border-edge bg-surface-muted p-3 text-xs whitespace-pre-wrap font-sans text-ink">
              {inspectReport.renderedMessage}
            </pre>

            <Field label="Owner reconciliation notes">
              <input
                className="input"
                value={reconcileNotes}
                onChange={(e) => setReconcileNotes(e.target.value)}
                placeholder="Verification note, bank transfer ref, or discrepancy details..."
              />
            </Field>
          </div>
        )}
      </Dialog>
    </div>
  );
}

function ResellerLines({
  lines,
  payments,
  mode,
  onPay,
}: {
  lines: ReturnType<typeof settlementLineFor>[];
  payments: { resellerId: string; amount: number }[];
  mode: 'preview' | 'draft' | 'live';
  onPay: (line: ReturnType<typeof settlementLineFor>) => void;
}) {
  const { resellers } = useStore();
  if (lines.length === 0) {
    return <EmptyState icon={<CalendarCheck size={28} />} title="No sales in this period" description="Nothing to settle for the selected week." />;
  }
  const paidFor = (resellerId: string) => payments.filter((p) => p.resellerId === resellerId).reduce((s, p) => s + p.amount, 0);
  return (
    <>
      <div className="md:hidden divide-y divide-edge">
        {lines.map((l) => {
          const r = resellers.find((x) => x.id === l.resellerId);
          const paid = paidFor(l.resellerId);
          const due = l.resellerEarnings + l.adjustmentsTotal - paid;
          return (
            <ResponsiveDataCard key={l.resellerId}>
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="font-semibold text-sm text-ink truncate">{r?.name ?? l.resellerId}</p>
                  <p className="text-xs text-ink-muted">{l.salesCount} sales · {l.pointsEarned} pts</p>
                </div>
                <div className="text-right shrink-0">
                  <p className="font-bold text-sm text-ink">{formatETB(l.resellerEarnings)}</p>
                  <p className="text-xs text-ink-secondary">Wholesale {formatETB(l.salesTotal)}</p>
                </div>
              </div>
              {mode !== 'preview' && (
                <div className="flex items-center justify-between gap-2 pt-1 text-xs">
                  <span className="text-ink-secondary">
                    Paid {formatETB(paid)}{due > 0 && <span className="text-warning"> · {formatETB(due)} left</span>}
                  </span>
                  {mode === 'live' && due > 0 && (
                    <button className="btn-secondary btn-sm" onClick={() => onPay(l)}><Wallet size={13} /> Pay</button>
                  )}
                  {mode === 'live' && due <= 0 && <span className="text-success font-medium">Settled</span>}
                </div>
              )}
            </ResponsiveDataCard>
          );
        })}
      </div>

      <div className="hidden md:block">
        <ResponsiveTable>
          <table className="w-full min-w-[760px]">
            <thead>
              <tr>
                <th className="table-th">Reseller</th>
                <th className="table-th">Sales</th>
                <th className="table-th">Wholesale due to owner</th>
                <th className="table-th">Reseller earnings</th>
                <th className="table-th">Adjustments</th>
                <th className="table-th">Points</th>
                {mode !== 'preview' && <th className="table-th">Paid</th>}
                <th className="table-th text-right">{mode === 'draft' ? '' : 'Actions'}</th>
              </tr>
            </thead>
            <tbody>
              {lines.map((l) => {
                const r = resellers.find((x) => x.id === l.resellerId);
                const paid = paidFor(l.resellerId);
                const due = l.resellerEarnings + l.adjustmentsTotal - paid;
                return (
                  <tr key={l.resellerId}>
                    <td className="table-td font-medium">{r?.name ?? l.resellerId}</td>
                    <td className="table-td">{l.salesCount}</td>
                    <td className="table-td font-semibold">{formatETB(l.salesTotal)}</td>
                    <td className="table-td font-semibold">{formatETB(l.resellerEarnings)}</td>
                    <td className="table-td">{l.adjustmentsTotal === 0 ? '—' : formatETB(l.adjustmentsTotal)}</td>
                    <td className="table-td">{l.pointsEarned}</td>
                    {mode !== 'preview' && <td className="table-td">{formatETB(paid)}{due > 0 && <span className="text-warning text-xs"> · {formatETB(due)} left</span>}</td>}
                    <td className="table-td text-right">
                      {mode === 'live' && due > 0 && (
                        <button className="btn-secondary btn-sm" onClick={() => onPay(l)}><Wallet size={13} /> Record payment</button>
                      )}
                      {mode === 'draft' && <span className="text-xs text-ink-muted">Approve to pay</span>}
                      {mode === 'live' && due <= 0 && <span className="text-xs text-success font-medium">Settled</span>}
                      {mode === 'preview' && <span className="text-xs text-ink-muted">—</span>}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </ResponsiveTable>
      </div>
    </>
  );
}

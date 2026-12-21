import React, { useMemo, useState } from 'react';
import { CalendarCheck, CheckCircle2, Wallet } from 'lucide-react';
import { useStore, settlementLineFor, resellerEarningsOf } from '@/lib/store';
import { PageHeader, SectionCard, EmptyState, StatCard, Select } from '@/components/ui';
import { Field } from '@/components/Dialog';
import { SettlementBadge } from '@/components/Badges';
import { Dialog } from '@/components/Dialog';
import { formatETB, formatDate, weekKeyOf, weekRange } from '@/lib/format';
import type { Settlement } from '@/types';

// Recent Monday-based weeks to pick from.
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
  const { settlements, resellers, sales, adjustments, pointsLedger, createSettlement, approveSettlement, recordPayment } = useStore();
  const [selectedWeek, setSelectedWeek] = useState(() => weekKeyOf(new Date()));
  const [payTarget, setPayTarget] = useState<{ line: ReturnType<typeof settlementLineFor>; settlement: Settlement } | null>(null);
  const [payAmount, setPayAmount] = useState(0);
  const [payNote, setPayNote] = useState('');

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

  const submitPay = () => {
    if (!payTarget) return;
    const due = payTarget.line.resellerEarnings + payTarget.line.adjustmentsTotal - paidFor(payTarget.settlement, payTarget.line.resellerId);
    recordPayment(payTarget.settlement.id, payTarget.line.resellerId, payAmount, payAmount >= due ? 'full' : 'partial', payNote);
    setPayTarget(null);
  };

  const weekSales = sales.filter((s) => s.weekKey === selectedWeek && s.status === 'completed');

  return (
    <div>
      <PageHeader
        title="Weekly Settlements"
        description="Review the week's sales per reseller, approve the totals, and record payments."
        actions={
          <Select
            value={selectedWeek}
            onChange={setSelectedWeek}
            ariaLabel="Select settlement period"
            options={weeks.map((w) => {
              const r = weekRange(w);
              return { value: w, label: `${w}  (${formatDate(r.start)} – ${formatDate(r.end)})` };
            })}
          />
        }
      />

      <div className="grid grid-cols-2 xl:grid-cols-4 gap-4 mb-6">
        <StatCard label="Period" value={`${formatDate(range.start)} – ${formatDate(range.end)}`} sub={selectedWeek} icon={<CalendarCheck size={18} />} />
        <StatCard label="Completed sales" value={weekSales.length} sub={`${weekSales.reduce((s, x) => s + x.quantity, 0)} units`} icon={<CheckCircle2 size={18} />} />
        <StatCard label="Wholesale due to you" value={formatETB(weekSales.reduce((s, x) => s + x.wholesalePrice * x.quantity, 0))} icon={<Wallet size={18} />} />
        <StatCard
          label="Status"
          value={settlement ? settlement.status.replace('-', ' ') : 'Not generated'}
          sub={settlement ? `${settlement.payments.length} payments recorded` : 'Generate a draft below'}
          icon={<CheckCircle2 size={18} />}
        />
      </div>

      {!settlement ? (
        <SectionCard title="Reseller totals" description="Preview from live sales data, then generate the settlement.">
          <ResellerLines
            lines={previewLines}
            payments={[]}
            mode="preview"
            onPay={() => {}}
          />
          <div className="mt-4 flex justify-end">
            <button className="btn-primary" onClick={() => createSettlement(selectedWeek)}>
              <CalendarCheck size={16} /> Generate draft settlement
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
            <div className="px-5 py-4 border-t border-neutral-100 flex justify-end">
              <button className="btn-primary" onClick={() => approveSettlement(settlement.id)}>
                <CheckCircle2 size={16} /> Approve settlement
              </button>
            </div>
          )}
          {settlement.payments.length > 0 && (
            <div className="px-5 py-4 border-t border-neutral-100">
              <h3 className="text-sm font-semibold mb-2">Payment history</h3>
              <ul className="space-y-1.5 text-sm">
                {settlement.payments.map((p) => (
                  <li key={p.id} className="flex justify-between text-neutral-600">
                    <span>{resellers.find((r) => r.id === p.resellerId)?.name} · {formatDate(p.paidAt)} {p.note && `· ${p.note}`}</span>
                    <span className="font-semibold text-neutral-800">{formatETB(p.amount)}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </SectionCard>
      )}

      {weekSales.length > 0 && (
        <SectionCard title="Completed sales in this period" bodyClassName="p-0" className="mt-5">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[680px]">
              <thead className="bg-neutral-50">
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
                    <td className="table-td">{s.productId}</td>
                    <td className="table-td">{s.quantity}</td>
                    <td className="table-td font-semibold">{formatETB(s.unitPrice * s.quantity)}</td>
                    <td className="table-td">{formatETB(resellerEarningsOf(s))}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </SectionCard>
      )}

      <Dialog open={!!payTarget} onClose={() => setPayTarget(null)} title="Record payment" description={`Paying ${resellers.find((r) => r.id === payTarget?.line.resellerId)?.name}.`}>
        {payTarget && (
          <div className="space-y-4">
            <div className="rounded-lg bg-neutral-50 border border-neutral-100 p-3 text-sm">
              <p className="flex justify-between"><span className="text-neutral-500">Earnings</span><span className="font-semibold">{formatETB(payTarget.line.resellerEarnings)}</span></p>
              <p className="flex justify-between"><span className="text-neutral-500">Approved adjustments</span><span className="font-semibold">{formatETB(payTarget.line.adjustmentsTotal)}</span></p>
              <p className="flex justify-between mt-1 pt-1 border-t border-neutral-200"><span className="text-neutral-500">Already paid</span><span className="font-semibold">{formatETB(paidFor(payTarget.settlement, payTarget.line.resellerId))}</span></p>
            </div>
            <Field label="Payment amount (ETB)">
              <input className="input" type="number" min={0} value={payAmount} onChange={(e) => setPayAmount(Number(e.target.value))} />
            </Field>
            <Field label="Note (optional)"><input className="input" value={payNote} onChange={(e) => setPayNote(e.target.value)} placeholder="e.g. Paid via telebirr" /></Field>
            <div className="flex justify-end gap-2">
              <button className="btn-secondary" onClick={() => setPayTarget(null)}>Cancel</button>
              <button className="btn-primary" onClick={submitPay}><Wallet size={15} /> Record payment</button>
            </div>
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
    <div className="overflow-x-auto">
      <table className="w-full min-w-[760px]">
        <thead className="bg-neutral-50">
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
                {mode !== 'preview' && <td className="table-td">{formatETB(paid)}{due > 0 && <span className="text-amber-600 text-xs"> · {formatETB(due)} left</span>}</td>}
                <td className="table-td text-right">
                  {mode === 'live' && due > 0 && (
                    <button className="btn-secondary btn-sm" onClick={() => onPay(l)}><Wallet size={13} /> Record payment</button>
                  )}
                  {mode === 'draft' && <span className="text-xs text-neutral-400">Approve to pay</span>}
                  {mode === 'live' && due <= 0 && <span className="text-xs text-emerald-600 font-medium">Settled</span>}
                  {mode === 'preview' && <span className="text-xs text-neutral-400">—</span>}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

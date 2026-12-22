import React, { useMemo, useState } from 'react';
import { CalendarCheck, Copy, Download } from 'lucide-react';
import { useStore, resellerEarningsOf } from '@/lib/store';
import { PageHeader, SectionCard, EmptyState, Select, StatCard, StatGrid, ResponsiveTable, ResponsiveDataCard } from '@/components/ui';
import { SettlementBadge, Badge } from '@/components/Badges';
import { formatETB, formatDate, weekKeyOf, weekRange } from '@/lib/format';

function recentWeeks(count = 8): string[] {
  const keys: string[] = [];
  const d = new Date();
  for (let i = 0; i < count; i++) {
    keys.push(weekKeyOf(d));
    d.setDate(d.getDate() - 7);
  }
  return keys;
}

export default function WeeklyReportsPage() {
  const { sales, settlements, pointsLedger, adjustments, products, currentResellerId, pushToast } = useStore();
  const [week, setWeek] = useState(() => weekKeyOf(new Date()));
  const weeks = recentWeeks();
  const range = weekRange(week);

  const mySales = useMemo(
    () => sales.filter((s) => s.resellerId === currentResellerId && s.weekKey === week && s.status === 'completed'),
    [sales, currentResellerId, week],
  );
  const earnings = mySales.reduce((s, x) => s + resellerEarningsOf(x), 0);
  const points = pointsLedger
    .filter((p) => p.resellerId === currentResellerId && weekKeyOf(new Date(p.createdAt)) === week)
    .reduce((s, p) => s + p.points, 0);
  const adj = adjustments
    .filter((a) => a.resellerId === currentResellerId && a.weekKey === week && a.status === 'approved')
    .reduce((s, a) => s + (a.type === 'bonus' ? a.amount : -a.amount), 0);

  const settlement = settlements.find((s) => s.weekKey === week && s.lines.some((l) => l.resellerId === currentResellerId));
  const myPayments = settlement?.payments.filter((p) => p.resellerId === currentResellerId) ?? [];
  const paid = myPayments.reduce((s, p) => s + p.amount, 0);

  const reportText = `Weekly Report ${week}\n${formatDate(range.start)} – ${formatDate(range.end)}\n\nCompleted sales: ${mySales.length}\nEarnings: ${formatETB(earnings)}\nApproved adjustments: ${formatETB(adj)}\nPoints earned: ${points}\nPaid so far: ${formatETB(paid)}\nStatus: ${settlement?.status.replace('-', ' ') ?? 'not settled yet'}\n\nSales:\n${mySales.map((s) => `- ${s.id}: ${s.quantity} x ${s.unitPrice} ETB -> ${formatETB(resellerEarningsOf(s))}`).join('\n')}`;

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(reportText);
      pushToast('success', 'Report copied to clipboard.');
    } catch {
      pushToast('error', 'Could not access the clipboard in this browser.');
    }
  };

  const download = () => {
    const blob = new Blob([reportText], { type: 'text/plain' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `weekly-report-${week}.txt`;
    a.click();
    URL.revokeObjectURL(url);
    pushToast('success', 'Report downloaded.');
  };

  return (
    <div>
      <PageHeader
        title="Weekly Reports"
        description="Your personal report for each settlement week."
        actions={
          <Select
            className="w-full sm:w-auto"
            value={week}
            onChange={setWeek}
            ariaLabel="Select week"
            options={weeks.map((w) => {
              const r = weekRange(w);
              return { value: w, label: `${w} (${formatDate(r.start)} – ${formatDate(r.end)})` };
            })}
          />
        }
      />

      <StatGrid>
        <StatCard label="Earnings" value={formatETB(earnings)} sub={week} />
        <StatCard label="Completed sales" value={mySales.length} sub={`${mySales.reduce((s, x) => s + x.quantity, 0)} units`} />
        <StatCard label="Points earned" value={points} />
        <StatCard
          label="Settlement"
          value={settlement ? <SettlementBadge status={settlement.status} /> : <Badge tone="gray">Not settled</Badge>}
          sub={paid ? `${formatETB(paid)} paid` : 'No payment yet'}
        />
      </StatGrid>

      {mySales.length === 0 && !settlement ? (
        <div className="card">
          <EmptyState icon={<CalendarCheck size={28} />} title="No activity this week" description="Pick another week, or record sales to build your report." />
        </div>
      ) : (
        <SectionCard
          title={`Report ${week}`}
          description={`${formatDate(range.start)} – ${formatDate(range.end)}`}
          actions={settlement ? <SettlementBadge status={settlement.status} /> : <Badge tone="gray">Not settled</Badge>}
        >
          <div className="space-y-4">
            <div className="md:hidden divide-y divide-neutral-100 rounded-lg border border-neutral-100 overflow-hidden">
              {mySales.map((s) => (
                <ResponsiveDataCard key={s.id}>
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="font-medium text-sm truncate">{products.find((p) => p.id === s.productId)?.name ?? s.productId}</p>
                      <p className="text-xs text-neutral-500">{s.quantity} × {formatETB(s.unitPrice)}</p>
                    </div>
                    <div className="text-right shrink-0">
                      <p className="font-semibold text-sm">{formatETB(resellerEarningsOf(s))}</p>
                      <p className="text-xs text-brand-700">+{s.pointsEarned} pts</p>
                    </div>
                  </div>
                </ResponsiveDataCard>
              ))}
              {mySales.length === 0 && <p className="text-center text-neutral-400 text-sm py-8">No sales recorded in this week.</p>}
            </div>

            <div className="hidden md:block">
              <ResponsiveTable>
                <table className="w-full min-w-[560px]">
                  <thead className="bg-neutral-50">
                    <tr>
                      <th className="table-th">Sale</th>
                      <th className="table-th">Product</th>
                      <th className="table-th">Qty × price</th>
                      <th className="table-th">My earnings</th>
                      <th className="table-th">Points</th>
                    </tr>
                  </thead>
                  <tbody>
                    {mySales.map((s) => (
                      <tr key={s.id}>
                        <td className="table-td font-medium">{s.id}</td>
                        <td className="table-td">{products.find((p) => p.id === s.productId)?.name ?? s.productId}</td>
                        <td className="table-td">{s.quantity} × {formatETB(s.unitPrice)}</td>
                        <td className="table-td font-semibold">{formatETB(resellerEarningsOf(s))}</td>
                        <td className="table-td">+{s.pointsEarned}</td>
                      </tr>
                    ))}
                    {mySales.length === 0 && (
                      <tr><td colSpan={5} className="table-td text-center text-neutral-400 py-8">No sales recorded in this week.</td></tr>
                    )}
                  </tbody>
                </table>
              </ResponsiveTable>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="rounded-lg bg-neutral-50 border border-neutral-100 p-3">
                <p className="text-xs text-neutral-500">Approved adjustments</p>
                <p className="font-bold">{formatETB(adj)}</p>
              </div>
              <div className="rounded-lg bg-neutral-50 border border-neutral-100 p-3">
                <p className="text-xs text-neutral-500">Paid so far</p>
                <p className="font-bold">{formatETB(paid)}</p>
              </div>
              <div className="rounded-lg bg-brand-50 border border-brand-100 p-3">
                <p className="text-xs text-brand-800">Remaining balance</p>
                <p className="font-bold text-brand-900">{formatETB(Math.max(0, earnings + adj - paid))}</p>
              </div>
            </div>

            <div className="flex flex-wrap justify-end gap-2">
              <button className="btn-secondary" onClick={copy}><Copy size={15} /> Copy report</button>
              <button className="btn-primary" onClick={download}><Download size={15} /> Download report</button>
            </div>
          </div>
        </SectionCard>
      )}
    </div>
  );
}

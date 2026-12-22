import React, { useMemo, useState } from 'react';
import { Download, Truck } from 'lucide-react';
import { useStore, resellerEarningsOf, ownerDueOf } from '@/lib/store';
import { PageHeader, SearchInput, Select, EmptyState, StatCard, SectionCard, ResponsiveTable, ResponsiveDataCard } from '@/components/ui';
import { DeliveryStatusBadge } from '@/components/Badges';
import { Dialog } from '@/components/Dialog';
import { formatETB, formatDateTime, relativeTime } from '@/lib/format';
import type { DeliveryStatus, Sale } from '@/types';

const csvCell = (val: string | number) => `"${String(val).replace(/"/g, '""')}"`;

export default function SalesPage() {
  const { sales, products, resellers, zones, updateSaleDelivery, pushToast } = useStore();
  const [query, setQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [resellerFilter, setResellerFilter] = useState('all');
  const [detail, setDetail] = useState<Sale | null>(null);
  const [updatingId, setUpdatingId] = useState<string | null>(null);

  const filtered = useMemo(
    () =>
      sales
        .filter((s) => (statusFilter === 'all' ? true : s.deliveryStatus === statusFilter))
        .filter((s) => (resellerFilter === 'all' ? true : s.resellerId === resellerFilter))
        .filter((s) => {
          if (!query) return true;
          const product = products.find((p) => p.id === s.productId);
          return (
            s.customerName.toLowerCase().includes(query.toLowerCase()) ||
            s.id.toLowerCase().includes(query.toLowerCase()) ||
            (product?.name.toLowerCase().includes(query.toLowerCase()) ?? false)
          );
        }),
    [sales, statusFilter, resellerFilter, query, products],
  );

  const todayIso = new Date().toISOString().slice(0, 10);
  const todaySales = sales.filter((s) => s.createdAt.slice(0, 10) === todayIso);
  const revenue = todaySales.reduce((s, x) => s + x.unitPrice * x.quantity, 0);
  const ownerDue = filtered.reduce((s, x) => s + ownerDueOf(x), 0);
  const failedDeliveries = sales.filter((s) => s.deliveryStatus === 'failed' || s.deliveryStatus === 'returned');

  const exportCsv = () => {
    const header = 'Sale,Date,Product,Reseller,Customer,Qty,Unit price,Total,Earnings\n';
    const rows = filtered
      .map((s) => {
        const p = products.find((x) => x.id === s.productId)?.name ?? '';
        const r = resellers.find((x) => x.id === s.resellerId)?.name ?? '';
        return [s.id, s.createdAt.slice(0, 10), p, r, s.customerName, s.quantity, s.unitPrice, s.unitPrice * s.quantity, resellerEarningsOf(s)]
          .map(csvCell)
          .join(',');
      })
      .join('\n');
    const blob = new Blob([header + rows], { type: 'text/csv' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'sales.csv';
    a.click();
    URL.revokeObjectURL(url);
    pushToast('success', 'Sales exported as CSV.');
  };

  const changeDelivery = async (id: string, status: DeliveryStatus) => {
    setUpdatingId(id);
    try {
      await updateSaleDelivery(id, status);
    } catch {
      // Toast handled by store
    } finally {
      setUpdatingId(null);
    }
  };

  return (
    <div>
      <PageHeader
        title="Sales"
        description="Every sale recorded by your resellers, including delivery progress."
        actions={
          <button className="btn-secondary" onClick={exportCsv}>
            <Download size={16} /> Export CSV
          </button>
        }
      />

      <div className="grid grid-cols-2 xl:grid-cols-4 gap-3 sm:gap-4 mb-6">
        <StatCard label="Sales today" value={todaySales.length} sub={formatETB(revenue)} />
        <StatCard label="Wholesale value" value={formatETB(ownerDue)} sub="Across filtered sales" />
        <StatCard label="In transit" value={sales.filter((s) => s.deliveryStatus === 'in-transit').length} sub="Deliveries on the road" />
        <StatCard label="Failed / returned" value={failedDeliveries.length} sub="Need follow-up" tone="bad" />
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:flex lg:flex-wrap gap-2 mb-4">
        <SearchInput value={query} onChange={setQuery} placeholder="Search sales..." className="sm:col-span-2 lg:flex-1" />
        <Select
          value={statusFilter}
          onChange={setStatusFilter}
          ariaLabel="Filter by delivery status"
          options={[
            { value: 'all', label: 'All delivery statuses' },
            { value: 'pending', label: 'Pending' },
            { value: 'in-transit', label: 'In transit' },
            { value: 'delivered', label: 'Delivered' },
            { value: 'failed', label: 'Failed' },
            { value: 'returned', label: 'Returned' },
          ]}
        />
        <Select
          value={resellerFilter}
          onChange={setResellerFilter}
          ariaLabel="Filter by reseller"
          options={[{ value: 'all', label: 'All resellers' }, ...resellers.map((r) => ({ value: r.id, label: r.name }))]}
        />
      </div>

      {filtered.length === 0 ? (
        <div className="card">
          <EmptyState icon={<Truck size={28} />} title="No sales match" description="Adjust the filters or wait for resellers to record sales." />
        </div>
      ) : (
        <SectionCard title={`${filtered.length} sales`} bodyClassName="p-0">
          {/* Mobile cards */}
          <div className="md:hidden divide-y divide-neutral-100">
            {filtered.map((s) => {
              const product = products.find((p) => p.id === s.productId);
              const reseller = resellers.find((r) => r.id === s.resellerId);
              return (
                <ResponsiveDataCard key={s.id}>
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0 flex-1">
                      <button className="font-semibold text-sm text-left hover:text-brand-700 break-words" onClick={() => setDetail(s)}>
                        {product?.name ?? '—'} ×{s.quantity}
                      </button>
                      <p className="text-xs text-neutral-500 mt-0.5 truncate">{reseller?.name ?? '—'} · {s.customerName}</p>
                      <p className="text-[11px] text-neutral-400 mt-0.5">{relativeTime(s.createdAt)}</p>
                    </div>
                    <DeliveryStatusBadge status={s.deliveryStatus} />
                  </div>
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="font-semibold text-sm text-neutral-900">{formatETB(s.unitPrice * s.quantity)}</span>
                    <span className="text-neutral-500">Earns {formatETB(resellerEarningsOf(s))}</span>
                  </div>
                  <div className="flex items-center justify-between gap-2 pt-1">
                    <button className="btn-ghost btn-sm" onClick={() => setDetail(s)}>Details</button>
                    <select
                      className="input h-9 text-xs w-36"
                      disabled={updatingId === s.id}
                      value={s.deliveryStatus}
                      onChange={(e) => void changeDelivery(s.id, e.target.value as DeliveryStatus)}
                      aria-label={`Update delivery for ${s.id}`}
                    >
                      <option value="pending">Pending</option>
                      <option value="in-transit">In transit</option>
                      <option value="delivered">Delivered</option>
                      <option value="failed">Failed</option>
                      <option value="returned">Returned</option>
                    </select>
                  </div>
                </ResponsiveDataCard>
              );
            })}
          </div>

          {/* Desktop table */}
          <div className="hidden md:block">
            <ResponsiveTable>
              <table className="w-full min-w-[860px]">
                <thead className="bg-neutral-50">
                  <tr>
                    <th className="table-th">Sale</th>
                    <th className="table-th">Product</th>
                    <th className="table-th">Reseller</th>
                    <th className="table-th">Customer</th>
                    <th className="table-th">Total</th>
                    <th className="table-th">Reseller earns</th>
                    <th className="table-th">Delivery</th>
                    <th className="table-th text-right">Update</th>
                  </tr>
                </thead>
                <tbody>
                  {filtered.map((s) => {
                    const product = products.find((p) => p.id === s.productId);
                    const reseller = resellers.find((r) => r.id === s.resellerId);
                    return (
                      <tr key={s.id} className="hover:bg-neutral-50/60">
                        <td className="table-td">
                          <button className="font-medium hover:text-brand-700 text-left" onClick={() => setDetail(s)}>{s.id}</button>
                          <p className="text-xs text-neutral-400">{relativeTime(s.createdAt)}</p>
                        </td>
                        <td className="table-td">{product?.name ?? '—'}<p className="text-xs text-neutral-400">×{s.quantity}</p></td>
                        <td className="table-td">{reseller?.name ?? '—'}</td>
                        <td className="table-td">{s.customerName}</td>
                        <td className="table-td font-semibold">{formatETB(s.unitPrice * s.quantity)}</td>
                        <td className="table-td">{formatETB(resellerEarningsOf(s))}</td>
                        <td className="table-td"><DeliveryStatusBadge status={s.deliveryStatus} /></td>
                        <td className="table-td text-right">
                          <select
                            className="input h-8 text-xs w-32"
                            disabled={updatingId === s.id}
                            value={s.deliveryStatus}
                            onChange={(e) => void changeDelivery(s.id, e.target.value as DeliveryStatus)}
                            aria-label={`Update delivery for ${s.id}`}
                          >
                            <option value="pending">Pending</option>
                            <option value="in-transit">In transit</option>
                            <option value="delivered">Delivered</option>
                            <option value="failed">Failed</option>
                            <option value="returned">Returned</option>
                          </select>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </ResponsiveTable>
          </div>
        </SectionCard>
      )}

      <Dialog open={!!detail} onClose={() => setDetail(null)} title={`Sale ${detail?.id ?? ''}`} description={detail ? formatDateTime(detail.createdAt) : ''}>
        {detail && (
          <div className="space-y-4 text-sm">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <Info label="Product" value={`${products.find((p) => p.id === detail.productId)?.name ?? 'Product'} ×${detail.quantity}`} />
              <Info label="Reseller" value={resellers.find((r) => r.id === detail.resellerId)?.name ?? ''} />
              <Info label="Customer" value={detail.customerName} />
              <Info label="Phone" value={detail.customerPhone} />
              <Info label="Selling price" value={formatETB(detail.unitPrice)} />
              <Info label="Wholesale price" value={formatETB(detail.wholesalePrice)} />
              <Info label="Delivery" value={detail.deliveryMethod === 'pickup' ? 'Customer pickup' : 'Delivery'} />
              <Info label="Fee arrangement" value={detail.deliveryFeeMethod === 'included' ? 'Included in price' : detail.deliveryFeeMethod === 'separate' ? 'Charged separately' : 'Custom arrangement'} />
              {detail.deliveryMethod === 'delivery' && (
                <>
                  <Info label="Delivery fee" value={formatETB(detail.deliveryFee)} />
                  <Info label="Fee paid by" value={detail.deliveryFeePayer} />
                  <Info label="Area" value={zones.find((z) => z.id === detail.deliveryZoneId)?.name ?? '—'} />
                </>
              )}
            </div>
            <div className="rounded-lg bg-brand-50 border border-brand-100 p-3">
              <p className="text-xs text-brand-800 font-medium">Reseller earnings from this sale</p>
              <p className="text-lg font-bold text-brand-900">{formatETB(resellerEarningsOf(detail))}</p>
              <p className="text-xs text-neutral-500">Owner receives {formatETB(ownerDueOf(detail))} wholesale payment.</p>
            </div>
          </div>
        )}
      </Dialog>
    </div>
  );
}

function Info({ label, value }: { label: string; value: string }) {
  return (
    <div className="min-w-0">
      <p className="text-xs text-neutral-400">{label}</p>
      <p className="font-medium capitalize break-words">{value || '—'}</p>
    </div>
  );
}

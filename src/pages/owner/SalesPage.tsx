import React, { useMemo, useState } from 'react';
import { Download, MapPin, Package, Pencil, Phone, Plus, Send, Truck } from 'lucide-react';
import { useStore, resellerEarningsOf, ownerDueOf, ownerProfitOf, saleTotalOf } from '@/lib/store';
import { PageHeader, SearchInput, Select, EmptyState, StatCard, StatGrid, SectionCard, ResponsiveTable, ResponsiveDataCard } from '@/components/ui';
import { Badge, DeliveryStatusBadge } from '@/components/Badges';
import { Dialog, Field, FormActions } from '@/components/Dialog';
import { ManualSaleDialog } from '@/components/ManualSaleDialog';
import { PackagingOptionsList } from '@/components/PackagingOptionsPicker';
import { SendPhotoDialog, type SendPhotoTarget } from '@/components/SendPhotoDialog';
import { CopyOrderCaptionButton } from '@/components/StandardOrderCard';
import { resolveProductPhotoUrl, resolveSaleCaption } from '@/lib/orderCaption';
import { formatETB, formatDateTime, relativeTime } from '@/lib/format';
import type { DeliveryStatus, Sale, SalesChannel } from '@/types';

const CHANNEL_LABEL: Record<SalesChannel, string> = {
  'reseller-direct': 'Reseller Sale',
  'in-shop-assisted': 'In-Shop Assisted',
  'direct-shop': 'Direct Shop',
};

const csvCell = (val: string | number) => `"${String(val).replace(/"/g, '""')}"`;

export default function SalesPage() {
  const { sales, products, resellers, zones, branches, role, updateSaleDelivery, correctSaleAttribution, pushToast } = useStore();
  const [query, setQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [resellerFilter, setResellerFilter] = useState('all');
  const [detail, setDetail] = useState<Sale | null>(null);
  const [manualOpen, setManualOpen] = useState(false);
  const [photoTarget, setPhotoTarget] = useState<SendPhotoTarget | null>(null);
  const [updatingId, setUpdatingId] = useState<string | null>(null);
  const [attrTarget, setAttrTarget] = useState<Sale | null>(null);
  const [attrChannel, setAttrChannel] = useState<SalesChannel>('in-shop-assisted');
  const [attrResellerId, setAttrResellerId] = useState('');
  const [attrReason, setAttrReason] = useState('');
  const [attrSaving, setAttrSaving] = useState(false);

  const openAttributionEdit = (s: Sale) => {
    setAttrTarget(s);
    setAttrChannel(s.salesChannel || (s.resellerId ? 'reseller-direct' : 'direct-shop'));
    setAttrResellerId(s.resellerId || '');
    setAttrReason('');
  };

  const filtered = useMemo(
    () =>
      sales
        .filter((s) => (statusFilter === 'all' ? true : s.deliveryStatus === statusFilter))
        .filter((s) => (
          resellerFilter === 'all'
            ? true
            : resellerFilter === 'direct-shop'
              ? !s.resellerId
              : s.resellerId === resellerFilter
        ))
        .filter((s) => {
          if (!query) return true;
          const product = products.find((p) => p.id === s.productId);
          return (
            s.customerName.toLowerCase().includes(query.toLowerCase()) ||
            s.customerPhone.toLowerCase().includes(query.toLowerCase()) ||
            (s.customerAddress ?? '').toLowerCase().includes(query.toLowerCase()) ||
            (s.orderCode ?? '').toLowerCase().includes(query.toLowerCase()) ||
            (s.code ?? s.id).toLowerCase().includes(query.toLowerCase()) ||
            (s.customerReference ?? '').toLowerCase().includes(query.toLowerCase()) ||
            (product?.name.toLowerCase().includes(query.toLowerCase()) ?? false)
          );
        }),
    [sales, statusFilter, resellerFilter, query, products],
  );

  const todayIso = new Date().toISOString().slice(0, 10);
  const todaySales = sales.filter((s) => s.createdAt.slice(0, 10) === todayIso);
  const revenue = todaySales.reduce((s, x) => s + saleTotalOf(x), 0);
  const ownerDue = filtered.reduce((s, x) => s + ownerDueOf(x), 0);
  const totalOwnerProfit = filtered
    .filter((s) => s.deliveryStatus !== 'returned')
    .reduce((s, x) => s + ownerProfitOf(x), 0);
  const failedDeliveries = sales.filter((s) => s.deliveryStatus === 'failed' || s.deliveryStatus === 'returned');

  const exportCsv = () => {
    const header = 'Sale,Order,Date,Channel,Product,Reseller,Assisted By,Customer,Phone,Delivery Address,Qty,Buying Price,Selling Price,Owner Profit,Unit Price,Packaging,Total,Reseller Earnings\n';
    const rows = filtered
      .map((s) => {
        const p = products.find((x) => x.id === s.productId)?.name ?? s.productName ?? '';
        const r = s.resellerId ? (resellers.find((x) => x.id === s.resellerId)?.name ?? s.resellerName ?? '') : 'Direct Shop';
        const addr = s.customerAddress || (s.deliveryMethod === 'pickup' ? `Shop pickup — ${s.branchName ?? 'Main'}` : '');
        return [
          s.code ?? s.id,
          s.orderCode ?? '',
          s.createdAt.slice(0, 10),
          CHANNEL_LABEL[s.salesChannel ?? 'reseller-direct'],
          p,
          r,
          s.assistedByName ?? '',
          s.customerName,
          s.customerPhone,
          addr,
          s.quantity,
          s.buyingPrice ?? 0,
          s.sellingPrice ?? s.wholesalePrice,
          ownerProfitOf(s),
          s.unitPrice,
          s.packagingFee ?? 0,
          saleTotalOf(s),
          resellerEarningsOf(s),
        ]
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
          <div className="flex flex-wrap gap-2">
            {(role === 'owner' || role === 'stock-operator' || role === 'branch-staff') && (
              <button type="button" className="btn-primary" onClick={() => setManualOpen(true)}>
                <Plus size={16} /> Manual sale entry
              </button>
            )}
            <button type="button" className="btn-secondary" onClick={exportCsv}>
              <Download size={16} /> Export CSV
            </button>
          </div>
        }
      />

      <StatGrid>
        <StatCard label="Sales today" value={todaySales.length} sub={formatETB(revenue)} />
        <StatCard label="Owner profit" value={formatETB(totalOwnerProfit)} sub="Selling − Buying (excl. reseller)" tone="good" />
        <StatCard label="Wholesale due" value={formatETB(ownerDue)} sub="Filtered sales" />
        <StatCard label="Failed / returned" value={failedDeliveries.length} sub={`${sales.filter((s) => s.deliveryStatus === 'in-transit').length} in transit`} tone="bad" />
      </StatGrid>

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
          options={[
            { value: 'all', label: 'All channels & resellers' },
            { value: 'direct-shop', label: 'Direct shop sales' },
            ...resellers.map((r) => ({ value: r.id, label: r.name })),
          ]}
        />
      </div>

      {filtered.length === 0 ? (
        <div className="card">
          <EmptyState icon={<Truck size={28} />} title="No sales match" description="Adjust the filters or wait for resellers to record sales." />
        </div>
      ) : (
        <SectionCard title={`${filtered.length} sales`} bodyClassName="p-0">
          {/* Mobile cards */}
          <div className="md:hidden divide-y divide-edge">
            {filtered.map((s) => {
              const product = products.find((p) => p.id === s.productId) ?? null;
              const reseller = resellers.find((r) => r.id === s.resellerId);
              const photoUrl = s.productImageUrl || resolveProductPhotoUrl(product);
              const caption = resolveSaleCaption(s, products, resellers, zones, branches);
              const zoneName = s.deliveryZoneName || zones.find((z) => z.id === s.deliveryZoneId)?.name || '';
              const addrDisplay = s.deliveryMethod === 'delivery' || s.customerAddress
                ? (s.customerAddress || zoneName || 'Address not provided')
                : (s.branchName ? `Shop pickup — ${s.branchName}` : 'Shop pickup');
              return (
                <ResponsiveDataCard key={s.id}>
                  <div className="flex items-start justify-between gap-2.5">
                    <div className="flex items-start gap-2.5 min-w-0 flex-1">
                      {photoUrl ? (
                        <img src={photoUrl} alt={product?.name ?? s.productName ?? ''} className="w-12 h-12 rounded-lg object-cover border border-edge shrink-0" loading="lazy" decoding="async" />
                      ) : (
                        <div className="w-12 h-12 rounded-lg bg-surface-muted border border-edge grid place-items-center text-ink-muted shrink-0"><Package size={15} /></div>
                      )}
                      <div className="min-w-0 flex-1">
                        <button className="font-semibold text-sm text-ink text-left hover:text-accent break-words" onClick={() => setDetail(s)}>
                          {product?.name ?? s.productName ?? '—'} ×{s.quantity}
                        </button>
                        <p className="text-xs text-ink-muted mt-0.5 truncate">
                          {s.resellerId ? (reseller?.name ?? s.resellerName ?? 'Reseller') : 'Direct Shop'}
                        </p>
                        {s.customerPhone && (
                          <p className="text-xs text-ink inline-flex items-center gap-1 mt-0.5 tabular-nums">
                            <Phone size={11} className="text-accent shrink-0" /> {s.customerPhone}
                          </p>
                        )}
                        <p className="text-xs text-ink-secondary flex items-start gap-1 mt-0.5 break-words">
                          <MapPin size={11} className="text-accent shrink-0 mt-0.5" /> <span>{addrDisplay}</span>
                        </p>
                        <div className="flex flex-wrap gap-1 mt-1">
                          {s.isManual && <Badge tone="violet">Manual / Unposted</Badge>}
                          {s.salesChannel && s.salesChannel !== 'reseller-direct' && (
                            <Badge tone={s.salesChannel === 'in-shop-assisted' ? 'blue' : 'gray'}>
                              {CHANNEL_LABEL[s.salesChannel]}
                            </Badge>
                          )}
                        </div>
                        <PackagingOptionsList options={s.selectedOptions} notes={s.packagingNotes} packagingFee={s.packagingFee} />
                        <p className="type-caption mt-0.5">{relativeTime(s.createdAt)}</p>
                      </div>
                    </div>
                    <DeliveryStatusBadge status={s.deliveryStatus} />
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <span className="font-semibold text-sm text-ink">{formatETB(saleTotalOf(s))}</span>
                    <span className="text-accent font-semibold">Owner profit {formatETB(ownerProfitOf(s))}</span>
                    <span className="text-ink-muted">Reseller {formatETB(resellerEarningsOf(s))}</span>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    <CopyOrderCaptionButton caption={caption} label="Copy caption" className="flex-1 sm:flex-none" />
                    <button
                      type="button"
                      className="btn-primary btn-action flex-1 sm:flex-none"
                      onClick={() =>
                        setPhotoTarget({
                          product,
                          fallbackPhotoUrl: photoUrl,
                          orderId: s.orderId ?? undefined,
                          saleId: s.id,
                          customerName: s.customerName,
                          customerPhone: s.customerPhone,
                          customerAddress: s.customerAddress,
                          defaultCaption: caption,
                          title: `Send photo — ${s.orderCode || s.code || s.id}`,
                        })
                      }
                    >
                      <Send size={13} /> Photo
                    </button>
                  </div>
                  <div className="flex items-center justify-between gap-2 pt-1 border-t border-edge">
                    <button className="btn-secondary btn-action" onClick={() => setDetail(s)}>Details</button>
                    <select
                      className="input h-[42px] sm:h-9 text-[16px] sm:text-xs w-40"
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
              <table className="w-full min-w-[940px]">
                <thead>
                  <tr>
                    <th className="table-th">Sale</th>
                    <th className="table-th">Product</th>
                    <th className="table-th">Reseller</th>
                    <th className="table-th">Customer</th>
                    <th className="table-th">Total</th>
                    <th className="table-th">Owner profit</th>
                    <th className="table-th">Reseller earns</th>
                    <th className="table-th">Delivery</th>
                    <th className="table-th text-right">Update</th>
                  </tr>
                </thead>
                <tbody>
                  {filtered.map((s) => {
                    const product = products.find((p) => p.id === s.productId) ?? null;
                    const reseller = resellers.find((r) => r.id === s.resellerId);
                    const photoUrl = s.productImageUrl || resolveProductPhotoUrl(product);
                    const caption = resolveSaleCaption(s, products, resellers, zones, branches);
                    return (
                      <tr key={s.id} className="hover:bg-surface-muted/60">
                        <td className="table-td">
                          <button className="font-medium hover:text-accent text-left" onClick={() => setDetail(s)}>{s.code ?? s.id}</button>
                          <p className="text-xs text-ink-muted">{relativeTime(s.createdAt)}</p>
                        </td>
                        <td className="table-td">
                          <div className="flex items-center gap-2.5">
                            {photoUrl ? (
                              <img src={photoUrl} alt={product?.name ?? s.productName ?? ''} className="w-10 h-10 rounded-lg object-cover border border-edge shrink-0" loading="lazy" decoding="async" />
                            ) : (
                              <div className="w-10 h-10 rounded-lg bg-surface-muted border border-edge grid place-items-center text-ink-muted shrink-0"><Package size={14} /></div>
                            )}
                            <div>
                              <p>{product?.name ?? s.productName ?? '—'}</p>
                              <div className="flex flex-wrap items-center gap-1.5">
                                <p className="text-xs text-ink-muted">×{s.quantity}</p>
                                {s.isManual && <Badge tone="violet">Unposted</Badge>}
                              </div>
                              <PackagingOptionsList options={s.selectedOptions} notes={s.packagingNotes} packagingFee={s.packagingFee} />
                            </div>
                          </div>
                        </td>
                        <td className="table-td">
                          <p>{s.resellerId ? (reseller?.name ?? s.resellerName ?? '—') : 'Direct Shop'}</p>
                          {s.salesChannel && s.salesChannel !== 'reseller-direct' && (
                            <Badge tone={s.salesChannel === 'in-shop-assisted' ? 'blue' : 'gray'} className="mt-0.5">
                              {CHANNEL_LABEL[s.salesChannel]}
                            </Badge>
                          )}
                        </td>
                        <td className="table-td">
                          {s.customerPhone ? (
                            <p className="text-xs font-medium text-ink tabular-nums">{s.customerPhone}</p>
                          ) : (
                            <p className="text-xs text-ink-muted">Shop pickup</p>
                          )}
                          {s.customerAddress ? (
                            <p className="text-[11px] text-ink-muted truncate max-w-[180px]">{s.customerAddress}</p>
                          ) : s.customerName ? (
                            <p className="text-[11px] text-ink-muted truncate max-w-[180px]">{s.customerName}</p>
                          ) : null}
                        </td>
                        <td className="table-td font-semibold">{formatETB(saleTotalOf(s))}</td>
                        <td className="table-td font-semibold text-accent tabular-nums">{formatETB(ownerProfitOf(s))}</td>
                        <td className="table-td">{formatETB(resellerEarningsOf(s))}</td>
                        <td className="table-td"><DeliveryStatusBadge status={s.deliveryStatus} /></td>
                        <td className="table-td text-right">
                          <div className="flex items-center gap-1.5 justify-end">
                            <CopyOrderCaptionButton caption={caption} label="Copy" size="sm" />
                            <button
                              type="button"
                              className="btn-secondary btn-sm"
                              onClick={() =>
                                setPhotoTarget({
                                  product,
                                  fallbackPhotoUrl: photoUrl,
                                  orderId: s.orderId ?? undefined,
                                  saleId: s.id,
                                  customerName: s.customerName,
                                  customerPhone: s.customerPhone,
                                  customerAddress: s.customerAddress,
                                  defaultCaption: caption,
                                  title: `Send photo — ${s.orderCode || s.code || s.id}`,
                                })
                              }
                              aria-label="Send photo"
                            >
                              <Send size={12} />
                            </button>
                            <select
                              className="input h-8 text-xs w-28"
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

      <Dialog
        open={!!detail}
        onClose={() => setDetail(null)}
        title={`Sale ${detail?.code ?? detail?.id ?? ''}`}
        description={detail ? formatDateTime(detail.createdAt) : ''}
        footer={
          detail && (
            <FormActions>
              <button type="button" className="btn-secondary" onClick={() => setDetail(null)}>Close</button>
              <CopyOrderCaptionButton
                caption={resolveSaleCaption(detail, products, resellers, zones, branches)}
                size="action"
              />
              <button
                type="button"
                className="btn-secondary"
                onClick={() => {
                  const s = detail;
                  const p = products.find((x) => x.id === s.productId) ?? null;
                  const photoUrl = s.productImageUrl || resolveProductPhotoUrl(p);
                  const cap = resolveSaleCaption(s, products, resellers, zones, branches);
                  setDetail(null);
                  setPhotoTarget({
                    product: p,
                    fallbackPhotoUrl: photoUrl,
                    orderId: s.orderId ?? undefined,
                    saleId: s.id,
                    customerName: s.customerName,
                    customerPhone: s.customerPhone,
                    customerAddress: s.customerAddress,
                    defaultCaption: cap,
                    title: `Send photo — ${s.orderCode || s.code || s.id}`,
                  });
                }}
              >
                <Send size={14} /> Send photo
              </button>
              {role === 'owner' && (
                <button type="button" className="btn-primary" onClick={() => { openAttributionEdit(detail); setDetail(null); }}>
                  <Pencil size={14} /> Edit attribution
                </button>
              )}
            </FormActions>
          )
        }
      >
        {detail && (() => {
          const detailProd = products.find((p) => p.id === detail.productId) ?? null;
          const detailPhoto = detail.productImageUrl || resolveProductPhotoUrl(detailProd);
          return (
          <div className="space-y-4 text-sm">
            {detailPhoto && (
              <div className="flex items-center gap-3 p-3 rounded-xl border border-edge bg-surface-muted/50">
                <img src={detailPhoto} alt={detail.productName ?? ''} className="w-16 h-16 rounded-xl object-cover border border-edge shrink-0" />
                <div className="min-w-0">
                  <p className="font-semibold text-ink">{detailProd?.name ?? detail.productName ?? 'Product'} ×{detail.quantity}</p>
                  <p className="text-xs text-ink-secondary">{detail.customerPhone || (detail.deliveryMethod === 'pickup' ? 'Shop pickup' : 'Phone not set')}</p>
                  <p className="text-xs text-ink-muted break-words">{detail.customerAddress || (detail.branchName ? `Shop pickup — ${detail.branchName}` : 'Pickup')}</p>
                </div>
              </div>
            )}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <Info label="Product" value={`${products.find((p) => p.id === detail.productId)?.name ?? detail.productName ?? 'Product'} ×${detail.quantity}`} />
              <Info label="Channel" value={CHANNEL_LABEL[detail.salesChannel ?? 'reseller-direct']} />
              <Info label="Attributed reseller" value={detail.resellerId ? (resellers.find((r) => r.id === detail.resellerId)?.name ?? detail.resellerName ?? '') : 'Direct Shop (None)'} />
              {detail.assistedByName && <Info label="Assisted by" value={detail.assistedByName} />}
              {detail.customerPhone && <Info label="Phone" value={detail.customerPhone} />}
              <Info label="Delivery address" value={detail.customerAddress || (detail.deliveryMethod === 'pickup' ? `Shop pickup — ${detail.branchName ?? 'Main'}` : 'Address not provided')} />
              <Info label="Customer selling price" value={formatETB(detail.unitPrice)} />
              <Info label="Owner buying price" value={formatETB(detail.buyingPrice ?? 0)} />
              <Info label="Owner selling price" value={formatETB(detail.sellingPrice ?? detail.wholesalePrice)} />
              {(detail.packagingFee ?? 0) > 0 && <Info label="Packaging / box deduction" value={`−${formatETB(detail.packagingFee ?? 0)}`} />}
              {(detail.additionalExpense ?? 0) > 0 && (
                <Info label="Additional deduction" value={`${formatETB(detail.additionalExpense ?? 0)}${detail.expenseNote ? ` (${detail.expenseNote})` : ''}`} />
              )}
              <Info label="Delivery" value={detail.deliveryMethod === 'pickup' ? 'Customer pickup' : 'Delivery'} />
              <Info label="Fee arrangement" value={detail.deliveryFeeMethod === 'included' ? 'Included in price' : detail.deliveryFeeMethod === 'separate' ? 'Charged separately' : 'Custom arrangement'} />
              {detail.deliveryMethod === 'delivery' && (
                <>
                  <Info label="Delivery fee" value={formatETB(detail.deliveryFee)} />
                  <Info label="Fee paid by" value={detail.deliveryFeePayer} />
                  <Info label="Area" value={detail.deliveryZoneName || zones.find((z) => z.id === detail.deliveryZoneId)?.name || '—'} />
                </>
              )}
            </div>
            {detail.customerReference && (
              <div className="rounded-lg border border-edge bg-surface-muted p-3">
                <p className="text-xs text-ink-muted mb-0.5">Customer reference</p>
                <p className="text-sm text-ink break-words">{detail.customerReference}</p>
              </div>
            )}
            <PackagingOptionsList options={detail.selectedOptions} notes={detail.packagingNotes} packagingFee={detail.packagingFee} />
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="rounded-lg bg-accent-soft border border-accent-border p-3">
                <p className="text-xs text-accent font-medium">Owner Profit (Selling − Buying)</p>
                <p className="text-lg font-bold text-ink">{formatETB(ownerProfitOf(detail))}</p>
                <p className="text-xs text-ink-secondary">Excludes any reseller share or payout.</p>
              </div>
              <div className="rounded-lg bg-surface-muted border border-edge p-3">
                <p className="text-xs text-ink-muted font-medium">Reseller earnings</p>
                <p className="text-lg font-bold text-ink">{formatETB(resellerEarningsOf(detail))}</p>
                <p className="text-xs text-ink-secondary">Owner receives {formatETB(ownerDueOf(detail))}.</p>
              </div>
            </div>
          </div>
          );
        })()}
      </Dialog>

      <SendPhotoDialog
        open={!!photoTarget}
        target={photoTarget}
        onClose={() => setPhotoTarget(null)}
      />

      <ManualSaleDialog
        open={manualOpen}
        onClose={() => setManualOpen(false)}
      />

      <Dialog
        open={!!attrTarget}
        onClose={() => !attrSaving && setAttrTarget(null)}
        closeDisabled={attrSaving}
        title="Correct sale attribution"
        description={`Audited attribution update for ${attrTarget?.code ?? attrTarget?.id ?? ''}. Points ledger and commissions are rebalanced safely.`}
        footer={
          attrTarget && (
            <FormActions>
              <button type="button" className="btn-secondary" disabled={attrSaving} onClick={() => setAttrTarget(null)}>Cancel</button>
              <button
                type="button"
                className="btn-primary"
                disabled={attrSaving || attrReason.trim().length < 3 || (attrChannel !== 'direct-shop' && !attrResellerId)}
                onClick={async () => {
                  setAttrSaving(true);
                  try {
                    await correctSaleAttribution(attrTarget.id, {
                      salesChannel: attrChannel,
                      resellerId: attrChannel === 'direct-shop' ? null : attrResellerId,
                      reason: attrReason.trim(),
                    });
                    setAttrTarget(null);
                  } finally {
                    setAttrSaving(false);
                  }
                }}
              >
                {attrSaving ? 'Updating...' : 'Save attribution'}
              </button>
            </FormActions>
          )
        }
      >
        <div className="space-y-3">
          <Field label="Sales channel">
            <select className="input" value={attrChannel} onChange={(e) => setAttrChannel(e.target.value as SalesChannel)}>
              <option value="in-shop-assisted">In-Shop Assisted Sale</option>
              <option value="reseller-direct">Reseller Telegram / Online</option>
              <option value="direct-shop">Direct Shop Sale (No Reseller)</option>
            </select>
          </Field>
          {attrChannel !== 'direct-shop' && (
            <Field label="Attributed reseller *">
              <select className="input" value={attrResellerId} onChange={(e) => setAttrResellerId(e.target.value)}>
                <option value="">Select reseller...</option>
                {resellers.filter((r) => r.status === 'active').map((r) => (
                  <option key={r.id} value={r.id}>{r.name}</option>
                ))}
              </select>
            </Field>
          )}
          <Field label="Audit reason *">
            <input className="input" value={attrReason} onChange={(e) => setAttrReason(e.target.value)} placeholder="Why attribution is being corrected..." />
          </Field>
        </div>
      </Dialog>
    </div>
  );
}

function Info({ label, value }: { label: string; value: string }) {
  return (
    <div className="min-w-0">
      <p className="text-xs text-ink-muted">{label}</p>
      <p className="font-medium text-ink capitalize break-words">{value || '—'}</p>
    </div>
  );
}

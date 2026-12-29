import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowDownToLine,
  CalendarClock,
  History,
  Layers,
  LayoutGrid,
  Lock,
  MapPin,
  Package,
  PackageX,
  Pencil,
  Plus,
  Receipt,
  Rows3,
  Send,
  Trash2,
  Users,
  View,
} from 'lucide-react';
import type { Product, ProductHistoryData } from '@/types';
import { useStore } from '@/lib/store';
import {
  PageHeader,
  SearchInput,
  Select,
  EmptyState,
  ResponsiveTable,
  ResponsiveDataCard,
  LoadingState,
  ErrorState,
} from '@/components/ui';
import { Badge, AvailabilityBadge } from '@/components/Badges';
import { ConfirmDeleteDialog, Dialog, Field, FormActions } from '@/components/Dialog';
import { ProductOptionsDialog } from '@/components/ProductOptionsDialog';
import { PromoBadge, PromoPriceText } from '@/components/PromoPriceTag';
import { ScheduledPostsDialog } from '@/components/ScheduledPostsDialog';
import { SendPhotoDialog, type SendPhotoTarget } from '@/components/SendPhotoDialog';
import { ProductFormDialog } from './ProductForm';
import {
  cardThumbUrl,
  matchesProductQuery,
  matchesResellerFilter,
  productBuyingPriceOf,
  productOwnerProfitOf,
  productSellingPriceOf,
  productTitle,
} from '@/lib/product';
import { cn, formatETB, formatDate, formatDateTime } from '@/lib/format';

function ProductThumb({ p, size = 'md' }: { p: Product; size?: 'md' | 'lg' }) {
  const cls = size === 'lg' ? 'w-14 h-14' : 'w-10 h-10';
  const thumb = cardThumbUrl(p);
  if (!thumb) {
    return <div className={cn(cls, 'rounded-lg bg-surface-muted grid place-items-center text-ink-muted shrink-0')}><Package size={16} /></div>;
  }
  return <img src={thumb} alt={p.name} className={cn(cls, 'rounded-lg object-cover border border-edge shrink-0')} loading="lazy" decoding="async" />;
}

function ProductIdentity({ p, size = 'md' }: { p: Product; size?: 'md' | 'sm' }) {
  return (
    <div className="min-w-0">
      <p className={cn('font-semibold text-ink leading-snug truncate', size === 'sm' ? 'text-sm' : 'text-base')}>{productTitle(p)}</p>
      <p className="text-[11px] text-ink-muted font-mono mt-0.5">{p.code}</p>
    </div>
  );
}

export function ResellerAssignmentBadges({ p }: { p: Product }) {
  const details = p.assignedResellerDetails ?? [];
  const ids = p.assignedResellerIds ?? [];
  if (details.length === 0 && ids.length === 0 && !p.isResellerExclusive) return null;
  const names = details.length > 0 ? details.map((d) => d.name).join(', ') : `${ids.length} reseller${ids.length === 1 ? '' : 's'}`;
  return (
    <Badge tone={p.isResellerExclusive ? 'violet' : 'blue'} className="normal-case max-w-full truncate">
      {p.isResellerExclusive ? <Lock size={11} /> : <Users size={11} />}
      <span className="truncate">{p.isResellerExclusive ? `Exclusive: ${names}` : `Primary: ${names}`}</span>
    </Badge>
  );
}

function UnitStatusBadge({ status }: { status: 'sold' | 'pending' | 'returned' | 'cancelled' }) {
  if (status === 'sold') return <Badge tone="green">Sold</Badge>;
  if (status === 'pending') return <Badge tone="amber">Pending</Badge>;
  if (status === 'returned') return <Badge tone="red">Returned</Badge>;
  return <Badge tone="gray">Cancelled</Badge>;
}

export function ProductDetailDialog({
  product,
  onClose,
  onEdit,
  onUpdateStock,
  onSendPhoto,
}: {
  product: Product | null;
  onClose: () => void;
  onEdit?: (p: Product) => void;
  onUpdateStock?: (p: Product) => void;
  onSendPhoto?: (p: Product) => void;
}) {
  const { branches, products, loadProductHistory, recordArrival } = useStore();
  const [history, setHistory] = useState<ProductHistoryData | null>(null);
  const [histLoading, setHistLoading] = useState(false);
  const [histError, setHistError] = useState('');

  const [stockInOpen, setStockInOpen] = useState(false);
  const [stockInBranch, setStockInBranch] = useState('');
  const [stockInQty, setStockInQty] = useState(1);
  const [stockInCost, setStockInCost] = useState(0);
  const [stockInNote, setStockInNote] = useState('');
  const [stockInSaving, setStockInSaving] = useState(false);

  const liveProduct = product ? (products.find((x) => x.id === product.id) ?? product) : null;

  const refreshHistory = useCallback(async (productId: string) => {
    setHistLoading(true);
    setHistError('');
    try {
      const data = await loadProductHistory(productId);
      setHistory(data);
    } catch (err) {
      setHistError(err instanceof Error ? err.message : 'Unable to load product history.');
    } finally {
      setHistLoading(false);
    }
  }, [loadProductHistory]);

  useEffect(() => {
    if (!product) {
      setHistory(null);
      setStockInOpen(false);
      return;
    }
    const defaultBranch =
      product.branchStock.find((b) => b.quantity > 0)?.branchId ??
      branches.find((b) => b.active)?.id ??
      branches[0]?.id ??
      '';
    setStockInBranch(defaultBranch);
    setStockInQty(1);
    setStockInCost(productBuyingPriceOf(product));
    setStockInNote('');
    setStockInOpen(false);
    void refreshHistory(product.id);
  }, [product, branches, refreshHistory]);

  if (!liveProduct) return null;

  const buyingPrice = history?.summary.buyingPrice ?? productBuyingPriceOf(liveProduct);
  const sellingPrice = history?.summary.sellingPrice ?? productSellingPriceOf(liveProduct);
  const ownerProfit = history?.summary.ownerProfitPerUnit ?? productOwnerProfitOf(liveProduct);
  const stockInRows = history?.stockInHistory ?? [];
  const unitSaleRows = history?.unitSalesHistory ?? [];

  const handleLogStockIn = async () => {
    if (stockInSaving || !stockInBranch || stockInQty <= 0) return;
    setStockInSaving(true);
    try {
      await recordArrival({
        productId: liveProduct.id,
        branchId: stockInBranch,
        quantity: stockInQty,
        unitPrice: stockInCost,
        note: stockInNote.trim() || 'Stock arrival',
      });
      setStockInOpen(false);
      setStockInQty(1);
      setStockInNote('');
      await refreshHistory(liveProduct.id);
    } finally {
      setStockInSaving(false);
    }
  };

  return (
    <Dialog
      open={!!liveProduct}
      onClose={onClose}
      title={productTitle(liveProduct)}
      description={`${liveProduct.code} · Added ${formatDate(liveProduct.createdAt)}`}
      wide
      footer={
        <FormActions>
          <button type="button" className="btn-secondary" onClick={onClose}>Close</button>
          {onSendPhoto && liveProduct.photos.length > 0 && (
            <button type="button" className="btn-secondary" onClick={() => { onSendPhoto(liveProduct); onClose(); }}>
              <Send size={15} /> Send photo
            </button>
          )}
          {onUpdateStock && liveProduct.stockMode === 'exact' && (
            <button type="button" className="btn-secondary" onClick={() => { onUpdateStock(liveProduct); onClose(); }}>
              <MapPin size={15} /> Adjust stock
            </button>
          )}
          {onEdit && (
            <button type="button" className="btn-primary" onClick={() => { onEdit(liveProduct); onClose(); }}>
              <Pencil size={15} /> Edit product
            </button>
          )}
        </FormActions>
      }
    >
      <div className="space-y-5">
        {liveProduct.photos.length > 0 ? (
          <div className="flex gap-3 overflow-x-auto pb-1">
            {liveProduct.photos.map((ph) => (
              <figure key={ph.id} className="shrink-0">
                <img src={ph.url} alt={ph.alt} className="w-36 h-36 sm:w-44 sm:h-44 object-cover rounded-xl border border-edge" decoding="async" />
                <figcaption className="type-caption text-center mt-1">
                  {ph.isMain ? 'Cover photo' : 'Photo'}
                </figcaption>
              </figure>
            ))}
          </div>
        ) : (
          <div className="h-40 rounded-xl bg-surface-muted grid place-items-center text-ink-muted"><Package size={28} /></div>
        )}

        <div className="flex flex-wrap gap-2">
          <Badge tone="gray">Code: <span className="font-mono">{liveProduct.code}</span></Badge>
          {liveProduct.category && <Badge tone="gray">{liveProduct.category}</Badge>}
          <AvailabilityBadge status={liveProduct.status} />
          <Badge tone="amber">{liveProduct.points} pts / unit</Badge>
          <ResellerAssignmentBadges p={liveProduct} />
        </div>

        {liveProduct.description && (
          <p className="text-sm text-ink-secondary leading-relaxed break-words">{liveProduct.description}</p>
        )}

        {/* Pricing, Owner Profit & Unit Summary */}
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
          <div className="rounded-lg bg-surface-muted border border-edge p-3 min-w-0">
            <p className="text-[11px] text-ink-muted">Buying price</p>
            <p className="font-bold text-ink text-sm tabular-nums truncate">{formatETB(buyingPrice)}</p>
          </div>
          <div className="rounded-lg bg-surface-muted border border-edge p-3 min-w-0">
            <p className="text-[11px] text-ink-muted">Selling price</p>
            <p className="font-bold text-ink text-sm tabular-nums truncate">{formatETB(sellingPrice)}</p>
          </div>
          <div className="rounded-lg bg-accent-soft border border-accent-border p-3 min-w-0">
            <p className="text-[11px] text-ink-muted">Owner profit / unit</p>
            <p className={cn('font-bold text-sm tabular-nums truncate', ownerProfit < 0 ? 'text-danger' : 'text-accent')}>
              {formatETB(ownerProfit)}
            </p>
          </div>
          <div className="rounded-lg bg-surface-muted border border-edge p-3 min-w-0">
            <p className="text-[11px] text-ink-muted">Total stock in</p>
            <p className="font-bold text-ink text-sm tabular-nums">{history ? `${history.summary.totalStockIn} pcs` : '—'}</p>
          </div>
          <div className="rounded-lg bg-surface-muted border border-edge p-3 min-w-0">
            <p className="text-[11px] text-ink-muted">Units sold</p>
            <p className="font-bold text-ink text-sm tabular-nums">
              {history ? `${history.summary.totalUnitsSold} pcs` : '—'}
            </p>
          </div>
          <div className="rounded-lg bg-surface-muted border border-edge p-3 min-w-0">
            <p className="text-[11px] text-ink-muted">Available stock</p>
            <p className="font-bold text-ink text-sm tabular-nums">
              {liveProduct.stockMode === 'exact' ? `${liveProduct.quantity ?? 0} pcs` : 'Availability'}
            </p>
          </div>
        </div>

        {liveProduct.stockMode === 'exact' && liveProduct.branchStock.length > 0 && (
          <div>
            <p className="text-xs font-medium text-ink-muted mb-1.5 flex items-center gap-1"><MapPin size={12} /> Stock by branch</p>
            <div className="flex flex-wrap gap-2">
              {liveProduct.branchStock.map((bs) => {
                const b = branches.find((x) => x.id === bs.branchId);
                if (!b) return null;
                return (
                  <Badge key={bs.branchId} tone={bs.quantity > 0 ? 'green' : 'gray'}>
                    {b.name}: {bs.quantity}
                  </Badge>
                );
              })}
            </div>
          </div>
        )}

        {histLoading && !history && <LoadingState label="Loading product stock-in and unit sales history..." />}
        {histError && <ErrorState message={histError} onRetry={() => void refreshHistory(liveProduct.id)} />}

        {/* Stock-In History Table */}
        <div className="rounded-xl border border-edge bg-surface overflow-hidden">
          <div className="px-4 py-3 border-b border-edge flex flex-wrap items-center justify-between gap-2 bg-surface-muted/40">
            <div className="min-w-0">
              <h3 className="text-sm font-semibold text-ink flex items-center gap-1.5">
                <ArrowDownToLine size={15} className="text-accent shrink-0" />
                Stock-In History ({stockInRows.length})
              </h3>
              <p className="text-xs text-ink-muted">
                Every arrival, restock and positive addition logged with date, time and pieces added.
              </p>
            </div>
            {liveProduct.stockMode === 'exact' && branches.length > 0 && (
              <button
                type="button"
                className="btn-secondary btn-sm shrink-0"
                onClick={() => setStockInOpen((v) => !v)}
              >
                <Plus size={14} /> {stockInOpen ? 'Close form' : 'Log stock-in'}
              </button>
            )}
          </div>

          {stockInOpen && (
            <div className="p-3.5 border-b border-edge bg-accent-soft/40 space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                <Field label="Branch *">
                  <select className="input h-9 text-sm" value={stockInBranch} onChange={(e) => setStockInBranch(e.target.value)}>
                    {branches.filter((b) => b.active).map((b) => (
                      <option key={b.id} value={b.id}>{b.name}</option>
                    ))}
                  </select>
                </Field>
                <Field label="Pieces added *">
                  <input
                    className="input h-9 text-sm tabular-nums"
                    type="number"
                    min={1}
                    value={stockInQty}
                    onChange={(e) => setStockInQty(Math.max(1, Number(e.target.value) || 1))}
                  />
                </Field>
                <Field label="Buying cost / piece (ETB)">
                  <input
                    className="input h-9 text-sm tabular-nums"
                    type="number"
                    min={0}
                    step="any"
                    value={stockInCost}
                    onChange={(e) => setStockInCost(Math.max(0, Number(e.target.value) || 0))}
                  />
                </Field>
              </div>
              <div className="flex flex-col sm:flex-row gap-2">
                <input
                  className="input h-9 text-sm flex-1"
                  value={stockInNote}
                  onChange={(e) => setStockInNote(e.target.value)}
                  placeholder="Optional arrival note (e.g. New shipment batch)"
                />
                <button
                  type="button"
                  className="btn-primary btn-sm h-9 px-4 shrink-0"
                  disabled={stockInSaving || !stockInBranch || stockInQty <= 0}
                  onClick={() => void handleLogStockIn()}
                >
                  {stockInSaving ? 'Saving...' : 'Add pieces'}
                </button>
              </div>
            </div>
          )}

          {stockInRows.length === 0 ? (
            <p className="text-xs text-ink-muted text-center py-6 px-4">No stock-in logs recorded for this item yet.</p>
          ) : (
            <>
              <div className="md:hidden divide-y divide-edge">
                {stockInRows.map((m) => (
                  <ResponsiveDataCard key={m.id}>
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="text-xs font-semibold text-ink">{formatDateTime(m.createdAt)}</p>
                        <p className="text-xs text-ink-muted">{m.branchName} · {m.recordedByName}</p>
                      </div>
                      <Badge tone="green">+{m.quantity} pcs</Badge>
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-ink-secondary">
                      <span>{m.kindLabel}</span>
                      {m.unitPriceAtArrival !== null && <span>Cost: {formatETB(m.unitPriceAtArrival)}</span>}
                    </div>
                    {m.note && <p className="text-xs text-ink-muted break-words">{m.note}</p>}
                  </ResponsiveDataCard>
                ))}
              </div>
              <div className="hidden md:block">
                <ResponsiveTable>
                  <table className="w-full min-w-[640px]">
                    <thead>
                      <tr>
                        <th className="table-th">Date &amp; Time</th>
                        <th className="table-th">Type</th>
                        <th className="table-th">Qty Added</th>
                        <th className="table-th">Branch</th>
                        <th className="table-th">Cost / Unit</th>
                        <th className="table-th">Balance</th>
                        <th className="table-th">Recorded By / Note</th>
                      </tr>
                    </thead>
                    <tbody>
                      {stockInRows.map((m) => (
                        <tr key={m.id}>
                          <td className="table-td text-xs whitespace-nowrap">{formatDateTime(m.createdAt)}</td>
                          <td className="table-td"><Badge tone="gray">{m.kindLabel}</Badge></td>
                          <td className="table-td font-bold text-accent tabular-nums">+{m.quantity}</td>
                          <td className="table-td text-xs">{m.branchName}</td>
                          <td className="table-td text-xs tabular-nums">
                            {m.unitPriceAtArrival !== null ? formatETB(m.unitPriceAtArrival) : '—'}
                          </td>
                          <td className="table-td text-xs tabular-nums">{m.previousBalance} → {m.newBalance}</td>
                          <td className="table-td text-xs text-ink-secondary">
                            <span className="font-medium text-ink">{m.recordedByName}</span>
                            {m.note ? ` · ${m.note}` : ''}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </ResponsiveTable>
              </div>
            </>
          )}
        </div>

        {/* Unit Sales History (Piece-Level) Table */}
        <div className="rounded-xl border border-edge bg-surface overflow-hidden">
          <div className="px-4 py-3 border-b border-edge flex flex-wrap items-center justify-between gap-2 bg-surface-muted/40">
            <div className="min-w-0">
              <h3 className="text-sm font-semibold text-ink flex items-center gap-1.5">
                <Receipt size={15} className="text-accent shrink-0" />
                Unit Sales History ({unitSaleRows.length} piece{unitSaleRows.length === 1 ? '' : 's'})
              </h3>
              <p className="text-xs text-ink-muted">
                Per-piece sale timestamps, buyer &amp; reseller details, and Owner Profit (Selling − Buying price).
              </p>
            </div>
            {history && (
              <Badge tone="green">
                Realized Owner Profit: {formatETB(history.summary.realizedOwnerProfit)}
              </Badge>
            )}
          </div>

          {unitSaleRows.length === 0 ? (
            <p className="text-xs text-ink-muted text-center py-6 px-4">No individual pieces have been sold yet.</p>
          ) : (
            <>
              <div className="md:hidden divide-y divide-edge">
                {unitSaleRows.map((u) => (
                  <ResponsiveDataCard key={u.id}>
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="text-xs font-mono font-semibold text-ink">{u.pieceCode}</p>
                        <p className="text-xs text-ink-muted">{formatDateTime(u.soldAt || u.createdAt)}</p>
                      </div>
                      <UnitStatusBadge status={u.status} />
                    </div>
                    <div className="text-xs text-ink-secondary space-y-0.5">
                      {u.buyerPhone && <p>Phone: <strong className="text-ink tabular-nums">{u.buyerPhone}</strong></p>}
                      <p>Reseller: <strong className="text-ink">{u.resellerName || 'Direct Shop'}</strong> · {u.branchName}</p>
                    </div>
                    <div className="flex items-center justify-between gap-2 text-xs pt-1 border-t border-edge">
                      <span className="text-ink-muted">Sell {formatETB(u.sellingPrice)} · Buy {formatETB(u.buyingPrice)}</span>
                      <span className={cn('font-bold tabular-nums', u.ownerProfit < 0 ? 'text-danger' : 'text-accent')}>
                        Owner Profit: {formatETB(u.ownerProfit)}
                      </span>
                    </div>
                  </ResponsiveDataCard>
                ))}
              </div>
              <div className="hidden md:block">
                <ResponsiveTable>
                  <table className="w-full min-w-[740px]">
                    <thead>
                      <tr>
                        <th className="table-th">Piece</th>
                        <th className="table-th">Sold Date &amp; Time</th>
                        <th className="table-th">Buyer</th>
                        <th className="table-th">Reseller / Channel</th>
                        <th className="table-th">Sell / Buy Price</th>
                        <th className="table-th">Owner Profit</th>
                        <th className="table-th">Status</th>
                      </tr>
                    </thead>
                    <tbody>
                      {unitSaleRows.map((u) => (
                        <tr key={u.id}>
                          <td className="table-td">
                            <span className="font-mono text-xs font-semibold text-ink">{u.pieceCode}</span>
                            <p className="text-[11px] text-ink-muted">Unit #{u.unitNumber}</p>
                          </td>
                          <td className="table-td text-xs whitespace-nowrap">{formatDateTime(u.soldAt || u.createdAt)}</td>
                          <td className="table-td text-xs">
                            <p className="font-medium text-ink tabular-nums">{u.buyerPhone || 'Shop pickup'}</p>
                            {u.buyerName && <p className="text-[11px] text-ink-muted">{u.buyerName}</p>}
                          </td>
                          <td className="table-td text-xs">
                            <p className="font-medium text-ink">{u.resellerName || 'Direct Shop'}</p>
                            <p className="text-[11px] text-ink-muted">{u.branchName}</p>
                          </td>
                          <td className="table-td text-xs tabular-nums">
                            <span className="font-semibold text-ink">{formatETB(u.sellingPrice)}</span>
                            <span className="text-ink-muted block">Buy: {formatETB(u.buyingPrice)}</span>
                          </td>
                          <td className={cn('table-td text-xs font-bold tabular-nums', u.ownerProfit < 0 ? 'text-danger' : 'text-accent')}>
                            {formatETB(u.ownerProfit)}
                          </td>
                          <td className="table-td"><UnitStatusBadge status={u.status} /></td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </ResponsiveTable>
              </div>
            </>
          )}
        </div>
      </div>
    </Dialog>
  );
}

type StockDialogState = { product: Product; perBranch: Record<string, number> } | null;

export default function ProductsPage() {
  const { products, resellers, scheduledTelegramPosts, saveProduct, deleteProduct, updateStock, setBranchQuantity, initialLoading, branches } = useStore();
  const [query, setQuery] = useState('');
  const [status, setStatus] = useState('all');
  const [resellerFilter, setResellerFilter] = useState('all');
  const [view, setView] = useState<'grid' | 'table'>('grid');
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<Product | null>(null);
  const [detail, setDetail] = useState<Product | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Product | null>(null);
  const [optionsOpen, setOptionsOpen] = useState(false);
  const [scheduledOpen, setScheduledOpen] = useState(false);
  const [stockTarget, setStockTarget] = useState<StockDialogState>(null);
  const [stockSaving, setStockSaving] = useState(false);
  const [photoTarget, setPhotoTarget] = useState<SendPhotoTarget | null>(null);

  const queuedPostsCount = useMemo(
    () => scheduledTelegramPosts.filter((p) => p.status === 'pending' || p.status === 'failed' || p.status === 'processing').length,
    [scheduledTelegramPosts],
  );

  const filtered = useMemo(
    () =>
      products
        .filter((p) => matchesProductQuery(p, query))
        .filter((p) => status === 'all' || p.status === status)
        .filter((p) => matchesResellerFilter(p, resellerFilter)),
    [products, query, status, resellerFilter],
  );

  const openStock = (p: Product) =>
    setStockTarget({
      product: p,
      perBranch: Object.fromEntries(branches.map((b) => [b.id, p.branchStock.find((x) => x.branchId === b.id)?.quantity ?? 0])),
    });

  if (initialLoading) {
    return (
      <div className="space-y-4">
        <PageHeader title="Products" description="Manage every listing, price, reward point and stock balance." />
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-4">
          {Array.from({ length: 6 }).map((_, i) => <div key={i} className="card p-4"><div className="skeleton h-28 rounded-lg" /></div>)}
        </div>
      </div>
    );
  }

  return (
    <div>
      <PageHeader
        title="Products"
        description={`${products.length} product listing${products.length === 1 ? '' : 's'}`}
        actions={
          <div className="flex flex-wrap gap-2 w-full sm:w-auto">
            <button type="button" className="btn-secondary flex-1 sm:flex-none" onClick={() => setScheduledOpen(true)}>
              <CalendarClock size={16} /> Scheduled posts{queuedPostsCount > 0 ? ` (${queuedPostsCount})` : ''}
            </button>
            <button type="button" className="btn-secondary flex-1 sm:flex-none" onClick={() => setOptionsOpen(true)}>
              <Layers size={16} /> Packaging options
            </button>
            <button type="button" className="btn-primary flex-1 sm:flex-none" onClick={() => { setEditing(null); setFormOpen(true); }}>
              <Plus size={16} /> Add product
            </button>
          </div>
        }
      />

      {queuedPostsCount > 0 && (
        <div className="mb-4 rounded-xl border border-accent-border bg-accent-soft px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs sm:text-sm">
          <div className="flex items-center gap-2 text-ink">
            <CalendarClock size={16} className="text-accent shrink-0" />
            <span>
              <strong>{queuedPostsCount}</strong> Telegram post{queuedPostsCount === 1 ? '' : 's'} queued or needing attention.
            </span>
          </div>
          <button type="button" className="btn-secondary btn-sm shrink-0" onClick={() => setScheduledOpen(true)}>
            Manage queue
          </button>
        </div>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:flex lg:flex-wrap gap-2 mb-5">
        <SearchInput value={query} onChange={setQuery} placeholder="Search by product name or code..." className="sm:col-span-2 lg:flex-1" />
        <Select value={status} onChange={setStatus} ariaLabel="Filter by status" options={[{ value: 'all', label: 'All statuses' }, { value: 'available', label: 'Available' }, { value: 'sold-out', label: 'Sold out' }]} />
        <Select
          value={resellerFilter}
          onChange={setResellerFilter}
          ariaLabel="Filter by assigned reseller"
          options={[
            { value: 'all', label: 'All reseller scopes' },
            { value: 'general', label: 'General shop items' },
            { value: 'tagged', label: 'Tagged to resellers' },
            { value: 'exclusive', label: 'Exclusive items only' },
            ...resellers.map((r) => ({ value: r.id, label: `Reseller: ${r.name}` })),
          ]}
        />
        <div className="flex rounded-lg border border-edge bg-surface p-1 w-fit">
          <button type="button" className={cn('px-2.5 h-8 rounded-md transition-colors', view === 'grid' ? 'bg-primary text-primary-fg' : 'text-ink-muted hover:text-ink')} onClick={() => setView('grid')} aria-label="Grid view"><LayoutGrid size={16} /></button>
          <button type="button" className={cn('px-2.5 h-8 rounded-md transition-colors', view === 'table' ? 'bg-primary text-primary-fg' : 'text-ink-muted hover:text-ink')} onClick={() => setView('table')} aria-label="Table view"><Rows3 size={16} /></button>
        </div>
      </div>

      {filtered.length === 0 ? (
        <div className="card">
          <EmptyState
            icon={<Package size={28} />}
            title="No products match"
            description="Search matches product name, description and product code. Try a different term or clear the filter."
          />
        </div>
      ) : view === 'grid' ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-4">
          {filtered.map((p) => {
            const buying = productBuyingPriceOf(p);
            const selling = productSellingPriceOf(p);
            const profit = productOwnerProfitOf(p);
            return (
              <div key={p.id} className="card p-4 flex flex-col hover:border-edge-strong transition-colors">
                <div className="flex gap-3">
                  <ProductThumb p={p} size="lg" />
                  <div className="min-w-0 flex-1">
                    <ProductIdentity p={p} />
                    <div className="mt-1.5 flex flex-wrap gap-1.5">
                      <AvailabilityBadge status={p.status} />
                      {p.activePromotion && <PromoBadge promo={p.activePromotion} />}
                      {p.stockMode === 'exact' && p.quantity !== null && p.quantity > 0 && p.quantity <= 2 && (
                        <Badge tone="amber">{p.quantity === 1 ? 'Last piece' : `${p.quantity} left`}</Badge>
                      )}
                      {(p.tags ?? []).map((t) => (
                        <Badge key={t} tone="gray">{t}</Badge>
                      ))}
                      <ResellerAssignmentBadges p={p} />
                    </div>
                  </div>
                </div>
                <p className="text-xs text-ink-secondary mt-3 line-clamp-2 leading-relaxed">{p.description}</p>
                <div className="mt-3 pt-3 border-t border-edge grid grid-cols-2 sm:grid-cols-4 gap-2">
                  <div className="min-w-0">
                    <p className="type-caption truncate">Buying</p>
                    <p className="font-semibold text-xs sm:text-sm tabular-nums truncate">{formatETB(buying)}</p>
                  </div>
                  <div className="min-w-0">
                    <p className="type-caption truncate">{p.activePromotion ? 'Promo price' : 'Selling'}</p>
                    <PromoPriceText basePrice={selling} promo={p.activePromotion} size="sm" />
                  </div>
                  <div className="min-w-0">
                    <p className="type-caption truncate">Owner profit</p>
                    <p className={cn('font-semibold text-xs sm:text-sm tabular-nums truncate', profit < 0 ? 'text-danger' : 'text-accent')}>
                      {formatETB(profit)}
                    </p>
                  </div>
                  <div className="min-w-0 text-right">
                    <p className="type-caption truncate">{p.stockMode === 'exact' ? 'Stock' : 'Pts'}</p>
                    <p className="font-semibold text-xs sm:text-sm tabular-nums truncate">
                      {p.stockMode === 'exact' ? `${p.quantity} pcs` : `${p.points} pts`}
                    </p>
                  </div>
                </div>
                <div className="mt-3 flex flex-wrap gap-2 justify-end">
                  <button className="btn-secondary btn-action flex-1 sm:flex-none" onClick={() => setDetail(p)}>
                    <History size={13} /> View &amp; History
                  </button>
                  <button className="btn-secondary btn-action" onClick={() => setPhotoTarget({ product: p, title: `Send photo — ${productTitle(p)}` })} aria-label={`Send photo ${productTitle(p)}`}>
                    <Send size={13} /> <span className="hidden sm:inline">Send photo</span>
                  </button>
                  <button className="btn-secondary btn-action flex-1 sm:flex-none" onClick={() => openStock(p)} disabled={p.stockMode !== 'exact'}>Stock</button>
                  <button className="btn-secondary btn-action" onClick={() => { setEditing(p); setFormOpen(true); }} aria-label={`Edit ${productTitle(p)}`}><Pencil size={14} /></button>
                  <button className="btn-danger btn-action" onClick={() => setDeleteTarget(p)} aria-label={`Delete ${productTitle(p)}`}><Trash2 size={14} /></button>
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        <div className="card overflow-hidden">
          <ResponsiveTable>
            <table className="w-full min-w-[920px]">
              <thead>
                <tr>
                  <th className="table-th">Product</th>
                  <th className="table-th">Buying</th>
                  <th className="table-th">Selling</th>
                  <th className="table-th">Owner Profit</th>
                  <th className="table-th">Points</th>
                  <th className="table-th">Quantity</th>
                  <th className="table-th">Resellers</th>
                  <th className="table-th">Status</th>
                  <th className="table-th text-right">Actions</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((p) => {
                  const buying = productBuyingPriceOf(p);
                  const selling = productSellingPriceOf(p);
                  const profit = productOwnerProfitOf(p);
                  return (
                    <tr key={p.id} className="hover:bg-surface-muted/60">
                      <td className="table-td">
                        <button className="flex items-center gap-3 text-left" onClick={() => setDetail(p)}>
                          <ProductThumb p={p} />
                          <ProductIdentity p={p} size="sm" />
                        </button>
                      </td>
                      <td className="table-td text-sm tabular-nums">{formatETB(buying)}</td>
                      <td className="table-td font-semibold tabular-nums">{formatETB(selling)}</td>
                      <td className={cn('table-td font-semibold tabular-nums', profit < 0 ? 'text-danger' : 'text-accent')}>{formatETB(profit)}</td>
                      <td className="table-td">{p.points}</td>
                      <td className="table-td tabular-nums">{p.stockMode === 'exact' ? p.quantity : '?'}</td>
                      <td className="table-td">
                        <ResellerAssignmentBadges p={p} />
                        {(p.assignedResellerIds?.length ?? 0) === 0 && <span className="text-xs text-ink-muted">All resellers</span>}
                      </td>
                      <td className="table-td">
                        <AvailabilityBadge status={p.status} />
                      </td>
                      <td className="table-td text-right">
                        <div className="flex gap-1 justify-end">
                          <button className="btn-ghost btn-sm" onClick={() => setDetail(p)} aria-label="View"><View size={14} /></button>
                          <button className="btn-ghost btn-sm" onClick={() => setPhotoTarget({ product: p, title: `Send photo — ${productTitle(p)}` })} aria-label={`Send photo ${productTitle(p)}`}><Send size={14} /></button>
                          <button className="btn-ghost btn-sm" onClick={() => openStock(p)} disabled={p.stockMode !== 'exact'} aria-label="Update stock"><Package size={14} /></button>
                          <button className="btn-ghost btn-sm" onClick={() => { setEditing(p); setFormOpen(true); }} aria-label="Edit"><Pencil size={14} /></button>
                          <button className="btn-ghost btn-sm text-danger hover:bg-danger-soft" onClick={() => setDeleteTarget(p)} aria-label="Delete"><Trash2 size={14} /></button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </ResponsiveTable>
        </div>
      )}

      <ProductOptionsDialog open={optionsOpen} onClose={() => setOptionsOpen(false)} />
      <ScheduledPostsDialog open={scheduledOpen} onClose={() => setScheduledOpen(false)} />
      <ProductFormDialog open={formOpen} onClose={() => setFormOpen(false)} initial={editing} onSave={saveProduct} />
      <ProductDetailDialog
        product={detail}
        onClose={() => setDetail(null)}
        onEdit={(p) => { setEditing(p); setFormOpen(true); }}
        onUpdateStock={openStock}
        onSendPhoto={(p) => setPhotoTarget({ product: p, title: `Send photo — ${productTitle(p)}` })}
      />
      <SendPhotoDialog
        open={!!photoTarget}
        target={photoTarget}
        onClose={() => setPhotoTarget(null)}
      />
      <ConfirmDeleteDialog
        open={!!deleteTarget}
        onClose={() => setDeleteTarget(null)}
        title="Archive product listing"
        description={`Archive "${deleteTarget ? productTitle(deleteTarget) : ''}"? It will be hidden from the active catalog while preserving historical orders, sales, and settlements.`}
        confirmLabel="Archive product"
        onConfirm={async () => {
          if (deleteTarget) await deleteProduct(deleteTarget.id);
        }}
      />

      {/* Quick stock update / mark sold out */}
      <Dialog
        open={!!stockTarget}
        onClose={() => !stockSaving && setStockTarget(null)}
        closeDisabled={stockSaving}
        title="Update stock"
        description={stockTarget ? `${productTitle(stockTarget.product)} · ${stockTarget.product.code}` : ''}
        footer={
          stockTarget && (
            <FormActions>
              <button type="button" className="btn-secondary" disabled={stockSaving} onClick={() => setStockTarget(null)}>Cancel</button>
              <button
                type="button"
                className="btn-primary"
                disabled={stockSaving}
                onClick={async () => {
                  setStockSaving(true);
                  try {
                    for (const b of branches) {
                      await setBranchQuantity(stockTarget.product.id, b.id, stockTarget.perBranch[b.id] ?? 0);
                    }
                    setStockTarget(null);
                  } catch {
                    // Toast handled by store
                  } finally {
                    setStockSaving(false);
                  }
                }}
              >
                {stockSaving ? 'Saving...' : 'Save stock'}
              </button>
            </FormActions>
          )
        }
      >
        {stockTarget && (
          <div className="space-y-4">
            <div>
              <p className="label mb-2">Stock per branch</p>
              <div className="space-y-2">
                {branches.map((b) => (
                  <div key={b.id} className="flex items-center gap-3">
                    <span className="text-sm text-ink-secondary flex-1 min-w-0 truncate">{b.name}</span>
                    <input
                      className="input h-9 w-24 text-sm"
                      type="number"
                      min={0}
                      value={stockTarget.perBranch[b.id] ?? 0}
                      onChange={(e) =>
                        setStockTarget({
                          ...stockTarget,
                          perBranch: { ...stockTarget.perBranch, [b.id]: Math.max(0, Number(e.target.value)) },
                        })
                      }
                      aria-label={`Stock at ${b.name}`}
                    />
                  </div>
                ))}
              </div>
            </div>
            <p className="text-xs text-ink-muted">
              Total: {Object.values(stockTarget.perBranch).reduce((a, b) => a + b, 0)} units. Each change is logged in the branch movement history.
            </p>
            <button
              type="button"
              className="btn-danger w-full"
              disabled={stockSaving}
              onClick={async () => {
                setStockSaving(true);
                try {
                  for (const b of branches) {
                    await setBranchQuantity(stockTarget.product.id, b.id, 0);
                  }
                  await updateStock(stockTarget.product.id, 'exact', 0, 'sold-out');
                  setStockTarget(null);
                } catch {
                  // Toast handled by store
                } finally {
                  setStockSaving(false);
                }
              }}
            >
              <PackageX size={15} /> Mark sold out (all branches)
            </button>
          </div>
        )}
      </Dialog>
    </div>
  );
}

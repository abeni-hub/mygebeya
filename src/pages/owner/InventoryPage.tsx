import React, { useMemo, useState } from 'react';
import { AlertTriangle, Boxes, History, PackageX, Save, TrendingUp } from 'lucide-react';
import type { Product } from '@/types';
import { useStore } from '@/lib/store';
import { PageHeader, SearchInput, StatCard, StatGrid, Select, SectionCard, ResponsiveTable, ResponsiveDataCard } from '@/components/ui';
import { Badge, AvailabilityBadge } from '@/components/Badges';
import { ProductDetailDialog, ResellerAssignmentBadges } from './ProductsPage';
import {
  cardThumbUrl,
  matchesProductQuery,
  matchesResellerFilter,
  productBuyingPriceOf,
  productOwnerProfitOf,
  productSellingPriceOf,
  productTitle,
} from '@/lib/product';
import { cn, formatETB, formatNumber } from '@/lib/format';

export default function InventoryPage() {
  const { products, resellers, settings, branches, updateStock } = useStore();
  const [query, setQuery] = useState('');
  const [branchFilter, setBranchFilter] = useState('all');
  const [filter, setFilter] = useState<string>('all');
  const [resellerFilter, setResellerFilter] = useState<string>('all');
  const [detailProduct, setDetailProduct] = useState<Product | null>(null);
  const [drafts, setDrafts] = useState<Record<string, { mode: Product['stockMode']; qty: number | null; status: Product['status'] }>>({});
  const [savingId, setSavingId] = useState<string | null>(null);

  const threshold = settings.lowStockThreshold;

  const branchQtyOf = (p: Product) => {
    if (branchFilter === 'all') return p.quantity;
    return p.branchStock.find((x) => x.branchId === branchFilter)?.quantity ?? 0;
  };

  const rows = useMemo(
    () =>
      products
        .filter((p) => matchesProductQuery(p, query))
        .filter((p) => matchesResellerFilter(p, resellerFilter))
        .filter((p) => branchFilter === 'all' || p.branchStock.some((x) => x.branchId === branchFilter))
        .filter((p) => {
          const qty = branchFilter === 'all' ? p.quantity : (p.branchStock.find((x) => x.branchId === branchFilter)?.quantity ?? 0);
          if (filter === 'low') return p.stockMode === 'exact' && qty !== null && qty > 0 && qty <= threshold;
          if (filter === 'out') return p.status === 'sold-out';
          if (filter === 'exact') return p.stockMode === 'exact';
          if (filter === 'availability') return p.stockMode === 'availability-only';
          return true;
        }),
    [products, query, resellerFilter, branchFilter, filter, threshold],
  );

  const draftFor = (p: Product) =>
    drafts[p.id] ?? { mode: p.stockMode, qty: branchFilter === 'all' ? p.quantity : branchQtyOf(p), status: p.status };

  const setDraft = (id: string, d: { mode: Product['stockMode']; qty: number | null; status: Product['status'] }) =>
    setDrafts((prev) => ({ ...prev, [id]: d }));

  const save = async (p: Product) => {
    if (savingId) return;
    const d = draftFor(p);
    setSavingId(p.id);
    try {
      await updateStock(p.id, d.mode, d.qty, d.status, branchFilter === 'all' ? undefined : branchFilter);
      setDrafts((prev) => {
        const next = { ...prev };
        delete next[p.id];
        return next;
      });
    } catch {
      // Toast handled by store
    } finally {
      setSavingId(null);
    }
  };

  const totalUnits = rows.reduce((s, p) => s + (p.stockMode === 'exact' ? (branchFilter === 'all' ? (p.quantity ?? 0) : (branchQtyOf(p) ?? 0)) : 0), 0);
  const potentialOwnerProfit = rows.reduce((s, p) => {
    if (p.stockMode !== 'exact') return s;
    const qty = branchFilter === 'all' ? (p.quantity ?? 0) : (branchQtyOf(p) ?? 0);
    return s + productOwnerProfitOf(p) * qty;
  }, 0);
  const lowStock = products.filter((p) => p.stockMode === 'exact' && p.quantity !== null && p.quantity > 0 && p.quantity <= threshold);
  const soldOut = products.filter((p) => p.status === 'sold-out');

  const renderHealth = (mode: Product['stockMode'], qtyNum: number, low: boolean) => {
    if (mode === 'availability-only') return <Badge tone="gray">Unknown count</Badge>;
    if (qtyNum === 0) return <AvailabilityBadge status="sold-out" />;
    if (qtyNum === 1) return <Badge tone="amber"><AlertTriangle size={12} /> Last piece</Badge>;
    if (low) return <Badge tone="amber"><AlertTriangle size={12} /> Low — {qtyNum} left</Badge>;
    return <Badge tone="green">Healthy — {qtyNum}</Badge>;
  };

  return (
    <div>
      <PageHeader title="Inventory" description="Track stock levels, buying & selling prices, Owner Profit, reseller assignments, and history." />

      <StatGrid>
        <StatCard label="Tracked units" value={formatNumber(totalUnits)} sub="Filtered exact stock" icon={<Boxes size={16} />} />
        <StatCard label="Owner profit (in stock)" value={formatETB(potentialOwnerProfit)} sub="Selling − Buying × Stock" icon={<TrendingUp size={16} />} tone="good" />
        <StatCard label="Low stock" value={lowStock.length} sub={`<= ${threshold} units`} icon={<AlertTriangle size={16} />} tone="warn" />
        <StatCard label="Sold out" value={soldOut.length} sub="Need restocking" icon={<PackageX size={16} />} tone="bad" />
      </StatGrid>

      {lowStock.length > 0 && (
        <div className="mb-5 alert-warning rounded-xl px-4 py-3 text-sm gap-3">
          <AlertTriangle size={18} className="mt-0.5 shrink-0" />
          <div className="min-w-0 break-words">
            <span className="font-semibold">{lowStock.length} product{lowStock.length > 1 ? 's' : ''} running out:</span>{' '}
            {lowStock.map((p) => p.name).join(', ')}. Restock soon to avoid missed sales.
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:flex lg:flex-wrap gap-2 mb-4">
        <SearchInput value={query} onChange={setQuery} placeholder="Search inventory or reseller..." className="sm:col-span-2 lg:flex-1" />
        <Select
          value={branchFilter}
          onChange={setBranchFilter}
          ariaLabel="Filter by branch"
          options={[{ value: 'all', label: 'All branches' }, ...branches.map((b) => ({ value: b.id, label: b.name }))]}
        />
        <Select
          value={resellerFilter}
          onChange={setResellerFilter}
          ariaLabel="Filter by reseller"
          options={[
            { value: 'all', label: 'All reseller scopes' },
            { value: 'general', label: 'General shop stock' },
            { value: 'tagged', label: 'Assigned to resellers' },
            { value: 'exclusive', label: 'Exclusive items' },
            ...resellers.map((r) => ({ value: r.id, label: `Reseller: ${r.name}` })),
          ]}
        />
        <Select
          value={filter}
          onChange={setFilter}
          ariaLabel="Filter inventory"
          options={[
            { value: 'all', label: 'All products' },
            { value: 'low', label: 'Low stock' },
            { value: 'out', label: 'Sold out' },
            { value: 'exact', label: 'Exact tracking' },
            { value: 'availability', label: 'Availability-only' },
          ]}
        />
      </div>

      <SectionCard title="Stock levels" description="Edit values inline or inspect Stock-In & Unit Sales History per item." bodyClassName="p-0">
        {/* Mobile & compact cards */}
        <div className="md:hidden divide-y divide-edge">
          {rows.map((p) => {
            const d = draftFor(p);
            const isDirty = !!drafts[p.id];
            const qtyNum = d.qty ?? 0;
            const low = d.mode === 'exact' && qtyNum > 0 && qtyNum <= threshold;
            const thumbUrl = cardThumbUrl(p);
            const buying = productBuyingPriceOf(p);
            const selling = productSellingPriceOf(p);
            const profit = productOwnerProfitOf(p);
            return (
              <ResponsiveDataCard key={p.id} className={cn(isDirty && 'bg-accent-soft')}>
                <div className="flex items-start gap-3">
                  {thumbUrl ? (
                    <img src={thumbUrl} alt={p.name} className="w-11 h-11 rounded-lg object-cover border border-edge shrink-0" loading="lazy" decoding="async" />
                  ) : (
                    <div className="w-11 h-11 rounded-lg bg-surface-muted shrink-0" />
                  )}
                  <div className="min-w-0 flex-1">
                    <p className="font-medium text-sm text-ink leading-snug break-words">{productTitle(p)}</p>
                    <p className="type-caption mt-0.5 truncate"><span className="font-mono">{p.code}</span></p>
                    <div className="mt-1"><ResellerAssignmentBadges p={p} /></div>
                  </div>
                  <div className="shrink-0">{renderHealth(d.mode, qtyNum, low)}</div>
                </div>
                <div className="grid grid-cols-3 gap-2 text-xs rounded-lg bg-surface-muted/60 px-2.5 py-2 border border-edge">
                  <div>
                    <span className="text-ink-muted block">Buying</span>
                    <span className="font-semibold text-ink tabular-nums">{formatETB(buying)}</span>
                  </div>
                  <div>
                    <span className="text-ink-muted block">Selling</span>
                    <span className="font-semibold text-ink tabular-nums">{formatETB(selling)}</span>
                  </div>
                  <div className="text-right">
                    <span className="text-ink-muted block">Owner Profit</span>
                    <span className={cn('font-bold tabular-nums', profit < 0 ? 'text-danger' : 'text-accent')}>{formatETB(profit)}</span>
                  </div>
                </div>
                {p.branchStock.filter((x) => x.quantity > 0).length > 0 && (
                  <p className="text-xs text-ink-muted break-words">
                    Branches: {p.branchStock.filter((x) => x.quantity > 0).map((x) => `${branches.find((b) => b.id === x.branchId)?.name ?? x.branchId}: ${x.quantity}`).join(', ')}
                  </p>
                )}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1">
                  <select
                    className="input h-[42px] sm:h-9 text-[16px] sm:text-xs"
                    value={d.mode}
                    onChange={(e) => {
                      const mode = e.target.value as Product['stockMode'];
                      setDraft(p.id, { mode, qty: mode === 'exact' ? (d.qty ?? 0) : null, status: d.status });
                    }}
                    aria-label={`Stock mode for ${p.name}`}
                  >
                    <option value="exact">Exact quantity</option>
                    <option value="availability-only">Availability only</option>
                  </select>
                  {d.mode === 'exact' ? (
                    <input
                      className="input h-[42px] sm:h-9 text-[16px] sm:text-sm"
                      type="number"
                      min={0}
                      value={d.qty ?? 0}
                      onChange={(e) => setDraft(p.id, { ...d, qty: Math.max(0, Number(e.target.value)) })}
                      aria-label={`Quantity for ${p.name}`}
                    />
                  ) : (
                    <select
                      className="input h-[42px] sm:h-9 text-[16px] sm:text-xs"
                      value={d.status}
                      onChange={(e) => setDraft(p.id, { ...d, status: e.target.value as Product['status'] })}
                      aria-label={`Availability for ${p.name}`}
                    >
                      <option value="available">Available</option>
                      <option value="sold-out">Sold out</option>
                    </select>
                  )}
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    className="btn-secondary btn-action w-full"
                    onClick={() => setDetailProduct(p)}
                  >
                    <History size={14} /> History
                  </button>
                  <button
                    className="btn-primary btn-action w-full"
                    disabled={!isDirty || savingId === p.id}
                    onClick={() => void save(p)}
                  >
                    <Save size={14} /> {savingId === p.id ? 'Saving...' : 'Save'}
                  </button>
                </div>
              </ResponsiveDataCard>
            );
          })}
          {rows.length === 0 && (
            <p className="text-center text-sm text-ink-muted py-10 px-4">Nothing matches this filter.</p>
          )}
        </div>

        {/* Desktop table */}
        <div className="hidden md:block">
          <ResponsiveTable>
            <table className="w-full min-w-[980px]">
              <thead>
                <tr>
                  <th className="table-th">Product</th>
                  <th className="table-th">Buying</th>
                  <th className="table-th">Selling</th>
                  <th className="table-th">Owner Profit</th>
                  <th className="table-th">{branchFilter === 'all' ? 'Stock' : 'At branch'}</th>
                  <th className="table-th">Branches</th>
                  <th className="table-th">Mode</th>
                  <th className="table-th">Qty / Status</th>
                  <th className="table-th">Health</th>
                  <th className="table-th text-right">Actions</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((p) => {
                  const d = draftFor(p);
                  const isDirty = !!drafts[p.id];
                  const qtyNum = d.qty ?? 0;
                  const low = d.mode === 'exact' && qtyNum > 0 && qtyNum <= threshold;
                  const thumbUrl = cardThumbUrl(p);
                  const buying = productBuyingPriceOf(p);
                  const selling = productSellingPriceOf(p);
                  const profit = productOwnerProfitOf(p);
                  return (
                    <tr key={p.id} className={cn(isDirty && 'bg-accent-soft')}>
                      <td className="table-td">
                        <div className="flex items-center gap-3 min-w-0">
                          {thumbUrl ? (
                            <img src={thumbUrl} alt={p.name} className="w-9 h-9 rounded-lg object-cover border border-edge shrink-0" loading="lazy" decoding="async" />
                          ) : (
                            <div className="w-9 h-9 rounded-lg bg-surface-muted shrink-0" />
                          )}
                          <div className="min-w-0">
                            <p className="font-medium truncate max-w-[180px]">{productTitle(p)}</p>
                            <div className="flex items-center gap-1.5 mt-0.5">
                              <span className="font-mono text-[11px] text-ink-muted">{p.code}</span>
                              <ResellerAssignmentBadges p={p} />
                            </div>
                          </div>
                        </div>
                      </td>
                      <td className="table-td text-sm tabular-nums">{formatETB(buying)}</td>
                      <td className="table-td font-semibold tabular-nums">{formatETB(selling)}</td>
                      <td className={cn('table-td font-semibold tabular-nums', profit < 0 ? 'text-danger' : 'text-accent')}>{formatETB(profit)}</td>
                      <td className="table-td font-semibold tabular-nums">{branchFilter === 'all' ? p.quantity ?? '—' : branchQtyOf(p)}</td>
                      <td className="table-td max-w-[170px]">
                        {p.branchStock.filter((x) => x.quantity > 0).length === 0 ? (
                          <span className="text-xs text-ink-muted">—</span>
                        ) : (
                          <span className="text-xs text-ink-secondary">
                            {p.branchStock
                              .filter((x) => x.quantity > 0)
                              .map((x) => `${branches.find((b) => b.id === x.branchId)?.name ?? x.branchId}: ${x.quantity}`)
                              .join(', ')}
                          </span>
                        )}
                      </td>
                      <td className="table-td">
                        <select
                          className="input h-9 text-xs w-36"
                          value={d.mode}
                          onChange={(e) => {
                            const mode = e.target.value as Product['stockMode'];
                            setDraft(p.id, { mode, qty: mode === 'exact' ? (d.qty ?? 0) : null, status: d.status });
                          }}
                          aria-label={`Stock mode for ${p.name}`}
                        >
                          <option value="exact">Exact quantity</option>
                          <option value="availability-only">Availability only</option>
                        </select>
                      </td>
                      <td className="table-td">
                        {d.mode === 'exact' ? (
                          <input
                            className="input h-9 w-20 text-sm"
                            type="number"
                            min={0}
                            value={d.qty ?? 0}
                            onChange={(e) => setDraft(p.id, { ...d, qty: Math.max(0, Number(e.target.value)) })}
                            aria-label={`Quantity for ${p.name}`}
                          />
                        ) : (
                          <select
                            className="input h-9 text-xs w-32"
                            value={d.status}
                            onChange={(e) => setDraft(p.id, { ...d, status: e.target.value as Product['status'] })}
                            aria-label={`Availability for ${p.name}`}
                          >
                            <option value="available">Available</option>
                            <option value="sold-out">Sold out</option>
                          </select>
                        )}
                      </td>
                      <td className="table-td">{renderHealth(d.mode, qtyNum, low)}</td>
                      <td className="table-td text-right">
                        <div className="flex gap-1 justify-end">
                          <button type="button" className="btn-secondary btn-sm" onClick={() => setDetailProduct(p)}>
                            <History size={13} /> History
                          </button>
                          <button className="btn-primary btn-sm" disabled={!isDirty || savingId === p.id} onClick={() => void save(p)}>
                            <Save size={13} /> {savingId === p.id ? 'Saving...' : 'Save'}
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
                {rows.length === 0 && (
                  <tr>
                    <td colSpan={10} className="table-td text-center text-ink-muted py-10">Nothing matches this filter.</td>
                  </tr>
                )}
              </tbody>
            </table>
          </ResponsiveTable>
        </div>
      </SectionCard>

      <ProductDetailDialog product={detailProduct} onClose={() => setDetailProduct(null)} />
    </div>
  );
}

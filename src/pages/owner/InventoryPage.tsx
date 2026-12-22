import React, { useMemo, useState } from 'react';
import { AlertTriangle, Boxes, PackageX, Save } from 'lucide-react';
import type { Product } from '@/types';
import { useStore } from '@/lib/store';
import { PageHeader, SearchInput, StatCard, Select, SectionCard, ResponsiveTable, ResponsiveDataCard } from '@/components/ui';
import { Badge, AvailabilityBadge } from '@/components/Badges';
import { matchesProductQuery, primaryPhotoOf, productTitle } from '@/lib/product';
import { cn, formatNumber } from '@/lib/format';

export default function InventoryPage() {
  const { products, settings, branches, updateStock } = useStore();
  const [query, setQuery] = useState('');
  const [branchFilter, setBranchFilter] = useState('all');
  const [filter, setFilter] = useState<string>('all');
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
        .filter((p) => branchFilter === 'all' || p.branchStock.some((x) => x.branchId === branchFilter))
        .filter((p) => {
          const qty = branchFilter === 'all' ? p.quantity : (p.branchStock.find((x) => x.branchId === branchFilter)?.quantity ?? 0);
          if (filter === 'low') return p.stockMode === 'exact' && qty !== null && qty > 0 && qty <= threshold;
          if (filter === 'out') return p.status === 'sold-out';
          if (filter === 'exact') return p.stockMode === 'exact';
          if (filter === 'availability') return p.stockMode === 'availability-only';
          return true;
        }),
    [products, query, branchFilter, filter, threshold],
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

  const totalUnits = products.reduce((s, p) => s + (p.stockMode === 'exact' ? p.quantity ?? 0 : 0), 0);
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
      <PageHeader title="Inventory" description="Track stock levels, mark availability, and flag products running out." />

      <div className="grid grid-cols-2 xl:grid-cols-4 gap-3 sm:gap-4 mb-6">
        <StatCard label="Tracked units" value={formatNumber(totalUnits)} sub="Across exact-tracked" icon={<Boxes size={18} />} />
        <StatCard label="Low stock" value={lowStock.length} sub={`<= ${threshold} units`} icon={<AlertTriangle size={18} />} tone="warn" />
        <StatCard label="Sold out" value={soldOut.length} sub="Need restocking" icon={<PackageX size={18} />} tone="bad" />
        <StatCard label="Availability-only" value={products.filter((p) => p.stockMode === 'availability-only').length} sub="Exact count hidden" icon={<Boxes size={18} />} />
      </div>

      {lowStock.length > 0 && (
        <div className="mb-5 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 flex items-start gap-3">
          <AlertTriangle size={18} className="text-amber-600 mt-0.5 shrink-0" />
          <div className="text-sm text-amber-800 min-w-0 break-words">
            <span className="font-semibold">{lowStock.length} product{lowStock.length > 1 ? 's' : ''} running out:</span>{' '}
            {lowStock.map((p) => p.name).join(', ')}. Restock soon to avoid missed sales.
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:flex lg:flex-wrap gap-2 mb-4">
        <SearchInput value={query} onChange={setQuery} placeholder="Search inventory..." className="sm:col-span-2 lg:flex-1" />
        <Select
          value={branchFilter}
          onChange={setBranchFilter}
          ariaLabel="Filter by branch"
          options={[{ value: 'all', label: 'All branches' }, ...branches.map((b) => ({ value: b.id, label: b.name }))]}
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

      <SectionCard title="Stock levels" description="Edit values inline, then save each row." bodyClassName="p-0">
        {/* Mobile & compact cards */}
        <div className="md:hidden divide-y divide-neutral-100">
          {rows.map((p) => {
            const d = draftFor(p);
            const isDirty = !!drafts[p.id];
            const qtyNum = d.qty ?? 0;
            const low = d.mode === 'exact' && qtyNum > 0 && qtyNum <= threshold;
            const thumb = primaryPhotoOf(p);
            return (
              <ResponsiveDataCard key={p.id} className={cn(isDirty && 'bg-brand-50/40')}>
                <div className="flex items-start gap-3">
                  {thumb ? (
                    <img src={thumb.url} alt="" className="w-11 h-11 rounded-lg object-cover border border-neutral-200 shrink-0" />
                  ) : (
                    <div className="w-11 h-11 rounded-lg bg-neutral-100 shrink-0" />
                  )}
                  <div className="min-w-0 flex-1">
                    <p className="font-medium text-sm leading-snug break-words">{productTitle(p)}</p>
                    <p className="text-xs text-neutral-400 mt-0.5 truncate">{p.brand} · <span className="font-mono">{p.code}</span> · {formatNumber(p.wholesalePrice)} ETB</p>
                  </div>
                  <div className="shrink-0">{renderHealth(d.mode, qtyNum, low)}</div>
                </div>
                {p.branchStock.filter((x) => x.quantity > 0).length > 0 && (
                  <p className="text-xs text-neutral-500 break-words">
                    Branches: {p.branchStock.filter((x) => x.quantity > 0).map((x) => `${branches.find((b) => b.id === x.branchId)?.name ?? x.branchId}: ${x.quantity}`).join(', ')}
                  </p>
                )}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1">
                  <select
                    className="input h-9 text-xs"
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
                      className="input h-9 text-sm"
                      type="number"
                      min={0}
                      value={d.qty ?? 0}
                      onChange={(e) => setDraft(p.id, { ...d, qty: Math.max(0, Number(e.target.value)) })}
                      aria-label={`Quantity for ${p.name}`}
                    />
                  ) : (
                    <select
                      className="input h-9 text-xs"
                      value={d.status}
                      onChange={(e) => setDraft(p.id, { ...d, status: e.target.value as Product['status'] })}
                      aria-label={`Availability for ${p.name}`}
                    >
                      <option value="available">Available</option>
                      <option value="sold-out">Sold out</option>
                    </select>
                  )}
                </div>
                <div className="flex justify-end">
                  <button
                    className="btn-primary btn-sm"
                    disabled={!isDirty || savingId === p.id}
                    onClick={() => void save(p)}
                  >
                    <Save size={13} /> {savingId === p.id ? 'Saving...' : 'Save'}
                  </button>
                </div>
              </ResponsiveDataCard>
            );
          })}
          {rows.length === 0 && (
            <p className="text-center text-sm text-neutral-400 py-10 px-4">Nothing matches this filter.</p>
          )}
        </div>

        {/* Desktop table */}
        <div className="hidden md:block">
          <ResponsiveTable>
            <table className="w-full min-w-[780px]">
              <thead className="bg-neutral-50">
                <tr>
                  <th className="table-th">Product</th>
                  <th className="table-th">Brand</th>
                  <th className="table-th">Code</th>
                  <th className="table-th">Owner price</th>
                  <th className="table-th">{branchFilter === 'all' ? 'Total stock' : 'At branch'}</th>
                  <th className="table-th">Branches</th>
                  <th className="table-th">Mode</th>
                  <th className="table-th">Quantity / Status</th>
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
                  const thumb = primaryPhotoOf(p);
                  return (
                    <tr key={p.id} className={cn(isDirty && 'bg-brand-50/40')}>
                      <td className="table-td">
                        <div className="flex items-center gap-3 min-w-0">
                          {thumb ? (
                            <img src={thumb.url} alt="" className="w-9 h-9 rounded-lg object-cover border border-neutral-200 shrink-0" />
                          ) : (
                            <div className="w-9 h-9 rounded-lg bg-neutral-100 shrink-0" />
                          )}
                          <div className="min-w-0">
                            <p className="font-medium truncate max-w-[180px]">{productTitle(p)}</p>
                            <p className="text-xs text-neutral-400">{p.category} · <span className="font-mono">{p.code}</span></p>
                          </div>
                        </div>
                      </td>
                      <td className="table-td"><Badge tone="violet">{p.brand}</Badge></td>
                      <td className="table-td font-mono text-xs">{p.code}</td>
                      <td className="table-td font-semibold">{formatNumber(p.wholesalePrice)}</td>
                      <td className="table-td font-semibold tabular-nums">{branchFilter === 'all' ? p.quantity ?? '—' : branchQtyOf(p)}</td>
                      <td className="table-td max-w-[180px]">
                        {p.branchStock.filter((x) => x.quantity > 0).length === 0 ? (
                          <span className="text-xs text-neutral-400">—</span>
                        ) : (
                          <span className="text-xs text-neutral-600">
                            {p.branchStock
                              .filter((x) => x.quantity > 0)
                              .map((x) => `${branches.find((b) => b.id === x.branchId)?.name ?? x.branchId}: ${x.quantity}`)
                              .join(', ')}
                          </span>
                        )}
                      </td>
                      <td className="table-td">
                        <select
                          className="input h-9 text-xs w-40"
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
                            className="input h-9 w-24 text-sm"
                            type="number"
                            min={0}
                            value={d.qty ?? 0}
                            onChange={(e) => setDraft(p.id, { ...d, qty: Math.max(0, Number(e.target.value)) })}
                            aria-label={`Quantity for ${p.name}`}
                          />
                        ) : (
                          <select
                            className="input h-9 text-xs w-36"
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
                        <button className="btn-primary btn-sm" disabled={!isDirty || savingId === p.id} onClick={() => void save(p)}>
                          <Save size={13} /> {savingId === p.id ? 'Saving...' : 'Save'}
                        </button>
                      </td>
                    </tr>
                  );
                })}
                {rows.length === 0 && (
                  <tr>
                    <td colSpan={10} className="table-td text-center text-neutral-400 py-10">Nothing matches this filter.</td>
                  </tr>
                )}
              </tbody>
            </table>
          </ResponsiveTable>
        </div>
      </SectionCard>
    </div>
  );
}

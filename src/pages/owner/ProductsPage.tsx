import React, { useMemo, useState } from 'react';
import { Layers, LayoutGrid, MapPin, Package, PackageX, Pencil, Plus, Rows3, Trash2, View } from 'lucide-react';
import type { Product } from '@/types';
import { useStore } from '@/lib/store';
import { PageHeader, SearchInput, Select, EmptyState, ResponsiveTable } from '@/components/ui';
import { Badge, AvailabilityBadge } from '@/components/Badges';
import { ConfirmDeleteDialog, Dialog, FormActions } from '@/components/Dialog';
import { ProductOptionsDialog } from '@/components/ProductOptionsDialog';
import { ProductFormDialog } from './ProductForm';
import { cardThumbUrl, matchesProductQuery, productTitle } from '@/lib/product';
import { cn, formatETB, formatDate } from '@/lib/format';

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

export function ProductDetailDialog({ product, onClose, onEdit, onUpdateStock }: { product: Product | null; onClose: () => void; onEdit: (p: Product) => void; onUpdateStock: (p: Product) => void }) {
  const { branches } = useStore();
  if (!product) return null;
  return (
    <Dialog
      open={!!product}
      onClose={onClose}
      title={productTitle(product)}
      description={`${product.code} · Added ${formatDate(product.createdAt)}`}
      wide
      footer={
        <FormActions>
          <button type="button" className="btn-secondary" onClick={onClose}>Close</button>
          {product.stockMode === 'exact' && (
            <button type="button" className="btn-secondary" onClick={() => { onUpdateStock(product); onClose(); }}>
              <MapPin size={15} /> Update stock
            </button>
          )}
          <button type="button" className="btn-primary" onClick={() => { onEdit(product); onClose(); }}>
            <Pencil size={15} /> Edit product
          </button>
        </FormActions>
      }
    >
      <div className="space-y-5">
        {product.photos.length > 0 ? (
          <div className="flex gap-3 overflow-x-auto pb-1">
            {product.photos.map((ph) => (
              <figure key={ph.id} className="shrink-0">
                <img src={ph.url} alt={ph.alt} className="w-40 h-40 sm:w-52 sm:h-52 object-cover rounded-xl border border-edge" decoding="async" />
                <figcaption className="type-caption text-center mt-1">
                  {ph.isMain ? 'Cover photo' : 'Photo'}
                </figcaption>
              </figure>
            ))}
          </div>
        ) : (
          <div className="h-44 rounded-xl bg-surface-muted grid place-items-center text-ink-muted"><Package size={28} /></div>
        )}
        <div className="flex flex-wrap gap-2">
          <Badge tone="gray">Code: <span className="font-mono">{product.code}</span></Badge>
          <AvailabilityBadge status={product.status} />
        </div>
        <p className="text-sm text-ink-secondary leading-relaxed break-words">{product.description}</p>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <div className="rounded-lg bg-surface-muted border border-edge p-3 min-w-0">
            <p className="text-xs text-ink-muted">Owner price</p>
            <p className="font-bold text-ink truncate">{formatETB(product.wholesalePrice)}</p>
          </div>
          <div className="rounded-lg bg-surface-muted border border-edge p-3 min-w-0">
            <p className="text-xs text-ink-muted">Reward points</p>
            <p className="font-bold text-ink">{product.points} pts</p>
          </div>
          <div className="rounded-lg bg-surface-muted border border-edge p-3 min-w-0">
            <p className="text-xs text-ink-muted">Stock mode</p>
            <p className="font-bold text-ink text-sm">{product.stockMode === 'exact' ? 'Exact quantity' : 'Availability only'}</p>
          </div>
          <div className="rounded-lg bg-surface-muted border border-edge p-3 min-w-0">
            <p className="text-xs text-ink-muted">Total stock</p>
            <p className="font-bold text-ink">{product.stockMode === 'exact' ? product.quantity : 'Unknown'}</p>
          </div>
        </div>
        {product.stockMode === 'exact' && product.branchStock.length > 0 && (
          <div>
            <p className="text-xs font-medium text-ink-muted mb-1.5 flex items-center gap-1"><MapPin size={12} /> Stock by branch</p>
            <div className="flex flex-wrap gap-2">
              {product.branchStock.map((bs) => {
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
      </div>
    </Dialog>
  );
}

type StockDialogState = { product: Product; perBranch: Record<string, number> } | null;

export default function ProductsPage() {
  const { products, saveProduct, deleteProduct, updateStock, setBranchQuantity, initialLoading, branches } = useStore();
  const [query, setQuery] = useState('');
  const [status, setStatus] = useState('all');
  const [view, setView] = useState<'grid' | 'table'>('grid');
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<Product | null>(null);
  const [detail, setDetail] = useState<Product | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Product | null>(null);
  const [optionsOpen, setOptionsOpen] = useState(false);
  const [stockTarget, setStockTarget] = useState<StockDialogState>(null);
  const [stockSaving, setStockSaving] = useState(false);

  const filtered = useMemo(
    () =>
      products
        .filter((p) => matchesProductQuery(p, query))
        .filter((p) => (status === 'all' || p.status === status)),
    [products, query, status],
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
            <button type="button" className="btn-secondary flex-1 sm:flex-none" onClick={() => setOptionsOpen(true)}>
              <Layers size={16} /> Packaging options
            </button>
            <button type="button" className="btn-primary flex-1 sm:flex-none" onClick={() => { setEditing(null); setFormOpen(true); }}>
              <Plus size={16} /> Add product
            </button>
          </div>
        }
      />

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:flex lg:flex-wrap gap-2 mb-5">
        <SearchInput value={query} onChange={setQuery} placeholder="Search by product name or code..." className="sm:col-span-2 lg:flex-1" />
        <Select value={status} onChange={setStatus} ariaLabel="Filter by status" options={[{ value: 'all', label: 'All statuses' }, { value: 'available', label: 'Available' }, { value: 'sold-out', label: 'Sold out' }]} />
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
          {filtered.map((p) => (
            <div key={p.id} className="card p-4 flex flex-col hover:border-edge-strong transition-colors">
              <div className="flex gap-3">
                <ProductThumb p={p} size="lg" />
                <div className="min-w-0 flex-1">
                  <ProductIdentity p={p} />
                  <div className="mt-1.5 flex flex-wrap gap-1.5">
                    <AvailabilityBadge status={p.status} />
                    {p.stockMode === 'exact' && p.quantity !== null && p.quantity > 0 && p.quantity <= 2 && (
                      <Badge tone="amber">{p.quantity === 1 ? 'Last piece' : `${p.quantity} left`}</Badge>
                    )}
                  </div>
                </div>
              </div>
              <p className="text-xs text-ink-secondary mt-3 line-clamp-2 leading-relaxed">{p.description}</p>
              <div className="mt-3 pt-3 border-t border-edge grid grid-cols-3 gap-2">
                <div className="min-w-0">
                  <p className="type-caption truncate">Owner price</p>
                  <p className="font-semibold text-sm tabular-nums truncate">{formatETB(p.wholesalePrice)}</p>
                </div>
                <div className="min-w-0">
                  <p className="type-caption truncate">{p.stockMode === 'exact' ? 'In stock' : 'Tracking'}</p>
                  <p className="font-semibold text-sm tabular-nums truncate">{p.stockMode === 'exact' ? `${p.quantity} units` : 'Availability'}</p>
                </div>
                <div className="min-w-0 text-right">
                  <p className="type-caption truncate">Points</p>
                  <p className="font-semibold text-sm tabular-nums truncate">{p.points} pts</p>
                </div>
              </div>
              <div className="mt-3 flex flex-wrap gap-2 justify-end">
                <button className="btn-secondary btn-action flex-1 sm:flex-none" onClick={() => setDetail(p)}>View</button>
                <button className="btn-secondary btn-action flex-1 sm:flex-none" onClick={() => openStock(p)} disabled={p.stockMode !== 'exact'}>Stock</button>
                <button className="btn-secondary btn-action" onClick={() => { setEditing(p); setFormOpen(true); }} aria-label={`Edit ${productTitle(p)}`}><Pencil size={14} /></button>
                <button className="btn-danger btn-action" onClick={() => setDeleteTarget(p)} aria-label={`Delete ${productTitle(p)}`}><Trash2 size={14} /></button>
              </div>
            </div>
          ))}
        </div>
      ) : (
        <div className="card overflow-hidden">
          <ResponsiveTable>
            <table className="w-full min-w-[780px]">
            <thead>
              <tr>
                <th className="table-th">Product</th>
                <th className="table-th">Code</th>
                <th className="table-th">Owner price</th>
                <th className="table-th">Points</th>
                <th className="table-th">Quantity</th>
                <th className="table-th">Status</th>
                <th className="table-th">Created</th>
                <th className="table-th text-right">Actions</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((p) => (
                <tr key={p.id} className="hover:bg-surface-muted/60">
                  <td className="table-td">
                    <button className="flex items-center gap-3 text-left" onClick={() => setDetail(p)}>
                      <ProductThumb p={p} />
                      <ProductIdentity p={p} size="sm" />
                    </button>
                  </td>
                  <td className="table-td font-mono text-xs">{p.code}</td>
                  <td className="table-td font-semibold">{formatETB(p.wholesalePrice)}</td>
                  <td className="table-td">{p.points}</td>
                  <td className="table-td tabular-nums">{p.stockMode === 'exact' ? p.quantity : '?'}</td>
                  <td className="table-td">
                    <AvailabilityBadge status={p.status} />
                    {p.stockMode === 'exact' && p.quantity === 1 && p.status === 'available' && (
                      <Badge tone="amber" className="ml-1">Last piece</Badge>
                    )}
                  </td>
                  <td className="table-td text-sm text-ink-muted">{formatDate(p.createdAt)}</td>
                  <td className="table-td text-right">
                    <div className="flex gap-1 justify-end">
                      <button className="btn-ghost btn-sm" onClick={() => setDetail(p)} aria-label="View"><View size={14} /></button>
                      <button className="btn-ghost btn-sm" onClick={() => openStock(p)} disabled={p.stockMode !== 'exact'} aria-label="Update stock"><Package size={14} /></button>
                      <button className="btn-ghost btn-sm" onClick={() => { setEditing(p); setFormOpen(true); }} aria-label="Edit"><Pencil size={14} /></button>
                      <button className="btn-ghost btn-sm text-danger hover:bg-danger-soft" onClick={() => setDeleteTarget(p)} aria-label="Delete"><Trash2 size={14} /></button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          </ResponsiveTable>
        </div>
      )}

      <ProductOptionsDialog open={optionsOpen} onClose={() => setOptionsOpen(false)} />
      <ProductFormDialog open={formOpen} onClose={() => setFormOpen(false)} initial={editing} onSave={saveProduct} />
      <ProductDetailDialog product={detail} onClose={() => setDetail(null)} onEdit={(p) => { setEditing(p); setFormOpen(true); }} onUpdateStock={openStock} />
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

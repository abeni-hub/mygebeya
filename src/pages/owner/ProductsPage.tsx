import React, { useMemo, useState } from 'react';
import { LayoutGrid, MapPin, Package, PackageX, Pencil, Plus, Rows3, Trash2, View } from 'lucide-react';
import type { Product } from '@/types';
import { PRODUCT_CATEGORIES } from '@/types';
import { useStore } from '@/lib/store';
import { PageHeader, SearchInput, Select, EmptyState, ResponsiveTable } from '@/components/ui';
import { Badge, AvailabilityBadge } from '@/components/Badges';
import { ConfirmDeleteDialog, Dialog, FormActions } from '@/components/Dialog';
import { ProductFormDialog } from './ProductForm';
import { brandList, matchesProductQuery, primaryPhotoOf, productSubtitle, productTitle } from '@/lib/product';
import { cn, formatETB, formatDate } from '@/lib/format';

function ProductThumb({ p, size = 'md' }: { p: Product; size?: 'md' | 'lg' }) {
  const cls = size === 'lg' ? 'w-14 h-14' : 'w-10 h-10';
  const primary = primaryPhotoOf(p);
  if (!primary) {
    return <div className={cn(cls, 'rounded-lg bg-neutral-100 grid place-items-center text-neutral-400 shrink-0')}><Package size={16} /></div>;
  }
  return <img src={primary.url} alt={primary.alt} className={cn(cls, 'rounded-lg object-cover border border-neutral-200 shrink-0')} />;
}

function ProductIdentity({ p, size = 'md' }: { p: Product; size?: 'md' | 'sm' }) {
  return (
    <div className="min-w-0">
      <p className={cn('font-semibold leading-snug truncate', size === 'sm' ? 'text-sm' : 'text-base')}>{productTitle(p)}</p>
      {productSubtitle(p) && <p className="text-xs text-neutral-500 truncate">{productSubtitle(p)}</p>}
      <p className="text-[11px] text-neutral-400 font-mono mt-0.5">{p.code}</p>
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
      description={`${product.brand} · ${product.category} · Added ${formatDate(product.createdAt)}`}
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
                <img src={ph.url} alt={ph.alt} className="w-40 h-40 sm:w-52 sm:h-52 object-cover rounded-xl border border-neutral-200" />
                <figcaption className="text-[11px] text-neutral-400 text-center mt-1">
                  {ph.angle || 'Photo'}{ph.isMain ? ' · Primary' : ''}
                </figcaption>
              </figure>
            ))}
          </div>
        ) : (
          <div className="h-44 rounded-xl bg-neutral-100 grid place-items-center text-neutral-400"><Package size={28} /></div>
        )}
        <div className="flex flex-wrap gap-2">
          <Badge tone="violet">{product.brand}</Badge>
          {product.model && <Badge tone="blue">Model: {product.model}</Badge>}
          {product.variant && <Badge tone="gray">Variant: {product.variant}</Badge>}
          <Badge tone="gray">Code: <span className="font-mono">{product.code}</span></Badge>
          {product.barcode && <Badge tone="gray">Barcode: <span className="font-mono">{product.barcode}</span></Badge>}
        </div>
        <p className="text-sm text-neutral-600 leading-relaxed break-words">{product.description}</p>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <div className="rounded-lg bg-neutral-50 border border-neutral-100 p-3 min-w-0">
            <p className="text-xs text-neutral-500">Owner price</p>
            <p className="font-bold truncate">{formatETB(product.wholesalePrice)}</p>
          </div>
          <div className="rounded-lg bg-neutral-50 border border-neutral-100 p-3 min-w-0">
            <p className="text-xs text-neutral-500">Reward points</p>
            <p className="font-bold">{product.points} pts</p>
          </div>
          <div className="rounded-lg bg-neutral-50 border border-neutral-100 p-3 min-w-0">
            <p className="text-xs text-neutral-500">Stock mode</p>
            <p className="font-bold text-sm">{product.stockMode === 'exact' ? 'Exact quantity' : 'Availability only'}</p>
          </div>
          <div className="rounded-lg bg-neutral-50 border border-neutral-100 p-3 min-w-0">
            <p className="text-xs text-neutral-500">Total stock</p>
            <p className="font-bold">{product.stockMode === 'exact' ? product.quantity : 'Unknown'}</p>
          </div>
        </div>
        {product.stockMode === 'exact' && product.branchStock.length > 0 && (
          <div>
            <p className="text-xs font-medium text-neutral-500 mb-1.5 flex items-center gap-1"><MapPin size={12} /> Stock by branch</p>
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
  const [category, setCategory] = useState('all');
  const [brand, setBrand] = useState('all');
  const [status, setStatus] = useState('all');
  const [view, setView] = useState<'grid' | 'table'>('grid');
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<Product | null>(null);
  const [detail, setDetail] = useState<Product | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Product | null>(null);
  const [stockTarget, setStockTarget] = useState<StockDialogState>(null);
  const [stockSaving, setStockSaving] = useState(false);

  const brands = useMemo(() => brandList(products), [products]);

  const filtered = useMemo(
    () =>
      products
        .filter((p) => matchesProductQuery(p, query))
        .filter((p) => (category === 'all' || p.category === category))
        .filter((p) => (brand === 'all' || p.brand === brand))
        .filter((p) => (status === 'all' || p.status === status)),
    [products, query, category, brand, status],
  );

  const openStock = (p: Product) =>
    setStockTarget({
      product: p,
      perBranch: Object.fromEntries(branches.map((b) => [b.id, p.branchStock.find((x) => x.branchId === b.id)?.quantity ?? 0])),
    });

  if (initialLoading) {
    return (
      <div className="space-y-4">
        <PageHeader title="Products" description="Manage every brand, model, variant and listing." />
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
        description={`${products.length} separate product listings across ${brands.length} brands`}
        actions={
          <button className="btn-primary" onClick={() => { setEditing(null); setFormOpen(true); }}>
            <Plus size={16} /> Add product
          </button>
        }
      />

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:flex lg:flex-wrap gap-2 mb-5">
        <SearchInput value={query} onChange={setQuery} placeholder="Search by brand, model, name or product code..." className="sm:col-span-2 lg:flex-1" />
        <Select value={category} onChange={setCategory} ariaLabel="Filter by category" options={[{ value: 'all', label: 'All categories' }, ...PRODUCT_CATEGORIES.map((c) => ({ value: c, label: c }))]} />
        <Select value={brand} onChange={setBrand} ariaLabel="Filter by brand" options={[{ value: 'all', label: 'All brands' }, ...brands.map((b) => ({ value: b, label: b }))]} />
        <Select value={status} onChange={setStatus} ariaLabel="Filter by status" options={[{ value: 'all', label: 'All statuses' }, { value: 'available', label: 'Available' }, { value: 'sold-out', label: 'Sold out' }]} />
        <div className="flex rounded-lg border border-neutral-300 bg-white p-1 w-fit">
          <button type="button" className={cn('px-2.5 h-8 rounded-md', view === 'grid' ? 'bg-brand-600 text-white' : 'text-neutral-500 hover:text-neutral-800')} onClick={() => setView('grid')} aria-label="Grid view"><LayoutGrid size={16} /></button>
          <button type="button" className={cn('px-2.5 h-8 rounded-md', view === 'table' ? 'bg-brand-600 text-white' : 'text-neutral-500 hover:text-neutral-800')} onClick={() => setView('table')} aria-label="Table view"><Rows3 size={16} /></button>
        </div>
      </div>

      {filtered.length === 0 ? (
        <div className="card">
          <EmptyState
            icon={<Package size={28} />}
            title="No products match"
            description="Search matches brand, model, product name, variant and product code. Try a different term or clear the filters."
          />
        </div>
      ) : view === 'grid' ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-4">
          {filtered.map((p) => (
            <div key={p.id} className="card p-4 flex flex-col hover:shadow-pop transition-shadow">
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
              <p className="text-xs text-neutral-500 mt-3 line-clamp-2 leading-relaxed">{p.description}</p>
              <div className="mt-3 pt-3 border-t border-neutral-100 grid grid-cols-3 gap-2">
                <div className="min-w-0">
                  <p className="text-[11px] text-neutral-400 truncate">Owner price</p>
                  <p className="font-bold text-sm truncate">{formatETB(p.wholesalePrice)}</p>
                </div>
                <div className="min-w-0">
                  <p className="text-[11px] text-neutral-400 truncate">{p.stockMode === 'exact' ? 'In stock' : 'Tracking'}</p>
                  <p className="font-bold text-sm truncate">{p.stockMode === 'exact' ? `${p.quantity} units` : 'Availability'}</p>
                </div>
                <div className="min-w-0 text-right">
                  <p className="text-[11px] text-neutral-400 truncate">Points</p>
                  <p className="font-bold text-sm truncate">{p.points} pts</p>
                </div>
              </div>
              <div className="mt-3 flex flex-wrap gap-1.5 justify-end">
                <button className="btn-ghost btn-sm" onClick={() => setDetail(p)}>View</button>
                <button className="btn-ghost btn-sm" onClick={() => openStock(p)} disabled={p.stockMode !== 'exact'}>Stock</button>
                <button className="btn-ghost btn-sm" onClick={() => { setEditing(p); setFormOpen(true); }} aria-label={`Edit ${productTitle(p)}`}><Pencil size={14} /></button>
                <button className="btn-ghost btn-sm text-red-600 hover:bg-red-50" onClick={() => setDeleteTarget(p)} aria-label={`Delete ${productTitle(p)}`}><Trash2 size={14} /></button>
              </div>
            </div>
          ))}
        </div>
      ) : (
        <div className="card overflow-hidden">
          <ResponsiveTable>
            <table className="w-full min-w-[900px]">
            <thead className="bg-neutral-50">
              <tr>
                <th className="table-th">Product</th>
                <th className="table-th">Brand</th>
                <th className="table-th">Variant</th>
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
                <tr key={p.id} className="hover:bg-neutral-50/60">
                  <td className="table-td">
                    <button className="flex items-center gap-3 text-left" onClick={() => setDetail(p)}>
                      <ProductThumb p={p} />
                      <ProductIdentity p={p} size="sm" />
                    </button>
                  </td>
                  <td className="table-td"><Badge tone="violet">{p.brand}</Badge></td>
                  <td className="table-td text-sm text-neutral-600">{p.variant || '—'}</td>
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
                  <td className="table-td text-sm text-neutral-500">{formatDate(p.createdAt)}</td>
                  <td className="table-td text-right">
                    <div className="flex gap-1 justify-end">
                      <button className="btn-ghost btn-sm" onClick={() => setDetail(p)} aria-label="View"><View size={14} /></button>
                      <button className="btn-ghost btn-sm" onClick={() => openStock(p)} disabled={p.stockMode !== 'exact'} aria-label="Update stock"><Package size={14} /></button>
                      <button className="btn-ghost btn-sm" onClick={() => { setEditing(p); setFormOpen(true); }} aria-label="Edit"><Pencil size={14} /></button>
                      <button className="btn-ghost btn-sm text-red-600 hover:bg-red-50" onClick={() => setDeleteTarget(p)} aria-label="Delete"><Trash2 size={14} /></button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          </ResponsiveTable>
        </div>
      )}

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
        title="Update stock"
        description={stockTarget ? `${productTitle(stockTarget.product)}${stockTarget.product.variant ? ` — ${stockTarget.product.variant}` : ''} · ${stockTarget.product.code}` : ''}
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
                    <span className="text-sm text-neutral-600 flex-1 min-w-0 truncate">{b.name}</span>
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
            <p className="text-xs text-neutral-400">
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

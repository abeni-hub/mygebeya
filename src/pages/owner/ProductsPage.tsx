import React, { useMemo, useState } from 'react';
import { LayoutGrid, MapPin, Package, PackageX, Pencil, Plus, Rows3, Trash2, View } from 'lucide-react';
import type { Product } from '@/types';
import { PRODUCT_CATEGORIES } from '@/types';
import { useStore } from '@/lib/store';
import { PageHeader, SearchInput, Select, EmptyState } from '@/components/ui';
import { Badge, AvailabilityBadge } from '@/components/Badges';
import { Dialog } from '@/components/Dialog';
import { ProductFormDialog } from './ProductForm';
import { brandList, matchesProductQuery, productSubtitle, productTitle } from '@/lib/product';
import { cn, formatETB, formatDate } from '@/lib/format';

function ProductThumb({ p, size = 'md' }: { p: Product; size?: 'md' | 'lg' }) {
  const cls = size === 'lg' ? 'w-14 h-14' : 'w-10 h-10';
  if (p.photos.length === 0) {
    return <div className={cn(cls, 'rounded-lg bg-neutral-100 grid place-items-center text-neutral-400 shrink-0')}><Package size={16} /></div>;
  }
  return <img src={p.photos[0].url} alt={p.photos[0].alt} className={cn(cls, 'rounded-lg object-cover border border-neutral-200 shrink-0')} />;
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
    <Dialog open={!!product} onClose={onClose} title={productTitle(product)} description={`${product.brand} · ${product.category} · Added ${formatDate(product.createdAt)}`} wide>
      <div className="space-y-5">
        {product.photos.length > 0 ? (
          <div className="flex gap-3 overflow-x-auto no-scrollbar pb-1">
            {product.photos.map((ph) => (
              <figure key={ph.id} className="shrink-0">
                <img src={ph.url} alt={ph.alt} className="w-52 h-52 object-cover rounded-xl border border-neutral-200" />
                {ph.angle && <figcaption className="text-[11px] text-neutral-400 text-center mt-1">{ph.angle}</figcaption>}
              </figure>
            ))}
          </div>
        ) : (
          <div className="h-48 rounded-xl bg-neutral-100 grid place-items-center text-neutral-400"><Package size={28} /></div>
        )}
        <div className="flex flex-wrap gap-2">
          <Badge tone="violet">{product.brand}</Badge>
          {product.model && <Badge tone="blue">Model: {product.model}</Badge>}
          {product.variant && <Badge tone="gray">Variant: {product.variant}</Badge>}
          <Badge tone="gray">Code: <span className="font-mono">{product.code}</span></Badge>
          {product.barcode && <Badge tone="gray">Barcode: <span className="font-mono">{product.barcode}</span></Badge>}
        </div>
        <p className="text-sm text-neutral-600 leading-relaxed">{product.description}</p>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <div className="rounded-lg bg-neutral-50 border border-neutral-100 p-3">
            <p className="text-xs text-neutral-500">Owner price</p>
            <p className="font-bold">{formatETB(product.wholesalePrice)}</p>
          </div>
          <div className="rounded-lg bg-neutral-50 border border-neutral-100 p-3">
            <p className="text-xs text-neutral-500">Reward points</p>
            <p className="font-bold">{product.points} pts</p>
          </div>
          <div className="rounded-lg bg-neutral-50 border border-neutral-100 p-3">
            <p className="text-xs text-neutral-500">Stock mode</p>
            <p className="font-bold text-sm">{product.stockMode === 'exact' ? 'Exact quantity' : 'Availability only'}</p>
          </div>
          <div className="rounded-lg bg-neutral-50 border border-neutral-100 p-3">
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
        <div className="flex justify-end gap-2">
          <button className="btn-secondary" onClick={onClose}>Close</button>
          {product.stockMode === 'exact' && (
            <button className="btn-secondary" onClick={() => { onUpdateStock(product); onClose(); }}>
              <MapPin size={15} /> Update stock
            </button>
          )}
          <button className="btn-primary" onClick={() => { onEdit(product); onClose(); }}>
            <Pencil size={15} /> Edit product
          </button>
        </div>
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

      <div className="flex flex-col lg:flex-row gap-2 mb-5">
        <SearchInput value={query} onChange={setQuery} placeholder="Search by brand, model, name or product code..." className="flex-1" />
        <Select value={category} onChange={setCategory} ariaLabel="Filter by category" options={[{ value: 'all', label: 'All categories' }, ...PRODUCT_CATEGORIES.map((c) => ({ value: c, label: c }))]} />
        <Select value={brand} onChange={setBrand} ariaLabel="Filter by brand" options={[{ value: 'all', label: 'All brands' }, ...brands.map((b) => ({ value: b, label: b }))]} />
        <Select value={status} onChange={setStatus} ariaLabel="Filter by status" options={[{ value: 'all', label: 'All statuses' }, { value: 'available', label: 'Available' }, { value: 'sold-out', label: 'Sold out' }]} />
        <div className="flex rounded-lg border border-neutral-300 bg-white p-1 self-start">
          <button className={cn('px-2.5 h-8 rounded-md', view === 'grid' ? 'bg-brand-600 text-white' : 'text-neutral-500 hover:text-neutral-800')} onClick={() => setView('grid')} aria-label="Grid view"><LayoutGrid size={16} /></button>
          <button className={cn('px-2.5 h-8 rounded-md', view === 'table' ? 'bg-brand-600 text-white' : 'text-neutral-500 hover:text-neutral-800')} onClick={() => setView('table')} aria-label="Table view"><Rows3 size={16} /></button>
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
              <div className="mt-3 pt-3 border-t border-neutral-100 flex items-center justify-between gap-2">
                <div>
                  <p className="text-[11px] text-neutral-400">Owner price</p>
                  <p className="font-bold text-sm">{formatETB(p.wholesalePrice)}</p>
                </div>
                <div>
                  <p className="text-[11px] text-neutral-400">{p.stockMode === 'exact' ? 'In stock' : 'Tracking'}</p>
                  <p className="font-bold text-sm">{p.stockMode === 'exact' ? `${p.quantity} units` : 'Availability only'}</p>
                </div>
                <div>
                  <p className="text-[11px] text-neutral-400">Points</p>
                  <p className="font-bold text-sm">{p.points} pts</p>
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
        <div className="card overflow-x-auto">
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
        </div>
      )}

      <ProductFormDialog open={formOpen} onClose={() => setFormOpen(false)} initial={editing} onSave={saveProduct} />
      <ProductDetailDialog product={detail} onClose={() => setDetail(null)} onEdit={(p) => { setEditing(p); setFormOpen(true); }} onUpdateStock={openStock} />
      <Dialog open={!!deleteTarget} onClose={() => setDeleteTarget(null)} title="Delete product" description={`Remove "${deleteTarget ? productTitle(deleteTarget) : ''}" from the catalog? This cannot be undone in the demo.`}>
        <div className="flex justify-end gap-2">
          <button className="btn-secondary" onClick={() => setDeleteTarget(null)}>Cancel</button>
          <button className="btn-danger" onClick={() => { if (deleteTarget) deleteProduct(deleteTarget.id); setDeleteTarget(null); }}>
            <Trash2 size={15} /> Delete
          </button>
        </div>
      </Dialog>

      {/* Quick stock update / mark sold out */}
      <Dialog
        open={!!stockTarget}
        onClose={() => setStockTarget(null)}
        title="Update stock"
        description={stockTarget ? `${productTitle(stockTarget.product)}${stockTarget.product.variant ? ` — ${stockTarget.product.variant}` : ''} · ${stockTarget.product.code}` : ''}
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
              className="btn-danger w-full"
              onClick={() => {
                branches.forEach((b) => setBranchQuantity(stockTarget.product.id, b.id, 0));
                updateStock(stockTarget.product.id, 'exact', 0, 'sold-out');
                setStockTarget(null);
              }}
            >
              <PackageX size={15} /> Mark sold out (all branches)
            </button>
            <div className="flex justify-end gap-2 pt-2 border-t border-neutral-100">
              <button className="btn-secondary" onClick={() => setStockTarget(null)}>Cancel</button>
              <button
                className="btn-primary"
                onClick={() => {
                  branches.forEach((b) => setBranchQuantity(stockTarget.product.id, b.id, stockTarget.perBranch[b.id] ?? 0));
                  setStockTarget(null);
                }}
              >
                Save stock
              </button>
            </div>
          </div>
        )}
      </Dialog>
    </div>
  );
}

import { useMemo, useState } from 'react';
import {
  ArrowDownLeft,
  ArrowUpRight,
  CheckCircle2,
  ClipboardList,
  MapPin,
  PackageCheck,
  Phone,
  Plus,
  Truck,
  XCircle,
} from 'lucide-react';
import { useStore } from '@/lib/store';
import { PageHeader, SectionCard, StatCard, SearchInput } from '@/components/ui';
import { ConfirmDeleteDialog, Dialog, Field, FormActions } from '@/components/Dialog';
import { Badge } from '@/components/Badges';
import { cn, formatDateTime, relativeTime, uid } from '@/lib/format';
import { productTitle, productSubtitle } from '@/lib/product';
import type { Branch, StockTransfer } from '@/types';

function TransferBadge({ status }: { status: StockTransfer['status'] }) {
  const tone = status === 'received' ? 'green' : status === 'pending' ? 'amber' : status === 'approved' ? 'blue' : 'gray';
  return <Badge tone={tone}>{status}</Badge>;
}

function MovementBadge({ kind }: { kind: string }) {
  const tone = kind === 'arrival' ? 'green' : kind === 'sale' ? 'blue' : kind === 'adjustment' ? 'red' : kind === 'return' ? 'violet' : 'gray';
  return <Badge tone={tone}>{kind.replace('-', ' ')}</Badge>;
}

export default function BranchesPage() {
  const store = useStore();
  const { products, branches, movements, transfers, role, settings, currentBranchId, saveBranch, setBranchActive, recordArrival, requestTransfer, setTransferStatus } = store;

  const [tab, setTab] = useState<'branches' | 'transfers' | 'history'>('branches');
  const [search, setSearch] = useState('');
  const [branchDialog, setBranchDialog] = useState<Branch | null>(null);
  const [branchStatusTarget, setBranchStatusTarget] = useState<Branch | null>(null);
  const [arrivalFor, setArrivalFor] = useState<string | null>(null);
  const [transferFrom, setTransferFrom] = useState<string | null>(null);
  const [busyTransferId, setBusyTransferId] = useState<string | null>(null);

  const branchStock = useMemo(() => {
    const map = new Map<string, { units: number; listings: number; low: number }>();
    branches.forEach((b) => map.set(b.id, { units: 0, listings: 0, low: 0 }));
    products.forEach((p) => {
      if (p.stockMode !== 'exact') return;
      p.branchStock.forEach((bs) => {
        const entry = map.get(bs.branchId);
        if (!entry) return;
        entry.units += bs.quantity;
        if (bs.quantity > 0) entry.listings += 1;
        if (bs.quantity > 0 && bs.quantity <= settings.lowStockThreshold) entry.low += 1;
      });
    });
    return map;
  }, [branches, products, settings.lowStockThreshold]);

  const pendingTransfers = transfers.filter((t) => t.status === 'pending');
  const todayIso = new Date().toISOString().slice(0, 10);
  const arrivalsToday = movements.filter((m) => m.kind === 'arrival' && m.createdAt.slice(0, 10) === todayIso);
  const history = useMemo(() => {
    let list = movements;
    if (search.trim()) {
      const q = search.toLowerCase();
      list = list.filter((m) => {
        const p = products.find((x) => x.id === m.productId);
        return (p ? productTitle(p).toLowerCase().includes(q) || p.code.toLowerCase().includes(q) : false) || m.note.toLowerCase().includes(q);
      });
    }
    return list.slice(0, 60);
  }, [movements, products, search]);

  return (
    <div>
      <PageHeader
        title="Branches & Stock"
        description="Per-branch balances, stock transfers between branches, and the full movement history."
        actions={
          <div className="flex flex-wrap gap-2">
            <button className="btn-secondary" onClick={() => setBranchDialog({ id: '', name: '', area: '', phone: '', staffName: '', active: true, createdAt: new Date().toISOString().slice(0, 10) })}>
              <Plus size={16} /> Add branch
            </button>
            <button className="btn-primary" onClick={() => setTransferFrom(branches[0]?.id ?? null)}>
              <Truck size={16} /> New transfer
            </button>
          </div>
        }
      />

      <div className="grid grid-cols-2 xl:grid-cols-4 gap-4 mb-6">
        <StatCard label="Branches" value={branches.filter((b) => b.active).length} sub={`${branches.length} total`} icon={<MapPin size={18} />} />
        <StatCard label="Arrivals today" value={arrivalsToday.length} sub="Movements logged" icon={<PackageCheck size={18} />} tone="good" />
        <StatCard label="Pending transfers" value={pendingTransfers.length} sub="Awaiting action" icon={<Truck size={18} />} tone={pendingTransfers.length ? 'warn' : 'good'} />
        <StatCard label="Stock movements" value={movements.length} sub="All time" icon={<ClipboardList size={18} />} />
      </div>

      <div className="flex gap-1 mb-5 border-b border-neutral-200 overflow-x-auto">
        {(['branches', 'transfers', 'history'] as const).map((t) => (
          <button
            key={t}
            className={cn(
              'px-4 py-2.5 text-sm font-medium capitalize whitespace-nowrap border-b-2 -mb-px transition-colors',
              tab === t ? 'border-brand-600 text-brand-800' : 'border-transparent text-neutral-500 hover:text-neutral-800',
            )}
            onClick={() => setTab(t)}
          >
            {t === 'branches' ? 'Branches' : t === 'transfers' ? `Transfers (${transfers.length})` : 'Movement history'}
          </button>
        ))}
      </div>

      {tab === 'branches' && (
        <div className="grid md:grid-cols-2 xl:grid-cols-3 gap-4">
          {branches.map((b) => {
            const stock = branchStock.get(b.id) ?? { units: 0, listings: 0, low: 0 };
            const branchProducts = products.filter((p) => p.stockMode === 'exact' && p.branchStock.some((x) => x.branchId === b.id && x.quantity > 0));
            return (
              <SectionCard
                key={b.id}
                title={b.name}
                description={b.area}
                className={cn(role === 'branch-staff' && currentBranchId === b.id && 'ring-2 ring-brand-500')}
              >
                <div className="space-y-3">
                  <div className="flex items-center gap-4 text-sm">
                    <div>
                      <p className="font-semibold text-lg">{stock.units}</p>
                      <p className="text-[11px] text-neutral-400">units in stock</p>
                    </div>
                    <div>
                      <p className="font-semibold text-lg">{stock.listings}</p>
                      <p className="text-[11px] text-neutral-400">listings stocked</p>
                    </div>
                    <div className="ml-auto">
                      <Badge tone={b.active ? 'green' : 'gray'}>{b.active ? 'Active' : 'Inactive'}</Badge>
                    </div>
                  </div>

                  <div className="text-xs text-neutral-500 space-y-1">
                    <p className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5"><Phone size={12} className="shrink-0" /> {b.phone || '—'} · Staff: {b.staffName || '—'}</p>
                    {stock.low > 0 && (
                      <p className="text-amber-700 flex items-center gap-1.5">
                        <ArrowUpRight size={12} /> {stock.low} listing{stock.low > 1 ? 's' : ''} low at this branch
                      </p>
                    )}
                  </div>

                  {branchProducts.length > 0 && (
                    <details className="group">
                      <summary className="text-xs font-medium text-brand-700 cursor-pointer select-none">View stocked products ({branchProducts.length})</summary>
                      <ul className="mt-2 space-y-1">
                        {branchProducts.slice(0, 6).map((p) => {
                          const qty = p.branchStock.find((x) => x.branchId === b.id)?.quantity ?? 0;
                          return (
                            <li key={p.id} className="flex items-center justify-between text-xs bg-neutral-50 rounded-md px-2.5 py-1.5">
                              <span className="truncate">{productTitle(p)}</span>
                              <span className="font-semibold ml-2">{qty}</span>
                            </li>
                          );
                        })}
                        {branchProducts.length > 6 && <li className="text-[11px] text-neutral-400 px-2.5">+ {branchProducts.length - 6} more</li>}
                      </ul>
                    </details>
                  )}

                  <div className="flex gap-2 pt-1">
                    <button className="btn-secondary btn-sm flex-1" onClick={() => setArrivalFor(b.id)}>
                      <PackageCheck size={14} /> Arrival
                    </button>
                    <button className="btn-secondary btn-sm flex-1" onClick={() => setTransferFrom(b.id)}>
                      <Truck size={14} /> Transfer
                    </button>
                  </div>

                  {role === 'owner' && (
                    <div className="flex gap-2">
                      <button className="btn-ghost btn-sm flex-1" onClick={() => setBranchDialog(b)}>Edit</button>
                      <button className="btn-ghost btn-sm flex-1 text-red-600" onClick={() => setBranchStatusTarget(b)}>
                        {b.active ? 'Deactivate' : 'Activate'}
                      </button>
                    </div>
                  )}
                </div>
              </SectionCard>
            );
          })}
        </div>
      )}

      {tab === 'transfers' && (
        <div className="space-y-3">
          {transfers.map((t) => {
            const product = products.find((p) => p.id === t.productId);
            const from = branches.find((b) => b.id === t.fromBranchId);
            const to = branches.find((b) => b.id === t.toBranchId);
            return (
              <div key={t.id} className="card p-4 sm:p-5">
                <div className="flex flex-wrap items-start gap-3">
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-mono text-xs text-neutral-400">{t.id}</span>
                      <TransferBadge status={t.status} />
                    </div>
                    <p className="text-sm font-medium mt-1">
                      {product ? productTitle(product) : 'Unknown product'}{' '}
                      <span className="text-neutral-400 font-normal">{product ? productSubtitle(product) : ''}</span>
                    </p>
                    <p className="text-sm text-neutral-500 mt-0.5 flex items-center gap-1.5 flex-wrap">
                      <span>{from?.name}</span>
                      <ArrowUpRight size={14} className="text-neutral-400" />
                      <ArrowDownLeft size={14} className="text-neutral-400" />
                      <span>{to?.name}</span>
                      <span className="text-neutral-300">·</span>
                      <span className="font-medium text-neutral-700">{t.quantity} unit{t.quantity > 1 ? 's' : ''}</span>
                    </p>
                    {t.note && <p className="text-xs text-neutral-400 mt-1">{t.note}</p>}
                  </div>
                  <div className="flex flex-col items-start sm:items-end gap-2 sm:w-56 w-full">
                    <p className="text-[11px] text-neutral-400">
                      {t.status === 'received' && t.receivedAt ? `Received ${relativeTime(t.receivedAt)}` : `Requested ${relativeTime(t.createdAt)}`}
                    </p>
                    {t.status === 'pending' && (
                      <div className="flex gap-2 w-full">
                        <button
                          className="btn-secondary btn-sm flex-1"
                          disabled={busyTransferId === t.id}
                          onClick={async () => {
                            setBusyTransferId(t.id);
                            try { await setTransferStatus(t.id, 'approved'); } catch { /* toast handled by store */ } finally { setBusyTransferId(null); }
                          }}
                        >
                          <CheckCircle2 size={14} /> Approve
                        </button>
                        <button
                          className="btn-ghost btn-sm text-red-600"
                          disabled={busyTransferId === t.id}
                          aria-label="Cancel transfer"
                          onClick={async () => {
                            setBusyTransferId(t.id);
                            try { await setTransferStatus(t.id, 'cancelled'); } catch { /* toast handled by store */ } finally { setBusyTransferId(null); }
                          }}
                        >
                          <XCircle size={14} />
                        </button>
                      </div>
                    )}
                    {t.status === 'approved' && (
                      <button
                        className="btn-primary btn-sm w-full"
                        disabled={busyTransferId === t.id}
                        onClick={async () => {
                          setBusyTransferId(t.id);
                          try { await setTransferStatus(t.id, 'received'); } catch { /* toast handled by store */ } finally { setBusyTransferId(null); }
                        }}
                      >
                        <CheckCircle2 size={14} /> Confirm receipt
                      </button>
                    )}
                    {t.status === 'received' && <Badge tone="green"><CheckCircle2 size={12} /> Stock moved</Badge>}
                  </div>
                </div>
              </div>
            );
          })}
          {transfers.length === 0 && (
            <div className="card p-10 text-center text-sm text-neutral-400">No transfers yet. Start one from any branch card.</div>
          )}
        </div>
      )}

      {tab === 'history' && (
        <SectionCard title="Movement history" description="Every arrival, transfer, sale, adjustment and return — newest first.">
          <div className="mb-3">
            <SearchInput value={search} onChange={setSearch} placeholder="Search by product, code or note..." />
          </div>
          <ul className="divide-y divide-neutral-100">
            {history.map((m) => {
              const product = products.find((p) => p.id === m.productId);
              const branch = branches.find((b) => b.id === m.branchId);
              return (
                <li key={m.id} className="py-3 flex items-start gap-3">
                  <span
                    className={cn(
                      'mt-0.5 w-8 h-8 rounded-lg grid place-items-center shrink-0',
                      m.quantity >= 0 ? 'bg-brand-50 text-brand-700' : 'bg-red-50 text-red-600',
                    )}
                  >
                    {m.quantity >= 0 ? <ArrowDownLeft size={15} /> : <ArrowUpRight size={15} />}
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-medium truncate">
                      {product ? productTitle(product) : 'Unknown product'}
                      <span className="font-normal text-neutral-400"> · {product?.code}</span>
                    </p>
                    <p className="text-xs text-neutral-500">
                      <MovementBadge kind={m.kind} />{' '}
                      {m.branchId ? `at ${branch?.name ?? 'branch'}` : 'no branch'} · {m.quantity >= 0 ? '+' : ''}{m.quantity} · by {m.recordedBy}
                    </p>
                    {m.note && <p className="text-xs text-neutral-400 mt-0.5">{m.note}</p>}
                  </div>
                  <p className="text-[11px] text-neutral-400 whitespace-nowrap" title={formatDateTime(m.createdAt)}>
                    {relativeTime(m.createdAt)}
                  </p>
                </li>
              );
            })}
          </ul>
          {history.length === 0 && <p className="py-8 text-center text-sm text-neutral-400">No movements match your search.</p>}
        </SectionCard>
      )}

      {/* Add / edit branch */}
      {branchDialog && (
        <BranchDialog
          initial={branchDialog}
          onClose={() => setBranchDialog(null)}
          onSave={async (b) => {
            await saveBranch(b);
            setBranchDialog(null);
          }}
        />
      )}

      <ConfirmDeleteDialog
        open={!!branchStatusTarget}
        onClose={() => setBranchStatusTarget(null)}
        title={branchStatusTarget?.active ? 'Deactivate branch' : 'Activate branch'}
        description={
          branchStatusTarget?.active
            ? `Deactivate "${branchStatusTarget.name}"? Existing stock and movement history remain preserved.`
            : `Reactivate "${branchStatusTarget?.name ?? ''}" for new stock arrivals and transfers?`
        }
        confirmLabel={branchStatusTarget?.active ? 'Deactivate' : 'Activate'}
        tone={branchStatusTarget?.active ? 'danger' : 'primary'}
        onConfirm={async () => {
          if (branchStatusTarget) await setBranchActive(branchStatusTarget.id, !branchStatusTarget.active);
        }}
      />

      {/* Record arrival */}
      {arrivalFor && (
        <ArrivalDialog
          branchId={arrivalFor}
          branches={branches}
          products={products.map((p) => ({ id: p.id, code: p.code, label: `${productTitle(p)}${p.variant ? ` (${p.variant})` : ''} — ${p.code}` }))}
          onClose={() => setArrivalFor(null)}
          onSubmit={async (input) => {
            await recordArrival(input);
            setArrivalFor(null);
            setTab('history');
          }}
        />
      )}

      {/* New transfer */}
      {transferFrom && (
        <TransferDialog
          fromBranchId={transferFrom}
          branches={branches}
          products={products.map((p) => ({ id: p.id, code: p.code, label: `${productTitle(p)}${p.variant ? ` (${p.variant})` : ''} — ${p.code}` }))}
          onClose={() => setTransferFrom(null)}
          onSubmit={async (input) => {
            await requestTransfer(input);
            setTransferFrom(null);
            setTab('transfers');
          }}
        />
      )}
    </div>
  );
}

function BranchDialog({ initial, onClose, onSave }: { initial: Branch; onClose: () => void; onSave: (b: Branch) => Promise<void> | void }) {
  const isNew = !initial.id;
  const [form, setForm] = useState(initial);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const set = <K extends keyof Branch>(k: K, v: Branch[K]) => setForm((f) => ({ ...f, [k]: v }));

  const submit = async () => {
    if (saving) return;
    if (!form.name.trim()) return setError('Branch name is required.');
    if (!form.area.trim()) return setError('Area is required.');
    setError('');
    setSaving(true);
    try {
      await onSave({ ...form, id: isNew ? uid('BR').toUpperCase() : form.id });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save branch.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog
      open
      onClose={() => !saving && onClose()}
      title={isNew ? 'Add branch' : `Edit ${initial.name}`}
      description="Branches hold their own stock balances."
      footer={
        <FormActions>
          <button type="button" className="btn-secondary" disabled={saving} onClick={onClose}>Cancel</button>
          <button type="button" className="btn-primary" disabled={saving} onClick={() => void submit()}>
            {saving ? 'Saving...' : isNew ? 'Add branch' : 'Save changes'}
          </button>
        </FormActions>
      }
    >
      <div className="space-y-4">
        <Field label="Branch name"><input className="input" value={form.name} onChange={(e) => set('name', e.target.value)} placeholder="e.g. Bole Branch" /></Field>
        <Field label="Area"><input className="input" value={form.area} onChange={(e) => set('area', e.target.value)} placeholder="e.g. Bole Medhanialem, Addis Ababa" /></Field>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <Field label="Phone"><input className="input" value={form.phone} onChange={(e) => set('phone', e.target.value)} placeholder="+251 ..." /></Field>
          <Field label="Staff name"><input className="input" value={form.staffName} onChange={(e) => set('staffName', e.target.value)} placeholder="e.g. Rediet Assefa" /></Field>
        </div>
        {error && <p className="text-sm text-red-600 bg-red-50 border border-red-200 rounded-lg px-3 py-2">{error}</p>}
      </div>
    </Dialog>
  );
}

function ArrivalDialog({
  branchId,
  branches,
  products,
  onClose,
  onSubmit,
}: {
  branchId: string;
  branches: Branch[];
  products: { id: string; code: string; label: string }[];
  onClose: () => void;
  onSubmit: (input: { productId: string; branchId: string; quantity: number; unitPrice: number; note: string }) => Promise<void> | void;
}) {
  const branch = branches.find((b) => b.id === branchId);
  const [productId, setProductId] = useState(products[0]?.id ?? '');
  const [quantity, setQuantity] = useState(1);
  const [unitPrice, setUnitPrice] = useState(0);
  const [note, setNote] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  const submit = async () => {
    if (saving) return;
    if (!productId) return setError('Pick a product.');
    if (quantity <= 0) return setError('Quantity must be at least 1.');
    setError('');
    setSaving(true);
    try {
      await onSubmit({ productId, branchId, quantity, unitPrice, note });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to record arrival.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog
      open
      onClose={() => !saving && onClose()}
      title="Record stock arrival"
      description={`New stock received at ${branch?.name ?? 'branch'}.`}
      footer={
        <FormActions>
          <button type="button" className="btn-secondary" disabled={saving} onClick={onClose}>Cancel</button>
          <button type="button" className="btn-primary" disabled={saving} onClick={() => void submit()}>
            {saving ? 'Saving...' : 'Record arrival'}
          </button>
        </FormActions>
      }
    >
      <div className="space-y-4">
        <Field label="Product">
          <select className="input" value={productId} onChange={(e) => setProductId(e.target.value)}>
            {products.map((p) => (
              <option key={p.id} value={p.id}>{p.label}</option>
            ))}
          </select>
        </Field>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <Field label="Quantity received"><input className="input" type="number" min={1} value={quantity} onChange={(e) => setQuantity(Number(e.target.value))} /></Field>
          <Field label="Unit cost (optional)"><input className="input" type="number" min={0} value={unitPrice || ''} onChange={(e) => setUnitPrice(Number(e.target.value))} placeholder="ETB" /></Field>
        </div>
        <Field label="Note (optional)"><input className="input" value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. Weekly delivery" /></Field>
        {error && <p className="text-sm text-red-600 bg-red-50 border border-red-200 rounded-lg px-3 py-2">{error}</p>}
      </div>
    </Dialog>
  );
}

function TransferDialog({
  fromBranchId,
  branches,
  products,
  onClose,
  onSubmit,
}: {
  fromBranchId: string;
  branches: Branch[];
  products: { id: string; code: string; label: string }[];
  onClose: () => void;
  onSubmit: (input: { productId: string; fromBranchId: string; toBranchId: string; quantity: number; note: string }) => Promise<void> | void;
}) {
  const [productId, setProductId] = useState(products[0]?.id ?? '');
  const [toBranchId, setToBranchId] = useState(branches.find((b) => b.id !== fromBranchId)?.id ?? '');
  const [quantity, setQuantity] = useState(1);
  const [note, setNote] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const otherBranches = branches.filter((b) => b.id !== fromBranchId);

  const submit = async () => {
    if (saving) return;
    if (!productId) return setError('Pick a product.');
    if (!toBranchId) return setError('Pick a destination branch.');
    if (quantity <= 0) return setError('Quantity must be at least 1.');
    setError('');
    setSaving(true);
    try {
      await onSubmit({ productId, fromBranchId, toBranchId, quantity, note });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to request transfer.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog
      open
      onClose={() => !saving && onClose()}
      title="Request stock transfer"
      description="Balances change only when the destination branch confirms receipt."
      footer={
        <FormActions>
          <button type="button" className="btn-secondary" disabled={saving} onClick={onClose}>Cancel</button>
          <button type="button" className="btn-primary" disabled={saving} onClick={() => void submit()}>
            {saving ? 'Submitting...' : 'Request transfer'}
          </button>
        </FormActions>
      }
    >
      <div className="space-y-4">
        <Field label="Product">
          <select className="input" value={productId} onChange={(e) => setProductId(e.target.value)}>
            {products.map((p) => (
              <option key={p.id} value={p.id}>{p.label}</option>
            ))}
          </select>
        </Field>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <Field label="From"><input className="input" value={branches.find((b) => b.id === fromBranchId)?.name ?? ''} disabled /></Field>
          <Field label="To branch">
            <select className="input" value={toBranchId} onChange={(e) => setToBranchId(e.target.value)}>
              {otherBranches.map((b) => (
                <option key={b.id} value={b.id}>{b.name}</option>
              ))}
            </select>
          </Field>
        </div>
        <Field label="Quantity to move"><input className="input" type="number" min={1} value={quantity} onChange={(e) => setQuantity(Number(e.target.value))} /></Field>
        <Field label="Note (optional)"><input className="input" value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. Weekend market demand" /></Field>
        {error && <p className="text-sm text-red-600 bg-red-50 border border-red-200 rounded-lg px-3 py-2">{error}</p>}
      </div>
    </Dialog>
  );
}

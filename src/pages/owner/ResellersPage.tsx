import React, { useMemo, useState } from 'react';
import { Pencil, Phone, Plus, Trophy, UserPlus, Users, View } from 'lucide-react';
import { useStore, saleTotalOf } from '@/lib/store';
import { PageHeader, SearchInput, EmptyState, StatCard, StatGrid, SectionCard, ResponsiveTable, ResponsiveDataCard } from '@/components/ui';
import { Badge } from '@/components/Badges';
import { ConfirmDeleteDialog, Dialog, Field, FormActions } from '@/components/Dialog';
import { ManualSaleDialog } from '@/components/ManualSaleDialog';
import { formatETB, formatDate, initials, weekKeyOf } from '@/lib/format';
import { formatTelegramHandle } from '@/lib/api';
import { PasswordInput } from '@/components/PasswordInput';
import type { Reseller } from '@/types';

function ResellerDialog({
  initial,
  onClose,
  onSave,
}: {
  initial: Reseller | null;
  onClose: () => void;
  onSave: (r: Reseller & { password?: string }) => Promise<void> | void;
}) {
  const isNew = !initial;
  const [form, setForm] = useState({
    name: initial?.name ?? '',
    phone: initial?.phone ?? '',
    telegramUsername: formatTelegramHandle(initial?.telegramUsername),
    town: initial?.town ?? '',
    password: '',
  });
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const set = (k: keyof typeof form, v: string) => setForm((f) => ({ ...f, [k]: v }));

  const submit = async () => {
    if (!form.name.trim()) return setError('Name is required.');
    if (!form.phone.trim()) return setError('Phone is required.');
    if (isNew && form.password && form.password.length < 8) return setError('Password must be at least 8 characters.');
    setError('');
    setSaving(true);
    try {
      await onSave({
        id: initial?.id ?? '',
        name: form.name.trim(),
        phone: form.phone.trim(),
        telegramUsername: form.telegramUsername.trim().replace(/^@+/, ''),
        town: form.town.trim() || 'Addis Ababa',
        joinedAt: initial?.joinedAt ?? new Date().toISOString().slice(0, 10),
        status: initial?.status ?? 'active',
        ...(isNew && form.password ? { password: form.password } : {}),
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save reseller.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog
      open
      onClose={() => !saving && onClose()}
      closeDisabled={saving}
      title={isNew ? 'Add reseller' : `Edit ${initial?.name}`}
      description={isNew ? 'Create an active reseller login for this shop.' : 'Update the reseller profile details.'}
      footer={
        <FormActions>
          <button type="button" className="btn-secondary" disabled={saving} onClick={onClose}>Cancel</button>
          <button type="button" className="btn-primary" disabled={saving} onClick={() => void submit()}>
            <UserPlus size={15} /> {saving ? 'Saving...' : isNew ? 'Add reseller' : 'Save changes'}
          </button>
        </FormActions>
      }
    >
      <div className="space-y-4">
        <Field label="Full name">
          <input className="input" value={form.name} onChange={(e) => set('name', e.target.value)} placeholder="e.g. Selam Bekele" />
        </Field>
        <Field label="Phone">
          <input className="input" value={form.phone} onChange={(e) => set('phone', e.target.value)} placeholder="+251 9.. ... ..." />
        </Field>
        <Field label="Telegram username (optional)">
          <input className="input" value={form.telegramUsername} onChange={(e) => set('telegramUsername', e.target.value)} placeholder="@username" />
        </Field>
        <Field label="Area / town">
          <input className="input" value={form.town} onChange={(e) => set('town', e.target.value)} placeholder="e.g. Bole, Addis Ababa" />
        </Field>
        {isNew && (
          <Field label="Initial password (optional)" hint="Minimum 8 characters; defaults to ResellerPass123! if left blank.">
            <PasswordInput
              value={form.password}
              onChange={(val) => set('password', val)}
              placeholder="At least 8 characters"
              autoComplete="new-password"
            />
          </Field>
        )}
        {error && <p className="alert-error" role="alert">{error}</p>}
      </div>
    </Dialog>
  );
}

function ResellerDetailDialog({
  reseller,
  onClose,
  onEdit,
}: {
  reseller: Reseller | null;
  onClose: () => void;
  onEdit: (r: Reseller) => void;
}) {
  const { sales, pointsLedger } = useStore();
  if (!reseller) return null;
  const rs = sales.filter((s) => s.resellerId === reseller.id && s.status === 'completed');
  const totalSales = rs.reduce((sum, s) => sum + saleTotalOf(s), 0);
  const units = rs.reduce((sum, s) => sum + s.quantity, 0);
  const points = pointsLedger.filter((p) => p.resellerId === reseller.id).reduce((sum, p) => sum + p.points, 0);
  const recent = rs.slice(0, 5);

  return (
    <Dialog
      open
      onClose={onClose}
      title={reseller.name}
      description={`${reseller.town || 'Partner'} · Joined ${formatDate(reseller.joinedAt)}`}
      wide
      footer={
        <FormActions>
          <button type="button" className="btn-secondary" onClick={onClose}>Close</button>
          <button type="button" className="btn-primary" onClick={() => { onEdit(reseller); onClose(); }}>
            <Pencil size={15} /> Edit reseller
          </button>
        </FormActions>
      }
    >
      <div className="space-y-5">
        <div className="flex items-center gap-4 min-w-0">
          <span className="w-14 h-14 rounded-full bg-accent-soft text-accent grid place-items-center text-lg font-bold shrink-0">{initials(reseller.name)}</span>
          <div className="text-sm min-w-0">
            <p className="flex flex-wrap items-center gap-1.5 text-ink-secondary break-words">
              <Phone size={13} className="shrink-0" /> {reseller.phone}
              {reseller.telegramUsername && (
                <span className="text-xs text-ink-muted">· {formatTelegramHandle(reseller.telegramUsername)}</span>
              )}
            </p>
            <div className="mt-1.5">
              {reseller.status === 'active' ? <Badge tone="green">Active</Badge> : <Badge tone="amber">Pending / Inactive</Badge>}
            </div>
          </div>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div className="rounded-lg bg-surface-muted border border-edge p-3">
            <p className="text-xs text-ink-muted">Completed sales</p>
            <p className="font-bold text-ink">{rs.length} <span className="text-xs font-normal text-ink-muted">({units} units)</span></p>
          </div>
          <div className="rounded-lg bg-surface-muted border border-edge p-3">
            <p className="text-xs text-ink-muted">Total revenue</p>
            <p className="font-bold text-ink">{formatETB(totalSales)}</p>
          </div>
          <div className="rounded-lg bg-surface-muted border border-edge p-3">
            <p className="text-xs text-ink-muted">Points balance</p>
            <p className="font-bold text-ink">{points} pts</p>
          </div>
        </div>
        <div>
          <p className="text-xs font-medium text-ink-muted mb-1.5">Recent sales</p>
          {recent.length === 0 ? (
            <p className="text-sm text-ink-muted">No completed sales yet.</p>
          ) : (
            <ul className="divide-y divide-edge rounded-lg border border-edge">
              {recent.map((s) => (
                <li key={s.id} className="px-3.5 py-2.5 flex items-center justify-between text-sm">
                  <span className="text-ink-secondary">{formatDate(s.createdAt)}</span>
                  <span className="font-semibold text-ink">{formatETB(saleTotalOf(s))}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </Dialog>
  );
}

export default function ResellersPage({ setPage }: { setPage?: (p: string) => void }) {
  const { resellers, sales, pointsLedger, addReseller, saveReseller, setResellerStatus } = useStore();
  const [query, setQuery] = useState('');
  const [dialogOpen, setDialogOpen] = useState(false);
  const [manualOpen, setManualOpen] = useState(false);
  const [editing, setEditing] = useState<Reseller | null>(null);
  const [detail, setDetail] = useState<Reseller | null>(null);
  const [deactivateTarget, setDeactivateTarget] = useState<Reseller | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const stats = useMemo(
    () =>
      resellers.map((r) => {
        const rs = sales.filter((s) => s.resellerId === r.id && s.status === 'completed');
        const totalSales = rs.reduce((sum, s) => sum + saleTotalOf(s), 0);
        const units = rs.reduce((sum, s) => sum + s.quantity, 0);
        const points = pointsLedger.filter((p) => p.resellerId === r.id).reduce((sum, p) => sum + p.points, 0);
        return { ...r, totalSales, units, points, saleCount: rs.length };
      }),
    [resellers, sales, pointsLedger],
  );

  const filtered = stats
    .filter(
      (r) =>
        !query ||
        r.name.toLowerCase().includes(query.toLowerCase()) ||
        r.town.toLowerCase().includes(query.toLowerCase()) ||
        r.phone.toLowerCase().includes(query.toLowerCase()) ||
        (r.telegramUsername ?? '').toLowerCase().includes(query.toLowerCase().replace(/^@+/, '')),
    )
    .sort((a, b) => (a.status === b.status ? 0 : a.status === 'inactive' ? -1 : 1));

  const handleSave = async (r: Reseller & { password?: string }) => {
    if (!r.id) {
      await addReseller({
        name: r.name,
        phone: r.phone,
        telegramUsername: r.telegramUsername,
        town: r.town,
        password: r.password,
      });
    } else await saveReseller(r);
    setDialogOpen(false);
    setEditing(null);
  };

  return (
    <div>
      <PageHeader
        title="Resellers"
        description="People who sell your products and earn margin plus reward points."
        actions={
          <div className="flex flex-wrap gap-2">
            {setPage && (
              <button type="button" className="btn-secondary" onClick={() => setPage('leaderboard')}>
                <Trophy size={16} /> Leaderboard
              </button>
            )}
            <button type="button" className="btn-secondary" onClick={() => setManualOpen(true)}>
              <Plus size={16} /> Manual sale
            </button>
            <button type="button" className="btn-primary" onClick={() => { setEditing(null); setDialogOpen(true); }}>
              <UserPlus size={16} /> Add reseller
            </button>
          </div>
        }
      />

      <StatGrid>
        <StatCard label="Total resellers" value={resellers.length} icon={<Users size={16} />} />
        <StatCard label="Active" value={resellers.filter((r) => r.status === 'active').length} tone="good" icon={<Users size={16} />} />
        <StatCard label="Sales this week" value={sales.filter((s) => s.weekKey === weekKeyOf(new Date())).length} icon={<Users size={16} />} />
        <StatCard label="Top seller" value={stats.slice().sort((a, b) => b.totalSales - a.totalSales)[0]?.name.split(' ')[0] ?? '—'} sub="By revenue" icon={<Users size={16} />} />
      </StatGrid>

      <div className="mb-4">
        <SearchInput value={query} onChange={setQuery} placeholder="Search resellers by name or area..." className="max-w-md" />
      </div>

      {filtered.length === 0 ? (
        <div className="card"><EmptyState icon={<Users size={28} />} title="No resellers found" /></div>
      ) : (
        <SectionCard title={`${filtered.length} resellers`} bodyClassName="p-0">
          <div className="md:hidden divide-y divide-edge">
            {filtered.map((r) => (
              <ResponsiveDataCard key={r.id}>
                <div className="flex items-start gap-3">
                  <span className="w-10 h-10 rounded-full bg-accent-soft text-accent grid place-items-center text-xs font-bold shrink-0">
                    {initials(r.name)}
                  </span>
                  <div className="min-w-0 flex-1">
                    <button className="font-medium text-sm text-ink text-left hover:text-accent truncate max-w-full" onClick={() => setDetail(r)}>
                      {r.name}
                    </button>
                    <p className="type-caption truncate">
                      {r.phone}{r.telegramUsername ? ` · ${formatTelegramHandle(r.telegramUsername)}` : ''}
                    </p>
                    {r.town && <p className="type-caption truncate">{r.town}</p>}
                  </div>
                  <div className="shrink-0">
                    {r.status === 'active' ? <Badge tone="green">Active</Badge> : <Badge tone="amber">Pending</Badge>}
                  </div>
                </div>
                <div className="grid grid-cols-3 gap-2 pt-1">
                  <div>
                    <p className="type-caption">Sales</p>
                    <p className="text-sm font-medium tabular-nums">{r.saleCount} ({r.units})</p>
                  </div>
                  <div>
                    <p className="type-caption">Revenue</p>
                    <p className="text-sm font-semibold tabular-nums">{formatETB(r.totalSales)}</p>
                  </div>
                  <div className="text-right">
                    <p className="type-caption">Points</p>
                    <p className="text-sm font-medium tabular-nums">{r.points} pts</p>
                  </div>
                </div>
                <div className="grid grid-cols-3 gap-2 pt-1">
                  <button type="button" className="btn-secondary btn-action w-full" onClick={() => setDetail(r)}>View</button>
                  <button type="button" className="btn-secondary btn-action w-full" onClick={() => { setEditing(r); setDialogOpen(true); }}>Edit</button>
                  <button
                    type="button"
                    className={r.status === 'active' ? 'btn-danger btn-action w-full' : 'btn-primary btn-action w-full'}
                    disabled={busyId === r.id}
                    onClick={async () => {
                      if (r.status === 'active') {
                        setDeactivateTarget(r);
                      } else {
                        setBusyId(r.id);
                        try { await setResellerStatus(r.id, 'active'); } catch { /* toast handled by store */ } finally { setBusyId(null); }
                      }
                    }}
                  >
                    {r.status === 'active' ? 'Deactivate' : busyId === r.id ? 'Approving...' : 'Approve'}
                  </button>
                </div>
              </ResponsiveDataCard>
            ))}
          </div>

          <div className="hidden md:block">
            <ResponsiveTable>
              <table className="w-full min-w-[820px]">
                <thead>
                  <tr>
                    <th className="table-th">Reseller</th>
                    <th className="table-th">Contact</th>
                    <th className="table-th">Joined</th>
                    <th className="table-th">Sales</th>
                    <th className="table-th">Revenue</th>
                    <th className="table-th">Points</th>
                    <th className="table-th">Status</th>
                    <th className="table-th text-right">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {filtered.map((r) => (
                    <tr key={r.id} className="hover:bg-surface-muted/60">
                      <td className="table-td">
                        <button className="flex items-center gap-3 text-left" onClick={() => setDetail(r)}>
                          <span className="w-9 h-9 rounded-full bg-accent-soft text-accent grid place-items-center text-xs font-bold">{initials(r.name)}</span>
                          <div>
                            <p className="font-medium">{r.name}</p>
                            <p className="type-caption">{r.town}</p>
                          </div>
                        </button>
                      </td>
                      <td className="table-td text-sm">
                        <p>{r.phone}</p>
                        {r.telegramUsername && (
                          <p className="type-caption">{formatTelegramHandle(r.telegramUsername)}</p>
                        )}
                      </td>
                      <td className="table-td text-sm">{formatDate(r.joinedAt)}</td>
                      <td className="table-td text-sm tabular-nums">{r.saleCount} ({r.units} units)</td>
                      <td className="table-td font-semibold">{formatETB(r.totalSales)}</td>
                      <td className="table-td text-sm tabular-nums">{r.points}</td>
                      <td className="table-td">
                        {r.status === 'active' ? <Badge tone="green">Active</Badge> : <Badge tone="amber">Pending / Inactive</Badge>}
                      </td>
                      <td className="table-td text-right">
                        <div className="flex gap-1 justify-end items-center">
                          <button className="btn-ghost btn-sm" onClick={() => setDetail(r)} aria-label={`View ${r.name}`}><View size={14} /></button>
                          <button className="btn-ghost btn-sm" onClick={() => { setEditing(r); setDialogOpen(true); }} aria-label={`Edit ${r.name}`}><Pencil size={14} /></button>
                          <button
                            className={r.status === 'active' ? 'btn-secondary btn-sm' : 'btn-primary btn-sm'}
                            disabled={busyId === r.id}
                            onClick={async () => {
                              if (r.status === 'active') {
                                setDeactivateTarget(r);
                              } else {
                                setBusyId(r.id);
                                try { await setResellerStatus(r.id, 'active'); } catch { /* toast handled by store */ } finally { setBusyId(null); }
                              }
                            }}
                          >
                            {r.status === 'active' ? 'Deactivate' : busyId === r.id ? 'Approving...' : 'Approve'}
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </ResponsiveTable>
          </div>
        </SectionCard>
      )}

      {dialogOpen && (
        <ResellerDialog initial={editing} onClose={() => { setDialogOpen(false); setEditing(null); }} onSave={handleSave} />
      )}
      <ManualSaleDialog open={manualOpen} onClose={() => setManualOpen(false)} />
      <ResellerDetailDialog
        reseller={detail}
        onClose={() => setDetail(null)}
        onEdit={(r) => { setEditing(r); setDialogOpen(true); }}
      />
      <ConfirmDeleteDialog
        open={!!deactivateTarget}
        onClose={() => setDeactivateTarget(null)}
        title="Deactivate reseller"
        description={`Deactivate ${deactivateTarget?.name ?? 'this reseller'}? They will no longer be able to sign in or record sales, while all historical sales, points, and settlements remain preserved.`}
        confirmLabel="Deactivate"
        onConfirm={async () => {
          if (deactivateTarget) await setResellerStatus(deactivateTarget.id, 'inactive');
        }}
      />
    </div>
  );
}

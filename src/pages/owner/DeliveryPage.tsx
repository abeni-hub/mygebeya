import React, { useState } from 'react';
import { MapPin, Plus, Save, Trash2 } from 'lucide-react';
import { useStore } from '@/lib/store';
import { PageHeader, SectionCard, EmptyState, ResponsiveTable, ResponsiveDataCard } from '@/components/ui';
import { DeliveryStatusBadge } from '@/components/Badges';
import { ConfirmDeleteDialog, Dialog, Field, FormActions } from '@/components/Dialog';
import { formatETB, uid } from '@/lib/format';
import type { DeliveryRecord, DeliveryZone } from '@/types';

export default function DeliveryPage() {
  const { zones, deliveryRecords, saveZone, deleteZone, updateSaleDelivery, pushToast } = useStore();
  const [editing, setEditing] = useState<DeliveryZone | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<DeliveryZone | null>(null);
  const [form, setForm] = useState({ name: '', subCity: '', estimatedFee: 0, notes: '' });
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  const openNew = () => {
    setError('');
    setForm({ name: '', subCity: '', estimatedFee: 0, notes: '' });
    setEditing({ id: '', name: '', subCity: '', estimatedFee: 0, notes: '' });
  };

  const submit = async () => {
    if (saving) return;
    if (!form.name.trim()) return setError('Area name is required.');
    setError('');
    setSaving(true);
    try {
      await saveZone({
        id: editing?.id || uid('DZ').toUpperCase(),
        ...form,
        name: form.name.trim(),
        estimatedFee: Number(form.estimatedFee),
      });
      setEditing(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save area.');
    } finally {
      setSaving(false);
    }
  };

  const updateStatus = async (orderId: string, v: DeliveryRecord['status']) => {
    try {
      await updateSaleDelivery(orderId, v);
      if (v === 'failed') pushToast('error', 'Marked as failed. Remember to follow up with the customer.');
    } catch {
      // Toast handled by store
    }
  };

  return (
    <div>
      <PageHeader
        title="Delivery Fees"
        description="Estimated fees per area — adjust them to match your real routes."
        actions={
          <button className="btn-primary" onClick={openNew}>
            <Plus size={16} /> Add delivery area
          </button>
        }
      />

      <div className="grid lg:grid-cols-2 gap-5">
        <SectionCard title="Delivery areas" description="Estimated fees shown to resellers when recording a sale." bodyClassName="p-0">
          <ul className="divide-y divide-neutral-100">
            {zones.map((z) => (
              <li key={z.id} className="px-4 sm:px-5 py-3.5 flex flex-wrap sm:flex-nowrap items-center gap-3">
                <span className="w-9 h-9 rounded-lg bg-brand-50 text-brand-700 grid place-items-center shrink-0"><MapPin size={16} /></span>
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-medium truncate">{z.name}</p>
                  <p className="text-xs text-neutral-500 break-words">{z.subCity}{z.notes ? ` · ${z.notes}` : ''}</p>
                </div>
                <div className="flex items-center gap-2 ml-auto shrink-0">
                  <span className="font-semibold text-sm tabular-nums">{formatETB(z.estimatedFee)}</span>
                  <button className="btn-secondary btn-action" onClick={() => { setError(''); setEditing(z); setForm({ name: z.name, subCity: z.subCity, estimatedFee: z.estimatedFee, notes: z.notes }); }}>Edit</button>
                  <button className="btn-danger btn-action" onClick={() => setDeleteTarget(z)} aria-label={`Delete ${z.name}`}><Trash2 size={14} /></button>
                </div>
              </li>
            ))}
            {zones.length === 0 && <li><EmptyState icon={<MapPin size={28} />} title="No delivery areas yet" description="Add the areas you deliver to with an estimated fee." /></li>}
          </ul>
        </SectionCard>

        <SectionCard title="Live deliveries" description="Update progress and record failed attempts or returns." bodyClassName="p-0">
          <div className="md:hidden divide-y divide-neutral-100">
            {deliveryRecords.map((d: DeliveryRecord) => (
              <ResponsiveDataCard key={d.id}>
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0 flex-1">
                    <p className="font-medium text-sm">{d.orderId}</p>
                    <p className="text-xs text-neutral-500 break-words">{d.customerAddress || 'No address'}</p>
                  </div>
                  <DeliveryStatusBadge status={d.status} />
                </div>
                <div className="flex items-center justify-between gap-2 pt-1">
                  <div className="text-xs text-neutral-600">
                    <span className="font-semibold text-neutral-900">{formatETB(d.actualFee ?? d.estimatedFee)}</span>
                    {' · '}paid by <span className="capitalize">{d.feePayer}</span>
                  </div>
                  <select
                    className="input h-[42px] sm:h-9 text-[16px] sm:text-xs w-36"
                    value={d.status}
                    onChange={(e) => void updateStatus(d.orderId, e.target.value as DeliveryRecord['status'])}
                    aria-label={`Status for ${d.orderId}`}
                  >
                    <option value="pending">Pending</option>
                    <option value="in-transit">In transit</option>
                    <option value="delivered">Delivered</option>
                    <option value="failed">Failed</option>
                    <option value="returned">Returned</option>
                  </select>
                </div>
              </ResponsiveDataCard>
            ))}
            {deliveryRecords.length === 0 && (
              <p className="text-center text-sm text-neutral-400 py-10 px-4">No deliveries in progress.</p>
            )}
          </div>

          <div className="hidden md:block">
            <ResponsiveTable>
              <table className="w-full min-w-[560px]">
                <thead className="bg-neutral-50">
                  <tr>
                    <th className="table-th">Order</th>
                    <th className="table-th">Destination</th>
                    <th className="table-th">Fee</th>
                    <th className="table-th">Paid by</th>
                    <th className="table-th">Status</th>
                    <th className="table-th text-right">Update</th>
                  </tr>
                </thead>
                <tbody>
                  {deliveryRecords.map((d: DeliveryRecord) => (
                    <tr key={d.id}>
                      <td className="table-td font-medium">{d.orderId}</td>
                      <td className="table-td max-w-[180px] truncate" title={d.customerAddress}>{d.customerAddress}</td>
                      <td className="table-td tabular-nums">{formatETB(d.actualFee ?? d.estimatedFee)}{d.actualFee === null && <span className="text-neutral-400 text-xs"> (est.)</span>}</td>
                      <td className="table-td text-xs capitalize">{d.feePayer}</td>
                      <td className="table-td"><DeliveryStatusBadge status={d.status} /></td>
                      <td className="table-td text-right">
                        <select
                          className="input h-8 text-xs w-32"
                          value={d.status}
                          onChange={(e) => void updateStatus(d.orderId, e.target.value as DeliveryRecord['status'])}
                          aria-label={`Status for ${d.orderId}`}
                        >
                          <option value="pending">Pending</option>
                          <option value="in-transit">In transit</option>
                          <option value="delivered">Delivered</option>
                          <option value="failed">Failed</option>
                          <option value="returned">Returned</option>
                        </select>
                      </td>
                    </tr>
                  ))}
                  {deliveryRecords.length === 0 && (
                    <tr><td colSpan={6} className="table-td text-center text-neutral-400 py-10">No deliveries in progress.</td></tr>
                  )}
                </tbody>
              </table>
            </ResponsiveTable>
          </div>
        </SectionCard>
      </div>

      <Dialog
        open={!!editing}
        onClose={() => !saving && setEditing(null)}
        title={editing?.id ? 'Edit delivery area' : 'Add delivery area'}
        footer={
          <FormActions>
            <button type="button" className="btn-secondary" disabled={saving} onClick={() => setEditing(null)}>Cancel</button>
            <button type="button" className="btn-primary" disabled={saving} onClick={() => void submit()}>
              <Save size={15} /> {saving ? 'Saving...' : 'Save area'}
            </button>
          </FormActions>
        }
      >
        <div className="space-y-4">
          <Field label="Area name"><input className="input" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="e.g. Bole" /></Field>
          <Field label="Sub-city"><input className="input" value={form.subCity} onChange={(e) => setForm({ ...form, subCity: e.target.value })} placeholder="e.g. Bole" /></Field>
          <Field label="Estimated fee (ETB)" hint="Shown as an estimate; the actual fee can differ.">
            <input className="input" type="number" min={0} value={form.estimatedFee || ''} onChange={(e) => setForm({ ...form, estimatedFee: Number(e.target.value) })} />
          </Field>
          <Field label="Notes (optional)"><input className="input" value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} placeholder="Route notes for the delivery team" /></Field>
          {error && <p className="text-sm text-red-600 bg-red-50 border border-red-200 rounded-lg px-3 py-2">{error}</p>}
        </div>
      </Dialog>

      <ConfirmDeleteDialog
        open={!!deleteTarget}
        onClose={() => setDeleteTarget(null)}
        title="Delete delivery area"
        description={`Remove "${deleteTarget?.name ?? ''}" from delivery fee estimates? Existing sales keep their recorded delivery fee.`}
        confirmLabel="Delete area"
        onConfirm={async () => {
          if (deleteTarget) await deleteZone(deleteTarget.id);
        }}
      />
    </div>
  );
}

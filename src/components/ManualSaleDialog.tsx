import React, { useEffect, useState } from 'react';
import { Award, CheckCircle2 } from 'lucide-react';
import { Dialog, Field, FormActions } from './Dialog';
import { Select } from './ui';
import { useStore } from '@/lib/store';
import { formatETB } from '@/lib/format';
import type { DeliveryFeeMethod } from '@/types';

export function ManualSaleDialog({
  open,
  onClose,
  initialResellerId,
}: {
  open: boolean;
  onClose: () => void;
  initialResellerId?: string;
}) {
  const { resellers, branches, zones, currentBranchId, recordManualSale } = useStore();
  const activeResellers = resellers.filter((r) => r.status === 'active');
  const activeBranches = branches.filter((b) => b.active);

  const [resellerId, setResellerId] = useState('');
  const [branchId, setBranchId] = useState('');
  const [productName, setProductName] = useState('');
  const [productCode, setProductCode] = useState('');
  const [quantity, setQuantity] = useState(1);
  const [unitPriceInput, setUnitPriceInput] = useState('');
  const [wholesaleInput, setWholesaleInput] = useState('');
  const [buyingInput, setBuyingInput] = useState('0');
  const [pointsInput, setPointsInput] = useState('3');
  const [saleDate, setSaleDate] = useState('');
  const [completeImmediately, setCompleteImmediately] = useState(true);
  const [deliveryMethod, setDeliveryMethod] = useState<'pickup' | 'delivery'>('pickup');
  const [feeMethod, setFeeMethod] = useState<DeliveryFeeMethod>('separate');
  const [zoneId, setZoneId] = useState('');
  const [deliveryFee, setDeliveryFee] = useState(0);
  const [customerName, setCustomerName] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [customerAddress, setCustomerAddress] = useState('');
  const [packagingFee, setPackagingFee] = useState(0);
  const [additionalExpense, setAdditionalExpense] = useState(0);
  const [note, setNote] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    setError('');
    setResellerId(initialResellerId || activeResellers[0]?.id || '');
    setBranchId(currentBranchId || activeBranches[0]?.id || '');
    setProductName('');
    setProductCode('');
    setQuantity(1);
    setUnitPriceInput('');
    setWholesaleInput('');
    setBuyingInput('0');
    setPointsInput('3');
    setSaleDate(new Date().toISOString().slice(0, 10));
    setCompleteImmediately(true);
    setDeliveryMethod('pickup');
    setFeeMethod('separate');
    const z0 = zones[0];
    setZoneId(z0?.id ?? '');
    setDeliveryFee(0);
    setCustomerName('');
    setCustomerPhone('');
    setCustomerAddress('');
    setPackagingFee(0);
    setAdditionalExpense(0);
    setNote('');
  }, [open, initialResellerId, currentBranchId, zones]); // eslint-disable-line react-hooks/exhaustive-deps

  const qty = Math.max(1, Number(quantity) || 1);
  const unitPrice = Number(unitPriceInput) || 0;
  const effWholesale = wholesaleInput.trim() !== '' ? Number(wholesaleInput) || 0 : unitPrice;
  const buyingPrice = Math.max(0, Number(buyingInput) || 0);
  const pointsPerUnit = Math.max(0, Math.round(Number(pointsInput) || 0));
  const totalSale = unitPrice * qty;
  const delFeeApplied = deliveryMethod === 'delivery' ? deliveryFee : 0;
  const resellerFeeDeduction = deliveryMethod === 'delivery' && feeMethod === 'included' ? delFeeApplied : 0;
  const estCommission = (unitPrice - effWholesale) * qty - resellerFeeDeduction - additionalExpense - packagingFee;
  const estOwnerProfit = (effWholesale - buyingPrice) * qty;
  const totalPoints = pointsPerUnit * qty;

  const submit = async () => {
    if (saving) return;
    setError('');
    if (!resellerId) return setError('Select the reseller who made this sale.');
    if (!productName.trim()) return setError('Enter the unposted product name.');
    if (!Number.isFinite(unitPrice) || unitPrice <= 0) return setError('Customer selling price must be greater than 0 ETB.');
    if (wholesaleInput.trim() !== '' && effWholesale < 0) return setError('Wholesale / owner cost cannot be negative.');
    if (deliveryMethod === 'delivery') {
      if (!customerName.trim()) return setError('Customer name is required for delivery.');
      if (!customerPhone.trim()) return setError('Customer phone number is required for delivery.');
    }

    setSaving(true);
    try {
      await recordManualSale({
        resellerId,
        branchId: branchId || undefined,
        productName: productName.trim(),
        productCode: productCode.trim() || undefined,
        quantity: qty,
        unitPrice,
        wholesalePrice: effWholesale,
        buyingPrice,
        pointsPerUnit,
        customerName: customerName.trim(),
        customerPhone: customerPhone.trim(),
        customerAddress: deliveryMethod === 'delivery' ? customerAddress.trim() : '',
        customerReference: note.trim(),
        deliveryMethod,
        deliveryFeeMethod: deliveryMethod === 'pickup' ? 'separate' : feeMethod,
        deliveryFee: delFeeApplied,
        deliveryFeePayer: deliveryMethod === 'delivery' && feeMethod === 'included' ? 'reseller' : 'customer',
        zoneId: deliveryMethod === 'delivery' && zoneId ? zoneId : null,
        additionalExpense,
        packagingFee,
        completeImmediately,
        saleDate: saleDate || undefined,
      });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save manual sale.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog
      open={open}
      onClose={() => !saving && onClose()}
      closeDisabled={saving}
      title="Manual Sale Entry (Unposted Product)"
      description="Log a sale for an item not yet listed in inventory and credit points, sales count, and history directly to a reseller."
      wide
      footer={
        <FormActions>
          <button type="button" className="btn-secondary" disabled={saving} onClick={onClose}>
            Cancel
          </button>
          <button type="button" className="btn-primary" disabled={saving} onClick={() => void submit()}>
            <CheckCircle2 size={15} /> {saving ? 'Saving...' : 'Log manual sale'}
          </button>
        </FormActions>
      }
    >
      <div className="space-y-4">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <Field label="Reseller *">
            <select className="input" value={resellerId} onChange={(e) => setResellerId(e.target.value)}>
              <option value="">Select reseller...</option>
              {activeResellers.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name}{r.phone ? ` · ${r.phone}` : ''}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Branch">
            <select className="input" value={branchId} onChange={(e) => setBranchId(e.target.value)}>
              {activeBranches.map((b) => (
                <option key={b.id} value={b.id}>{b.name}</option>
              ))}
            </select>
          </Field>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div className="sm:col-span-2">
            <Field label="Unposted item name *">
              <input
                id="manual-sale-product-name"
                className="input"
                value={productName}
                onChange={(e) => setProductName(e.target.value)}
                placeholder="e.g. Custom Gold Watch (Outsourced)"
              />
            </Field>
          </div>
          <Field label="Reference code (optional)">
            <input
              className="input font-mono text-sm"
              value={productCode}
              onChange={(e) => setProductCode(e.target.value)}
              placeholder="Auto MAN-XXXX"
            />
          </Field>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <Field label="Quantity *">
            <input
              className="input tabular-nums"
              type="number"
              min={1}
              value={quantity}
              onChange={(e) => setQuantity(Math.max(1, Number(e.target.value) || 1))}
            />
          </Field>
          <Field label="Customer price (ETB) *">
            <input
              id="manual-sale-unit-price"
              className="input tabular-nums"
              type="number"
              min={0.01}
              step="any"
              value={unitPriceInput}
              onChange={(e) => setUnitPriceInput(e.target.value)}
              placeholder="5500"
            />
          </Field>
          <Field label="Wholesale cost (ETB)" hint="Blank = customer price">
            <input
              id="manual-sale-wholesale"
              className="input tabular-nums"
              type="number"
              min={0}
              step="any"
              value={wholesaleInput}
              onChange={(e) => setWholesaleInput(e.target.value)}
              placeholder="4000"
            />
          </Field>
          <Field label="Points / unit *" hint={`Total: ${totalPoints} pts`}>
            <input
              id="manual-sale-points"
              className="input tabular-nums"
              type="number"
              min={0}
              step={1}
              value={pointsInput}
              onChange={(e) => setPointsInput(e.target.value)}
            />
          </Field>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <Field label="Buying cost / unit (ETB)">
            <input
              className="input tabular-nums"
              type="number"
              min={0}
              step="any"
              value={buyingInput}
              onChange={(e) => setBuyingInput(e.target.value)}
            />
          </Field>
          <Field label="Sale date">
            <input
              type="date"
              className="input"
              value={saleDate}
              onChange={(e) => setSaleDate(e.target.value)}
            />
          </Field>
          <Field label="Handover">
            <select
              className="input"
              value={deliveryMethod}
              onChange={(e) => {
                const m = e.target.value as 'pickup' | 'delivery';
                setDeliveryMethod(m);
                if (m === 'delivery' && zones.length > 0) {
                  const z = zones.find((x) => x.id === zoneId) ?? zones[0];
                  setZoneId(z.id);
                  setDeliveryFee(z.estimatedFee);
                }
              }}
            >
              <option value="pickup">Shop / direct pickup</option>
              <option value="delivery">Delivery</option>
            </select>
          </Field>
        </div>

        {deliveryMethod === 'delivery' && (
          <div className="rounded-xl border border-edge bg-surface-muted/40 p-3 space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <Field label="Delivery area">
                <Select
                  value={zoneId}
                  onChange={(id) => {
                    setZoneId(id);
                    const matched = zones.find((z) => z.id === id);
                    if (matched) setDeliveryFee(matched.estimatedFee);
                  }}
                  options={zones.map((z) => ({ value: z.id, label: `${z.name} (${formatETB(z.estimatedFee)})` }))}
                />
              </Field>
              <Field label="Delivery fee (ETB)">
                <input
                  className="input tabular-nums"
                  type="number"
                  min={0}
                  value={deliveryFee}
                  onChange={(e) => setDeliveryFee(Math.max(0, Number(e.target.value) || 0))}
                />
              </Field>
              <Field label="Fee handling">
                <Select
                  value={feeMethod}
                  onChange={(v) => setFeeMethod(v as DeliveryFeeMethod)}
                  options={[
                    { value: 'separate', label: 'Customer pays separate' },
                    { value: 'included', label: 'Included (deduct margin)' },
                  ]}
                />
              </Field>
            </div>
            <Field label="Delivery address">
              <input
                className="input"
                value={customerAddress}
                onChange={(e) => setCustomerAddress(e.target.value)}
                placeholder="Sub-city, street or landmark..."
              />
            </Field>
          </div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <Field label={deliveryMethod === 'delivery' ? 'Customer name *' : 'Customer name (optional)'}>
            <input
              className="input"
              value={customerName}
              onChange={(e) => setCustomerName(e.target.value)}
              placeholder="e.g. Walk-in customer"
            />
          </Field>
          <Field label={deliveryMethod === 'delivery' ? 'Customer phone *' : 'Customer phone (optional)'}>
            <input
              className="input"
              value={customerPhone}
              onChange={(e) => setCustomerPhone(e.target.value)}
              placeholder="+251 9.. ... ..."
            />
          </Field>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <Field label="Packaging deduction (ETB)">
            <input
              className="input tabular-nums"
              type="number"
              min={0}
              value={packagingFee || ''}
              onChange={(e) => setPackagingFee(Math.max(0, Number(e.target.value) || 0))}
              placeholder="0"
            />
          </Field>
          <Field label="Other deduction (ETB)">
            <input
              className="input tabular-nums"
              type="number"
              min={0}
              value={additionalExpense || ''}
              onChange={(e) => setAdditionalExpense(Math.max(0, Number(e.target.value) || 0))}
              placeholder="0"
            />
          </Field>
          <Field label="Internal note (optional)">
            <input
              className="input"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="Outsourced / special order note..."
            />
          </Field>
        </div>

        <label className="flex items-center justify-between gap-2 rounded-lg border border-edge bg-surface-muted px-3.5 py-2.5 cursor-pointer">
          <div>
            <p className="text-sm font-medium text-ink">Mark sale completed right away</p>
            <p className="text-xs text-ink-muted">Credits reseller points, leaderboard rank, and sales history immediately.</p>
          </div>
          <input
            type="checkbox"
            className="w-4 h-4 accent-primary"
            checked={completeImmediately}
            onChange={(e) => setCompleteImmediately(e.target.checked)}
          />
        </label>

        <div className="rounded-xl border border-accent-border bg-accent-soft p-3.5 grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
          <div>
            <span className="text-ink-muted block">Total sale</span>
            <span className="font-bold text-ink text-sm tabular-nums">{formatETB(totalSale)}</span>
          </div>
          <div>
            <span className="text-ink-muted block">Reseller margin</span>
            <span className="font-bold text-accent text-sm tabular-nums">{formatETB(estCommission)}</span>
          </div>
          <div>
            <span className="text-ink-muted block">Owner profit</span>
            <span className="font-bold text-ink text-sm tabular-nums">{formatETB(estOwnerProfit)}</span>
          </div>
          <div className="text-right">
            <span className="text-ink-muted block">Points credited</span>
            <span className="font-bold text-accent text-sm inline-flex items-center gap-1 justify-end tabular-nums">
              <Award size={13} /> +{totalPoints} pts
            </span>
          </div>
        </div>

        {error && <p className="alert-error" role="alert">{error}</p>}
      </div>
    </Dialog>
  );
}

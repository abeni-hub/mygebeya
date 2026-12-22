import { useEffect, useState } from 'react';
import { Save } from 'lucide-react';
import { useStore } from '@/lib/store';
import { PageHeader, SectionCard, Field } from '@/components/ui';
import { ThemeSwitch } from '@/components/ThemeSwitch';
import { ChangePasswordCard } from '@/components/ChangePasswordCard';
import type { AppSettings as SettingsData } from '@/types';

export default function SettingsPage() {
  const { settings, updateSettings } = useStore();
  const [form, setForm] = useState<SettingsData>(settings);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setForm(settings);
  }, [settings]);

  const set = <K extends keyof SettingsData>(k: K, v: SettingsData[K]) => setForm({ ...form, [k]: v });

  const save = async () => {
    if (saving) return;
    setSaving(true);
    try {
      await updateSettings(form);
    } catch {
      // Toast handled by store
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-5">
      <PageHeader
        title="Settings"
        description="Shop profile, appearance, security, and default business rules."
      />

      <SectionCard
        title="Appearance"
        description="Choose Light, Dark, or match your device and Telegram theme."
      >
        <div className="max-w-sm">
          <ThemeSwitch />
        </div>
      </SectionCard>

      <div className="grid lg:grid-cols-2 gap-5">
        <SectionCard title="Shop profile" description="Shown to resellers on their dashboard.">
          <div className="space-y-4">
            <Field label="Shop name"><input className="input" value={form.shopName} onChange={(e) => set('shopName', e.target.value)} /></Field>
            <Field label="Owner name"><input className="input" value={form.ownerName} onChange={(e) => set('ownerName', e.target.value)} /></Field>
            <Field label="Contact phone"><input className="input" value={form.phone} onChange={(e) => set('phone', e.target.value)} /></Field>
          </div>
        </SectionCard>

        <SectionCard title="Business rules" description="Defaults used across sales, reservations and rewards.">
          <div className="space-y-4">
            <Field label="Low-stock threshold (units)" hint="Products at or below this count raise alerts.">
              <input className="input" type="number" min={1} value={form.lowStockThreshold} onChange={(e) => set('lowStockThreshold', Number(e.target.value))} />
            </Field>
            <Field label="Reservation expiry (days)" hint="Pending reservations expire automatically after this many days.">
              <input className="input" type="number" min={1} value={form.reservationExpiryDays} onChange={(e) => set('reservationExpiryDays', Number(e.target.value))} />
            </Field>
            <Field label="Points rule: 1 point per X ETB of product value">
              <input className="input" type="number" min={1} value={form.pointsPerBirr} onChange={(e) => set('pointsPerBirr', Number(e.target.value))} />
            </Field>
            <Field label="Weekly settlement day">
              <select className="input" value={form.weeklySettlementDay} onChange={(e) => set('weeklySettlementDay', e.target.value)}>
                {['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'].map((d) => (
                  <option key={d} value={d}>{d}</option>
                ))}
              </select>
            </Field>
          </div>
        </SectionCard>
      </div>

      <SectionCard
        title="Image storage"
        description="Product photos upload directly to Cloudflare R2 when configured, or to local server storage otherwise."
      >
        <div className="grid sm:grid-cols-2 gap-4">
          <Field label="Storage provider">
            <select className="input" value={form.imageStorage.provider} onChange={(e) => set('imageStorage', { ...form.imageStorage, provider: e.target.value })}>
              <option value="Cloudflare R2">Cloudflare R2</option>
              <option value="Local">Local server media</option>
            </select>
          </Field>
          <Field label="Max photo size (KB)">
            <input
              className="input"
              type="number"
              min={100}
              step={50}
              value={form.imageStorage.maxPhotoKb}
              onChange={(e) => set('imageStorage', { ...form.imageStorage, maxPhotoKb: Number(e.target.value) })}
            />
          </Field>
          <label className="flex items-center gap-2.5 text-sm text-ink-secondary rounded-lg border border-edge bg-surface-muted px-3.5 py-3 cursor-pointer hover:border-edge-strong">
            <input
              type="checkbox"
              className="accent-primary w-4 h-4"
              checked={form.imageStorage.optimizeImages}
              onChange={(e) => set('imageStorage', { ...form.imageStorage, optimizeImages: e.target.checked })}
            />
            Optimize photos on upload
          </label>
          <label className="flex items-center gap-2.5 text-sm text-ink-secondary rounded-lg border border-edge bg-surface-muted px-3.5 py-3 cursor-pointer hover:border-edge-strong">
            <input
              type="checkbox"
              className="accent-primary w-4 h-4"
              checked={form.imageStorage.generateThumbnails}
              onChange={(e) => set('imageStorage', { ...form.imageStorage, generateThumbnails: e.target.checked })}
            />
            Generate thumbnails
          </label>
        </div>
        <p className="mt-3 text-xs text-ink-muted">
          Upload size limit applies to both Cloudflare R2 presigned uploads and direct server media uploads.
        </p>
      </SectionCard>

      <div className="flex justify-end">
        <button className="btn-primary w-full sm:w-auto" disabled={saving} onClick={() => void save()}>
          <Save size={16} /> {saving ? 'Saving...' : 'Save settings'}
        </button>
      </div>

      <ChangePasswordCard />
    </div>
  );
}

import React, { useState } from 'react';
import { KeyRound } from 'lucide-react';
import { changePassword } from '@/lib/api';
import { useStore } from '@/lib/store';
import { SectionCard } from '@/components/ui';
import { Field } from '@/components/Dialog';
import { PasswordInput } from '@/components/PasswordInput';

export function ChangePasswordCard() {
  const { pushToast } = useStore();
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setSuccess('');

    if (!currentPassword) {
      setError('Current password is required.');
      return;
    }
    if (newPassword.length < 8) {
      setError('New password must be at least 8 characters.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setError('New password and confirmation do not match.');
      return;
    }

    setBusy(true);
    try {
      await changePassword(currentPassword, newPassword);
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      setSuccess('Password updated successfully.');
      pushToast('success', 'Password updated.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update password.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <SectionCard
      title="Change password"
      description="Update the password you use to sign in on web and Telegram."
    >
      <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div className="sm:col-span-2">
            <Field label="Current password">
              <PasswordInput
                id="cp-current"
                value={currentPassword}
                onChange={setCurrentPassword}
                placeholder="Enter current password"
                autoComplete="current-password"
                disabled={busy}
              />
            </Field>
          </div>
          <Field label="New password" hint="At least 8 characters">
            <PasswordInput
              id="cp-new"
              value={newPassword}
              onChange={setNewPassword}
              placeholder="Create new password"
              autoComplete="new-password"
              disabled={busy}
            />
          </Field>
          <Field label="Confirm new password">
            <PasswordInput
              id="cp-confirm"
              value={confirmPassword}
              onChange={setConfirmPassword}
              placeholder="Repeat new password"
              autoComplete="new-password"
              disabled={busy}
            />
          </Field>
        </div>

        {error && <p className="alert-error" role="alert">{error}</p>}
        {success && <p className="alert-success" role="status">{success}</p>}

        <div>
          <button type="submit" className="btn-primary w-full sm:w-auto" disabled={busy}>
            <KeyRound size={15} /> {busy ? 'Updating…' : 'Update password'}
          </button>
        </div>
      </form>
    </SectionCard>
  );
}

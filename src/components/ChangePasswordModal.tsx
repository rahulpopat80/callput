import React, { useState } from 'react';
import { CheckCircle2, Eye, EyeOff, KeyRound, X } from 'lucide-react';
import { apiUrl, parseJsonSafe } from '../utils/auth';

interface ChangePasswordModalProps {
  loginId: string;
  onClose: () => void;
}

export const ChangePasswordModal: React.FC<ChangePasswordModalProps> = ({
  loginId,
  onClose,
}) => {
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPwd, setShowPwd] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!currentPassword || !newPassword || !confirmPassword) {
      setError('Please fill all password fields.');
      return;
    }
    if (newPassword.length < 4) {
      setError('New password must be at least 4 characters.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setError('New password and Confirm password do not match.');
      return;
    }
    setBusy(true);
    try {
      const res = await fetch(apiUrl('/api/auth/change-password'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ loginId, currentPassword, newPassword }),
      });
      const { data: json, parseError } = await parseJsonSafe<{ ok?: boolean; error?: string }>(res);
      if (parseError || !json) {
        setError(parseError || 'Server returned an unexpected response.');
        return;
      }
      if (!res.ok || !json.ok) {
        setError(json.error || 'Password change failed.');
        return;
      }
      setSuccess(true);
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      setTimeout(onClose, 1200);
    } catch {
      setError('Unable to reach server.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-3 backdrop-blur-xs sm:p-4">
      <div className="classic-card max-h-[92dvh] w-full max-w-sm overflow-y-auto rounded-2xl border border-gray-300 shadow-2xl dark:border-[#283631]">
        <div className="flex items-center justify-between border-b border-gray-200 px-4 py-3 dark:border-slate-800">
          <div className="flex items-center gap-2">
            <KeyRound className="h-4 w-4 text-emerald-500" />
            <h3 className="font-display text-sm font-black text-gray-900 dark:text-white">
              Change Password ({loginId})
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1 text-gray-400 hover:bg-gray-100 hover:text-gray-700 dark:hover:bg-slate-800 dark:hover:text-white"
            aria-label="Close"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-3 p-4">
          {error && (
            <div className="rounded-lg border border-red-400/60 bg-red-50 px-3 py-2 text-xs font-bold text-red-700 dark:bg-red-500/15 dark:text-red-300">
              {error}
            </div>
          )}
          {success && (
            <div className="flex items-center gap-2 rounded-lg border border-emerald-400/60 bg-emerald-50 px-3 py-2 text-xs font-bold text-emerald-800 dark:bg-emerald-500/15 dark:text-emerald-300">
              <CheckCircle2 className="h-4 w-4" />
              Password updated successfully!
            </div>
          )}

          <div>
            <label className="mb-1 block text-[11px] font-bold text-gray-600 dark:text-slate-400">
              Current Password
            </label>
            <div className="relative">
              <input
                type={showPwd ? 'text' : 'password'}
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
                className="w-full rounded-xl border border-gray-300 bg-gray-50 py-2 pl-3 pr-9 text-base font-bold text-gray-900 outline-none focus:border-emerald-500 dark:border-[#24322d] dark:bg-[#131a18] dark:text-white sm:text-xs"
              />
              <button
                type="button"
                onClick={() => setShowPwd((v) => !v)}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-gray-400"
              >
                {showPwd ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
              </button>
            </div>
          </div>

          <div>
            <label className="mb-1 block text-[11px] font-bold text-gray-600 dark:text-slate-400">
              New Password
            </label>
            <input
              type={showPwd ? 'text' : 'password'}
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              placeholder="Minimum 4 characters"
              className="w-full rounded-xl border border-gray-300 bg-gray-50 px-3 py-2 text-base font-bold text-gray-900 outline-none focus:border-emerald-500 dark:border-[#24322d] dark:bg-[#131a18] dark:text-white sm:text-xs"
            />
          </div>

          <div>
            <label className="mb-1 block text-[11px] font-bold text-gray-600 dark:text-slate-400">
              Confirm New Password
            </label>
            <input
              type={showPwd ? 'text' : 'password'}
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              className="w-full rounded-xl border border-gray-300 bg-gray-50 px-3 py-2 text-base font-bold text-gray-900 outline-none focus:border-emerald-500 dark:border-[#24322d] dark:bg-[#131a18] dark:text-white sm:text-xs"
            />
          </div>

          <div className="flex justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={onClose}
              className="classic-subtle rounded-xl px-3.5 py-2 text-xs font-bold text-gray-700 dark:text-slate-300"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={busy}
              className="rounded-xl bg-emerald-500 px-4 py-2 text-xs font-black text-slate-950 hover:bg-emerald-400 disabled:opacity-60"
            >
              {busy ? 'Saving...' : 'Save Password'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

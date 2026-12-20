import React, { useState } from 'react';
import {
  CheckCircle2,
  Eye,
  EyeOff,
  KeyRound,
  Lock,
  LogIn,
  Moon,
  ShieldCheck,
  Sun,
  User,
} from 'lucide-react';
import { ThemeMode } from '../../shared/types';
import { apiUrl, parseJsonSafe, setAuthToken } from '../utils/auth';
import { signInWithAllowedGoogle } from '../lib/firebase';
import { upsertAllowedUserProfile } from '../lib/firestoreStore';

interface LoginPageProps {
  theme: ThemeMode;
  onToggleTheme: () => void;
  onLoginSuccess: (
    loginId: string,
    token: string,
    meta?: { email?: string; provider?: 'password' | 'google' }
  ) => void;
}

export const LoginPage: React.FC<LoginPageProps> = ({
  theme,
  onToggleTheme,
  onLoginSuccess,
}) => {
  const [mode, setMode] = useState<'login' | 'change'>('login');
  const [loginId, setLoginId] = useState('RAHUL');
  const [password, setPassword] = useState('');
  const [showPwd, setShowPwd] = useState(false);

  // Change Password Fields
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showCurrent, setShowCurrent] = useState(false);
  const [showNew, setShowNew] = useState(false);

  const [busy, setBusy] = useState(false);
  const [googleBusy, setGoogleBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccessMsg(null);
    if (!loginId.trim() || !password) {
      setError('Please enter Login ID and Password.');
      return;
    }
    setBusy(true);
    try {
      const res = await fetch(apiUrl('/api/auth/login'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ loginId: loginId.trim(), password }),
      });
      const { data: json, parseError } = await parseJsonSafe<{
        ok?: boolean;
        token?: string;
        loginId?: string;
        error?: string;
      }>(res);
      if (parseError || !json) {
        setError(parseError || 'Server returned an unexpected response.');
        return;
      }
      if (!res.ok || !json.token || !json.loginId) {
        setError(json.error || 'Invalid Login ID or Password.');
        return;
      }
      setAuthToken(json.token);
      onLoginSuccess(json.loginId, json.token, { provider: 'password' });
    } catch {
      setError('Unable to reach server. Check your deployment API URL or try again.');
    } finally {
      setBusy(false);
    }
  };

  const handleGoogleLogin = async () => {
    setError(null);
    setSuccessMsg(null);
    setGoogleBusy(true);
    try {
      const { idToken, email } = await signInWithAllowedGoogle();
      const res = await fetch(apiUrl('/api/auth/google'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ idToken }),
      });
      const { data: json, parseError } = await parseJsonSafe<{
        ok?: boolean;
        token?: string;
        loginId?: string;
        email?: string;
        error?: string;
      }>(res);
      if (parseError || !json) {
        setError(parseError || 'Server returned an unexpected response.');
        return;
      }
      if (!res.ok || !json.token || !json.loginId) {
        setError(json.error || 'Google sign-in is not authorized for this account.');
        return;
      }
      await upsertAllowedUserProfile().catch(() => {});
      setAuthToken(json.token);
      onLoginSuccess(json.loginId, json.token, {
        email: json.email || email,
        provider: 'google',
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Google sign-in failed.';
      if (msg.includes('popup-closed-by-user')) {
        setError(null);
      } else if (msg.includes('operation-not-allowed') || msg.includes('configuration-not-found')) {
        setError(
          'Google sign-in is not enabled yet in Firebase Console. Use Login ID & Password or enable Google provider in Firebase Auth.'
        );
      } else if (msg.includes('unauthorized-domain')) {
        setError(
          'This domain is not yet added to Firebase Authorized Domains. Add it in Firebase Console → Authentication → Settings.'
        );
      } else {
        setError(msg);
      }
    } finally {
      setGoogleBusy(false);
    }
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccessMsg(null);
    if (!loginId.trim() || !currentPassword || !newPassword || !confirmPassword) {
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
        body: JSON.stringify({
          loginId: loginId.trim(),
          currentPassword,
          newPassword,
        }),
      });
      const { data: json, parseError } = await parseJsonSafe<{
        ok?: boolean;
        message?: string;
        error?: string;
      }>(res);
      if (parseError || !json) {
        setError(parseError || 'Server returned an unexpected response.');
        return;
      }
      if (!res.ok || !json.ok) {
        setError(json.error || 'Password change failed.');
        return;
      }
      setSuccessMsg('Password changed successfully! You can now sign in with your new password.');
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      setPassword('');
      setMode('login');
    } catch {
      setError('Unable to reach server. Check your deployment API URL or try again.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="relative flex min-h-dvh flex-col items-center justify-center overflow-x-clip px-3.5 pb-8 pt-16 sm:px-4 sm:py-8">
      {/* Subtle Ambient Trading Grid Backdrop */}
      <div
        className="pointer-events-none fixed inset-0 -z-10"
        style={{
          background:
            theme === 'dark'
              ? 'radial-gradient(circle at 20% 15%, rgba(16,185,129,0.16), transparent 45%), radial-gradient(circle at 80% 85%, rgba(139,92,246,0.12), transparent 42%), linear-gradient(160deg, #070b0a 0%, #0d1412 52%, #080d0b 100%)'
              : 'radial-gradient(circle at 18% 15%, rgba(16,185,129,0.14), transparent 42%), radial-gradient(circle at 82% 85%, rgba(99,102,241,0.10), transparent 42%), linear-gradient(160deg, #f8fafc 0%, #eef2f6 55%, #f1f5f9 100%)',
        }}
      />

      {/* Top-Right Theme Switch */}
      <button
        type="button"
        onClick={onToggleTheme}
        className="classic-card fixed right-4 top-4 inline-flex items-center gap-1.5 rounded-xl px-3 py-2 text-xs font-bold text-gray-800 shadow-sm transition hover:border-emerald-500/50 dark:text-slate-100"
      >
        {theme === 'dark' ? (
          <>
            <Sun className="h-3.5 w-3.5 text-amber-400" />
            <span>Light</span>
          </>
        ) : (
          <>
            <Moon className="h-3.5 w-3.5 text-gray-700" />
            <span>Dark</span>
          </>
        )}
      </button>

      {/* Main Card */}
      <div className="classic-card w-full max-w-[430px] overflow-hidden rounded-3xl border border-gray-300/80 shadow-2xl backdrop-blur-xl dark:border-emerald-500/25">
        {/* Top Emerald Accent Line */}
        <div className="h-1.5 w-full bg-gradient-to-r from-emerald-500 via-teal-400 to-violet-500" />

        <div className="p-6 sm:p-7">
          {/* Logo + Rahul Photo + Software Name */}
          <div className="flex flex-col items-center text-center">
            <div className="flex items-center justify-center gap-3">
              <div className="h-16 w-16 overflow-hidden rounded-2xl border-2 border-gray-300 bg-black shadow-lg dark:border-emerald-400/40 sm:h-18 sm:w-18">
                <img
                  src="/logo.jpg"
                  alt="Rahul's Call-Put Module Logo"
                  className="h-full w-full object-cover"
                />
              </div>
              <div className="h-16 w-16 overflow-hidden rounded-2xl border-2 border-emerald-500/70 bg-black shadow-lg ring-4 ring-emerald-500/15 sm:h-18 sm:w-18">
                <img
                  src="/rahul-photo.jpg"
                  alt="Rahul"
                  className="h-full w-full object-cover object-[72%_25%]"
                />
              </div>
            </div>

            <h1 className="font-display mt-4 text-2xl font-black tracking-tight text-gray-900 dark:text-white sm:text-[26px]">
              Rahul’s Call-Put Module
            </h1>
            <p className="mt-1 inline-flex items-center gap-1.5 rounded-full border border-emerald-500/35 bg-emerald-50 px-3 py-0.5 text-[11px] font-bold text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300">
              <ShieldCheck className="h-3.5 w-3.5" />
              Secure Trading Intelligence Terminal
            </p>
          </div>

          {/* Mode Tabs: Login | Change Password */}
          <div className="mt-5 grid grid-cols-2 gap-1 rounded-xl border border-gray-300 bg-gray-100 p-1 dark:border-[#24322d] dark:bg-[#141c1a] sm:mt-6">
            <button
              type="button"
              onClick={() => {
                setMode('login');
                setError(null);
              }}
              className={`inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded-lg py-2 text-[11px] font-extrabold transition sm:text-xs ${
                mode === 'login'
                  ? 'bg-emerald-500 text-slate-950 shadow-xs'
                  : 'text-gray-600 hover:text-gray-900 dark:text-slate-400 dark:hover:text-white'
              }`}
            >
              <LogIn className="h-3.5 w-3.5 shrink-0" />
              Sign In
            </button>
            <button
              type="button"
              onClick={() => {
                setMode('change');
                setError(null);
                setSuccessMsg(null);
              }}
              className={`inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded-lg py-2 text-[11px] font-extrabold transition sm:text-xs ${
                mode === 'change'
                  ? 'bg-emerald-500 text-slate-950 shadow-xs'
                  : 'text-gray-600 hover:text-gray-900 dark:text-slate-400 dark:hover:text-white'
              }`}
            >
              <KeyRound className="h-3.5 w-3.5 shrink-0" />
              Change Password
            </button>
          </div>

          {/* Feedback Messages */}
          {error && (
            <div className="mt-4 rounded-xl border border-red-400/60 bg-red-50 px-3 py-2 text-xs font-bold text-red-700 dark:border-red-500/40 dark:bg-red-500/15 dark:text-red-300">
              {error}
            </div>
          )}
          {successMsg && (
            <div className="mt-4 flex items-start gap-2 rounded-xl border border-emerald-400/60 bg-emerald-50 px-3 py-2 text-xs font-bold text-emerald-800 dark:border-emerald-500/40 dark:bg-emerald-500/15 dark:text-emerald-300">
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{successMsg}</span>
            </div>
          )}

          {mode === 'login' ? (
            <form onSubmit={handleLogin} className="mt-5 space-y-4">
              <div>
                <label className="mb-1.5 block text-[11px] font-bold uppercase tracking-wider text-gray-600 dark:text-slate-400">
                  Login ID
                </label>
                <div className="relative">
                  <User className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400 dark:text-slate-500" />
                  <input
                    type="text"
                    value={loginId}
                    onChange={(e) => setLoginId(e.target.value)}
                    autoComplete="username"
                    placeholder="Enter Login ID"
                    className="w-full rounded-xl border border-gray-300 bg-gray-50 py-2.5 pl-9 pr-3 text-base font-bold text-gray-900 outline-none transition focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20 dark:border-[#24322d] dark:bg-[#131a18] dark:text-white sm:text-sm"
                  />
                </div>
              </div>

              <div>
                <label className="mb-1.5 block text-[11px] font-bold uppercase tracking-wider text-gray-600 dark:text-slate-400">
                  Password
                </label>
                <div className="relative">
                  <Lock className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400 dark:text-slate-500" />
                  <input
                    type={showPwd ? 'text' : 'password'}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    autoComplete="current-password"
                    placeholder="Enter Password"
                    className="w-full rounded-xl border border-gray-300 bg-gray-50 py-2.5 pl-9 pr-10 text-base font-bold text-gray-900 outline-none transition focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20 dark:border-[#24322d] dark:bg-[#131a18] dark:text-white sm:text-sm"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPwd((v) => !v)}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-700 dark:hover:text-white"
                    aria-label={showPwd ? 'Hide password' : 'Show password'}
                  >
                    {showPwd ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
              </div>

              <button
                type="submit"
                disabled={busy || googleBusy}
                className="flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-500 py-3 text-sm font-black text-slate-950 shadow-lg shadow-emerald-500/20 transition hover:bg-emerald-400 disabled:opacity-60"
              >
                <LogIn className="h-4 w-4" />
                {busy ? 'Signing in...' : 'Sign In to Dashboard'}
              </button>

              <div className="relative flex items-center py-0.5">
                <div className="flex-grow border-t border-gray-300/80 dark:border-[#24322d]" />
                <span className="mx-3 shrink-0 text-[10px] font-bold uppercase tracking-wider text-gray-400 dark:text-slate-500">
                  or
                </span>
                <div className="flex-grow border-t border-gray-300/80 dark:border-[#24322d]" />
              </div>

              <button
                type="button"
                disabled={busy || googleBusy}
                onClick={() => void handleGoogleLogin()}
                className="flex w-full items-center justify-center gap-2.5 rounded-xl border border-gray-300 bg-white py-2.5 text-sm font-bold text-gray-800 shadow-xs transition hover:bg-gray-50 disabled:opacity-60 dark:border-[#283832] dark:bg-[#141d1a] dark:text-slate-100 dark:hover:bg-[#1a2521]"
              >
                <svg className="h-4 w-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
                  <path
                    fill="#4285F4"
                    d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
                  />
                  <path
                    fill="#34A853"
                    d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
                  />
                  <path
                    fill="#FBBC05"
                    d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l3.66-2.84z"
                  />
                  <path
                    fill="#EA4335"
                    d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"
                  />
                </svg>
                <span>{googleBusy ? 'Verifying Google account...' : 'Continue with Google'}</span>
              </button>
              <p className="text-center text-[10px] text-gray-400 dark:text-slate-500">
                Optional Google sign-in • Restricted to authorized emails &amp; syncs cloud history
              </p>
            </form>
          ) : (
            <form onSubmit={handleChangePassword} className="mt-5 space-y-3.5">
              <div>
                <label className="mb-1 block text-[11px] font-bold uppercase tracking-wider text-gray-600 dark:text-slate-400">
                  Login ID
                </label>
                <input
                  type="text"
                  value={loginId}
                  onChange={(e) => setLoginId(e.target.value)}
                  className="w-full rounded-xl border border-gray-300 bg-gray-50 px-3 py-2 text-base font-bold text-gray-900 outline-none focus:border-emerald-500 dark:border-[#24322d] dark:bg-[#131a18] dark:text-white sm:text-sm"
                />
              </div>

              <div>
                <label className="mb-1 block text-[11px] font-bold uppercase tracking-wider text-gray-600 dark:text-slate-400">
                  Current Password
                </label>
                <div className="relative">
                  <input
                    type={showCurrent ? 'text' : 'password'}
                    value={currentPassword}
                    onChange={(e) => setCurrentPassword(e.target.value)}
                    placeholder="Enter Current Password"
                    className="w-full rounded-xl border border-gray-300 bg-gray-50 py-2 pl-3 pr-10 text-base font-bold text-gray-900 outline-none focus:border-emerald-500 dark:border-[#24322d] dark:bg-[#131a18] dark:text-white sm:text-sm"
                  />
                  <button
                    type="button"
                    onClick={() => setShowCurrent((v) => !v)}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-700 dark:hover:text-white"
                    aria-label="Toggle current password"
                  >
                    {showCurrent ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
              </div>

              <div>
                <label className="mb-1 block text-[11px] font-bold uppercase tracking-wider text-gray-600 dark:text-slate-400">
                  New Password
                </label>
                <div className="relative">
                  <input
                    type={showNew ? 'text' : 'password'}
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    placeholder="Minimum 4 characters"
                    className="w-full rounded-xl border border-gray-300 bg-gray-50 py-2 pl-3 pr-10 text-base font-bold text-gray-900 outline-none focus:border-emerald-500 dark:border-[#24322d] dark:bg-[#131a18] dark:text-white sm:text-sm"
                  />
                  <button
                    type="button"
                    onClick={() => setShowNew((v) => !v)}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-700 dark:hover:text-white"
                    aria-label="Toggle new password"
                  >
                    {showNew ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
              </div>

              <div>
                <label className="mb-1 block text-[11px] font-bold uppercase tracking-wider text-gray-600 dark:text-slate-400">
                  Confirm New Password
                </label>
                <input
                  type={showNew ? 'text' : 'password'}
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  placeholder="Re-enter New Password"
                  className="w-full rounded-xl border border-gray-300 bg-gray-50 px-3 py-2 text-base font-bold text-gray-900 outline-none focus:border-emerald-500 dark:border-[#24322d] dark:bg-[#131a18] dark:text-white sm:text-sm"
                />
              </div>

              <button
                type="submit"
                disabled={busy}
                className="flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-500 py-2.5 text-sm font-black text-slate-950 shadow-lg shadow-emerald-500/20 transition hover:bg-emerald-400 disabled:opacity-60"
              >
                <KeyRound className="h-4 w-4" />
                {busy ? 'Updating...' : 'Update Password'}
              </button>
            </form>
          )}
        </div>
      </div>

      <p className="mt-5 text-center text-[11px] font-semibold text-gray-500 dark:text-slate-500">
        Rahul’s Call-Put Module • Live SENSEX, NIFTY50, BANK NIFTY, MCX &amp; NSE Options
      </p>
    </div>
  );
};

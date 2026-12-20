import React, { useEffect, useRef, useState } from 'react';
import {
  Activity,
  Bell,
  BellOff,
  KeyRound,
  Loader2,
  LogOut,
  Moon,
  Play,
  Radio,
  RefreshCw,
  Search,
  SlidersHorizontal,
  Sun,
  X,
} from 'lucide-react';
import { FeedMode, ThemeMode, UniversalSearchItem } from '../../shared/types';
import { formatInr, formatNumber } from '../utils/format';
import { authFetch } from '../utils/auth';

interface HeaderProps {
  connected: boolean;
  ticksPerSec: number;
  feedMode: FeedMode;
  soundEnabled: boolean;
  dataSourceLabel: string;
  theme: ThemeMode;
  openCount: number;
  netPnlRs: number;
  searchQuery: string;
  onSearchChange: (q: string) => void;
  onJumpToNotifications: () => void;
  onToggleTheme: () => void;
  onToggleFeedMode: () => void;
  onToggleSound: () => void;
  onOpenSettings: () => void;
  onOpenChangePassword: () => void;
  onLogout: () => void;
  onTriggerScan: () => void;
  onSelectSearchItem?: (item: UniversalSearchItem) => void;
}

export const Header: React.FC<HeaderProps> = ({
  connected,
  ticksPerSec,
  feedMode,
  soundEnabled,
  dataSourceLabel,
  theme,
  openCount,
  netPnlRs,
  searchQuery,
  onSearchChange,
  onJumpToNotifications,
  onToggleTheme,
  onToggleFeedMode,
  onToggleSound,
  onOpenSettings,
  onOpenChangePassword,
  onLogout,
  onTriggerScan,
  onSelectSearchItem,
}) => {
  const [searchResults, setSearchResults] = useState<UniversalSearchItem[]>([]);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchLoading, setSearchLoading] = useState(false);
  const [activeIdx, setActiveIdx] = useState(0);
  const searchWrapRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const onDocDown = (e: MouseEvent) => {
      if (searchWrapRef.current && !searchWrapRef.current.contains(e.target as Node)) {
        setSearchOpen(false);
      }
    };
    document.addEventListener('mousedown', onDocDown);
    return () => document.removeEventListener('mousedown', onDocDown);
  }, []);

  useEffect(() => {
    if (!searchOpen) return;
    const ctrl = new AbortController();
    const timer = setTimeout(async () => {
      setSearchLoading(true);
      try {
        const res = await authFetch(`/api/search?q=${encodeURIComponent(searchQuery)}`, {
          signal: ctrl.signal,
        });
        if (res.ok) {
          const json = (await res.json()) as { items?: UniversalSearchItem[] };
          setSearchResults(json.items ?? []);
          setActiveIdx(0);
        }
      } catch {
        // ignore abort
      } finally {
        setSearchLoading(false);
      }
    }, 180);
    return () => {
      clearTimeout(timer);
      ctrl.abort();
    };
  }, [searchQuery, searchOpen]);

  const handlePickItem = (item: UniversalSearchItem) => {
    setSearchOpen(false);
    onSelectSearchItem?.(item);
  };

  return (
    <header className="sticky top-0 z-30 border-b border-gray-300 bg-white/95 shadow-xs backdrop-blur-md dark:border-[#1f2b27] dark:bg-[#101514]/95">
      <div className="mx-auto flex max-w-[1650px] flex-col gap-2.5 px-3 py-2.5 sm:px-5 xl:flex-row xl:items-center xl:justify-between">
        {/* Left: Image-1 Logo + Brand Title + Live Hz Pill */}
        <div className="flex min-w-0 items-center justify-between gap-2">
          <div className="flex min-w-0 flex-1 items-center gap-2.5 sm:gap-3">
            <div className="flex shrink-0 items-center gap-1.5">
              <div className="relative h-10 w-10 shrink-0 overflow-hidden rounded-xl border border-gray-300 bg-black shadow-sm dark:border-[#2a3934] sm:h-12 sm:w-12">
                <img
                  src="/logo.jpg"
                  alt="Rahul's Call-Put Module Logo"
                  className="h-full w-full object-cover"
                />
                <span
                  className={`absolute bottom-0.5 right-0.5 h-2.5 w-2.5 rounded-full border border-black ${
                    connected ? 'bg-emerald-400 animate-pulse' : 'bg-red-500'
                  }`}
                />
              </div>
              <div className="h-10 w-10 shrink-0 overflow-hidden rounded-xl border border-emerald-500/45 bg-black shadow-sm sm:h-12 sm:w-12">
                <img
                  src="/rahul-photo.jpg"
                  alt="Rahul Portrait"
                  className="h-full w-full object-cover object-[72%_25%]"
                />
              </div>
            </div>

            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
                <h1 className="font-display truncate text-base font-extrabold tracking-tight text-gray-900 dark:text-white sm:text-xl md:text-2xl">
                  Rahul’s Call-Put Module
                </h1>
                <span className="inline-flex shrink-0 items-center gap-1 rounded-full border border-emerald-500/35 bg-emerald-50 px-2 py-0.5 text-[10px] font-bold text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-400">
                  <Radio className="h-2.5 w-2.5 animate-pulse" />
                  {ticksPerSec > 0 ? `${ticksPerSec} Hz STREAM` : '4–5 Hz STREAM'}
                </span>
              </div>
              <p className="truncate text-[10px] font-medium text-gray-500 dark:text-slate-400 sm:text-[11px]">
                {dataSourceLabel}
              </p>
            </div>
          </div>

          {/* Mobile quick Theme + Settings buttons */}
          <div className="flex shrink-0 items-center gap-1.5 xl:hidden">
            <button
              type="button"
              onClick={onToggleTheme}
              className="rounded-lg border border-gray-300 bg-gray-100 p-2 text-gray-700 dark:border-[#24322d] dark:bg-[#17201d] dark:text-slate-200"
              aria-label="Toggle theme"
            >
              {theme === 'dark' ? <Sun className="h-4 w-4 text-amber-400" /> : <Moon className="h-4 w-4" />}
            </button>
            <button
              type="button"
              onClick={onOpenChangePassword}
              className="rounded-lg border border-gray-300 bg-gray-100 p-2 text-gray-700 dark:border-[#24322d] dark:bg-[#17201d] dark:text-slate-200"
              aria-label="Change Password"
              title="Change Password"
            >
              <KeyRound className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={onLogout}
              className="rounded-lg border border-red-300 bg-red-50 p-2 text-red-700 dark:border-red-500/40 dark:bg-red-500/15 dark:text-red-300"
              aria-label="Logout"
              title="Logout"
            >
              <LogOut className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={onOpenSettings}
              className="rounded-lg border border-gray-300 bg-gray-900 p-2 text-white dark:border-[#24322d] dark:bg-[#1c2622]"
              aria-label="Settings"
            >
              <SlidersHorizontal className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Center: Universal Search Bar (NSE ALL Companies, MCX ALL Futures, ALL CE/PE Option Strikes) */}
        <div ref={searchWrapRef} className="relative flex-1 xl:max-w-sm">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400 dark:text-slate-500" />
          <input
            type="text"
            value={searchQuery}
            onFocus={() => setSearchOpen(true)}
            onChange={(e) => {
              onSearchChange(e.target.value);
              setSearchOpen(true);
            }}
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                setSearchOpen(false);
              } else if (e.key === 'ArrowDown' && searchResults.length > 0) {
                e.preventDefault();
                setActiveIdx((prev) => (prev + 1) % searchResults.length);
              } else if (e.key === 'ArrowUp' && searchResults.length > 0) {
                e.preventDefault();
                setActiveIdx((prev) => (prev - 1 + searchResults.length) % searchResults.length);
              } else if (e.key === 'Enter' && searchOpen && searchResults[activeIdx]) {
                e.preventDefault();
                handlePickItem(searchResults[activeIdx]);
              }
            }}
            placeholder="Search NSE stocks, MCX futures, CE/PE strikes..."
            className="w-full rounded-xl border border-gray-300 bg-gray-50 py-2 pl-9 pr-8 text-xs font-medium text-gray-900 placeholder-gray-400 outline-none focus:border-emerald-500 dark:border-[#222e2a] dark:bg-[#151d1b] dark:text-white dark:placeholder-slate-500"
          />
          {searchQuery && (
            <button
              type="button"
              aria-label="Clear search"
              onClick={() => {
                onSearchChange('');
                setSearchOpen(true);
              }}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-700 dark:hover:text-white"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}

          {searchOpen && (
            <div className="absolute left-0 right-0 top-[calc(100%+6px)] z-50 max-h-[380px] overflow-y-auto rounded-xl border border-gray-300 bg-white shadow-2xl dark:border-[#283631] dark:bg-[#121917] sm:min-w-[390px]">
              <div className="sticky top-0 flex items-center justify-between border-b border-gray-200 bg-gray-50 px-3 py-1.5 text-[10px] font-bold text-gray-500 dark:border-[#1f2b27] dark:bg-[#0f1513] dark:text-slate-400">
                <span>NSE Listed • MCX Futures • CE/PE Options</span>
                {searchLoading && <Loader2 className="h-3 w-3 animate-spin text-emerald-500" />}
              </div>

              {!searchLoading && searchResults.length === 0 ? (
                <div className="px-3 py-5 text-center text-xs text-gray-500 dark:text-slate-400">
                  No scripts found for “{searchQuery}”
                </div>
              ) : (
                <div className="divide-y divide-gray-100 dark:divide-[#1b2622]">
                  {searchResults.map((it, idx) => {
                    const isOpt = it.entityType === 'OPTION' || it.entityType === 'MCX_OPT';
                    const isFut = it.entityType === 'FUTURE' || it.entityType === 'MCX_FUT';
                    const badgeCls = isOpt
                      ? it.optionSide === 'PE'
                        ? 'bg-red-100 text-red-700 dark:bg-red-500/20 dark:text-red-300'
                        : 'bg-emerald-100 text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-300'
                      : isFut
                        ? 'bg-amber-100 text-amber-800 dark:bg-amber-500/20 dark:text-amber-300'
                        : 'bg-cyan-100 text-cyan-800 dark:bg-cyan-500/20 dark:text-cyan-300';
                    return (
                      <button
                        key={it.id}
                        type="button"
                        onMouseEnter={() => setActiveIdx(idx)}
                        onClick={() => handlePickItem(it)}
                        className={`flex w-full items-center justify-between gap-2 px-3 py-2 text-left transition ${
                          idx === activeIdx
                            ? 'bg-emerald-50 dark:bg-emerald-500/15'
                            : 'hover:bg-gray-50 dark:hover:bg-[#18221f]'
                        }`}
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5">
                            <span className={`shrink-0 rounded px-1.5 py-0.5 text-[9px] font-extrabold ${badgeCls}`}>
                              {it.exchange} {it.entityType.replace('_', ' ')}
                            </span>
                            <span className="truncate text-xs font-extrabold text-gray-900 dark:text-white">
                              {it.title}
                            </span>
                          </div>
                          <div className="mt-0.5 truncate text-[10px] text-gray-500 dark:text-slate-400">
                            {it.subtitle}
                          </div>
                        </div>

                        {it.ltp !== undefined && it.ltp > 0 && (
                          <div className="font-mono-num shrink-0 text-right">
                            <div className="text-xs font-extrabold text-gray-900 dark:text-white">
                              {it.exchange === 'GLOBAL' ? '$' : '₹'}
                              {formatNumber(it.ltp, it.exchange === 'MCX' && !isOpt ? 0 : 2)}
                            </div>
                            {it.changePct !== undefined && (
                              <div
                                className={`text-[10px] font-bold ${
                                  it.changePct >= 0
                                    ? 'text-green-600 dark:text-emerald-400'
                                    : 'text-red-600 dark:text-red-400'
                                }`}
                              >
                                {it.changePct >= 0 ? '+' : ''}
                                {it.changePct.toFixed(2)}%
                              </div>
                            )}
                          </div>
                        )}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Right: Image-3 Style Controls + Balance/P&L Pill + Bell + User Pill */}
        <div className="flex flex-wrap items-center gap-2">
          {/* Net P/L Balance Pill */}
          <div className="classic-subtle hidden items-center gap-2 rounded-xl px-3 py-1.5 sm:flex">
            <span className="text-[10px] font-bold uppercase text-gray-500 dark:text-slate-400">
              Net P/L
            </span>
            <span
              className={`font-mono-num text-xs font-extrabold ${
                netPnlRs >= 0
                  ? 'text-green-600 dark:text-emerald-400'
                  : 'text-red-600 dark:text-red-400'
              }`}
            >
              {formatInr(netPnlRs, true)}
            </span>
          </div>

          {/* Bell with Open Count */}
          <button
            type="button"
            onClick={onJumpToNotifications}
            className="classic-subtle relative rounded-xl p-2 text-gray-700 hover:bg-gray-100 dark:text-slate-200 dark:hover:bg-[#1c2622]"
            title="View Tips Tab"
          >
            <Bell className="h-4 w-4" />
            {openCount > 0 && (
              <span className="font-mono-num absolute -right-1 -top-1 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-emerald-500 px-1 text-[9px] font-extrabold text-slate-950">
                {openCount}
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={onToggleFeedMode}
            className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-bold transition ${
              feedMode === 'ACTIVE_SIMULATOR'
                ? 'border-red-300 bg-red-50 text-red-700 hover:bg-red-100 dark:border-red-500/40 dark:bg-red-500/15 dark:text-red-300'
                : 'border-gray-300 bg-white text-gray-800 hover:bg-gray-100 dark:border-[#24322d] dark:bg-[#161f1c] dark:text-slate-200 dark:hover:bg-[#1d2824]'
            }`}
          >
            {feedMode === 'ACTIVE_SIMULATOR' ? (
              <>
                <Play className="h-3.5 w-3.5 fill-current" />
                <span>Sim Active</span>
              </>
            ) : (
              <>
                <Activity className="h-3.5 w-3.5 text-emerald-500" />
                <span>Live Exchange</span>
              </>
            )}
          </button>

          <button
            type="button"
            onClick={onTriggerScan}
            className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-500 px-3 py-2 text-xs font-extrabold text-slate-950 shadow-xs transition hover:bg-emerald-400"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            <span>Scan Now</span>
          </button>

          <button
            type="button"
            onClick={onToggleSound}
            className={`inline-flex items-center gap-1 rounded-xl border px-2.5 py-2 text-xs font-semibold transition ${
              soundEnabled
                ? 'border-gray-300 bg-gray-50 text-gray-800 dark:border-[#24322d] dark:bg-[#161f1c] dark:text-slate-200'
                : 'border-gray-200 bg-gray-100 text-gray-400 dark:border-[#1c2522] dark:bg-[#101514] dark:text-slate-500'
            }`}
            title={soundEnabled ? 'Sound Alerts ON' : 'Sound Alerts OFF'}
          >
            {soundEnabled ? (
              <Bell className="h-3.5 w-3.5 text-emerald-500" />
            ) : (
              <BellOff className="h-3.5 w-3.5" />
            )}
          </button>

          <button
            type="button"
            onClick={onToggleTheme}
            className="hidden items-center gap-1.5 rounded-xl border border-gray-300 bg-gray-100 px-3 py-2 text-xs font-bold text-gray-800 transition hover:bg-gray-200 dark:border-[#24322d] dark:bg-[#161f1c] dark:text-slate-100 dark:hover:bg-[#1d2824] xl:inline-flex"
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

          <button
            type="button"
            onClick={onOpenChangePassword}
            className="hidden items-center gap-1 rounded-xl border border-gray-300 bg-gray-100 px-2.5 py-2 text-xs font-bold text-gray-700 transition hover:border-emerald-500/50 dark:border-[#24322d] dark:bg-[#161f1c] dark:text-slate-200 xl:inline-flex"
            title="Change Password"
          >
            <KeyRound className="h-3.5 w-3.5 text-emerald-500" />
            <span>Password</span>
          </button>

          <button
            type="button"
            onClick={onLogout}
            className="hidden items-center gap-1 rounded-xl border border-red-300/80 bg-red-50 px-2.5 py-2 text-xs font-bold text-red-700 transition hover:bg-red-100 dark:border-red-500/40 dark:bg-red-500/15 dark:text-red-300 xl:inline-flex"
            title="Logout"
          >
            <LogOut className="h-3.5 w-3.5" />
            <span>Logout</span>
          </button>

          {/* Rahul Profile / Settings Pill (modeled on Image-3 top-right profile pill) */}
          <button
            type="button"
            onClick={onOpenSettings}
            className="hidden items-center gap-2 rounded-xl border border-gray-300 bg-gray-900 px-3 py-1.5 text-left text-xs text-white transition hover:bg-gray-800 dark:border-[#283631] dark:bg-[#18211e] dark:hover:bg-[#1f2c27] xl:inline-flex"
          >
            <img
              src="/logo.jpg"
              alt="Rahul"
              className="h-6 w-6 rounded-full border border-emerald-400/50 object-cover"
            />
            <div className="leading-tight">
              <div className="font-bold">Rahul</div>
              <div className="text-[9px] text-emerald-400">Rules &amp; Setup</div>
            </div>
            <SlidersHorizontal className="ml-1 h-3.5 w-3.5 text-slate-400" />
          </button>
        </div>
      </div>
    </header>
  );
};

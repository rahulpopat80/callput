import React, { useEffect, useMemo, useState } from 'react';
import {
  Check,
  CheckSquare,
  Copy,
  ExternalLink,
  Maximize2,
  Minimize2,
  Pin,
  Square,
  Sparkles,
  LayoutGrid,
  Table as TableIcon,
} from 'lucide-react';
import { TradeSignal } from '../../shared/types';
import {
  ENTRY_TEXT_CLASS,
  formatInr,
  formatNarration,
  formatNumber,
  formatRelativeAgo,
  formatShortTime,
} from '../utils/format';
import { useNowTick } from '../hooks/useNowTick';
import { estimateTgtPoints, formatTgtPointsValue } from '../utils/tgtPoints';

interface NotificationTableProps {
  signals: TradeSignal[];
  onTogglePin: (id: string) => void;
  onSelectSignal: (signal: TradeSignal) => void;
  onManualClose: (id: string, outcome: 'TGT1' | 'EXIT') => void;
}

export const NotificationTable: React.FC<NotificationTableProps> = ({
  signals,
  onTogglePin,
  onSelectSignal,
}) => {
  const [mobileLayout, setMobileLayout] = useState<'cards' | 'table'>('cards');
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [isMaximized, setIsMaximized] = useState(false);
  const nowMs = useNowTick(15000);

  useEffect(() => {
    if (!isMaximized) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        setIsMaximized(false);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isMaximized]);

  // Pinned (checked checkbox) ALWAYS stay on top; rest sorted newest entry first
  const openOnly = useMemo(
    () =>
      signals
        .filter((s) => s.result === 'OPEN')
        .sort((a, b) => {
          if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
          return b.createdAt - a.createdAt;
        }),
    [signals]
  );
  const totalPnl = openOnly.reduce((sum, s) => sum + (s.pnl || 0), 0);

  const handleCopyNarration = (e: React.MouseEvent, id: string, text: string) => {
    e.stopPropagation();
    try {
      void navigator.clipboard?.writeText(text);
    } catch {
      // ignore clipboard errors
    }
    setCopiedId(id);
    setTimeout(() => setCopiedId((prev) => (prev === id ? null : prev)), 1400);
  };

  if (openOnly.length === 0) {
    return (
      <div className="classic-card flex flex-col items-center justify-center rounded-xl border-dashed px-4 py-14 text-center">
        <Sparkles className="h-9 w-9 text-gray-400 dark:text-slate-500" />
        <h3 className="mt-3 text-base font-bold text-gray-800 dark:text-slate-200">
          No Active OPEN Signals Right Now
        </h3>
        <p className="mt-1 max-w-md text-xs text-gray-500 dark:text-slate-400">
          The 5-minute indicator engine scans active exchanges (MCX live in evening; NSE/BSE during 9:15 AM – 3:30 PM). Any 100% aligned setup will trigger a notification and appear here immediately.
        </p>
      </div>
    );
  }

  return (
    <div
      className={`font-clean ${
        isMaximized
          ? 'fixed inset-0 z-50 flex flex-col gap-2 overflow-hidden bg-gray-50 p-3 dark:bg-[#0b0f0e] sm:p-4'
          : 'space-y-3'
      }`}
    >
      {/* Top Toolbar: Live Summary + Maximize Full-Screen Button */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-xs font-bold text-gray-700 dark:text-slate-300">
          {openOnly.length} OPEN • Total P/L:{' '}
          <strong
            className={
              totalPnl >= 0
                ? 'text-green-600 dark:text-emerald-400'
                : 'text-red-600 dark:text-red-400'
            }
          >
            {formatInr(totalPnl, true)}
          </strong>
          {isMaximized && (
            <span className="ml-2 rounded bg-emerald-500/15 px-2 py-0.5 text-[10px] font-extrabold text-emerald-700 dark:text-emerald-300">
              Tips Tab • Full Screen
            </span>
          )}
        </span>

        <div className="flex items-center gap-2">
          <div className="inline-flex rounded-lg border border-gray-300 bg-gray-100 p-0.5 dark:border-slate-700 dark:bg-slate-900 md:hidden">
            <button
              type="button"
              onClick={() => setMobileLayout('cards')}
              className={`inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-bold ${
                mobileLayout === 'cards'
                  ? 'bg-white text-gray-900 shadow-xs dark:bg-slate-700 dark:text-white'
                  : 'text-gray-500 dark:text-slate-400'
              }`}
            >
              <LayoutGrid className="h-3 w-3" /> Cards
            </button>
            <button
              type="button"
              onClick={() => setMobileLayout('table')}
              className={`inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-bold ${
                mobileLayout === 'table'
                  ? 'bg-white text-gray-900 shadow-xs dark:bg-slate-700 dark:text-white'
                  : 'text-gray-500 dark:text-slate-400'
              }`}
            >
              <TableIcon className="h-3 w-3" /> Table
            </button>
          </div>

          <button
            type="button"
            onClick={() => setIsMaximized((prev) => !prev)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-500/50 bg-emerald-500/10 px-2.5 py-1.5 text-[11px] font-bold text-emerald-800 transition hover:bg-emerald-500/20 dark:text-emerald-300"
            title={isMaximized ? 'Exit Full Screen (Esc)' : 'Maximize Tips Tab'}
          >
            {isMaximized ? (
              <>
                <Minimize2 className="h-3.5 w-3.5" />
                <span>Minimize</span>
              </>
            ) : (
              <>
                <Maximize2 className="h-3.5 w-3.5" />
                <span>Maximize</span>
              </>
            )}
          </button>
        </div>
      </div>

      {/* Mobile Cards View */}
      {mobileLayout === 'cards' && (
        <div className="grid grid-cols-1 gap-3 md:hidden">
          {openOnly.map((sig) => {
            const isCe = sig.callPut === 'CE';
            const isProfit = sig.pnl >= 0;
            const tgtEst = estimateTgtPoints(sig);
            return (
              <div
                key={sig.id}
                onClick={() => onSelectSignal(sig)}
                className={`classic-card cursor-pointer rounded-xl p-3.5 transition ${
                  sig.pinned
                    ? 'ring-2 ring-emerald-500/60 dark:ring-emerald-400/50'
                    : 'hover:border-gray-400 dark:hover:border-slate-600'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      aria-label={sig.pinned ? `Unpin ${sig.scriptName}` : `Pin ${sig.scriptName} to top`}
                      aria-pressed={sig.pinned}
                      onPointerDown={(e) => e.stopPropagation()}
                      onMouseDown={(e) => e.stopPropagation()}
                      onClick={(e) => {
                        e.stopPropagation();
                        e.preventDefault();
                        onTogglePin(sig.id);
                      }}
                      className={`-ml-2 -my-1.5 flex h-11 w-11 shrink-0 items-center justify-center rounded-xl transition active:scale-95 ${
                        sig.pinned
                          ? 'bg-emerald-500/15 text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-300'
                          : 'text-gray-600 hover:bg-gray-100 dark:text-slate-300 dark:hover:bg-slate-800'
                      }`}
                      title={sig.pinned ? 'Unpin from top' : 'Pin to top'}
                    >
                      {sig.pinned ? (
                        <CheckSquare className="h-6 w-6" />
                      ) : (
                        <Square className="h-6 w-6 text-gray-400 dark:text-slate-500" />
                      )}
                    </button>
                    <span
                      className={`rounded px-2 py-0.5 text-xs font-extrabold ${
                        isCe
                          ? 'bg-green-100 text-green-700 dark:bg-green-500/20 dark:text-green-400'
                          : 'bg-red-100 text-red-700 dark:bg-red-500/20 dark:text-red-400'
                      }`}
                    >
                      {sig.callPut}
                    </span>
                    <span className="font-display text-sm font-extrabold text-gray-900 dark:text-white">
                      {sig.scriptName}
                    </span>
                    {sig.isTodayExpiry && (
                      <span className="rounded bg-red-600 px-1.5 py-0.5 text-[10px] font-bold text-white">
                        Today Expiry
                      </span>
                    )}
                  </div>
                  <span className="font-mono-num rounded-full border border-gray-300 bg-gray-100 px-2 py-0.5 text-[11px] font-bold text-gray-800 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200">
                    {sig.chancePct}%
                  </span>
                </div>

                <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-[11px] text-gray-500 dark:text-slate-400">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span>
                      {sig.date} • {formatShortTime(sig.time)}{' '}
                      <span className="font-semibold text-gray-400 dark:text-slate-500">
                        ({formatRelativeAgo(sig.createdAt, nowMs)})
                      </span>
                    </span>
                    <span
                      className={`rounded px-1.5 py-0.5 text-[10px] font-bold ${
                        (sig.signalType || "Rahul's Ind 2") === "Rahul's Ind 1"
                          ? 'bg-amber-500/15 text-amber-600 dark:bg-amber-500/20 dark:text-amber-300'
                          : 'bg-cyan-500/15 text-cyan-700 dark:bg-cyan-500/20 dark:text-cyan-300'
                      }`}
                    >
                      {sig.signalType || "Rahul's Ind 2"}
                    </span>
                  </div>
                  <span className="font-mono-num font-semibold text-gray-800 dark:text-slate-200">
                    {sig.strikeLabel} • {sig.expDate} • Lot {sig.lotSize}
                  </span>
                </div>

                <div className="font-mono-num mt-1.5 flex items-center justify-between gap-2 rounded-lg border border-gray-200/80 bg-gray-50/70 px-2 py-1 text-[10px] font-bold text-gray-700 dark:border-slate-700/70 dark:bg-slate-800/50 dark:text-slate-200">
                  <span className="truncate">{formatNarration(sig)}</span>
                  <button
                    type="button"
                    onClick={(e) => handleCopyNarration(e, sig.id, formatNarration(sig))}
                    className="shrink-0 rounded p-0.5 text-gray-400 hover:text-emerald-500"
                    title="Copy Narration"
                  >
                    {copiedId === sig.id ? (
                      <Check className="h-3 w-3 text-emerald-500" />
                    ) : (
                      <Copy className="h-3 w-3" />
                    )}
                  </button>
                </div>

                <div className="mt-2.5 grid grid-cols-2 gap-2 text-center">
                  <div className="classic-subtle rounded-lg p-2">
                    <div className="text-[10px] text-gray-500 dark:text-slate-400">Entry / Live</div>
                    <div className="font-mono-num text-xs font-bold text-gray-900 dark:text-white">
                      <span className={`font-extrabold ${ENTRY_TEXT_CLASS}`}>
                        {formatNumber(sig.entry, 2)}
                      </span>{' '}
                      → {formatNumber(sig.liveRate, 2)}
                    </div>
                  </div>
                  <div
                    className="classic-subtle rounded-lg p-2"
                    title={tgtEst.logicSummary}
                  >
                    <div className="text-[10px] text-gray-500 dark:text-slate-400">
                      TGT Points ({tgtEst.confidence})
                    </div>
                    <div
                      className={`font-mono-num text-xs font-extrabold ${
                        tgtEst.confidence === 'Exit'
                          ? 'text-red-600 dark:text-red-400'
                          : tgtEst.confidence === 'High'
                            ? 'text-emerald-700 dark:text-emerald-400'
                            : 'text-amber-700 dark:text-amber-300'
                      }`}
                    >
                      {formatTgtPointsValue(tgtEst.expectedPts, sig.segment)} pts{' '}
                      <span className="text-[10px] font-semibold opacity-80">({tgtEst.driver})</span>
                    </div>
                  </div>
                  <div className="classic-subtle rounded-lg p-2">
                    <div className="text-[10px] text-gray-500 dark:text-slate-400">P/L</div>
                    <div
                      className={`font-mono-num text-xs font-extrabold ${
                        isProfit
                          ? 'text-green-600 dark:text-green-400'
                          : 'text-red-600 dark:text-red-400'
                      }`}
                    >
                      {formatInr(sig.pnl, true)}
                    </div>
                  </div>
                  <div className="classic-subtle rounded-lg p-2">
                    <div className="text-[10px] text-gray-500 dark:text-slate-400">Result</div>
                    <div className="text-xs font-bold text-gray-800 dark:text-slate-200">
                      {sig.t1Hit ? 'OPEN (T1 Hit)' : sig.result}
                    </div>
                  </div>
                </div>

                <div className="mt-2 flex items-center justify-between text-[11px] font-bold">
                  <span className="font-mono-num text-green-700 dark:text-green-400">
                    T1: {sig.target1} | T2: {sig.target2}
                  </span>
                  <span className="font-mono-num text-red-600 dark:text-red-400">SL: {sig.sl}</span>
                </div>

                <div className="classic-subtle mt-2 rounded-lg px-2.5 py-1.5 text-xs font-semibold text-gray-800 dark:text-slate-200">
                  {sig.suggestion.replace(/\b(Monthly|Weekly)\s+Expiry\s*\(([^)]+)\)/gi, '$2')}
                </div>
              </div>
            );
          })}

          {/* Mobile Total Footer Card */}
          <div className="classic-card flex items-center justify-between rounded-xl px-4 py-3 text-xs font-extrabold">
            <span className="text-gray-700 dark:text-slate-300">
              TOTAL OPEN P/L ({openOnly.length} Positions)
            </span>
            <span
              className={`font-mono-num text-sm ${
                totalPnl >= 0
                  ? 'text-green-600 dark:text-green-400'
                  : 'text-red-600 dark:text-red-400'
              }`}
            >
              {formatInr(totalPnl, true)}
            </span>
          </div>
        </div>
      )}

      {/* Desktop Fit-to-Screen Table (Zero horizontal scroll, Arial font, Narration after Lot Size, Suggestion LAST) */}
      <div
        className={`${
          mobileLayout === 'table' || isMaximized ? 'block' : 'hidden md:block'
        } classic-card overflow-hidden rounded-xl ${isMaximized ? 'flex-1 overflow-y-auto' : ''}`}
      >
        <div className="w-full overflow-x-auto lg:overflow-x-hidden">
          <table className="w-full min-w-[980px] border-collapse text-left text-[10.5px] leading-snug lg:min-w-0">
            <thead>
              <tr className="classic-thead text-[9.5px] font-bold uppercase tracking-tight">
                <th className="px-1.5 py-2">Date</th>
                <th className="px-1.5 py-2">Time</th>
                <th className="px-1.5 py-2">Type</th>
                <th className="px-1 py-2 text-center">CE/PE</th>
                <th className="px-1.5 py-2">Script</th>
                <th className="px-1.5 py-2">Exp. Date</th>
                <th className="px-1.5 py-2">Strike</th>
                <th className="px-1 py-2 text-right">Lot</th>
                <th className="px-1.5 py-2">Narration</th>
                <th className="px-1 py-2 text-center">Pin</th>
                <th className={`px-1.5 py-2 text-right ${ENTRY_TEXT_CLASS}`}>Entry</th>
                <th
                  className="px-1.5 py-2 text-right text-emerald-700 dark:text-emerald-400"
                  title="Logic-based expected points capture (R:R, Conviction %, Checklist, ATR & Live Momentum)"
                >
                  TGT Points
                </th>
                <th className="px-1.5 py-2 text-right">Live</th>
                <th className="px-1.5 py-2 text-right">P/L</th>
                <th className="px-1.5 py-2 text-right">Tgt-1</th>
                <th className="px-1.5 py-2 text-right">Tgt-2</th>
                <th className="px-1.5 py-2 text-right">SL</th>
                <th className="px-1.5 py-2 text-center">Result</th>
                <th className="px-1 py-2 text-right">Ch%</th>
                <th className="px-1.5 py-2">Suggestion</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-200 dark:divide-slate-800">
              {openOnly.map((sig) => {
                const isCe = sig.callPut === 'CE';
                const isProfit = sig.pnl >= 0;
                const narration = formatNarration(sig);
                const tgtEst = estimateTgtPoints(sig);
                return (
                  <tr
                    key={sig.id}
                    onClick={() => onSelectSignal(sig)}
                    className={`group cursor-pointer transition-colors hover:bg-gray-50 dark:hover:bg-slate-800/55 ${
                      sig.pinned ? 'bg-gray-100/80 dark:bg-slate-800/40' : ''
                    }`}
                  >
                    <td className="px-1.5 py-2 text-gray-700 dark:text-slate-300">
                      {sig.date}
                    </td>
                    <td className="px-1.5 py-2 text-gray-700 dark:text-slate-300">
                      <div className="font-bold text-gray-900 dark:text-slate-100">
                        {formatShortTime(sig.time)}
                      </div>
                      <div className="text-[9px] text-gray-400 dark:text-slate-500">
                        {formatRelativeAgo(sig.createdAt, nowMs)}
                      </div>
                    </td>
                    <td className="px-1.5 py-2">
                      <span
                        className={`inline-block rounded px-1.5 py-0.5 text-[9px] font-bold ${
                          (sig.signalType || "Rahul's Ind 2") === "Rahul's Ind 1"
                            ? 'bg-amber-100 text-amber-700 dark:bg-amber-500/20 dark:text-amber-300'
                            : 'bg-cyan-100 text-cyan-700 dark:bg-cyan-500/20 dark:text-cyan-300'
                        }`}
                      >
                        {sig.signalType === "Rahul's Ind 1" ? 'Ind 1' : 'Ind 2'}
                      </span>
                    </td>
                    <td className="px-1 py-2 text-center">
                      <span
                        className={`inline-block rounded px-1.5 py-0.5 text-[10px] font-bold ${
                          isCe
                            ? 'bg-green-100 text-green-700 dark:bg-green-500/20 dark:text-green-400'
                            : 'bg-red-100 text-red-700 dark:bg-red-500/20 dark:text-red-400'
                        }`}
                      >
                        {sig.callPut}
                      </span>
                    </td>
                    <td className="px-1.5 py-2">
                      <div className="flex flex-wrap items-center gap-1">
                        {sig.pinned && <Pin className="h-2.5 w-2.5 shrink-0 text-gray-700 dark:text-slate-300" />}
                        <span className="font-bold text-gray-900 dark:text-white">
                          {sig.scriptName}
                        </span>
                        {sig.isTodayExpiry && (
                          <span className="rounded bg-red-600 px-1 py-0.5 text-[8.5px] font-bold text-white">
                            Today Exp
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="px-1.5 py-2 text-gray-700 dark:text-slate-300">
                      {sig.expDate}
                    </td>
                    <td className="px-1.5 py-2 font-bold text-gray-900 dark:text-white">
                      {sig.strikeLabel}
                    </td>
                    <td className="px-1 py-2 text-right text-gray-700 dark:text-slate-300">
                      {sig.lotSize}
                    </td>
                    <td className="px-1.5 py-2">
                      <div className="inline-flex max-w-[165px] items-center gap-1 rounded border border-gray-200 bg-gray-50 px-1.5 py-0.5 text-[9.5px] font-bold text-gray-800 dark:border-slate-700 dark:bg-slate-800/70 dark:text-slate-200">
                        <span className="break-all leading-tight">{narration}</span>
                        <button
                          type="button"
                          onClick={(e) => handleCopyNarration(e, sig.id, narration)}
                          className="shrink-0 rounded p-0.5 text-gray-400 transition hover:text-emerald-500"
                          title="Copy Narration"
                        >
                          {copiedId === sig.id ? (
                            <Check className="h-3 w-3 text-emerald-500" />
                          ) : (
                            <Copy className="h-3 w-3" />
                          )}
                        </button>
                      </div>
                    </td>
                    <td
                      className="px-1 py-1 text-center"
                      onPointerDown={(e) => e.stopPropagation()}
                      onMouseDown={(e) => e.stopPropagation()}
                      onClick={(e) => {
                        e.stopPropagation();
                        e.preventDefault();
                        onTogglePin(sig.id);
                      }}
                    >
                      <button
                        type="button"
                        aria-label={sig.pinned ? `Unpin ${sig.scriptName}` : `Pin ${sig.scriptName} to top`}
                        aria-pressed={sig.pinned}
                        onPointerDown={(e) => e.stopPropagation()}
                        onMouseDown={(e) => e.stopPropagation()}
                        onClick={(e) => {
                          e.stopPropagation();
                          e.preventDefault();
                          onTogglePin(sig.id);
                        }}
                        className={`inline-flex min-h-[40px] min-w-[40px] items-center justify-center rounded-lg transition active:scale-95 md:min-h-[28px] md:min-w-[28px] ${
                          sig.pinned
                            ? 'bg-emerald-500/15 text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-300'
                            : 'hover:bg-gray-200 dark:hover:bg-slate-700'
                        }`}
                        title={sig.pinned ? 'Unpin from top' : 'Check to keep at top'}
                      >
                        {sig.pinned ? (
                          <CheckSquare className="h-5 w-5 md:h-4 md:w-4" />
                        ) : (
                          <Square className="h-5 w-5 text-gray-400 hover:text-gray-700 dark:text-slate-500 dark:hover:text-slate-300 md:h-4 md:w-4" />
                        )}
                      </button>
                    </td>
                    <td className={`px-1.5 py-2 text-right font-bold ${ENTRY_TEXT_CLASS}`}>
                      {formatNumber(sig.entry, 2)}
                    </td>
                    <td
                      className="px-1.5 py-2 text-right"
                      title={tgtEst.logicSummary}
                    >
                      <div
                        className={`font-extrabold leading-tight ${
                          tgtEst.confidence === 'Exit'
                            ? 'text-red-600 dark:text-red-400'
                            : tgtEst.confidence === 'High'
                              ? 'text-emerald-700 dark:text-emerald-400'
                              : tgtEst.confidence === 'Mod'
                                ? 'text-amber-700 dark:text-amber-300'
                                : 'text-gray-700 dark:text-slate-300'
                        }`}
                      >
                        {formatTgtPointsValue(tgtEst.expectedPts, sig.segment)}
                      </div>
                      <div className="text-[8.5px] font-semibold text-gray-500 dark:text-slate-400">
                        {tgtEst.driver} • {tgtEst.rrLabel}
                      </div>
                    </td>
                    <td className="px-1.5 py-2 text-right font-bold text-gray-900 dark:text-white">
                      {formatNumber(sig.liveRate, 2)}
                    </td>
                    <td
                      className={`px-1.5 py-2 text-right font-bold ${
                        isProfit
                          ? 'text-green-600 dark:text-emerald-400'
                          : 'text-red-600 dark:text-red-400'
                      }`}
                    >
                      {formatInr(sig.pnl, true)}
                    </td>
                    <td className="px-1.5 py-2 text-right font-bold text-green-700 dark:text-emerald-400">
                      {formatNumber(sig.target1, 2)}
                    </td>
                    <td className="px-1.5 py-2 text-right font-bold text-green-700 dark:text-emerald-400">
                      {formatNumber(sig.target2, 2)}
                    </td>
                    <td className="px-1.5 py-2 text-right font-bold text-red-600 dark:text-red-400">
                      {formatNumber(sig.sl, 2)}
                    </td>
                    <td className="px-1.5 py-2 text-center">
                      <span
                        className={`inline-block rounded-full border px-1.5 py-0.5 text-[9.5px] font-bold ${
                          sig.t1Hit
                            ? 'border-green-300 bg-green-50 text-green-700 dark:border-green-500/40 dark:bg-green-500/15 dark:text-green-300'
                            : 'border-gray-300 bg-gray-100 text-gray-800 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-200'
                        }`}
                      >
                        {sig.t1Hit ? 'T1 Hit' : 'OPEN'}
                      </span>
                    </td>
                    <td className="px-1 py-2 text-right font-bold">
                      <span
                        className={`inline-block rounded px-1 py-0.5 text-[9.5px] ${
                          sig.chancePct >= 80
                            ? 'bg-green-100 text-green-700 dark:bg-green-500/20 dark:text-green-400'
                            : 'bg-gray-100 text-gray-800 dark:bg-slate-800 dark:text-slate-200'
                        }`}
                      >
                        {sig.chancePct}%
                      </span>
                    </td>
                    <td className="px-1.5 py-2">
                      <span
                        className={`inline-block break-words rounded px-1.5 py-0.5 text-[9.5px] font-semibold leading-tight ${
                          sig.suggestion.includes('Exit')
                            ? 'bg-red-50 text-red-700 dark:bg-red-500/15 dark:text-red-300'
                            : sig.suggestion.includes('Tgt-1') ||
                                sig.suggestion.includes('Increase') ||
                                sig.suggestion.includes('Hold')
                              ? 'bg-green-50 text-green-700 dark:bg-green-500/15 dark:text-green-300'
                              : 'bg-gray-100 text-gray-800 dark:bg-slate-800 dark:text-slate-200'
                        }`}
                      >
                        {sig.suggestion.replace(/\b(Monthly|Weekly)\s+Expiry\s*\(([^)]+)\)/gi, '$2')}
                      </span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
            <tfoot>
              <tr className="border-t-2 border-gray-300 bg-gray-100 font-bold text-gray-900 dark:border-slate-700 dark:bg-slate-900 dark:text-white">
                <td colSpan={13} className="px-2 py-2.5 text-right text-[11px] uppercase">
                  TOTAL P/L ({openOnly.length} Open • Tips Tab)
                </td>
                <td
                  className={`px-1.5 py-2.5 text-right text-xs font-extrabold ${
                    totalPnl >= 0
                      ? 'text-green-600 dark:text-emerald-400'
                      : 'text-red-600 dark:text-red-400'
                  }`}
                >
                  {formatInr(totalPnl, true)}
                </td>
                <td colSpan={6} />
              </tr>
            </tfoot>
          </table>
        </div>
      </div>
    </div>
  );
};

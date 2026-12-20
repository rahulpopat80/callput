import React, { useMemo } from 'react';
import { Clock, ExternalLink, History } from 'lucide-react';
import { TradeSignal } from '../../shared/types';
import { isContractOverResult } from '../../shared/tipsRules';
import {
  ENTRY_TEXT_CLASS,
  formatInr,
  formatNumber,
  formatRelativeAgo,
  formatShortTime,
} from '../utils/format';
import { useNowTick } from '../hooks/useNowTick';

interface ContractOverTableProps {
  signals: TradeSignal[];
  retentionDays: number;
  onSelectSignal: (signal: TradeSignal) => void;
}

export function getContractOverPnl(sig: TradeSignal): number {
  if (sig.result === 'Tgt -2 Achieve') {
    return Math.round((sig.target2 - sig.entry) * sig.lotSize);
  }
  if (sig.result === 'Tgt -1 Achieve') {
    return Math.round((sig.target1 - sig.entry) * sig.lotSize);
  }
  if (sig.result === 'SL Hit') {
    return Math.round((sig.sl - sig.entry) * sig.lotSize);
  }
  return Math.round(sig.pnl || 0);
}

export const ContractOverTable: React.FC<ContractOverTableProps> = ({
  signals,
  retentionDays,
  onSelectSignal,
}) => {
  const nowMs = useNowTick(15000);
  const sortedSignals = useMemo(
    () =>
      signals
        .filter((s) => isContractOverResult(s.result))
        .sort((a, b) => (b.closedAt ?? b.createdAt) - (a.closedAt ?? a.createdAt)),
    [signals]
  );
  const totalPnl = sortedSignals.reduce((sum, s) => sum + getContractOverPnl(s), 0);

  if (sortedSignals.length === 0) {
    return (
      <div className="classic-card flex flex-col items-center justify-center rounded-xl border-dashed px-4 py-14 text-center">
        <History className="h-9 w-9 text-gray-400 dark:text-slate-500" />
        <h3 className="mt-3 text-base font-bold text-gray-800 dark:text-slate-200">
          CONTRACT OVER History Empty
        </h3>
        <p className="mt-1 max-w-md text-xs text-gray-500 dark:text-slate-400">
          Signals move here only after “Tgt -2 Achieve” or “SL Hit” and stay saved for {retentionDays} days before automatic cleanup.
        </p>
      </div>
    );
  }

  return (
    <div className="font-clean space-y-3">
      <div className="classic-subtle flex flex-wrap items-center justify-between gap-2 rounded-xl px-3.5 py-2 text-xs text-gray-700 dark:text-slate-300">
        <span className="flex items-center gap-1.5">
          <Clock className="h-3.5 w-3.5 text-gray-600 dark:text-slate-400" />
          Auto-persisted across market close &amp; restarts • Deleted automatically after{' '}
          <strong className="text-gray-900 dark:text-white">{retentionDays} days</strong>
        </span>
        <span className="text-[11px] text-gray-500 dark:text-slate-400">
          Tap any row to inspect entry &amp; exit candles
        </span>
      </div>

      {/* Mobile Cards (without Exit / Final Rate or Retention) */}
      <div className="grid grid-cols-1 gap-3 md:hidden">
        {sortedSignals.map((sig) => {
          const isWin = sig.result !== 'SL Hit';
          const pnlVal = getContractOverPnl(sig);
          return (
            <div
              key={sig.id}
              onClick={() => onSelectSignal(sig)}
              className="classic-card cursor-pointer rounded-xl p-3.5 hover:border-gray-400 dark:hover:border-emerald-500/40"
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5">
                  <span
                    className={`rounded px-2 py-0.5 text-xs font-extrabold ${
                      sig.callPut === 'CE'
                        ? 'bg-green-100 text-green-700 dark:bg-emerald-500/20 dark:text-emerald-400'
                        : 'bg-red-100 text-red-700 dark:bg-red-500/20 dark:text-red-400'
                    }`}
                  >
                    {sig.callPut}
                  </span>
                  <span className="font-display font-extrabold text-gray-900 dark:text-white">
                    {sig.scriptName}
                  </span>
                  {sig.isTodayExpiry && (
                    <span className="rounded bg-red-600 px-1.5 py-0.5 text-[9px] font-bold text-white">
                      Today Expiry
                    </span>
                  )}
                </div>
                <span
                  className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
                    isWin
                      ? 'bg-green-100 text-green-700 dark:bg-emerald-500/20 dark:text-emerald-400'
                      : 'bg-red-100 text-red-700 dark:bg-red-500/20 dark:text-red-400'
                  }`}
                >
                  {sig.result}
                </span>
              </div>

              <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-[11px] text-gray-500 dark:text-slate-400">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span>
                    {sig.date} • {formatShortTime(sig.time)}{' '}
                    <span className="font-semibold text-gray-400 dark:text-slate-500">
                      ({formatRelativeAgo(sig.createdAt, nowMs)})
                    </span>{' '}
                    • {sig.expDate}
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
              </div>

              <div className="classic-subtle mt-2 flex items-center justify-between rounded-lg px-3 py-2 text-xs">
                <span className="font-mono-num text-gray-700 dark:text-slate-300">
                  {sig.strikeLabel} •{' '}
                  <span className={`font-extrabold ${ENTRY_TEXT_CLASS}`}>
                    Entry ₹{formatNumber(sig.entry, 2)}
                  </span>{' '}
                  • Lot {sig.lotSize}
                </span>
                <span
                  className={`font-mono-num font-extrabold ${
                    pnlVal >= 0
                      ? 'text-green-600 dark:text-emerald-400'
                      : 'text-red-600 dark:text-red-400'
                  }`}
                >
                  {formatInr(pnlVal, true)}
                </span>
              </div>
            </div>
          );
        })}

        {/* Mobile Total P/L */}
        <div className="classic-card flex items-center justify-between rounded-xl px-4 py-3 text-xs font-extrabold">
          <span className="text-gray-700 dark:text-slate-300">
            CONTRACT OVER TOTAL P/L ({sortedSignals.length} Contracts)
          </span>
          <span
            className={`font-mono-num text-sm ${
              totalPnl >= 0
                ? 'text-green-600 dark:text-emerald-400'
                : 'text-red-600 dark:text-red-400'
            }`}
          >
            {formatInr(totalPnl, true)}
          </span>
        </div>
      </div>

      {/* Desktop Fit-to-Screen Table (Zero horizontal scroll, Arial font, no Retention column) */}
      <div className="classic-card hidden overflow-hidden rounded-xl md:block">
        <div className="w-full overflow-x-hidden">
          <table className="w-full border-collapse text-left text-[10.5px] leading-snug">
            <thead>
              <tr className="classic-thead text-[9.5px] font-bold uppercase tracking-tight">
                <th className="px-1.5 py-2">Date</th>
                <th className="px-1.5 py-2">Time</th>
                <th className="px-1.5 py-2">Type</th>
                <th className="px-1 py-2 text-center">CE/PE</th>
                <th className="px-1.5 py-2">Script</th>
                <th className="px-1.5 py-2">Exp. Date</th>
                <th className="px-1.5 py-2">Strike</th>
                <th className="px-1 py-2 text-center">Lot</th>
                <th className="px-1.5 py-2">Suggestion</th>
                <th className={`px-1.5 py-2 text-right ${ENTRY_TEXT_CLASS}`}>Entry</th>
                <th className="px-1.5 py-2 text-right">P/L</th>
                <th className="px-1.5 py-2 text-right">Tgt-1</th>
                <th className="px-1.5 py-2 text-right">Tgt-2</th>
                <th className="px-1.5 py-2 text-right">SL</th>
                <th className="px-1.5 py-2 text-center">Result</th>
                <th className="px-1 py-2 text-right">Ch%</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-200 dark:divide-emerald-950/60">
              {sortedSignals.map((sig) => {
                const isWin = sig.result !== 'SL Hit';
                const pnlVal = getContractOverPnl(sig);
                return (
                  <tr
                    key={sig.id}
                    onClick={() => onSelectSignal(sig)}
                    className="group cursor-pointer transition-colors hover:bg-gray-50 dark:hover:bg-emerald-950/25"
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
                          sig.callPut === 'CE'
                            ? 'bg-green-100 text-green-700 dark:bg-emerald-500/20 dark:text-emerald-400'
                            : 'bg-red-100 text-red-700 dark:bg-red-500/20 dark:text-red-400'
                        }`}
                      >
                        {sig.callPut}
                      </span>
                    </td>
                    <td className="px-1.5 py-2">
                      <div className="flex flex-wrap items-center gap-1">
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
                    <td className="px-1 py-2 text-center text-gray-700 dark:text-slate-300">
                      {sig.lotSize}
                    </td>
                    <td className="break-words px-1.5 py-2 text-[9.5px] text-gray-700 dark:text-slate-300">
                      {sig.suggestion.replace(/\b(Monthly|Weekly)\s+Expiry\s*\(([^)]+)\)/gi, '$2')}
                    </td>
                    <td className={`px-1.5 py-2 text-right font-bold ${ENTRY_TEXT_CLASS}`}>
                      {formatNumber(sig.entry, 2)}
                    </td>
                    <td
                      className={`px-1.5 py-2 text-right font-bold ${
                        pnlVal >= 0
                          ? 'text-green-600 dark:text-emerald-400'
                          : 'text-red-600 dark:text-red-400'
                      }`}
                    >
                      {formatInr(pnlVal, true)}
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
                          isWin
                            ? 'border-green-300 bg-green-50 text-green-700 dark:border-emerald-500/40 dark:bg-emerald-500/15 dark:text-emerald-400'
                            : 'border-red-300 bg-red-50 text-red-700 dark:border-red-500/40 dark:bg-red-500/15 dark:text-red-400'
                        }`}
                      >
                        {sig.result}
                      </span>
                    </td>
                    <td className="px-1 py-2 text-right font-bold text-gray-700 dark:text-slate-300">
                      {sig.chancePct}%
                    </td>
                  </tr>
                );
              })}
            </tbody>
            <tfoot>
              <tr className="border-t-2 border-gray-300 bg-gray-100 font-bold text-gray-900 dark:border-emerald-950/80 dark:bg-[#0f1412] dark:text-white">
                <td colSpan={10} className="px-2 py-2.5 text-right text-[11px] uppercase">
                  TOTAL P/L ({sortedSignals.length} Closed Contracts)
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
                <td colSpan={5} />
              </tr>
            </tfoot>
          </table>
        </div>
      </div>
    </div>
  );
};

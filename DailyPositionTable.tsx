import React, { useState } from 'react';
import { CalendarDays, ChevronDown, ChevronRight, Lock, Trophy } from 'lucide-react';
import {
  DailyPositionRow,
  LifetimeBestSummary,
  LifetimeScriptStat,
  TradeSignal,
} from '../../shared/types';
import {
  ENTRY_TEXT_CLASS,
  formatInr,
  formatNumber,
  formatRelativeAgo,
  formatShortTime,
} from '../utils/format';
import { useNowTick } from '../hooks/useNowTick';

interface DailyPositionTableProps {
  rows: DailyPositionRow[];
  allSignals: TradeSignal[];
  lifetimeBest: LifetimeBestSummary;
  onSelectSignal: (signal: TradeSignal) => void;
}

const BestScriptCard: React.FC<{
  engineLabel: string;
  accent: 'amber' | 'cyan';
  stat: LifetimeScriptStat | null;
}> = ({ engineLabel, accent, stat }) => {
  const isAmber = accent === 'amber';
  const wrapClass = isAmber
    ? 'border-amber-500/40 bg-amber-50/60 dark:border-amber-400/35 dark:bg-amber-500/10'
    : 'border-cyan-500/40 bg-cyan-50/60 dark:border-cyan-400/35 dark:bg-cyan-500/10';
  const badgeClass = isAmber
    ? 'bg-amber-200/80 text-amber-900 dark:bg-amber-500/25 dark:text-amber-200'
    : 'bg-cyan-200/80 text-cyan-900 dark:bg-cyan-500/25 dark:text-cyan-200';
  const iconClass = isAmber
    ? 'text-amber-600 dark:text-amber-300'
    : 'text-cyan-600 dark:text-cyan-300';

  return (
    <div className={`rounded-xl border p-3.5 ${wrapClass}`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className={`inline-flex items-center gap-1.5 rounded-md px-2 py-0.5 text-[11px] font-extrabold ${badgeClass}`}>
          <Trophy className={`h-3.5 w-3.5 ${iconClass}`} />
          {engineLabel} • #1 Lifetime Best
        </span>
        {stat && (
          <span className="font-mono-num text-[10px] font-semibold text-gray-500 dark:text-slate-400">
            Updated: {stat.lastUpdatedDate}
          </span>
        )}
      </div>

      {stat ? (
        <div className="mt-2.5 flex flex-wrap items-end justify-between gap-3">
          <div>
            <div className="text-lg font-black tracking-tight text-gray-900 dark:text-white">
              {stat.scriptName}
            </div>
            <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 font-mono-num text-[11px] font-semibold text-gray-600 dark:text-slate-300">
              <span>{stat.wins}W / {stat.losses}L ({stat.totalClosed} trades)</span>
              <span>•</span>
              <span className="text-green-700 dark:text-emerald-400">
                {stat.accuracyPct.toFixed(1)}% Acc
              </span>
            </div>
          </div>

          <div className="text-right">
            <div
              className={`font-mono-num text-xl font-black ${
                stat.netPnlRs >= 0
                  ? 'text-green-700 dark:text-emerald-400'
                  : 'text-red-600 dark:text-red-400'
              }`}
            >
              {formatInr(stat.netPnlRs, true)}
            </div>
            <div className="font-mono-num text-[10px] font-semibold text-gray-600 dark:text-slate-400">
              <span className="text-green-700 dark:text-emerald-400">
                +{formatInr(stat.profitRs)}
              </span>{' '}
              /{' '}
              <span className="text-red-600 dark:text-red-400">
                -{formatInr(stat.lossRs)}
              </span>
            </div>
          </div>
        </div>
      ) : (
        <div className="mt-3 text-xs text-gray-500 dark:text-slate-400">
          No closed trades recorded yet for {engineLabel}.
        </div>
      )}
    </div>
  );
};

const RankingMiniTable: React.FC<{
  title: string;
  accent: 'amber' | 'cyan';
  items: LifetimeScriptStat[];
}> = ({ title, accent, items }) => (
  <div className="classic-subtle overflow-hidden rounded-xl">
    <div
      className={`border-b px-3 py-2 text-[11px] font-extrabold ${
        accent === 'amber'
          ? 'border-amber-500/30 bg-amber-50/70 text-amber-800 dark:bg-amber-500/10 dark:text-amber-300'
          : 'border-cyan-500/30 bg-cyan-50/70 text-cyan-800 dark:bg-cyan-500/10 dark:text-cyan-300'
      }`}
    >
      {title} ({items.length} scripts)
    </div>
    {items.length === 0 ? (
      <div className="px-3 py-4 text-center text-[11px] text-gray-500 dark:text-slate-400">
        No closed script data yet.
      </div>
    ) : (
      <div className="overflow-x-auto">
        <table className="w-full border-collapse text-left text-[11px]">
          <thead>
            <tr className="border-b border-gray-200 text-[10px] font-bold uppercase text-gray-500 dark:border-slate-800 dark:text-slate-400">
              <th className="px-2.5 py-2">#</th>
              <th className="px-2.5 py-2">Script</th>
              <th className="px-2 py-2 text-right">W/L</th>
              <th className="px-2 py-2 text-right">Acc%</th>
              <th className="px-2 py-2 text-right">Profit</th>
              <th className="px-2 py-2 text-right">Loss</th>
              <th className="px-2.5 py-2 text-right">Net P/L</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-200 dark:divide-slate-800/80">
            {items.map((item, idx) => (
              <tr
                key={`${item.signalType}-${item.scriptId}`}
                className={idx === 0 ? 'bg-green-50/40 dark:bg-emerald-500/5' : ''}
              >
                <td className="font-mono-num px-2.5 py-1.5 font-extrabold text-gray-500 dark:text-slate-400">
                  {idx + 1}
                </td>
                <td className="px-2.5 py-1.5 font-bold text-gray-900 dark:text-white">
                  {item.scriptName}
                </td>
                <td className="font-mono-num px-2 py-1.5 text-right text-gray-700 dark:text-slate-300">
                  {item.wins}/{item.losses}
                </td>
                <td className="font-mono-num px-2 py-1.5 text-right font-semibold text-gray-700 dark:text-slate-300">
                  {item.accuracyPct.toFixed(1)}%
                </td>
                <td className="font-mono-num px-2 py-1.5 text-right font-semibold text-green-700 dark:text-emerald-400">
                  {formatInr(item.profitRs)}
                </td>
                <td className="font-mono-num px-2 py-1.5 text-right font-semibold text-red-600 dark:text-red-400">
                  {formatInr(item.lossRs)}
                </td>
                <td
                  className={`font-mono-num px-2.5 py-1.5 text-right font-extrabold ${
                    item.netPnlRs >= 0
                      ? 'text-green-700 dark:text-emerald-400'
                      : 'text-red-600 dark:text-red-400'
                  }`}
                >
                  {formatInr(item.netPnlRs, true)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    )}
  </div>
);

export const DailyPositionTable: React.FC<DailyPositionTableProps> = ({
  rows,
  allSignals,
  lifetimeBest,
  onSelectSignal,
}) => {
  const [expandedDate, setExpandedDate] = useState<string | null>(null);
  const [showAllRanking, setShowAllRanking] = useState(false);
  const nowMs = useNowTick(15000);
  const sortedRows = [...rows].sort((a, b) => b.sortKey.localeCompare(a.sortKey));

  const lifetimeSection = (
    <div className="classic-card space-y-3 rounded-xl p-3.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <Trophy className="h-4 w-4 text-amber-500" />
          <h3 className="text-xs font-black uppercase tracking-wider text-gray-900 dark:text-white">
            Lifetime Best Scripts (Highest Net Profit)
          </h3>
          <span className="inline-flex items-center gap-1 rounded-full border border-emerald-500/40 bg-emerald-50 px-2 py-0.5 text-[10px] font-extrabold text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300">
            <Lock className="h-2.5 w-2.5" />
            PERMANENT • AUTO-SAVED • NEVER DELETED
          </span>
        </div>

        <div className="flex items-center gap-2">
          <span className="font-mono-num text-[10px] font-semibold text-gray-500 dark:text-slate-400">
            {lifetimeBest.totalArchivedTrades} Closed Trades • Synced {lifetimeBest.lastUpdatedDate}
          </span>
          <button
            type="button"
            onClick={() => setShowAllRanking((prev) => !prev)}
            className="classic-subtle inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-[11px] font-bold text-gray-800 transition hover:border-emerald-500/50 dark:text-slate-200"
          >
            {showAllRanking ? (
              <>
                <ChevronDown className="h-3.5 w-3.5" />
                Hide Ranking
              </>
            ) : (
              <>
                <ChevronRight className="h-3.5 w-3.5" />
                Show All-Script Lifetime Ranking
              </>
            )}
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
        <BestScriptCard
          engineLabel="Rahul's Ind 1"
          accent="amber"
          stat={lifetimeBest.ind1Best}
        />
        <BestScriptCard
          engineLabel="Rahul's Ind 2"
          accent="cyan"
          stat={lifetimeBest.ind2Best}
        />
      </div>

      {showAllRanking && (
        <div className="grid grid-cols-1 gap-3 pt-1 lg:grid-cols-2">
          <RankingMiniTable
            title="Rahul's Ind 1 — All-Script Lifetime Ranking"
            accent="amber"
            items={lifetimeBest.ind1Ranking}
          />
          <RankingMiniTable
            title="Rahul's Ind 2 — All-Script Lifetime Ranking"
            accent="cyan"
            items={lifetimeBest.ind2Ranking}
          />
        </div>
      )}
    </div>
  );

  if (rows.length === 0) {
    return (
      <div className="space-y-3">
        {lifetimeSection}
        <div className="classic-card flex flex-col items-center justify-center rounded-xl border-dashed px-4 py-14 text-center">
          <CalendarDays className="h-9 w-9 text-gray-400 dark:text-slate-500" />
          <h3 className="mt-3 text-base font-bold text-gray-800 dark:text-slate-200">
            Daily Position Ledger Empty
          </h3>
          <p className="mt-1 max-w-md text-xs text-gray-500 dark:text-slate-400">
            Every day’s signal count, successes, failures, open positions, profit, loss, and net P/L are permanently saved here by date.
          </p>
        </div>
      </div>
    );
  }

  const totals = rows.reduce(
    (acc, r) => ({
      totalSuggestions: acc.totalSuggestions + r.totalSuggestions,
      successEntry: acc.successEntry + r.successEntry,
      failEntry: acc.failEntry + r.failEntry,
      openPosition: acc.openPosition + r.openPosition,
      profitRs: acc.profitRs + r.profitRs,
      lossRs: acc.lossRs + r.lossRs,
      netPosition: acc.netPosition + r.netPosition,
      ind1ProfitRs: acc.ind1ProfitRs + (r.ind1ProfitRs ?? 0),
      ind1LossRs: acc.ind1LossRs + (r.ind1LossRs ?? 0),
      ind2ProfitRs: acc.ind2ProfitRs + (r.ind2ProfitRs ?? 0),
      ind2LossRs: acc.ind2LossRs + (r.ind2LossRs ?? 0),
    }),
    {
      totalSuggestions: 0,
      successEntry: 0,
      failEntry: 0,
      openPosition: 0,
      profitRs: 0,
      lossRs: 0,
      netPosition: 0,
      ind1ProfitRs: 0,
      ind1LossRs: 0,
      ind2ProfitRs: 0,
      ind2LossRs: 0,
    }
  );

  return (
    <div className="font-clean space-y-3">
      {lifetimeSection}
      <div className="classic-subtle flex flex-wrap items-center justify-between gap-2 rounded-xl px-3.5 py-2 text-xs text-gray-700 dark:text-slate-300">
        <span className="flex items-center gap-1.5">
          <Lock className="h-3.5 w-3.5 text-green-600 dark:text-green-400" />
          <strong className="text-gray-900 dark:text-white">Permanent Ledger</strong> — Daily records are saved permanently across all segments
        </span>
        <span className="text-[11px] text-gray-500 dark:text-slate-400">
          Tap a date row to expand trades &amp; open Full-Screen Charts
        </span>
      </div>

      {/* Mobile Cards */}
      <div className="grid grid-cols-1 gap-3 md:hidden">
        {sortedRows.map((r) => {
          const dayTrades = allSignals
            .filter((s) => s.date === r.date)
            .sort((a, b) => b.createdAt - a.createdAt);
          const isOpen = expandedDate === r.date;
          return (
            <div key={r.date} className="classic-card rounded-xl p-3.5">
              <button
                type="button"
                onClick={() => setExpandedDate(isOpen ? null : r.date)}
                className="flex w-full items-center justify-between text-left"
              >
                <div>
                  <div className="font-mono-num text-sm font-extrabold text-gray-900 dark:text-white">
                    {r.date}
                  </div>
                  <div className="text-[11px] text-gray-500 dark:text-slate-400">
                    Total {r.totalSuggestions} • Win {r.successEntry} • Loss {r.failEntry} • Open {r.openPosition}
                  </div>
                </div>
                <div className="text-right">
                  <div
                    className={`font-mono-num text-sm font-extrabold ${
                      r.netPosition >= 0
                        ? 'text-green-600 dark:text-green-400'
                        : 'text-red-600 dark:text-red-400'
                    }`}
                  >
                    {formatInr(r.netPosition, true)}
                  </div>
                  <div className="font-mono-num text-[10px] text-gray-500 dark:text-slate-400">
                    +{formatInr(r.profitRs)} / -{formatInr(r.lossRs)}
                  </div>
                </div>
              </button>

              {/* Separate Ind 1 & Ind 2 Profit/Loss Summary */}
              <div className="mt-2 grid grid-cols-2 gap-1.5 text-[10px] font-mono-num">
                <div className="rounded-lg border border-amber-500/30 bg-amber-50/60 px-2 py-1 dark:bg-amber-500/10">
                  <div className="font-sans text-[9px] font-extrabold text-amber-700 dark:text-amber-300">
                    Rahul&apos;s Ind 1
                  </div>
                  <div className="flex justify-between font-bold">
                    <span className="text-green-700 dark:text-emerald-400">+{formatInr(r.ind1ProfitRs ?? 0)}</span>
                    <span className="text-red-600 dark:text-red-400">-{formatInr(r.ind1LossRs ?? 0)}</span>
                  </div>
                </div>
                <div className="rounded-lg border border-cyan-500/30 bg-cyan-50/60 px-2 py-1 dark:bg-cyan-500/10">
                  <div className="font-sans text-[9px] font-extrabold text-cyan-700 dark:text-cyan-300">
                    Rahul&apos;s Ind 2
                  </div>
                  <div className="flex justify-between font-bold">
                    <span className="text-green-700 dark:text-emerald-400">+{formatInr(r.ind2ProfitRs ?? 0)}</span>
                    <span className="text-red-600 dark:text-red-400">-{formatInr(r.ind2LossRs ?? 0)}</span>
                  </div>
                </div>
              </div>

              {isOpen && dayTrades.length > 0 && (
                <div className="mt-3 space-y-1.5 border-t border-gray-200 pt-2.5 dark:border-slate-800">
                  {dayTrades.map((t) => (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => onSelectSignal(t)}
                      className="classic-subtle flex w-full items-center justify-between rounded-lg px-2.5 py-2 text-left text-xs hover:bg-gray-100 dark:hover:bg-slate-800"
                    >
                      <span>
                        <strong
                          className={
                            t.callPut === 'CE'
                              ? 'text-green-600 dark:text-green-400'
                              : 'text-red-600 dark:text-red-400'
                          }
                        >
                          {t.callPut}
                        </strong>{' '}
                        <span className="font-bold text-gray-900 dark:text-white">{t.scriptName}</span>{' '}
                        <span className="text-gray-500 dark:text-slate-400">
                          {t.strikeLabel} • {formatShortTime(t.time)} ({formatRelativeAgo(t.createdAt, nowMs)}) •{' '}
                          <span className={`font-bold ${ENTRY_TEXT_CLASS}`}>E:{formatNumber(t.entry, 2)}</span>
                        </span>
                      </span>
                      <span
                        className={`font-mono-num font-bold ${
                          t.pnl >= 0
                            ? 'text-green-600 dark:text-green-400'
                            : 'text-red-600 dark:text-red-400'
                        }`}
                      >
                        {t.result} ({formatInr(t.pnl, true)})
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          );
        })}
      </div>

      {/* Desktop Fit-to-Screen Table (Zero horizontal scroll, Arial font) */}
      <div className="classic-card hidden overflow-hidden rounded-xl md:block">
        <div className="w-full overflow-x-hidden">
          <table className="w-full border-collapse text-left text-[11px]">
            <thead>
              <tr className="classic-thead text-[10px] font-bold uppercase tracking-tight">
                <th className="px-2 py-2.5">Date</th>
                <th className="px-1.5 py-2.5 text-right">Total</th>
                <th className="px-1.5 py-2.5 text-right">Win</th>
                <th className="px-1.5 py-2.5 text-right">Fail</th>
                <th className="px-1.5 py-2.5 text-right">Open</th>
                <th className="px-2 py-2.5 text-right text-amber-700 dark:text-amber-300">Ind 1 Profit</th>
                <th className="px-2 py-2.5 text-right text-amber-700 dark:text-amber-300">Ind 1 Loss</th>
                <th className="px-2 py-2.5 text-right text-cyan-700 dark:text-cyan-300">Ind 2 Profit</th>
                <th className="px-2 py-2.5 text-right text-cyan-700 dark:text-cyan-300">Ind 2 Loss</th>
                <th className="px-2 py-2.5 text-right">Profit Rs.</th>
                <th className="px-2 py-2.5 text-right">Loss Rs.</th>
                <th className="px-2 py-2.5 text-right">Net Position</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-200 dark:divide-slate-800">
              {sortedRows.map((r) => {
                const isOpen = expandedDate === r.date;
                const dayTrades = allSignals
                  .filter((s) => s.date === r.date)
                  .sort((a, b) => b.createdAt - a.createdAt);
                return (
                  <React.Fragment key={r.date}>
                    <tr
                      onClick={() => setExpandedDate(isOpen ? null : r.date)}
                      className="cursor-pointer transition-colors hover:bg-gray-50 dark:hover:bg-slate-800/55"
                    >
                      <td className="font-mono-num px-3 py-3 font-extrabold text-gray-900 dark:text-white">
                        <span className="inline-flex items-center gap-1.5">
                          {isOpen ? (
                            <ChevronDown className="h-3.5 w-3.5 text-gray-600 dark:text-slate-300" />
                          ) : (
                            <ChevronRight className="h-3.5 w-3.5 text-gray-400 dark:text-slate-500" />
                          )}
                          {r.date}
                        </span>
                      </td>
                      <td className="font-mono-num px-2.5 py-3 text-right font-semibold text-gray-800 dark:text-slate-200">
                        {r.totalSuggestions}
                      </td>
                      <td className="font-mono-num px-2.5 py-3 text-right font-bold text-green-600 dark:text-green-400">
                        {r.successEntry}
                      </td>
                      <td className="font-mono-num px-2.5 py-3 text-right font-bold text-red-600 dark:text-red-400">
                        {r.failEntry}
                      </td>
                      <td className="font-mono-num px-2.5 py-3 text-right font-semibold text-gray-800 dark:text-slate-200">
                        {r.openPosition}
                      </td>
                      <td className="font-mono-num px-3 py-3 text-right font-semibold text-green-700 dark:text-emerald-400">
                        {formatInr(r.ind1ProfitRs ?? 0)}
                      </td>
                      <td className="font-mono-num px-3 py-3 text-right font-semibold text-red-600 dark:text-red-400">
                        {formatInr(r.ind1LossRs ?? 0)}
                      </td>
                      <td className="font-mono-num px-3 py-3 text-right font-semibold text-green-700 dark:text-emerald-400">
                        {formatInr(r.ind2ProfitRs ?? 0)}
                      </td>
                      <td className="font-mono-num px-3 py-3 text-right font-semibold text-red-600 dark:text-red-400">
                        {formatInr(r.ind2LossRs ?? 0)}
                      </td>
                      <td className="font-mono-num px-3 py-3 text-right font-semibold text-green-700 dark:text-green-400">
                        {formatInr(r.profitRs)}
                      </td>
                      <td className="font-mono-num px-3 py-3 text-right font-semibold text-red-600 dark:text-red-400">
                        {formatInr(r.lossRs)}
                      </td>
                      <td
                        className={`font-mono-num px-3 py-3 text-right font-extrabold ${
                          r.netPosition >= 0
                            ? 'text-green-600 dark:text-green-400'
                            : 'text-red-600 dark:text-red-400'
                        }`}
                      >
                        {formatInr(r.netPosition, true)}
                      </td>
                    </tr>
                    {isOpen && dayTrades.length > 0 && (
                      <tr className="bg-gray-50 dark:bg-slate-900/60">
                        <td colSpan={12} className="px-6 py-3">
                          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
                            {dayTrades.map((t) => (
                              <button
                                key={t.id}
                                type="button"
                                onClick={() => onSelectSignal(t)}
                                className="classic-card flex items-center justify-between rounded-lg px-3 py-2 text-left transition hover:border-gray-400 dark:hover:border-slate-600"
                              >
                                <div className="min-w-0">
                                  <div className="flex items-center gap-1.5">
                                    <span
                                      className={`rounded px-1.5 py-0.5 text-[10px] font-bold ${
                                        t.callPut === 'CE'
                                          ? 'bg-green-100 text-green-700 dark:bg-green-500/20 dark:text-green-400'
                                          : 'bg-red-100 text-red-700 dark:bg-red-500/20 dark:text-red-400'
                                      }`}
                                    >
                                      {t.callPut}
                                    </span>
                                    <span className="truncate font-bold text-gray-900 dark:text-white">
                                      {t.scriptName}
                                    </span>
                                    <span className="font-mono-num text-[11px] text-gray-500 dark:text-slate-400">
                                      {t.strikeLabel}
                                    </span>
                                  </div>
                                  <div className="mt-0.5 flex items-center gap-1.5 text-[10px] text-gray-500 dark:text-slate-400">
                                    <span
                                      className={`rounded px-1 py-0.5 text-[9px] font-bold ${
                                        t.signalType === "Rahul's Ind 1"
                                          ? 'bg-amber-500/20 text-amber-700 dark:text-amber-300'
                                          : 'bg-cyan-500/20 text-cyan-700 dark:text-cyan-300'
                                      }`}
                                    >
                                      {t.signalType || "Rahul's Ind 2"}
                                    </span>
                                    <span>
                                      {formatShortTime(t.time)} ({formatRelativeAgo(t.createdAt, nowMs)}) •{' '}
                                      <span className={`font-bold ${ENTRY_TEXT_CLASS}`}>
                                        E:{formatNumber(t.entry, 2)}
                                      </span>{' '}
                                      • {t.result}
                                    </span>
                                  </div>
                                </div>
                                <span
                                  className={`font-mono-num shrink-0 font-extrabold ${
                                    t.pnl >= 0
                                      ? 'text-green-600 dark:text-green-400'
                                      : 'text-red-600 dark:text-red-400'
                                  }`}
                                >
                                  {formatInr(t.pnl, true)}
                                </span>
                              </button>
                            ))}
                          </div>
                        </td>
                      </tr>
                    )}
                  </React.Fragment>
                );
              })}
            </tbody>
            <tfoot>
              <tr className="border-t-2 border-gray-300 bg-gray-100 font-extrabold text-gray-900 dark:border-slate-700 dark:bg-slate-900 dark:text-white">
                <td className="px-3 py-3">ALL-TIME TOTAL</td>
                <td className="font-mono-num px-2.5 py-3 text-right">
                  {totals.totalSuggestions}
                </td>
                <td className="font-mono-num px-2.5 py-3 text-right text-green-600 dark:text-green-400">
                  {totals.successEntry}
                </td>
                <td className="font-mono-num px-2.5 py-3 text-right text-red-600 dark:text-red-400">
                  {totals.failEntry}
                </td>
                <td className="font-mono-num px-2.5 py-3 text-right">
                  {totals.openPosition}
                </td>
                <td className="font-mono-num px-3 py-3 text-right text-green-700 dark:text-emerald-400">
                  {formatInr(totals.ind1ProfitRs)}
                </td>
                <td className="font-mono-num px-3 py-3 text-right text-red-600 dark:text-red-400">
                  {formatInr(totals.ind1LossRs)}
                </td>
                <td className="font-mono-num px-3 py-3 text-right text-green-700 dark:text-emerald-400">
                  {formatInr(totals.ind2ProfitRs)}
                </td>
                <td className="font-mono-num px-3 py-3 text-right text-red-600 dark:text-red-400">
                  {formatInr(totals.ind2LossRs)}
                </td>
                <td className="font-mono-num px-3 py-3 text-right text-green-700 dark:text-green-400">
                  {formatInr(totals.profitRs)}
                </td>
                <td className="font-mono-num px-3 py-3 text-right text-red-600 dark:text-red-400">
                  {formatInr(totals.lossRs)}
                </td>
                <td
                  className={`font-mono-num px-3 py-3 text-right text-sm ${
                    totals.netPosition >= 0
                      ? 'text-green-600 dark:text-green-400'
                      : 'text-red-600 dark:text-red-400'
                  }`}
                >
                  {formatInr(totals.netPosition, true)}
                </td>
              </tr>
            </tfoot>
          </table>
        </div>
      </div>
    </div>
  );
};

import React, { useMemo } from 'react';
import { BellRing, CheckCircle2, Clock, ExternalLink, MessageSquare, ShieldAlert, TrendingUp } from 'lucide-react';
import { MassageEntry } from '../../shared/types';
import { ENTRY_TEXT_CLASS, formatRelativeAgo, formatShortTime } from '../utils/format';
import { useNowTick } from '../hooks/useNowTick';

interface MassagesTabProps {
  massages: MassageEntry[];
  onSelectMassage: (msg: MassageEntry) => void;
}

export const MassagesTab: React.FC<MassagesTabProps> = ({
  massages,
  onSelectMassage,
}) => {
  const nowMs = useNowTick(15000);
  const sortedMassages = useMemo(
    () => [...massages].sort((a, b) => b.createdAt - a.createdAt),
    [massages]
  );

  if (sortedMassages.length === 0) {
    return (
      <div className="classic-card flex flex-col items-center justify-center rounded-xl border-dashed px-4 py-14 text-center">
        <MessageSquare className="h-9 w-9 text-gray-400 dark:text-slate-500" />
        <h3 className="mt-3 text-base font-bold text-gray-800 dark:text-slate-200">
          No Massages Logged Today Yet
        </h3>
        <p className="mt-1 max-w-md text-xs text-gray-500 dark:text-slate-400">
          Every indicator suggestion and screen notification created today is saved in full here. All messages automatically reset at 12:00 AM Midnight (IST).
        </p>
      </div>
    );
  }

  return (
    <div className="font-clean space-y-3">
      <div className="classic-subtle flex flex-wrap items-center justify-between gap-2 rounded-xl px-3.5 py-2 text-xs text-gray-700 dark:text-slate-300">
        <span className="flex items-center gap-1.5">
          <Clock className="h-3.5 w-3.5 text-gray-600 dark:text-slate-400" />
          <strong className="text-gray-900 dark:text-white">Today’s Full Notifications ({massages.length})</strong> — Automatically deleted every night at{' '}
          <strong className="text-red-600 dark:text-red-400">12:00 AM Midnight (IST)</strong>
        </span>
        <span className="text-[11px] text-gray-500 dark:text-slate-400">
          Click any message to open its Full-Screen Chart &amp; Suggestion Box
        </span>
      </div>

      <div className="grid grid-cols-1 gap-2.5">
        {sortedMassages.map((m) => {
          const isSl = m.kind === 'SL_HIT';
          const isTarget = m.kind === 'TARGET_HIT';
          const isNew = m.kind === 'NEW_SIGNAL';
          const Icon = isSl
            ? ShieldAlert
            : isTarget
              ? CheckCircle2
              : isNew
                ? BellRing
                : TrendingUp;

          const badgeClass = isSl
            ? 'bg-red-100 text-red-700 dark:bg-red-500/20 dark:text-red-400'
            : isTarget || m.callPut === 'CE'
              ? 'bg-green-100 text-green-700 dark:bg-green-500/20 dark:text-green-400'
              : m.callPut === 'PE'
                ? 'bg-red-100 text-red-700 dark:bg-red-500/20 dark:text-red-400'
                : 'bg-gray-200 text-gray-800 dark:bg-slate-700 dark:text-slate-200';

          return (
            <button
              key={m.id}
              type="button"
              onClick={() => onSelectMassage(m)}
              className="classic-card group flex w-full flex-col gap-2 rounded-xl p-3.5 text-left transition hover:border-gray-400 dark:hover:border-slate-500 sm:flex-row sm:items-center sm:justify-between"
            >
              <div className="flex min-w-0 items-start gap-3">
                <div className={`mt-0.5 rounded-lg p-2 ${badgeClass}`}>
                  <Icon className="h-4 w-4" />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-display text-xs font-extrabold text-gray-900 dark:text-white sm:text-sm">
                      {m.title}
                    </span>
                    {m.signalType && (
                      <span
                        className={`rounded px-1.5 py-0.5 text-[10px] font-extrabold ${
                          m.signalType === "Rahul's Ind 1"
                            ? 'bg-amber-100 text-amber-700 dark:bg-amber-500/20 dark:text-amber-300'
                            : 'bg-cyan-100 text-cyan-700 dark:bg-cyan-500/20 dark:text-cyan-300'
                        }`}
                      >
                        {m.signalType}
                      </span>
                    )}
                    {m.expDate && (
                      <span className="font-mono-num rounded border border-gray-300 bg-gray-100 px-1.5 py-0.5 text-[10px] font-bold text-gray-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300">
                        {m.expDate}
                      </span>
                    )}
                    <ExternalLink className="h-3.5 w-3.5 text-gray-400 opacity-0 transition group-hover:opacity-100" />
                  </div>
                  <p className="mt-1 break-words text-xs leading-relaxed text-gray-700 dark:text-slate-300">
                    {m.fullMessage
                      .replace(/\b(MONTHLY|WEEKLY)\s+(?=\d{2}[A-Z]{3}\d{4})/gi, '')
                      .replace(/\b(Monthly|Weekly)\s+Expiry\s*\(([^)]+)\)/gi, '$2')
                      .split(/(Entry:\s*₹[\d.,]+)/g)
                      .map((part, idx) =>
                        part.startsWith('Entry:') ? (
                          <span key={idx} className={`font-extrabold ${ENTRY_TEXT_CLASS}`}>
                            {part}
                          </span>
                        ) : (
                          <React.Fragment key={idx}>{part}</React.Fragment>
                        )
                      )}
                  </p>
                </div>
              </div>

              <div className="font-mono-num flex shrink-0 items-center justify-between gap-3 border-t border-gray-200 pt-2 text-[11px] text-gray-500 dark:border-slate-800 dark:text-slate-400 sm:flex-col sm:items-end sm:border-0 sm:pt-0">
                <span className="font-bold text-gray-800 dark:text-slate-200">
                  {formatShortTime(m.time)}
                </span>
                <span className="text-[10px] font-semibold text-gray-400 dark:text-slate-500">
                  {formatRelativeAgo(m.createdAt, nowMs)}
                </span>
                <span>{m.date}</span>
              </div>
            </button>
          );
        })}
      </div>
    </div>
  );
};

import React, { useEffect, useRef, useState } from 'react';
import { OptionDepth5Summary, OptionDepthBucket } from '../../shared/types';

interface OptionDepthStripProps {
  summary: OptionDepth5Summary | null;
  availableScripts: Array<{ id: string; displayName: string }>;
  onPickScript: (scriptId: string) => void;
}

function formatCrL(n: number): string {
  const abs = Math.abs(n);
  if (abs >= 1e7) return `${(n / 1e7).toFixed(2)} Cr`;
  if (abs >= 1e5) return `${(n / 1e5).toFixed(2)} L`;
  if (abs >= 1e3) return `${(n / 1e3).toFixed(1)} K`;
  return String(Math.round(n));
}

function formatInCount(n: number): string {
  return Math.round(n).toLocaleString('en-IN');
}

const DepthCard: React.FC<{
  title: string;
  badgeText: string;
  badgeTone: 'green' | 'amber';
  borderClass: string;
  bucket: OptionDepthBucket;
}> = ({ title, badgeText, badgeTone, borderClass, bucket }) => {
  const prevVolRef = useRef(bucket.volume);
  const [pulse, setPulse] = useState(false);

  useEffect(() => {
    if (bucket.volume !== prevVolRef.current) {
      prevVolRef.current = bucket.volume;
      setPulse(true);
      const t = setTimeout(() => setPulse(false), 180);
      return () => clearTimeout(t);
    }
    return undefined;
  }, [bucket.volume]);

  const badgeCls =
    badgeTone === 'green'
      ? 'bg-emerald-500/15 text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-300'
      : 'bg-amber-500/15 text-amber-700 dark:bg-amber-500/20 dark:text-amber-300';

  return (
    <div
      className={`classic-card flex min-w-0 flex-col justify-between rounded-xl border p-3 transition-all ${borderClass} ${
        pulse ? 'ring-1 ring-emerald-400/60' : ''
      }`}
    >
      {/* Title + Position Badge */}
      <div className="flex items-center justify-between gap-2">
        <span className="truncate text-[11px] font-extrabold tracking-wide text-gray-800 dark:text-slate-200">
          {title}
        </span>
        <span className={`shrink-0 rounded-md px-2 py-0.5 text-[10px] font-extrabold ${badgeCls}`}>
          {badgeText}
        </span>
      </div>

      {/* Main Volume Sum (Indian commas + Cr/L) */}
      <div className="font-mono-num mt-2 truncate text-base font-extrabold tracking-tight text-gray-900 dark:text-white sm:text-lg">
        {formatInCount(bucket.volume)}{' '}
        <span className="text-sm font-bold text-gray-600 dark:text-slate-300 sm:text-base">
          ({formatCrL(bucket.volume)})
        </span>
      </div>

      {/* Strikes Range + OI Sum */}
      <div className="font-mono-num mt-2 flex items-center justify-between gap-2 text-[10px] text-gray-600 dark:text-slate-400">
        <span className="truncate">
          Strikes:{' '}
          <strong className="text-gray-800 dark:text-slate-200">
            {bucket.strikeMin} - {bucket.strikeMax}
          </strong>
        </span>
        <span className="shrink-0">
          OI:{' '}
          <strong className="text-gray-900 dark:text-slate-200">
            {formatCrL(bucket.oi)}
          </strong>
        </span>
      </div>
    </div>
  );
};

export const OptionDepthStrip: React.FC<OptionDepthStripProps> = ({
  summary,
  availableScripts,
  onPickScript,
}) => {
  if (!summary) return null;

  return (
    <section aria-label="Call Put 5-Level ATM Summary" className="space-y-1.5">
      <div className="flex flex-wrap items-center justify-between gap-2 px-0.5 text-[11px]">
        <div className="flex flex-wrap items-center gap-2 text-gray-600 dark:text-slate-400">
          <span className="font-display font-extrabold text-gray-900 dark:text-white">
            {summary.displayName}
          </span>
          <span className="font-mono-num rounded bg-gray-200 px-1.5 py-0.5 text-[10px] font-bold text-gray-800 dark:bg-[#1a2420] dark:text-emerald-300">
            ATM {summary.atmStrike}
          </span>
          {summary.expDate && (
            <span className="font-mono-num text-[10px] font-semibold text-gray-500 dark:text-slate-400">
              {summary.expDate}
            </span>
          )}
          <span className="rounded bg-emerald-500/15 px-1.5 py-0.5 text-[9px] font-extrabold text-emerald-700 dark:text-emerald-400">
            5 Hz LIVE
          </span>
        </div>

        <div className="no-scrollbar flex max-w-full items-center gap-1 overflow-x-auto pb-0.5">
          {availableScripts.map((sc) => (
            <button
              key={sc.id}
              type="button"
              onClick={() => onPickScript(sc.id)}
              className={`shrink-0 rounded-md px-2 py-0.5 text-[10px] font-bold transition ${
                sc.id === summary.scriptId
                  ? 'bg-emerald-500 text-slate-950'
                  : 'border border-gray-300 bg-white text-gray-600 hover:text-gray-900 dark:border-[#222e2a] dark:bg-[#131a18] dark:text-slate-400 dark:hover:text-white'
              }`}
            >
              {sc.displayName}
            </button>
          ))}
        </div>
      </div>

      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 sm:gap-2.5 xl:grid-cols-4">
        <DepthCard
          title="CALL (CE) - ITM 5 સ્તર સરવાળો"
          badgeText="ATM થી નીચે"
          badgeTone="green"
          borderClass="border-emerald-500/45 dark:border-emerald-500/40"
          bucket={summary.callItm5}
        />
        <DepthCard
          title="CALL (CE) - OTM 5 સ્તર સરવાળો"
          badgeText="ATM થી ઉપર"
          badgeTone="amber"
          borderClass="border-blue-500/45 dark:border-blue-500/40"
          bucket={summary.callOtm5}
        />
        <DepthCard
          title="PUT (PE) - ITM 5 સ્તર સરવાળો"
          badgeText="ATM થી ઉપર"
          badgeTone="green"
          borderClass="border-purple-500/45 dark:border-purple-500/40"
          bucket={summary.putItm5}
        />
        <DepthCard
          title="PUT (PE) - OTM 5 સ્તર સરવાળો"
          badgeText="ATM થી નીચે"
          badgeTone="amber"
          borderClass="border-amber-500/45 dark:border-amber-500/40"
          bucket={summary.putOtm5}
        />
      </div>
    </section>
  );
};

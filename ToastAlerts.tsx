import React from 'react';
import { BellRing, CheckCircle2, Info, ShieldAlert, X } from 'lucide-react';
import { TradeSignal } from '../../shared/types';
import { ToastItem } from '../hooks/useMarketStream';
import { ENTRY_TEXT_CLASS } from '../utils/format';

interface ToastAlertsProps {
  toasts: ToastItem[];
  onDismiss: (id: string) => void;
  onSelectSignal: (signal: TradeSignal) => void;
}

export const ToastAlerts: React.FC<ToastAlertsProps> = ({
  toasts,
  onDismiss,
  onSelectSignal,
}) => {
  if (toasts.length === 0) return null;

  return (
    <div className="pointer-events-none fixed right-3 top-20 z-50 flex w-[calc(100%-1.5rem)] max-w-sm flex-col gap-2 sm:right-5">
      {toasts.map((t) => {
        const border =
          t.kind === 'WIN' || t.kind === 'NEW'
            ? 'border-green-500/60 bg-white/95 dark:bg-[#111c18]/95'
            : t.kind === 'SL'
              ? 'border-red-500/60 bg-white/95 dark:bg-[#1e1115]/95'
              : 'border-gray-300 bg-white/95 dark:border-slate-700 dark:bg-slate-900/95';
        const Icon =
          t.kind === 'NEW'
            ? BellRing
            : t.kind === 'WIN'
              ? CheckCircle2
              : t.kind === 'SL'
                ? ShieldAlert
                : Info;
        const iconColor =
          t.kind === 'WIN' || t.kind === 'NEW'
            ? 'text-green-600 dark:text-green-400'
            : t.kind === 'SL'
              ? 'text-red-600 dark:text-red-400'
              : 'text-gray-600 dark:text-slate-300';

        return (
          <div
            key={t.id}
            onClick={() => {
              if (t.signal) onSelectSignal(t.signal);
            }}
            className={`pointer-events-auto flex items-start gap-2.5 rounded-xl border p-3.5 shadow-xl backdrop-blur-md transition ${border} ${
              t.signal ? 'cursor-pointer hover:brightness-95 dark:hover:brightness-110' : ''
            }`}
          >
            <Icon className={`mt-0.5 h-5 w-5 shrink-0 ${iconColor}`} />
            <div className="min-w-0 flex-1">
              <div className="text-xs font-extrabold text-gray-900 dark:text-white">
                {t.title}
              </div>
              <div className="mt-0.5 text-[11px] leading-snug text-gray-700 dark:text-slate-300">
                {t.message
                  .split(/(Entry\s*₹[\d.,]+)/g)
                  .map((part, idx) =>
                    part.startsWith('Entry') ? (
                      <span key={idx} className={`font-extrabold ${ENTRY_TEXT_CLASS}`}>
                        {part}
                      </span>
                    ) : (
                      <React.Fragment key={idx}>{part}</React.Fragment>
                    )
                  )}
              </div>
              {t.signal && (
                <div className="mt-1 text-[10px] font-bold text-green-700 dark:text-green-400">
                  Tap to open Full-Screen Chart →
                </div>
              )}
            </div>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onDismiss(t.id);
              }}
              className="rounded-lg p-1 text-gray-400 hover:bg-gray-100 hover:text-gray-700 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-white"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        );
      })}
    </div>
  );
};

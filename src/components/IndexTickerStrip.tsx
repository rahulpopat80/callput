import React, { useEffect, useRef, useState } from 'react';
import { Maximize2, TrendingDown, TrendingUp } from 'lucide-react';
import { TickerQuote } from '../../shared/types';
import { formatNumber } from '../utils/format';

interface IndexTickerStripProps {
  tickers: TickerQuote[];
  activeTickerId: string;
  onSelectTicker: (ticker: TickerQuote) => void;
  onExpandTicker: (ticker: TickerQuote) => void;
}

const ALL_TOP_ORDER = ['SENSEX', 'NIFTY50', 'BANKNIFTY', 'GOLDM', 'SILVERM', 'XAUUSD', 'XAGUSD'];

const TickerCard: React.FC<{
  q: TickerQuote;
  isActive: boolean;
  onSelect: (q: TickerQuote) => void;
  onExpand: (q: TickerQuote) => void;
}> = ({ q, isActive, onSelect, onExpand }) => {
  const prevPriceRef = useRef(q.price);
  const [flash, setFlash] = useState<'up' | 'down' | null>(null);

  useEffect(() => {
    if (q.price > prevPriceRef.current) {
      setFlash('up');
    } else if (q.price < prevPriceRef.current) {
      setFlash('down');
    }
    prevPriceRef.current = q.price;
    const t = setTimeout(() => setFlash(null), 160);
    return () => clearTimeout(t);
  }, [q.price]);

  const isPos = q.change >= 0;
  const isUsd = q.currency === 'USD' || q.segment === 'COMEX';
  const decimals = isUsd ? (q.id === 'XAGUSD' ? 3 : 2) : q.segment === 'MCX' ? 0 : 2;
  const pricePrefix = isUsd ? '$' : '';

  return (
    <div
      onClick={() => onSelect(q)}
      className={`classic-card group relative flex min-w-0 cursor-pointer flex-col justify-between rounded-xl p-2.5 text-left transition-all hover:-translate-y-0.5 ${
        isActive
          ? 'ring-2 ring-emerald-500 border-emerald-500'
          : 'hover:border-gray-400 dark:hover:border-emerald-700'
      } ${flash === 'up' ? 'flash-up' : flash === 'down' ? 'flash-down' : ''}`}
    >
      {/* Top Row: Name + LIVE/CLOSED + Expand */}
      <div className="flex items-center justify-between gap-1">
        <div className="flex min-w-0 items-center gap-1">
          <span className="font-display truncate text-[11px] font-extrabold tracking-wide text-gray-900 dark:text-white xl:text-xs">
            {q.displayName}
          </span>
          <span
            className={`shrink-0 rounded px-1 py-0.5 text-[8px] font-bold uppercase leading-none ${
              q.isMarketOpen
                ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-400'
                : 'bg-gray-200 text-gray-600 dark:bg-slate-800 dark:text-slate-400'
            }`}
          >
            {q.isMarketOpen ? 'LIVE' : 'CLOSED'}
          </span>
        </div>

        <button
          type="button"
          aria-label={`Open ${q.displayName} full-screen chart`}
          onClick={(e) => {
            e.stopPropagation();
            onExpand(q);
          }}
          className="shrink-0 rounded p-0.5 text-gray-400 hover:bg-gray-100 hover:text-gray-800 dark:hover:bg-[#1f2b27] dark:hover:text-emerald-300"
          title="Open Full-Screen Chart"
        >
          <Maximize2 className="h-3 w-3" />
        </button>
      </div>

      {/* Price */}
      <div className="mt-1.5 flex items-baseline justify-between gap-1">
        <span className="font-mono-num whitespace-nowrap text-sm font-extrabold tracking-tight text-gray-900 dark:text-white xl:text-[15px]">
          {pricePrefix}
          {formatNumber(q.price, decimals)}
        </span>
        {q.isTodayExpiry && (
          <span className="shrink-0 rounded bg-red-600 px-1 py-0.5 text-[7px] font-bold uppercase text-white">
            Exp
          </span>
        )}
      </div>

      {/* Points & % Change (Larger, Easier-to-Read Font) */}
      <div
        className={`font-mono-num mt-0.5 flex items-center gap-1 whitespace-nowrap text-[11.5px] font-extrabold leading-tight xl:text-[12.5px] ${
          isPos ? 'text-green-600 dark:text-emerald-400' : 'text-red-600 dark:text-red-400'
        }`}
      >
        {isPos ? <TrendingUp className="h-3 w-3 shrink-0" /> : <TrendingDown className="h-3 w-3 shrink-0" />}
        <span className="truncate">
          {isPos ? '+' : '-'}
          {pricePrefix}
          {formatNumber(Math.abs(q.change), decimals)} ({isPos ? '+' : ''}
          {q.changePct.toFixed(2)}%)
        </span>
      </div>

      {/* Compact Footer: ATM / Spot + ST Badge + ADX */}
      <div className="mt-1.5 space-y-1 border-t border-gray-200 pt-1.5 text-[9px] text-gray-600 dark:border-[#1f2b27] dark:text-slate-400">
        <div className="flex items-center justify-between gap-1">
          <span className="font-mono-num truncate">
            {isUsd ? (
              <strong className="text-gray-900 dark:text-slate-200">
                {q.id === 'XAUUSD' ? 'XAU/USD' : 'XAG/USD'}
              </strong>
            ) : (
              <>
                ATM <strong className="text-gray-900 dark:text-slate-200">{q.atmStrike}</strong>
              </>
            )}
          </span>
          <span
            className={`shrink-0 rounded px-1 py-0.5 text-[8px] font-bold leading-none ${
              q.superTrendDir === 1
                ? 'bg-green-100 text-green-700 dark:bg-emerald-500/15 dark:text-emerald-400'
                : 'bg-red-100 text-red-700 dark:bg-red-500/15 dark:text-red-400'
            }`}
          >
            {q.superTrendDir === 1 ? 'ST BUY' : 'ST SELL'}
          </span>
        </div>

        <div className="font-mono-num flex items-center justify-between gap-1">
          {isUsd ? (
            <span className="truncate">
              {q.usdInr ? `₹${q.usdInr.toFixed(2)}` : 'Spot'}
            </span>
          ) : (
            <span className="truncate">
              <span className="text-green-700 dark:text-emerald-400">C{Math.round(q.atmCePrice)}</span>/
              <span className="text-red-700 dark:text-red-400">P{Math.round(q.atmPePrice)}</span>
            </span>
          )}
          <span className="shrink-0 font-semibold">ADX {q.adx}</span>
        </div>
      </div>
    </div>
  );
};

export const IndexTickerStrip: React.FC<IndexTickerStripProps> = ({
  tickers,
  activeTickerId,
  onSelectTicker,
  onExpandTicker,
}) => {
  const allSeven = ALL_TOP_ORDER.map((id) => tickers.find((t) => t.id === id)).filter(
    (x): x is TickerQuote => Boolean(x)
  );

  return (
    <section aria-label="Live Indices">
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-7">
        {allSeven.map((q, idx) => (
          <div
            key={q.id}
            className={
              idx === allSeven.length - 1 ? 'col-span-2 sm:col-span-1' : 'min-w-0'
            }
          >
            <TickerCard
              q={q}
              isActive={q.id === activeTickerId}
              onSelect={onSelectTicker}
              onExpand={onExpandTicker}
            />
          </div>
        ))}
      </div>
    </section>
  );
};

import React, { useEffect, useRef, useState } from 'react';
import {
  createChart,
  IChartApi,
  ISeriesApi,
  LineStyle,
  Time,
} from 'lightweight-charts';
import { Maximize2 } from 'lucide-react';
import {
  ChartIndicatorSeries,
  ThemeMode,
  TickerQuote,
  TradeSignal,
} from '../../shared/types';
import { formatNumber } from '../utils/format';
import { authFetch } from '../utils/auth';
import { applySignalPriceLines, buildSignalMarkers } from '../utils/chartMarkers';
import { getCachedChart, setCachedChart } from '../utils/chartCache';

interface DashboardChartCardProps {
  ticker: TickerQuote | undefined;
  signal?: TradeSignal | null;
  theme: ThemeMode;
  onExpandFullScreen: (ticker: TickerQuote) => void;
}

export const DashboardChartCard: React.FC<DashboardChartCardProps> = ({
  ticker,
  signal,
  theme,
  onExpandFullScreen,
}) => {
  const [styleMode, setStyleMode] = useState<'line' | 'candle'>('line');
  const scriptId = ticker?.id ?? 'GOLDM';
  const [seriesData, setSeriesData] = useState<ChartIndicatorSeries | null>(() =>
    getCachedChart(`dash:${scriptId}`)
  );
  const containerRef = useRef<HTMLDivElement | null>(null);
  const chartRef = useRef<IChartApi | null>(null);
  const areaSeriesRef = useRef<ISeriesApi<'Area'> | null>(null);
  const candleSeriesRef = useRef<ISeriesApi<'Candlestick'> | null>(null);
  const signalRef = useRef<TradeSignal | null | undefined>(signal);
  signalRef.current = signal;

  const isLight = theme === 'light';
  const isUp = (ticker?.change ?? 0) >= 0;
  // Stable primitive key so 5Hz liveRate/pnl updates NEVER recreate the chart canvas
  const signalKey = signal
    ? `${signal.id}|${signal.t1Hit ? 1 : 0}|${signal.t1HitCandleTime ?? ''}|${signal.t2HitCandleTime ?? ''}|${signal.slHitCandleTime ?? ''}|${signal.result}|${signal.entry}|${signal.target1}|${signal.target2}|${signal.sl}`
    : '';

  useEffect(() => {
    const cacheKey = `dash:${scriptId}`;
    const cached = getCachedChart(cacheKey);
    if (cached) setSeriesData(cached);

    let active = true;
    const ctrl = new AbortController();
    const load = async () => {
      try {
        const res = await authFetch(`/api/chart/${encodeURIComponent(scriptId)}`, {
          signal: ctrl.signal,
        });
        if (res.ok && active) {
          const j = (await res.json()) as ChartIndicatorSeries;
          setCachedChart(cacheKey, j);
          setSeriesData(j);
        }
      } catch {
        // ignore abort or transient error
      }
    };
    void load();
    const timer = setInterval(load, 8000);
    return () => {
      active = false;
      ctrl.abort();
      clearInterval(timer);
    };
  }, [scriptId]);

  useEffect(() => {
    const el = containerRef.current;
    if (!el || !seriesData || seriesData.bars.length === 0) return;

    const isMobile = window.innerWidth < 640;
    const bg = isLight ? '#FFFFFF' : '#131A18';
    const textCol = isLight ? '#4B5563' : '#94A3B8';
    const gridCol = isLight ? '#F1F5F9' : 'rgba(148, 163, 184, 0.06)';
    const borderCol = isLight ? '#E5E7EB' : '#222E2A';

    const chart = createChart(el, {
      autoSize: true,
      layout: {
        background: { color: bg },
        textColor: textCol,
        fontFamily: 'JetBrains Mono, Inter, sans-serif',
        fontSize: isMobile ? 9.5 : 11,
      },
      grid: {
        vertLines: { color: gridCol },
        horzLines: { color: gridCol },
      },
      crosshair: {
        mode: 1,
        vertLine: { color: '#10B981', style: LineStyle.Dashed },
        horzLine: { color: '#10B981', style: LineStyle.Dashed },
      },
      rightPriceScale: { borderColor: borderCol, minimumWidth: isMobile ? 48 : 62 },
      timeScale: {
        borderColor: borderCol,
        timeVisible: true,
        tickMarkFormatter: (time: number) => {
          const d = new Date((time + 330 * 60) * 1000);
          return `${String(d.getUTCHours()).padStart(2, '0')}:${String(d.getUTCMinutes()).padStart(2, '0')}`;
        },
      },
      localization: {
        timeFormatter: (time: number) => {
          const d = new Date((time + 330 * 60) * 1000);
          return `${String(d.getUTCHours()).padStart(2, '0')}:${String(d.getUTCMinutes()).padStart(2, '0')}`;
        },
      },
    });

    const sig = signalRef.current;
    if (styleMode === 'line') {
      const lineCol = isUp ? '#10B981' : '#EF4444';
      const area = chart.addAreaSeries({
        lineColor: lineCol,
        topColor: isUp ? 'rgba(16, 185, 129, 0.36)' : 'rgba(239, 68, 68, 0.32)',
        bottomColor: isUp ? 'rgba(16, 185, 129, 0.02)' : 'rgba(239, 68, 68, 0.02)',
        lineWidth: 2,
      });
      area.setData(
        seriesData.bars.map((b) => ({ time: b.time as Time, value: b.close }))
      );
      if (sig) {
        area.setMarkers(buildSignalMarkers(sig, seriesData.bars, false));
        applySignalPriceLines(area, sig, seriesData.bars, false, isLight);
      }
      areaSeriesRef.current = area;
      candleSeriesRef.current = null;
    } else {
      const candles = chart.addCandlestickSeries({
        upColor: '#16A34A',
        downColor: '#DC2626',
        borderUpColor: '#16A34A',
        borderDownColor: '#DC2626',
        wickUpColor: '#16A34A',
        wickDownColor: '#DC2626',
      });
      candles.setData(
        seriesData.bars.map((b) => ({
          time: b.time as Time,
          open: b.open,
          high: b.high,
          low: b.low,
          close: b.close,
        }))
      );
      if (sig) {
        candles.setMarkers(buildSignalMarkers(sig, seriesData.bars, false));
        applySignalPriceLines(candles, sig, seriesData.bars, false, isLight);
      }
      candleSeriesRef.current = candles;
      areaSeriesRef.current = null;
    }

    const len = seriesData.bars.length;
    const visibleCount = isMobile ? 38 : 72;
    if (len > visibleCount) {
      chart.timeScale().setVisibleLogicalRange({ from: len - visibleCount, to: len + 3 });
    } else {
      chart.timeScale().fitContent();
    }

    chartRef.current = chart;
    return () => {
      chart.remove();
      chartRef.current = null;
      areaSeriesRef.current = null;
      candleSeriesRef.current = null;
    };
  }, [seriesData, styleMode, isLight, isUp, signalKey]);

  // 4-5 Hz live tick update on the dashboard chart (zero canvas rebuild)
  useEffect(() => {
    if (!ticker || !seriesData || seriesData.bars.length === 0) return;
    const lastBar = seriesData.bars[seriesData.bars.length - 1];
    if (areaSeriesRef.current) {
      areaSeriesRef.current.update({ time: lastBar.time as Time, value: ticker.price });
    }
    if (candleSeriesRef.current) {
      candleSeriesRef.current.update({
        time: lastBar.time as Time,
        open: lastBar.open,
        high: Math.max(lastBar.high, ticker.price),
        low: Math.min(lastBar.low, ticker.price),
        close: ticker.price,
      });
    }
  }, [ticker?.price, seriesData]);

  if (!ticker) return null;

  const isPos = ticker.change >= 0;
  const isUsd = ticker.currency === 'USD' || ticker.segment === 'COMEX';
  const decimals = isUsd ? (ticker.id === 'XAGUSD' ? 3 : 2) : ticker.segment === 'MCX' ? 0 : 2;
  const pricePrefix = isUsd ? '$' : '';

  return (
    <div className="classic-card flex flex-col justify-between rounded-2xl p-4">
      {/* Top Info Row modeled on Image-3 Main Chart Header */}
      <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
        <div className="flex items-center gap-3">
          <div
            className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl font-display text-sm font-extrabold text-white ${
              isPos ? 'bg-emerald-500' : 'bg-red-600'
            }`}
          >
            {ticker.displayName.slice(0, 2)}
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h2 className="font-display text-base font-extrabold text-gray-900 dark:text-white">
                {ticker.displayName}
              </h2>
              <span
                className={`rounded px-1.5 py-0.5 text-[10px] font-bold ${
                  ticker.isMarketOpen
                    ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-400'
                    : 'bg-gray-200 text-gray-600 dark:bg-slate-800 dark:text-slate-400'
                }`}
              >
                {ticker.isMarketOpen ? 'LIVE' : 'CLOSED'}
              </span>
            </div>
            <div className="flex items-baseline gap-2">
              <span className="font-mono-num text-xl font-extrabold text-gray-900 dark:text-white">
                {pricePrefix}
                {formatNumber(ticker.price, decimals)}
              </span>
              <span
                className={`font-mono-num rounded px-1.5 py-0.5 text-xs font-bold ${
                  isPos
                    ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-400'
                    : 'bg-red-500/15 text-red-700 dark:text-red-400'
                }`}
              >
                {isPos ? '+' : '-'}
                {pricePrefix}
                {formatNumber(Math.abs(ticker.change), decimals)} ({isPos ? '+' : ''}
                {ticker.changePct.toFixed(2)}%)
              </span>
            </div>
          </div>
        </div>

        {/* Two Right Stat Chips + Full Screen Expand */}
        <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap sm:items-center">
          <div className="classic-subtle min-w-0 rounded-xl px-2.5 py-1.5 text-left sm:px-3 sm:text-right">
            <div className="font-mono-num truncate text-[11px] font-bold text-gray-900 dark:text-white sm:text-xs">
              {pricePrefix}
              {formatNumber(ticker.dayHigh, decimals)} / {pricePrefix}
              {formatNumber(ticker.dayLow, decimals)}
            </div>
            <div className="text-[10px] text-gray-500 dark:text-slate-400">
              Today High / Low
            </div>
          </div>

          <div className="classic-subtle min-w-0 rounded-xl px-2.5 py-1.5 text-left sm:px-3 sm:text-right">
            <div className="font-mono-num truncate text-[11px] font-bold text-gray-900 dark:text-white sm:text-xs">
              {ticker.superTrendDir === 1 ? 'BULL' : 'BEAR'} • ADX {ticker.adx}
            </div>
            <div className="truncate text-[10px] text-gray-500 dark:text-slate-400">
              RSI {ticker.rsi}
              {isUsd && ticker.usdInr ? ` • USD/INR ₹${ticker.usdInr.toFixed(2)}` : ''}
            </div>
          </div>
        </div>
      </div>

      {/* Controls: Line / Candle toggle + Full-Screen Button */}
      <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
        <div className="inline-flex rounded-lg border border-gray-300 bg-gray-100 p-0.5 dark:border-[#222e2a] dark:bg-[#17201d]">
          <button
            type="button"
            onClick={() => setStyleMode('line')}
            className={`rounded-md px-3 py-1 text-xs font-bold transition ${
              styleMode === 'line'
                ? 'bg-emerald-500 text-slate-950'
                : 'text-gray-600 dark:text-slate-400'
            }`}
          >
            Line
          </button>
          <button
            type="button"
            onClick={() => setStyleMode('candle')}
            className={`rounded-md px-3 py-1 text-xs font-bold transition ${
              styleMode === 'candle'
                ? 'bg-emerald-500 text-slate-950'
                : 'text-gray-600 dark:text-slate-400'
            }`}
          >
            Candle
          </button>
        </div>

        <div className="flex items-center gap-2">
          <span className="font-mono-num hidden text-[11px] text-gray-500 dark:text-slate-400 sm:inline">
            {isUsd
              ? `${ticker.quoteUnit || 'USD/oz'} • ${ticker.sourceTag || 'Swissquote+Yahoo'}`
              : `ATM ${ticker.atmStrike}: CE ₹${ticker.atmCePrice} / PE ₹${ticker.atmPePrice}`}
          </span>
          <button
            type="button"
            onClick={() => onExpandFullScreen(ticker)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-gray-300 bg-gray-100 px-3 py-1.5 text-xs font-bold text-gray-800 transition hover:bg-gray-200 dark:border-[#24322d] dark:bg-[#18211e] dark:text-slate-200 dark:hover:bg-[#202d28]"
          >
            <Maximize2 className="h-3.5 w-3.5 text-emerald-500" />
            <span className="sm:hidden">Full Chart</span>
            <span className="hidden sm:inline">{isUsd ? 'Full Screen Chart' : 'Full Screen & Option Chart'}</span>
          </button>
        </div>
      </div>

      {/* Chart Canvas */}
      <div className="mt-3 h-[235px] w-full overflow-hidden rounded-xl border border-gray-200 dark:border-[#1f2b27] sm:h-[290px]">
        <div ref={containerRef} className="h-full w-full" />
      </div>
    </div>
  );
};

import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  createChart,
  IChartApi,
  LineStyle,
  Time,
} from 'lightweight-charts';
import { ArrowLeft, Maximize2, Minimize2, X } from 'lucide-react';
import {
  ChartIndicatorSeries,
  ThemeMode,
  TradeSignal,
  UniversalSearchItem,
} from '../../shared/types';
import { formatNumber } from '../utils/format';
import { authFetch } from '../utils/auth';
import {
  applySignalPriceLines,
  buildSignalMarkers,
  toggleBrowserFullscreen,
} from '../utils/chartMarkers';
import { getCachedChart, setCachedChart } from '../utils/chartCache';

interface UniversalChartModalProps {
  item: UniversalSearchItem;
  signal?: TradeSignal | null;
  theme: ThemeMode;
  onClose: () => void;
}

interface UniversalMeta {
  title: string;
  symbol: string;
  exchange: string;
  expDate?: string;
  price: number;
  prevClose: number;
  change: number;
  changePct: number;
  dayHigh: number;
  dayLow: number;
  isMarketOpen: boolean;
  currency: 'INR' | 'USD';
}

export const UniversalChartModal: React.FC<UniversalChartModalProps> = ({
  item,
  signal,
  theme,
  onClose,
}) => {
  const modalRef = useRef<HTMLDivElement | null>(null);
  const [isNativeFs, setIsNativeFs] = useState(false);
  const cacheKey = `uni:${item.builtInScriptId || item.symbol}:${item.expDate || ''}:${item.strikePrice ?? ''}:${item.optionSide || ''}`;
  const [seriesData, setSeriesData] = useState<ChartIndicatorSeries | null>(() =>
    getCachedChart(cacheKey)
  );
  const [meta, setMeta] = useState<UniversalMeta | null>(null);
  const [loading, setLoading] = useState(() => !getCachedChart(cacheKey));
  const [error, setError] = useState<string | null>(null);
  const signalRef = useRef<TradeSignal | null | undefined>(signal);
  signalRef.current = signal;
  const signalKey = signal
    ? `${signal.id}|${signal.t1Hit ? 1 : 0}|${signal.t1HitCandleTime ?? ''}|${signal.t2HitCandleTime ?? ''}|${signal.slHitCandleTime ?? ''}|${signal.result}|${signal.entry}|${signal.target1}|${signal.target2}|${signal.sl}`
    : '';

  // Default CLEAN chart: indicator effects active in status strip, lines hidden until toggled ON
  const [showSuperTrend, setShowSuperTrend] = useState(false);
  const [showEma, setShowEma] = useState(false);
  const [showVwap, setShowVwap] = useState(false);
  const [showBbKc, setShowBbKc] = useState(false);
  const [showSubPane, setShowSubPane] = useState(false);
  const [showPivots, setShowPivots] = useState(false);

  const anyLinesVisible =
    showSuperTrend || showEma || showVwap || showBbKc || showSubPane || showPivots;
  const toggleAllLines = () => {
    const next = !anyLinesVisible;
    setShowSuperTrend(next);
    setShowEma(next);
    setShowVwap(next);
    setShowBbKc(next);
    setShowSubPane(next);
    setShowPivots(next);
  };

  const mainContainerRef = useRef<HTMLDivElement | null>(null);
  const subContainerRef = useRef<HTMLDivElement | null>(null);
  const isLight = theme === 'light';

  // Escape immediately closes full-screen chart & returns straight back to previous screen
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKey, true);
    const onFs = () => setIsNativeFs(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', onFs);
    return () => {
      window.removeEventListener('keydown', onKey, true);
      document.removeEventListener('fullscreenchange', onFs);
    };
  }, [onClose]);

  useEffect(() => {
    let active = true;
    const ctrl = new AbortController();
    const cached = getCachedChart(cacheKey);
    if (cached) {
      setSeriesData(cached);
      setLoading(false);
    } else {
      setLoading(true);
    }
    const load = async () => {
      setError(null);
      try {
        const qs = new URLSearchParams({
          symbol: item.symbol,
          entityType: item.entityType,
          exchange: item.exchange,
          title: item.title,
        });
        if (item.yahooSymbol) qs.set('yahooSymbol', item.yahooSymbol);
        if (item.expDate) qs.set('expDate', item.expDate);
        if (item.strikePrice !== undefined) qs.set('strikePrice', String(item.strikePrice));
        if (item.optionSide) qs.set('optionSide', item.optionSide);
        if (item.ltp !== undefined) qs.set('ltp', String(item.ltp));
        if (item.builtInScriptId) qs.set('builtInScriptId', item.builtInScriptId);

        const res = await authFetch(`/api/chart-universal?${qs.toString()}`, {
          signal: ctrl.signal,
        });
        if (!res.ok) {
          throw new Error(`Chart data unavailable for ${item.title}`);
        }
        const json = (await res.json()) as { meta: UniversalMeta; series: ChartIndicatorSeries };
        if (active) {
          setMeta(json.meta);
          setCachedChart(cacheKey, json.series);
          setSeriesData(json.series);
        }
      } catch (err) {
        if (active && !(err instanceof DOMException && err.name === 'AbortError')) {
          setError(err instanceof Error ? err.message : 'Unable to load chart');
        }
      } finally {
        if (active) setLoading(false);
      }
    };
    void load();
    return () => {
      active = false;
      ctrl.abort();
    };
  }, [item, cacheKey]);

  useEffect(() => {
    const container = mainContainerRef.current;
    if (!container || !seriesData || seriesData.bars.length === 0) return;

    const isMobile = window.innerWidth < 640;
    const chartBg = isLight ? '#FFFFFF' : '#101514';
    const textCol = isLight ? '#374151' : '#94A3B8';
    const gridCol = isLight ? '#E5E7EB' : 'rgba(148, 163, 184, 0.07)';
    const borderCol = isLight ? '#D1D5DB' : '#222E2A';

    const chart = createChart(container, {
      autoSize: true,
      layout: {
        background: { color: chartBg },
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
        vertLine: { color: isLight ? '#6B7280' : '#94A3B8', style: LineStyle.Dashed },
        horzLine: { color: isLight ? '#6B7280' : '#94A3B8', style: LineStyle.Dashed },
      },
      rightPriceScale: { borderColor: borderCol, minimumWidth: isMobile ? 48 : 64 },
      timeScale: {
        borderColor: borderCol,
        visible: !showSubPane,
        rightOffset: isMobile ? 5 : 10,
        timeVisible: true,
        secondsVisible: false,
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

    const candleSeries = chart.addCandlestickSeries({
      upColor: '#16A34A',
      downColor: '#DC2626',
      borderUpColor: '#16A34A',
      borderDownColor: '#DC2626',
      wickUpColor: '#16A34A',
      wickDownColor: '#DC2626',
    });
    candleSeries.setData(
      seriesData.bars.map((b) => ({
        time: b.time as Time,
        open: b.open,
        high: b.high,
        low: b.low,
        close: b.close,
      }))
    );

    const activeSig = signalRef.current;
    if (activeSig) {
      candleSeries.setMarkers(buildSignalMarkers(activeSig, seriesData.bars, false));
      applySignalPriceLines(candleSeries, activeSig, seriesData.bars, false, isLight);
    }

    if (showSuperTrend) {
      const stSeries = chart.addLineSeries({ lineWidth: 2, title: 'SuperTrend', priceLineVisible: false });
      stSeries.setData(
        seriesData.superTrend.map((p) => ({
          time: p.time as Time,
          value: p.value,
          color: p.dir === 1 ? '#16A34A' : '#DC2626',
        }))
      );
    }

    if (showEma) {
      const ema9 = chart.addLineSeries({ color: '#22d3ee', lineWidth: 2, title: '9 EMA', priceLineVisible: false, lastValueVisible: false });
      const ema21 = chart.addLineSeries({ color: '#c084fc', lineWidth: 2, title: '21 EMA', priceLineVisible: false, lastValueVisible: false });
      ema9.setData(seriesData.ema9.map((p) => ({ time: p.time as Time, value: p.value })));
      ema21.setData(seriesData.ema21.map((p) => ({ time: p.time as Time, value: p.value })));
    }

    if (showVwap) {
      const vwapLine = chart.addLineSeries({
        color: isLight ? '#d97706' : '#facc15',
        lineWidth: 2,
        title: seriesData.vwapLabel,
        priceLineVisible: false,
        lastValueVisible: false,
      });
      vwapLine.setData(seriesData.vwap.map((p) => ({ time: p.time as Time, value: p.value })));
    }

    if (showBbKc && seriesData.bbUpper?.length) {
      const bbColor = isLight ? '#0284c7' : '#38bdf8';
      const bbUp = chart.addLineSeries({ color: bbColor, lineWidth: 1, title: 'BB Upper', priceLineVisible: false, lastValueVisible: false });
      const bbMid = chart.addLineSeries({ color: '#f59e0b', lineWidth: 1, lineStyle: LineStyle.Dashed, title: 'BB Mid', priceLineVisible: false, lastValueVisible: false });
      const bbLo = chart.addLineSeries({ color: bbColor, lineWidth: 2, title: 'BB Lower', priceLineVisible: false, lastValueVisible: false });
      const kcUp = chart.addLineSeries({ color: '#f472b6', lineWidth: 1, lineStyle: LineStyle.Dotted, title: 'KC Upper', priceLineVisible: false, lastValueVisible: false });
      const kcLo = chart.addLineSeries({ color: '#f472b6', lineWidth: 1, lineStyle: LineStyle.Dotted, title: 'KC Lower', priceLineVisible: false, lastValueVisible: false });
      bbUp.setData(seriesData.bbUpper.map((p) => ({ time: p.time as Time, value: p.value })));
      bbMid.setData(seriesData.bbMid.map((p) => ({ time: p.time as Time, value: p.value })));
      bbLo.setData(seriesData.bbLower.map((p) => ({ time: p.time as Time, value: p.value })));
      kcUp.setData(seriesData.kcUpper.map((p) => ({ time: p.time as Time, value: p.value })));
      kcLo.setData(seriesData.kcLower.map((p) => ({ time: p.time as Time, value: p.value })));
    }

    if (showPivots && seriesData.pivots.pivot > 0) {
      const pv = seriesData.pivots;
      const lines: Array<[number, string, string, LineStyle]> = [
        [pv.tc, 'CPR TC', '#64748B', LineStyle.Dotted],
        [pv.bc, 'CPR BC', '#64748B', LineStyle.Dotted],
        [pv.r1, 'R1', '#16A34A', LineStyle.Dashed],
        [pv.s1, 'S1', '#DC2626', LineStyle.Dashed],
        [pv.pdh, 'PDH', '#D97706', LineStyle.LargeDashed],
        [pv.pdl, 'PDL', '#EA580C', LineStyle.LargeDashed],
      ];
      for (const [price, title, color, lineStyle] of lines) {
        candleSeries.createPriceLine({ price, color, lineWidth: 1, lineStyle, axisLabelVisible: true, title });
      }
    }

    const barCount = seriesData.bars.length;
    const visibleCount = isMobile ? 38 : 65;
    if (barCount > visibleCount) {
      chart.timeScale().setVisibleLogicalRange({ from: barCount - visibleCount, to: barCount + (isMobile ? 4 : 10) });
    } else {
      chart.timeScale().fitContent();
    }

    let subChart: IChartApi | null = null;
    let syncing = false;
    const subContainer = subContainerRef.current;
    if (showSubPane && subContainer) {
      subChart = createChart(subContainer, {
        autoSize: true,
        layout: {
          background: { color: isLight ? '#F8FAFC' : '#0D1210' },
          textColor: textCol,
          fontFamily: 'JetBrains Mono, Inter, sans-serif',
          fontSize: 10,
        },
        grid: { vertLines: { color: gridCol }, horzLines: { color: gridCol } },
        rightPriceScale: { borderColor: borderCol, minimumWidth: 64 },
        timeScale: {
          borderColor: borderCol,
          timeVisible: true,
          secondsVisible: false,
          tickMarkFormatter: (time: number) => {
            const d = new Date((time + 330 * 60) * 1000);
            return `${String(d.getUTCHours()).padStart(2, '0')}:${String(d.getUTCMinutes()).padStart(2, '0')}`;
          },
        },
      });
      const adxSeries = subChart.addLineSeries({ color: '#fbbf24', lineWidth: 2, title: 'ADX', priceLineVisible: false });
      adxSeries.setData(seriesData.adx.map((p) => ({ time: p.time as Time, value: p.value })));
      adxSeries.createPriceLine({ price: 22, color: 'rgba(251,191,36,0.55)', lineWidth: 1, lineStyle: LineStyle.Dashed, axisLabelVisible: true, title: '22' });

      const rsiSeries = subChart.addLineSeries({ color: '#a855f7', lineWidth: 1, title: 'RSI', priceLineVisible: false });
      rsiSeries.setData(seriesData.rsi.map((p) => ({ time: p.time as Time, value: p.value })));
      rsiSeries.createPriceLine({ price: 60, color: 'rgba(34,197,94,0.45)', lineWidth: 1, lineStyle: LineStyle.Dotted, axisLabelVisible: true, title: '60' });
      rsiSeries.createPriceLine({ price: 40, color: 'rgba(239,68,68,0.45)', lineWidth: 1, lineStyle: LineStyle.Dotted, axisLabelVisible: true, title: '40' });

      if (barCount > 65) {
        subChart.timeScale().setVisibleLogicalRange({ from: barCount - 65, to: barCount + 10 });
      } else {
        subChart.timeScale().fitContent();
      }

      chart.timeScale().subscribeVisibleLogicalRangeChange((r) => {
        if (syncing || !r || !subChart) return;
        syncing = true;
        try { subChart.timeScale().setVisibleLogicalRange(r); } finally { syncing = false; }
      });
      subChart.timeScale().subscribeVisibleLogicalRangeChange((r) => {
        if (syncing || !r) return;
        syncing = true;
        try { chart.timeScale().setVisibleLogicalRange(r); } finally { syncing = false; }
      });
    }

    return () => {
      if (subChart) subChart.remove();
      chart.remove();
    };
  }, [seriesData, showSuperTrend, showEma, showVwap, showBbKc, showSubPane, showPivots, isLight, signalKey]);

  const latestSnap = useMemo(() => {
    if (!seriesData || seriesData.bars.length === 0) return null;
    const i = seriesData.bars.length - 1;
    return {
      adx: seriesData.adx[i]?.value ?? 0,
      rsi: seriesData.rsi[i]?.value ?? 50,
      ema9: seriesData.ema9[i]?.value ?? 0,
      ema21: seriesData.ema21[i]?.value ?? 0,
      vwap: seriesData.vwap[i]?.value ?? 0,
    };
  }, [seriesData]);

  const prefix = meta?.currency === 'USD' ? '$' : '₹';

  return (
    <div
      ref={modalRef}
      className="fixed inset-0 z-[60] flex flex-col bg-gray-100 text-gray-900 dark:bg-[#0B0F0E] dark:text-slate-100"
    >
      {/* Compact Toolbar (Mobile-first single-row scrollable indicators) */}
      <div className="flex flex-col gap-1.5 border-b border-gray-300 bg-white px-2.5 py-2 shadow-xs dark:border-[#1f2b27] dark:bg-[#131a18] sm:px-5 sm:py-2.5 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-1.5 sm:gap-2">
            <button
              type="button"
              onClick={onClose}
              aria-label="Go back"
              className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-gray-300 bg-gray-100 text-gray-800 hover:bg-gray-200 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 sm:hidden"
            >
              <ArrowLeft className="h-4 w-4" />
            </button>
            <span className="hidden shrink-0 rounded bg-emerald-500/15 px-2 py-0.5 text-[10px] font-extrabold text-emerald-700 dark:text-emerald-300 sm:inline">
              {item.exchange} • {item.entityType.replace('_', ' ')}
            </span>
            <h2 className="font-display truncate text-sm font-extrabold text-gray-900 dark:text-white sm:text-lg">
              {meta?.title ?? item.title}
            </h2>
            {meta?.expDate && (
              <span className="font-mono-num hidden shrink-0 rounded bg-gray-200 px-1.5 py-0.5 text-[10px] font-bold text-gray-700 dark:bg-slate-800 dark:text-slate-300 sm:inline">
                {meta.expDate}
              </span>
            )}
            {meta && (
              <div className="classic-subtle flex shrink-0 items-center gap-1.5 rounded-lg px-2 py-0.5 text-[11px] sm:gap-2 sm:px-2.5 sm:py-1 sm:text-xs">
                <span className="font-mono-num font-extrabold text-gray-900 dark:text-white">
                  {prefix}
                  {formatNumber(meta.price, 2)}
                </span>
                <span
                  className={`font-mono-num font-bold ${
                    meta.change >= 0 ? 'text-green-600 dark:text-emerald-400' : 'text-red-600 dark:text-red-400'
                  }`}
                >
                  {meta.change >= 0 ? '+' : ''}
                  {meta.changePct.toFixed(2)}%
                </span>
              </div>
            )}
          </div>

          <div className="flex shrink-0 items-center gap-1 lg:hidden">
            <button
              type="button"
              aria-label={isNativeFs ? 'Exit full screen' : 'Enter full screen'}
              onClick={() => void toggleBrowserFullscreen(modalRef.current).then(setIsNativeFs)}
              className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
            >
              {isNativeFs ? <Minimize2 className="h-3.5 w-3.5" /> : <Maximize2 className="h-3.5 w-3.5" />}
            </button>
            <button
              type="button"
              aria-label="Close chart (Esc)"
              onClick={onClose}
              className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-red-300 bg-red-50 text-red-700 dark:border-red-500/40 dark:bg-red-500/15 dark:text-red-300"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        <div className="no-scrollbar flex flex-nowrap items-center gap-1 overflow-x-auto pb-0.5 sm:flex-wrap sm:overflow-visible sm:pb-0">
          <button
            type="button"
            onClick={toggleAllLines}
            className={`shrink-0 rounded-md border px-2 py-0.5 text-[10px] font-extrabold transition sm:rounded-lg sm:px-2.5 sm:py-1 sm:text-[11px] ${
              anyLinesVisible
                ? 'border-emerald-500 bg-emerald-500 text-slate-950'
                : 'border-emerald-500/50 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
            }`}
          >
            {anyLinesVisible ? 'Hide' : 'Lines'}
          </button>
          {(
            [
              ['ST', showSuperTrend, setShowSuperTrend],
              ['EMA', showEma, setShowEma],
              ['VWAP', showVwap, setShowVwap],
              ['BB/KC', showBbKc, setShowBbKc],
              ['ADX/RSI', showSubPane, setShowSubPane],
              ['CPR', showPivots, setShowPivots],
            ] as Array<[string, boolean, React.Dispatch<React.SetStateAction<boolean>>]>
          ).map(([lbl, active, setter]) => (
            <button
              key={lbl}
              type="button"
              onClick={() => setter((v) => !v)}
              className={`shrink-0 rounded-md border px-1.5 py-0.5 text-[10px] font-bold transition sm:rounded-lg sm:px-2 sm:py-1 sm:text-[11px] ${
                active
                  ? 'border-gray-700 bg-gray-800 text-white dark:border-slate-500 dark:bg-slate-700'
                  : 'border-gray-300 bg-white text-gray-500 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-400'
              }`}
            >
              {lbl}
            </button>
          ))}
          <button
            type="button"
            aria-label={isNativeFs ? 'Exit full screen' : 'Enter full screen'}
            onClick={() => void toggleBrowserFullscreen(modalRef.current).then(setIsNativeFs)}
            className="ml-1 hidden items-center gap-1 rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-2.5 py-1.5 text-xs font-bold text-emerald-700 hover:bg-emerald-500/20 dark:text-emerald-300 lg:inline-flex"
            title={isNativeFs ? 'Exit full screen' : 'Expand full screen'}
          >
            {isNativeFs ? <Minimize2 className="h-3.5 w-3.5" /> : <Maximize2 className="h-3.5 w-3.5" />}
            <span>{isNativeFs ? 'Exit FS' : 'Full Screen'}</span>
          </button>
          <button
            type="button"
            aria-label="Close chart (Esc)"
            onClick={onClose}
            className="hidden items-center gap-1 rounded-lg border border-red-300 bg-red-50 px-3 py-1.5 text-xs font-bold text-red-700 hover:bg-red-100 dark:border-red-500/40 dark:bg-red-500/15 dark:text-red-300 lg:inline-flex"
          >
            <X className="h-4 w-4" />
            <span>Close (Esc)</span>
          </button>
        </div>
      </div>

      {/* Live Indicator Status Strip (compact single scrollable line on mobile) */}
      {latestSnap && (
        <div className="no-scrollbar flex flex-nowrap items-center gap-x-2.5 overflow-x-auto whitespace-nowrap border-b border-gray-200 bg-gray-50 px-2.5 py-1 text-[10px] text-gray-700 dark:border-slate-800 dark:bg-[#0F151F] dark:text-slate-300 sm:flex-wrap sm:gap-x-3 sm:px-4 sm:py-1.5 sm:text-[11px]">
          <span className="font-mono-num shrink-0">
            <span className="font-bold text-[#d97706] dark:text-[#fbbf24]">ADX:</span>{' '}
            <strong>{latestSnap.adx.toFixed(1)}</strong>
          </span>
          <span className="font-mono-num shrink-0">
            <span className="font-bold text-[#a855f7]">RSI:</span>{' '}
            <strong>{latestSnap.rsi.toFixed(1)}</strong>
          </span>
          <span className="font-mono-num shrink-0">
            <span className="font-bold text-[#0891b2] dark:text-[#22d3ee]">E9:</span>{' '}
            <strong>{formatNumber(latestSnap.ema9, 1)}</strong>
          </span>
          <span className="font-mono-num shrink-0">
            <span className="font-bold text-[#9333ea] dark:text-[#c084fc]">E21:</span>{' '}
            <strong>{formatNumber(latestSnap.ema21, 1)}</strong>
          </span>
          <span className="font-mono-num shrink-0">
            <span className="font-bold text-[#d97706] dark:text-[#facc15]">
              {seriesData?.vwapLabel}:
            </span>{' '}
            <strong>{formatNumber(latestSnap.vwap, 1)}</strong>
          </span>
        </div>
      )}

      {/* Viewport */}
      <div className="relative flex flex-1 flex-col overflow-hidden">
        {loading && (
          <div className="flex flex-1 flex-col items-center justify-center gap-2 text-xs text-gray-500 dark:text-slate-400">
            <div className="h-8 w-8 animate-spin rounded-full border-4 border-emerald-500/20 border-t-emerald-500" />
            <span>Loading {item.title} 5-min chart...</span>
          </div>
        )}
        {!loading && error && (
          <div className="flex flex-1 flex-col items-center justify-center gap-2 px-4 text-center">
            <p className="text-sm font-bold text-red-600 dark:text-red-400">{error}</p>
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg bg-emerald-500 px-4 py-1.5 text-xs font-extrabold text-slate-950"
            >
              Back (Esc)
            </button>
          </div>
        )}
        {!loading && !error && seriesData && (
          <>
            <div className={showSubPane ? 'min-h-0 flex-1 border-b border-gray-300 dark:border-slate-800' : 'h-full w-full'}>
              <div ref={mainContainerRef} className="h-full w-full" />
            </div>
            {showSubPane && (
              <div className="relative h-[16%] min-h-[54px] w-full shrink-0 overflow-hidden">
                <div className="pointer-events-none absolute left-2 top-1 z-10 flex items-center gap-2 rounded bg-white/80 px-1.5 py-0.5 text-[9px] font-bold dark:bg-[#0D1210]/85">
                  <span className="text-[#d97706] dark:text-[#fbbf24]">ADX(14) • Thr 22</span>
                  <span className="text-[#9333ea] dark:text-[#a855f7]">RSI(14) • 60 / 40</span>
                </div>
                <div ref={subContainerRef} className="h-full w-full" />
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
};

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  createChart,
  IChartApi,
  ISeriesApi,
  LineStyle,
  Time,
} from 'lightweight-charts';
import {
  ArrowLeft,
  CheckCircle2,
  GripHorizontal,
  Layers,
  Lock,
  Maximize2,
  Minimize2,
  ShieldAlert,
  SplitSquareVertical,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import {
  ChartIndicatorSeries,
  OptionSide,
  ThemeMode,
  TickerQuote,
  TradeSignal,
} from '../../shared/types';
import {
  ENTRY_BOX_CLASS,
  ENTRY_TEXT_CLASS,
  formatInr,
  formatNumber,
  formatRelativeAgo,
  formatShortTime,
} from '../utils/format';
import { useNowTick } from '../hooks/useNowTick';
import { authFetch } from '../utils/auth';
import {
  applySignalPriceLines,
  buildSignalMarkers,
  resolveSignalChartEvents,
  toggleBrowserFullscreen,
} from '../utils/chartMarkers';
import { getCachedChart, setCachedChart } from '../utils/chartCache';

interface FullScreenChartModalProps {
  signal: TradeSignal | null;
  ticker: TickerQuote | null;
  allTickers: TickerQuote[];
  openSignals: TradeSignal[];
  theme: ThemeMode;
  onClose: () => void;
}

type ChartMode = 'split' | 'underlying' | 'option';

interface SignalOverlayLine {
  key: 'entry' | 't1' | 't2' | 'sl';
  label: string;
  x: number;
  y: number;
  anchorX: number;
  anchorY: number;
  color: string;
  dash?: string;
}

export const FullScreenChartModal: React.FC<FullScreenChartModalProps> = ({
  signal,
  ticker,
  allTickers,
  openSignals,
  theme,
  onClose,
}) => {
  const scriptId = signal?.scriptId ?? ticker?.id ?? 'NIFTY50';
  const liveTicker = allTickers.find((t) => t.id === scriptId) ?? ticker;

  // If opened from an index/stock card and an OPEN locked signal exists for that script, attach it!
  const effectiveSignal = useMemo(() => {
    if (signal) return signal;
    return openSignals.find((s) => s.scriptId === scriptId) ?? null;
  }, [signal, openSignals, scriptId]);

  const [sideForTicker, setSideForTicker] = useState<OptionSide>(
    effectiveSignal?.callPut ?? (liveTicker?.superTrendDir === -1 ? 'PE' : 'CE')
  );
  const activeSide: OptionSide = effectiveSignal?.callPut ?? sideForTicker;
  const activeStrike = effectiveSignal?.strikePrice ?? liveTicker?.atmStrike;

  const cacheKey = `full:${scriptId}:${activeStrike ?? 'ATM'}:${activeSide}`;
  const [seriesData, setSeriesData] = useState<ChartIndicatorSeries | null>(() =>
    getCachedChart(cacheKey)
  );
  const isUsdRef = Boolean(liveTicker?.currency === 'USD' || liveTicker?.segment === 'COMEX');
  const usdDecimals = liveTicker?.id === 'XAGUSD' ? 3 : 2;
  const [chartMode, setChartMode] = useState<ChartMode>(isUsdRef ? 'underlying' : 'split');
  // Stable primitive key so 5Hz liveRate/pnl updates NEVER destroy & recreate the 3 charts
  const effectiveSignalRef = useRef<TradeSignal | null>(effectiveSignal);
  effectiveSignalRef.current = effectiveSignal;
  const effectiveSignalKey = effectiveSignal
    ? `${effectiveSignal.id}|${effectiveSignal.t1Hit ? 1 : 0}|${effectiveSignal.t1HitCandleTime ?? ''}|${effectiveSignal.t2HitCandleTime ?? ''}|${effectiveSignal.slHitCandleTime ?? ''}|${effectiveSignal.result}|${effectiveSignal.entry}|${effectiveSignal.target1}|${effectiveSignal.target2}|${effectiveSignal.sl}`
    : '';
  // Default CLEAN chart: indicator effects stay active, lines are hidden until toggled ON!
  const [showSuperTrend, setShowSuperTrend] = useState(false);
  const [showEma, setShowEma] = useState(false);
  const [showVwap, setShowVwap] = useState(false);
  const [showBbKc, setShowBbKc] = useState(false);
  const [showSubPane, setShowSubPane] = useState(false);
  const [showPivots, setShowPivots] = useState(false);
  const [showOptionVwap, setShowOptionVwap] = useState(false);
  const [showChecklist, setShowChecklist] = useState(false);

  const anyLinesVisible =
    showSuperTrend || showEma || showVwap || showBbKc || showSubPane || showPivots || showOptionVwap;
  const toggleAllLines = () => {
    const next = !anyLinesVisible;
    setShowSuperTrend(next);
    setShowEma(next);
    setShowVwap(next);
    setShowBbKc(next);
    setShowSubPane(next);
    setShowPivots(next);
    setShowOptionVwap(next);
  };

  useEffect(() => {
    if (isUsdRef && chartMode !== 'underlying') {
      setChartMode('underlying');
    }
  }, [isUsdRef, chartMode]);

  // Movable + Click-to-Zoom-Out Suggestion Box State
  const modalRef = useRef<HTMLDivElement | null>(null);
  const [isNativeFs, setIsNativeFs] = useState(false);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const boxRef = useRef<HTMLDivElement | null>(null);
  const [boxPos, setBoxPos] = useState<{ x: number; y: number }>({ x: 20, y: 14 });
  const [isZoomedOut, setIsZoomedOut] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.innerWidth < 640 : false
  );
  const [mobileBoxExpanded, setMobileBoxExpanded] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.innerWidth >= 640 : true
  );
  const [isBoxHovered, setIsBoxHovered] = useState(false);
  const nowMs = useNowTick(15000);
  const dragStateRef = useRef<{
    dragging: boolean;
    startX: number;
    startY: number;
    origX: number;
    origY: number;
    movedDist: number;
  }>({
    dragging: false,
    startX: 0,
    startY: 0,
    origX: 20,
    origY: 14,
    movedDist: 0,
  });

  // Chart Refs
  const mainContainerRef = useRef<HTMLDivElement | null>(null);
  const subContainerRef = useRef<HTMLDivElement | null>(null);
  const optContainerRef = useRef<HTMLDivElement | null>(null);
  const mainChartRef = useRef<IChartApi | null>(null);
  const subChartRef = useRef<IChartApi | null>(null);
  const optChartRef = useRef<IChartApi | null>(null);
  const mainCandleSeriesRef = useRef<ISeriesApi<'Candlestick'> | null>(null);
  const optCandleSeriesRef = useRef<ISeriesApi<'Candlestick'> | null>(null);

  const [overlayLines, setOverlayLines] = useState<SignalOverlayLine[]>([]);

  const isLight = theme === 'light';

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    const onFs = () => setIsNativeFs(Boolean(document.fullscreenElement));
    window.addEventListener('keydown', onKey);
    document.addEventListener('fullscreenchange', onFs);
    return () => {
      window.removeEventListener('keydown', onKey);
      document.removeEventListener('fullscreenchange', onFs);
    };
  }, [onClose]);

  useEffect(() => {
    const w = window.innerWidth;
    setBoxPos({
      x: w < 640 ? 10 : 20,
      y: w < 640 ? 10 : 14,
    });
  }, [scriptId, effectiveSignal?.id]);

  const fetchChartData = useCallback(
    async (abortSignal?: AbortSignal) => {
      try {
        const qs = new URLSearchParams();
        if (activeStrike) qs.set('strike', String(activeStrike));
        qs.set('side', activeSide);
        const res = await authFetch(`/api/chart/${encodeURIComponent(scriptId)}?${qs.toString()}`, {
          signal: abortSignal,
        });
        if (res.ok) {
          const json = (await res.json()) as ChartIndicatorSeries;
          setCachedChart(cacheKey, json);
          setSeriesData(json);
        }
      } catch {
        // ignore abort or transient errors
      }
    },
    [scriptId, activeStrike, activeSide, cacheKey]
  );

  useEffect(() => {
    const cached = getCachedChart(cacheKey);
    if (cached) setSeriesData(cached);
    const ctrl = new AbortController();
    void fetchChartData(ctrl.signal);
    const t = setInterval(() => {
      void fetchChartData();
    }, 10000);
    return () => {
      ctrl.abort();
      clearInterval(t);
    };
  }, [fetchChartData, cacheKey]);

  // Compute live SVG connecting lines for Entry, Target 1, Target 2, and Stop Loss Hit
  const recomputeLines = useCallback(() => {
    const activeSig = effectiveSignalRef.current;
    if (!activeSig) {
      setOverlayLines([]);
      return;
    }
    const isOptOnly = chartMode === 'option';
    const chart = isOptOnly ? optChartRef.current : mainChartRef.current;
    const candleSeries = isOptOnly ? optCandleSeriesRef.current : mainCandleSeriesRef.current;
    const stageEl = stageRef.current;
    const boxEl = boxRef.current;
    const chartEl = isOptOnly ? optContainerRef.current : mainContainerRef.current;
    if (!chart || !candleSeries || !stageEl || !boxEl || !chartEl || !seriesData) {
      setOverlayLines([]);
      return;
    }

    const bars = isOptOnly ? seriesData.optionBars : seriesData.bars;
    const events = resolveSignalChartEvents(activeSig, bars, isOptOnly);
    if (!events) {
      setOverlayLines([]);
      return;
    }

    const ts = chart.timeScale();
    const stageRect = stageEl.getBoundingClientRect();
    const chartRect = chartEl.getBoundingClientRect();
    const chartOffX = chartRect.left - stageRect.left;
    const chartOffY = chartRect.top - stageRect.top;

    const boxRect = boxEl.getBoundingClientRect();
    const relLeft = boxRect.left - stageRect.left;
    const relTop = boxRect.top - stageRect.top;
    const boxCenterX = relLeft + boxRect.width / 2;
    const boxCenterY = relTop + boxRect.height / 2;

    const pickEdgeAnchor = (tx: number, ty: number, offsetSlot: number) => {
      const dx = tx - boxCenterX;
      const dy = ty - boxCenterY;
      if (Math.abs(dx) > Math.abs(dy)) {
        return {
          x: dx < 0 ? relLeft : relLeft + boxRect.width,
          y: Math.max(relTop + 14, Math.min(relTop + boxRect.height - 14, boxCenterY + offsetSlot * 16)),
        };
      }
      return {
        x: Math.max(relLeft + 24, Math.min(relLeft + boxRect.width - 24, boxCenterX + offsetSlot * 24)),
        y: dy < 0 ? relTop : relTop + boxRect.height,
      };
    };

    const rawPoints: Array<{
      key: SignalOverlayLine['key'];
      label: string;
      timeSec: number;
      price: number;
      color: string;
      dash?: string;
      offsetSlot: number;
    }> = [
      {
        key: 'entry',
        label: 'Entry',
        timeSec: events.entryBar.time,
        price: events.entryPrice,
        color: isLight ? '#2563EB' : '#38BDF8',
        dash: '5 3',
        offsetSlot: -1.5,
      },
    ];

    if (events.t1Bar && events.t1Price !== null) {
      rawPoints.push({
        key: 't1',
        label: 'Target 1',
        timeSec: events.t1Bar.time,
        price: events.t1Price,
        color: '#10B981',
        dash: '4 2',
        offsetSlot: -0.4,
      });
    }
    if (events.t2Bar && events.t2Price !== null) {
      rawPoints.push({
        key: 't2',
        label: 'Target 2',
        timeSec: events.t2Bar.time,
        price: events.t2Price,
        color: '#16A34A',
        offsetSlot: 0.6,
      });
    }
    if (events.slBar && events.slPrice !== null) {
      rawPoints.push({
        key: 'sl',
        label: 'Stop Loss Hit',
        timeSec: events.slBar.time,
        price: events.slPrice,
        color: '#DC2626',
        offsetSlot: 1.5,
      });
    }

    const next: SignalOverlayLine[] = [];
    for (const pt of rawPoints) {
      const xr = ts.timeToCoordinate(pt.timeSec as Time);
      const yr = candleSeries.priceToCoordinate(pt.price);
      if (xr === null || yr === null) continue;
      const x = chartOffX + xr;
      const y = chartOffY + yr;
      const anchor = pickEdgeAnchor(x, y, pt.offsetSlot);
      next.push({
        key: pt.key,
        label: pt.label,
        x,
        y,
        anchorX: anchor.x,
        anchorY: anchor.y,
        color: pt.color,
        dash: pt.dash,
      });
    }

    setOverlayLines(next);
  }, [seriesData, effectiveSignalKey, chartMode, isLight]);

  // Build Underlying Chart (Theme-aware White/Gray vs Classic Dark)
  useEffect(() => {
    const container = mainContainerRef.current;
    if (!container || !seriesData || chartMode === 'option') return;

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

    const activeSig = effectiveSignalRef.current;
    if (activeSig && seriesData.bars.length > 0) {
      candleSeries.setMarkers(buildSignalMarkers(activeSig, seriesData.bars, false));
      applySignalPriceLines(candleSeries, activeSig, seriesData.bars, false, isLight);
    }

    if (showSuperTrend) {
      const stSeries = chart.addLineSeries({
        lineWidth: 2,
        title: 'SuperTrend',
        priceLineVisible: false,
      });
      stSeries.setData(
        seriesData.superTrend.map((p) => ({
          time: p.time as Time,
          value: p.value,
          color: p.dir === 1 ? '#16A34A' : '#DC2626',
        }))
      );
    }

    const isInd1 = activeSig?.signalType === "Rahul's Ind 1";

    if (showEma) {
      const ema9 = chart.addLineSeries({
        color: '#22d3ee',
        lineWidth: 2,
        title: '9 EMA',
        priceLineVisible: false,
        lastValueVisible: false,
      });
      const ema21 = chart.addLineSeries({
        color: '#c084fc',
        lineWidth: 2,
        title: '21 EMA',
        priceLineVisible: false,
        lastValueVisible: false,
      });
      const ema9Src =
        isInd1 && seriesData.ema9Seeded?.length ? seriesData.ema9Seeded : seriesData.ema9;
      const ema21Src =
        isInd1 && seriesData.ema21Seeded?.length ? seriesData.ema21Seeded : seriesData.ema21;
      ema9.setData(ema9Src.map((p) => ({ time: p.time as Time, value: p.value })));
      ema21.setData(ema21Src.map((p) => ({ time: p.time as Time, value: p.value })));
    }

    if (showVwap) {
      const vwapLine = chart.addLineSeries({
        color: isLight ? '#d97706' : '#facc15',
        lineWidth: 2,
        title: isInd1 ? 'Session VWAP' : seriesData.vwapLabel,
        priceLineVisible: false,
        lastValueVisible: false,
      });
      const vwapSrc =
        isInd1 && seriesData.vwapUtc?.length ? seriesData.vwapUtc : seriesData.vwap;
      vwapLine.setData(vwapSrc.map((p) => ({ time: p.time as Time, value: p.value })));
    }

    if (showBbKc && seriesData.bbUpper?.length) {
      const bbColor = isLight ? '#0284c7' : '#38bdf8';
      const bbUpSeries = chart.addLineSeries({
        color: bbColor,
        lineWidth: 1,
        lineStyle: LineStyle.Solid,
        title: 'BB Upper',
        priceLineVisible: false,
        lastValueVisible: false,
      });
      const bbMidSeries = chart.addLineSeries({
        color: '#f59e0b',
        lineWidth: 1,
        lineStyle: LineStyle.Dashed,
        title: 'BB Mid',
        priceLineVisible: false,
        lastValueVisible: false,
      });
      const bbLoSeries = chart.addLineSeries({
        color: bbColor,
        lineWidth: 2,
        lineStyle: LineStyle.Solid,
        title: 'BB Lower',
        priceLineVisible: false,
        lastValueVisible: false,
      });
      const kcUpSeries = chart.addLineSeries({
        color: '#f472b6',
        lineWidth: 1,
        lineStyle: LineStyle.Dotted,
        title: 'KC Upper',
        priceLineVisible: false,
        lastValueVisible: false,
      });
      const kcLoSeries = chart.addLineSeries({
        color: '#f472b6',
        lineWidth: 1,
        lineStyle: LineStyle.Dotted,
        title: 'KC Lower',
        priceLineVisible: false,
        lastValueVisible: false,
      });

      bbUpSeries.setData(seriesData.bbUpper.map((p) => ({ time: p.time as Time, value: p.value })));
      bbMidSeries.setData(seriesData.bbMid.map((p) => ({ time: p.time as Time, value: p.value })));
      bbLoSeries.setData(seriesData.bbLower.map((p) => ({ time: p.time as Time, value: p.value })));
      kcUpSeries.setData(seriesData.kcUpper.map((p) => ({ time: p.time as Time, value: p.value })));
      kcLoSeries.setData(seriesData.kcLower.map((p) => ({ time: p.time as Time, value: p.value })));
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
        candleSeries.createPriceLine({
          price,
          color,
          lineWidth: 1,
          lineStyle,
          axisLabelVisible: true,
          title,
        });
      }
      if (seriesData.orbHigh && seriesData.orbLow) {
        candleSeries.createPriceLine({
          price: seriesData.orbHigh,
          color: '#0284C7',
          lineWidth: 1,
          lineStyle: LineStyle.Solid,
          axisLabelVisible: true,
          title: 'ORB H',
        });
        candleSeries.createPriceLine({
          price: seriesData.orbLow,
          color: '#DC2626',
          lineWidth: 1,
          lineStyle: LineStyle.Solid,
          axisLabelVisible: true,
          title: 'ORB L',
        });
      }
    }

    const barCount = seriesData.bars.length;
    const visibleBars = isMobile ? 38 : 65;
    if (barCount > visibleBars) {
      chart.timeScale().setVisibleLogicalRange({
        from: barCount - visibleBars,
        to: barCount + (isMobile ? 4 : 10),
      });
    } else {
      chart.timeScale().fitContent();
    }

    mainChartRef.current = chart;
    mainCandleSeriesRef.current = candleSeries;

    // Dedicated Lower Momentum Sub-Pane: ADX(14) & RSI(14)
    let subChart: IChartApi | null = null;
    let syncing = false;
    let handleMainLogical: ((r: { from: number; to: number } | null) => void) | null = null;
    let handleSubLogical: ((r: { from: number; to: number } | null) => void) | null = null;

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
        grid: {
          vertLines: { color: gridCol },
          horzLines: { color: gridCol },
        },
        rightPriceScale: {
          borderColor: borderCol,
          minimumWidth: 64,
        },
        timeScale: {
          borderColor: borderCol,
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

      const adxSeries = subChart.addLineSeries({
        color: '#fbbf24',
        lineWidth: 2,
        title: 'ADX',
        priceLineVisible: false,
      });
      adxSeries.setData(seriesData.adx.map((p) => ({ time: p.time as Time, value: p.value })));
      adxSeries.createPriceLine({
        price: 22,
        color: 'rgba(251,191,36,0.55)',
        lineWidth: 1,
        lineStyle: LineStyle.Dashed,
        axisLabelVisible: true,
        title: '22',
      });

      const rsiSeries = subChart.addLineSeries({
        color: '#a855f7',
        lineWidth: 1,
        title: 'RSI',
        priceLineVisible: false,
      });
      rsiSeries.setData(seriesData.rsi.map((p) => ({ time: p.time as Time, value: p.value })));
      rsiSeries.createPriceLine({
        price: 60,
        color: 'rgba(34,197,94,0.45)',
        lineWidth: 1,
        lineStyle: LineStyle.Dotted,
        axisLabelVisible: true,
        title: '60',
      });
      rsiSeries.createPriceLine({
        price: 40,
        color: 'rgba(239,68,68,0.45)',
        lineWidth: 1,
        lineStyle: LineStyle.Dotted,
        axisLabelVisible: true,
        title: '40',
      });

      if (barCount > 65) {
        subChart.timeScale().setVisibleLogicalRange({
          from: barCount - 65,
          to: barCount + 4,
        });
      } else {
        subChart.timeScale().fitContent();
      }

      handleMainLogical = (range) => {
        if (syncing || !range || !subChart) return;
        syncing = true;
        try {
          subChart.timeScale().setVisibleLogicalRange(range);
        } finally {
          syncing = false;
        }
      };
      handleSubLogical = (range) => {
        if (syncing || !range) return;
        syncing = true;
        try {
          chart.timeScale().setVisibleLogicalRange(range);
        } finally {
          syncing = false;
        }
      };

      chart.timeScale().subscribeVisibleLogicalRangeChange(handleMainLogical);
      subChart.timeScale().subscribeVisibleLogicalRangeChange(handleSubLogical);
      subChartRef.current = subChart;
    }

    const unsub = () => recomputeLines();
    chart.timeScale().subscribeVisibleTimeRangeChange(unsub);
    setTimeout(recomputeLines, 60);

    return () => {
      chart.timeScale().unsubscribeVisibleTimeRangeChange(unsub);
      if (handleMainLogical) {
        chart.timeScale().unsubscribeVisibleLogicalRangeChange(handleMainLogical);
      }
      if (handleSubLogical && subChart) {
        subChart.timeScale().unsubscribeVisibleLogicalRangeChange(handleSubLogical);
      }
      if (subChart) {
        subChart.remove();
        subChartRef.current = null;
      }
      chart.remove();
      mainChartRef.current = null;
      mainCandleSeriesRef.current = null;
    };
  }, [seriesData, chartMode, showSuperTrend, showEma, showVwap, showBbKc, showSubPane, showPivots, effectiveSignalKey, isLight]);

  // Build Option Premium 5-Min Chart
  useEffect(() => {
    const container = optContainerRef.current;
    if (!container || !seriesData || chartMode === 'underlying') return;

    const isMobile = window.innerWidth < 640;
    const chartBg = isLight ? '#FAFAFA' : '#0B0F0E';
    const textCol = isLight ? '#374151' : '#94A3B8';
    const gridCol = isLight ? '#E5E7EB' : 'rgba(148, 163, 184, 0.06)';
    const borderCol = isLight ? '#D1D5DB' : '#222E2A';

    const optChart = createChart(container, {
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

    const optCandles = optChart.addCandlestickSeries({
      upColor: '#16A34A',
      downColor: '#DC2626',
      borderUpColor: '#16A34A',
      borderDownColor: '#DC2626',
      wickUpColor: '#16A34A',
      wickDownColor: '#DC2626',
    });

    optCandles.setData(
      seriesData.optionBars.map((b) => ({
        time: b.time as Time,
        open: b.open,
        high: b.high,
        low: b.low,
        close: b.close,
      }))
    );

    if (showOptionVwap) {
      const optVwap = optChart.addLineSeries({
        color: '#7C3AED',
        lineWidth: 2,
        title: 'Option VWAP',
        priceLineVisible: false,
      });
      optVwap.setData(seriesData.optionVwap.map((p) => ({ time: p.time as Time, value: p.value })));
    }

    // Locked Price Lines & Markers (Entry, Target 1, Target 2, Stop Loss Hit) ONLY when a locked signal exists
    const activeSig = effectiveSignalRef.current;
    if (activeSig && seriesData.optionBars.length > 0) {
      optCandles.setMarkers(buildSignalMarkers(activeSig, seriesData.optionBars, true));
      applySignalPriceLines(optCandles, activeSig, seriesData.optionBars, true, isLight);
    }

    const barCount = seriesData.optionBars.length;
    const visibleBars = isMobile ? 38 : 65;
    if (barCount > visibleBars) {
      optChart.timeScale().setVisibleLogicalRange({
        from: barCount - visibleBars,
        to: barCount + (isMobile ? 3 : 4),
      });
    } else {
      optChart.timeScale().fitContent();
    }

    optChartRef.current = optChart;
    optCandleSeriesRef.current = optCandles;

    const unsubOpt = () => recomputeLines();
    optChart.timeScale().subscribeVisibleTimeRangeChange(unsubOpt);
    setTimeout(recomputeLines, 60);

    return () => {
      optChart.timeScale().unsubscribeVisibleTimeRangeChange(unsubOpt);
      optChart.remove();
      optChartRef.current = null;
      optCandleSeriesRef.current = null;
    };
  }, [seriesData, chartMode, effectiveSignalKey, isLight, showOptionVwap]);

  const liveOptionRate = useMemo(() => {
    if (effectiveSignal) return effectiveSignal.liveRate;
    if (!liveTicker) return 0;
    return activeSide === 'CE' ? liveTicker.atmCePrice : liveTicker.atmPePrice;
  }, [effectiveSignal, liveTicker, activeSide]);

  useEffect(() => {
    if (!seriesData || seriesData.bars.length === 0) return;
    const lastBar = seriesData.bars[seriesData.bars.length - 1];
    if (mainCandleSeriesRef.current && liveTicker) {
      mainCandleSeriesRef.current.update({
        time: lastBar.time as Time,
        open: lastBar.open,
        high: Math.max(lastBar.high, liveTicker.price),
        low: Math.min(lastBar.low, liveTicker.price),
        close: liveTicker.price,
      });
    }
    const lastOptBar = seriesData.optionBars[seriesData.optionBars.length - 1];
    if (optCandleSeriesRef.current && lastOptBar && liveOptionRate > 0) {
      optCandleSeriesRef.current.update({
        time: lastOptBar.time as Time,
        open: lastOptBar.open,
        high: Math.max(lastOptBar.high, liveOptionRate),
        low: Math.min(lastOptBar.low, liveOptionRate),
        close: liveOptionRate,
      });
    }
    recomputeLines();
  }, [liveTicker?.price, liveOptionRate, seriesData, recomputeLines]);

  useEffect(() => {
    recomputeLines();
    const timer = setTimeout(recomputeLines, 220);
    window.addEventListener('resize', recomputeLines);
    return () => {
      clearTimeout(timer);
      window.removeEventListener('resize', recomputeLines);
    };
  }, [boxPos, isZoomedOut, mobileBoxExpanded, chartMode, recomputeLines]);

  const handleBoxPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    dragStateRef.current = {
      dragging: true,
      startX: e.clientX,
      startY: e.clientY,
      origX: boxPos.x,
      origY: boxPos.y,
      movedDist: 0,
    };
  };

  const handleBoxPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const st = dragStateRef.current;
    if (!st.dragging) return;
    const dx = e.clientX - st.startX;
    const dy = e.clientY - st.startY;
    st.movedDist = Math.hypot(dx, dy);

    const stageEl = stageRef.current;
    const boxEl = boxRef.current;
    if (!stageEl || !boxEl) return;

    const maxX = Math.max(8, stageEl.clientWidth - boxEl.offsetWidth * (isZoomedOut ? 0.78 : 1) - 8);
    const maxY = Math.max(8, stageEl.clientHeight - boxEl.offsetHeight * (isZoomedOut ? 0.78 : 1) - 8);
    setBoxPos({
      x: Math.max(8, Math.min(maxX, st.origX + dx)),
      y: Math.max(8, Math.min(maxY, st.origY + dy)),
    });
  };

  const handleBoxPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    const st = dragStateRef.current;
    if (!st.dragging) return;
    st.dragging = false;
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      // ignore
    }
    if (st.movedDist < 6) {
      setIsZoomedOut((prev) => !prev);
    }
  };

  // STRICT IMMUTABLE SUGGESTION BOX DATA
  const boxDisplay = useMemo(() => {
    if (effectiveSignal) {
      return {
        hasLockedSignal: true,
        signalType: effectiveSignal.signalType || "Rahul's Ind 2",
        callPut: effectiveSignal.callPut,
        scriptName: effectiveSignal.scriptName,
        expDate: effectiveSignal.expDate,
        expiryKind: effectiveSignal.expiryKind,
        isTodayExpiry: effectiveSignal.isTodayExpiry,
        strikeLabel: effectiveSignal.strikeLabel,
        entryDate: effectiveSignal.date,
        entryTime: effectiveSignal.time,
        createdAt: effectiveSignal.createdAt,
        entry: effectiveSignal.entry,
        trg1: effectiveSignal.target1,
        trg2: effectiveSignal.target2,
        sl: effectiveSignal.sl,
        liveRate: effectiveSignal.liveRate,
        pnl: effectiveSignal.pnl,
        result: effectiveSignal.result,
        suggestion: effectiveSignal.suggestion,
      };
    }

    return {
      hasLockedSignal: false,
      signalType: null as string | null,
      callPut: activeSide,
      scriptName: liveTicker?.displayName ?? scriptId,
      expDate: liveTicker?.expDate ?? '-',
      expiryKind: liveTicker?.expiryKind ?? 'WEEKLY',
      isTodayExpiry: Boolean(liveTicker?.isTodayExpiry),
      strikeLabel: `${liveTicker?.atmStrike ?? '-'} ${activeSide}`,
      entryDate: 'WAITING SIGNAL',
      entryTime: liveTicker?.isMarketOpen ? 'SCANNING' : 'CLOSED',
      createdAt: 0,
      entry: null as number | null,
      trg1: null as number | null,
      trg2: null as number | null,
      sl: null as number | null,
      liveRate: liveOptionRate,
      pnl: 0,
      result: 'MONITORING',
      suggestion: 'Waiting for 100% Positive Indicators (Prices lock when signal triggers)',
    };
  }, [effectiveSignal, liveTicker, activeSide, liveOptionRate, scriptId]);

  const latestSnap = useMemo(() => {
    if (!seriesData || seriesData.bars.length === 0) return null;
    const i = seriesData.bars.length - 1;
    return {
      adx: seriesData.adx[i]?.value ?? 0,
      rsi: seriesData.rsi[i]?.value ?? 50,
      diPlus: seriesData.plusDi?.[i]?.value ?? 0,
      diMinus: seriesData.minusDi?.[i]?.value ?? 0,
      ema9: seriesData.ema9[i]?.value ?? 0,
      ema21: seriesData.ema21[i]?.value ?? 0,
      vwap: seriesData.vwap[i]?.value ?? 0,
    };
  }, [seriesData]);

  return (
    <div
      ref={modalRef}
      className="fixed inset-0 z-[60] flex flex-col bg-gray-100 text-gray-900 dark:bg-[#0B0F0E] dark:text-slate-100"
    >
      {/* Compact Mobile-First Full-Screen Chart Toolbar (max 2 tight rows on phone!) */}
      <div className="flex flex-col gap-1.5 border-b border-gray-300 bg-white px-2.5 py-2 shadow-xs dark:border-[#1f2b27] dark:bg-[#131a18] sm:px-5 sm:py-2.5 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex items-center justify-between gap-2">
          <div className="flex min-w-0 flex-wrap items-center gap-1.5 sm:gap-2">
            <button
              type="button"
              onClick={onClose}
              aria-label="Go back"
              className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-gray-300 bg-gray-100 text-gray-800 hover:bg-gray-200 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 sm:hidden"
            >
              <ArrowLeft className="h-4 w-4" />
            </button>
            <span
              className={`shrink-0 rounded px-1.5 py-0.5 text-[10px] font-extrabold sm:px-2 sm:text-xs ${
                boxDisplay.callPut === 'CE'
                  ? 'bg-green-100 text-green-700 dark:bg-green-500/20 dark:text-green-400'
                  : 'bg-red-100 text-red-700 dark:bg-red-500/20 dark:text-red-400'
              }`}
            >
              {boxDisplay.callPut}
            </span>
            <h2 className="font-display truncate text-sm font-extrabold text-gray-900 dark:text-white sm:text-lg">
              {boxDisplay.scriptName}
            </h2>
            {liveTicker && (
              <span className="font-mono-num text-xs font-extrabold text-gray-900 dark:text-white sm:hidden">
                {isUsdRef ? '$' : ''}
                {formatNumber(
                  liveTicker.price,
                  isUsdRef ? usdDecimals : liveTicker.segment === 'MCX' ? 0 : 2
                )}
              </span>
            )}
            {liveTicker && (
              <span
                className={`hidden rounded px-1.5 py-0.5 text-[10px] font-bold uppercase sm:inline ${
                  liveTicker.isMarketOpen
                    ? 'bg-green-100 text-green-700 dark:bg-green-500/15 dark:text-green-400'
                    : 'bg-gray-200 text-gray-600 dark:bg-slate-800 dark:text-slate-400'
                }`}
              >
                {liveTicker.isMarketOpen ? 'LIVE' : 'CLOSED'}
              </span>
            )}
            {boxDisplay.isTodayExpiry && (
              <span className="rounded bg-red-600 px-1.5 py-0.5 text-[9px] font-bold text-white sm:text-[10px]">
                Today Exp
              </span>
            )}
            {boxDisplay.signalType && (
              <span
                className={`hidden rounded px-2 py-0.5 text-[10px] font-extrabold sm:inline ${
                  boxDisplay.signalType === "Rahul's Ind 1"
                    ? 'bg-amber-100 text-amber-700 dark:bg-amber-500/20 dark:text-amber-300'
                    : 'bg-cyan-100 text-cyan-700 dark:bg-cyan-500/20 dark:text-cyan-300'
                }`}
              >
                {boxDisplay.signalType}
              </span>
            )}
          </div>

          {/* Mobile right action icons */}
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
              aria-label="Close chart"
              onClick={onClose}
              className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-red-300 bg-red-50 text-red-700 dark:border-red-500/40 dark:bg-red-500/15 dark:text-red-300"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          {liveTicker && (
            <div className="classic-subtle hidden flex-wrap items-center gap-2 rounded-lg px-2.5 py-1 text-xs sm:flex">
              <span className="text-gray-500 dark:text-slate-400">
                {isUsdRef ? 'Spot:' : 'Spot/Fut:'}
              </span>
              <span className="font-mono-num font-extrabold text-gray-900 dark:text-white">
                {isUsdRef ? '$' : ''}
                {formatNumber(
                  liveTicker.price,
                  isUsdRef ? usdDecimals : liveTicker.segment === 'MCX' ? 0 : 2
                )}
              </span>
              <span
                className={`font-mono-num font-bold ${
                  liveTicker.change >= 0
                    ? 'text-green-600 dark:text-green-400'
                    : 'text-red-600 dark:text-red-400'
                }`}
              >
                {liveTicker.change >= 0 ? '+' : '-'}
                {isUsdRef ? '$' : ''}
                {formatNumber(
                  Math.abs(liveTicker.change),
                  isUsdRef ? usdDecimals : liveTicker.segment === 'MCX' ? 0 : 2
                )}{' '}
                ({liveTicker.change >= 0 ? '+' : ''}
                {liveTicker.changePct.toFixed(2)}%)
              </span>
              {!isUsdRef ? (
                <>
                  <span className="text-gray-300 dark:text-slate-600">|</span>
                  <span className="text-gray-500 dark:text-slate-400">
                    ATM {boxDisplay.strikeLabel}:
                  </span>
                  <span className="font-mono-num font-extrabold text-gray-900 dark:text-white">
                    ₹{formatNumber(liveOptionRate, 2)}
                  </span>
                </>
              ) : (
                liveTicker.usdInr && (
                  <>
                    <span className="text-gray-300 dark:text-slate-600">|</span>
                    <span className="font-mono-num text-gray-500 dark:text-slate-400">
                      {liveTicker.quoteUnit || 'USD/oz'} • USD/INR ₹{liveTicker.usdInr.toFixed(2)}
                    </span>
                  </>
                )
              )}
            </div>
          )}
        </div>

        {/* Single-line scrollable compact controls on mobile */}
        <div className="no-scrollbar flex flex-nowrap items-center gap-1 overflow-x-auto pb-0.5 sm:flex-wrap sm:gap-1.5 sm:overflow-visible sm:pb-0">
          {!effectiveSignal && !isUsdRef && (
            <div className="inline-flex shrink-0 rounded-md border border-gray-300 bg-gray-100 p-0.5 text-[10px] dark:border-slate-700 dark:bg-slate-900 sm:rounded-lg sm:text-[11px]">
              <button
                type="button"
                onClick={() => setSideForTicker('CE')}
                className={`rounded px-1.5 py-0.5 font-bold sm:rounded-md sm:px-2 ${
                  activeSide === 'CE'
                    ? 'bg-green-600 text-white'
                    : 'text-gray-600 dark:text-slate-400'
                }`}
              >
                CE
              </button>
              <button
                type="button"
                onClick={() => setSideForTicker('PE')}
                className={`rounded px-1.5 py-0.5 font-bold sm:rounded-md sm:px-2 ${
                  activeSide === 'PE'
                    ? 'bg-red-600 text-white'
                    : 'text-gray-600 dark:text-slate-400'
                }`}
              >
                PE
              </button>
            </div>
          )}

          {!isUsdRef && (
            <div className="inline-flex shrink-0 rounded-md border border-gray-300 bg-gray-100 p-0.5 text-[10px] font-bold dark:border-slate-700 dark:bg-slate-900 sm:rounded-lg sm:text-[11px]">
              <button
                type="button"
                onClick={() => setChartMode('split')}
                className={`inline-flex items-center gap-1 rounded px-2 py-0.5 sm:rounded-md sm:px-2.5 sm:py-1 ${
                  chartMode === 'split'
                    ? 'bg-white text-gray-900 shadow-xs dark:bg-slate-700 dark:text-white'
                    : 'text-gray-500 dark:text-slate-400'
                }`}
              >
                <SplitSquareVertical className="h-3 w-3" /> Split
              </button>
              <button
                type="button"
                onClick={() => setChartMode('underlying')}
                className={`rounded px-2 py-0.5 sm:rounded-md sm:px-2.5 sm:py-1 ${
                  chartMode === 'underlying'
                    ? 'bg-white text-gray-900 shadow-xs dark:bg-slate-700 dark:text-white'
                    : 'text-gray-500 dark:text-slate-400'
                }`}
              >
                Spot
              </button>
              <button
                type="button"
                onClick={() => setChartMode('option')}
                className={`rounded px-2 py-0.5 sm:rounded-md sm:px-2.5 sm:py-1 ${
                  chartMode === 'option'
                    ? 'bg-white text-gray-900 shadow-xs dark:bg-slate-700 dark:text-white'
                    : 'text-gray-500 dark:text-slate-400'
                }`}
              >
                Opt
              </button>
            </div>
          )}

          <button
            type="button"
            onClick={toggleAllLines}
            className={`shrink-0 rounded-md border px-2 py-0.5 text-[10px] font-extrabold transition sm:rounded-lg sm:px-2.5 sm:py-1 sm:text-[11px] ${
              anyLinesVisible
                ? 'border-emerald-500 bg-emerald-500 text-slate-950'
                : 'border-emerald-500/50 bg-emerald-500/10 text-emerald-700 hover:bg-emerald-500/20 dark:text-emerald-300'
            }`}
            title="Indicator effects always stay active; toggle lines on/off"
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
              ...(isUsdRef ? [] : ([['OVWAP', showOptionVwap, setShowOptionVwap]] as Array<[string, boolean, React.Dispatch<React.SetStateAction<boolean>>]>)),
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

          {effectiveSignal && (
            <button
              type="button"
              aria-label="Toggle 5-Point Checklist"
              onClick={() => setShowChecklist((v) => !v)}
              className="inline-flex shrink-0 items-center gap-1 rounded-md border border-green-600/40 bg-green-50 px-2 py-0.5 text-[10px] font-bold text-green-700 hover:bg-green-100 dark:border-green-500/40 dark:bg-green-500/15 dark:text-green-400 sm:rounded-lg sm:px-2.5 sm:py-1.5 sm:text-[11px]"
            >
              <Layers className="h-3 w-3 sm:h-3.5 sm:w-3.5" />
              <span className="sm:hidden">5-Pt</span>
              <span className="hidden sm:inline">5-Pt Checklist</span>
            </button>
          )}

          <button
            type="button"
            aria-label={isNativeFs ? 'Exit full screen' : 'Enter full screen'}
            onClick={() => void toggleBrowserFullscreen(modalRef.current).then(setIsNativeFs)}
            className="hidden shrink-0 items-center gap-1 rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-2.5 py-1.5 text-xs font-bold text-emerald-700 hover:bg-emerald-500/20 dark:text-emerald-300 lg:inline-flex"
            title={isNativeFs ? 'Exit full screen' : 'Expand full screen'}
          >
            {isNativeFs ? <Minimize2 className="h-3.5 w-3.5" /> : <Maximize2 className="h-3.5 w-3.5" />}
            <span>{isNativeFs ? 'Exit FS' : 'Full Screen'}</span>
          </button>

          <button
            type="button"
            aria-label="Close chart"
            onClick={onClose}
            className="hidden shrink-0 items-center gap-1 rounded-lg border border-red-300 bg-red-50 px-3 py-1.5 text-xs font-bold text-red-700 hover:bg-red-100 dark:border-red-500/40 dark:bg-red-500/15 dark:text-red-300 lg:inline-flex"
          >
            <X className="h-4 w-4" />
            <span>Close</span>
          </button>
        </div>
      </div>

      {/* Live Indicator Status Strip (compact single scrollable line on mobile) */}
      {latestSnap && (
        <div className="no-scrollbar flex flex-nowrap items-center gap-x-2.5 overflow-x-auto whitespace-nowrap border-b border-gray-200 bg-gray-50 px-2.5 py-1 text-[10px] text-gray-700 dark:border-slate-800 dark:bg-[#0F151F] dark:text-slate-300 sm:flex-wrap sm:gap-x-3 sm:gap-y-1 sm:px-4 sm:py-1.5 sm:text-[11px]">
          <span className="font-mono-num shrink-0">
            <span className="font-bold text-[#d97706] dark:text-[#fbbf24]">ADX:</span>{' '}
            <strong>{latestSnap.adx.toFixed(1)}</strong>{' '}
            <span className="hidden text-[10px] text-gray-500 dark:text-slate-400 sm:inline">
              (+DI {latestSnap.diPlus.toFixed(1)} / -DI {latestSnap.diMinus.toFixed(1)})
            </span>
          </span>
          <span className="font-mono-num shrink-0">
            <span className="font-bold text-[#a855f7]">RSI:</span>{' '}
            <strong
              className={
                latestSnap.rsi > 60
                  ? 'text-green-600 dark:text-green-400'
                  : latestSnap.rsi < 40
                    ? 'text-red-600 dark:text-red-400'
                    : ''
              }
            >
              {latestSnap.rsi.toFixed(1)}
            </strong>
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
          {seriesData?.pivots && (
            <span className="font-mono-num hidden shrink-0 text-gray-500 dark:text-slate-400 sm:inline">
              CPR TC {formatNumber(seriesData.pivots.tc, 1)} / BC {formatNumber(seriesData.pivots.bc, 1)} • PDH {formatNumber(seriesData.pivots.pdh, 1)} / PDL {formatNumber(seriesData.pivots.pdl, 1)}
            </span>
          )}
        </div>
      )}

      {/* Main Chart Viewport */}
      <div ref={stageRef} className="relative flex flex-1 flex-col overflow-hidden">
        {/* 5-Point Checklist Slide-Over */}
        {showChecklist && effectiveSignal && (
          <div className="classic-card absolute right-3 top-3 z-40 w-80 max-w-[calc(100%-1.5rem)] rounded-xl p-3.5 shadow-2xl">
            <div className="flex items-center justify-between border-b border-gray-200 pb-2 dark:border-slate-800">
              <span className="text-xs font-extrabold text-green-700 dark:text-green-400">
                5-Point Final Pre-Trade Checklist
              </span>
              <button
                type="button"
                onClick={() => setShowChecklist(false)}
                className="text-gray-400 hover:text-gray-700 dark:hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="mt-2.5 space-y-2">
              {effectiveSignal.checklist.map((item, i) => (
                <div
                  key={i}
                  className="classic-subtle flex items-start gap-2 rounded-lg p-2 text-[11px]"
                >
                  {item.passed ? (
                    <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-green-600 dark:text-green-400" />
                  ) : (
                    <ShieldAlert className="mt-0.5 h-3.5 w-3.5 shrink-0 text-red-600 dark:text-red-400" />
                  )}
                  <div>
                    <div className="font-bold text-gray-900 dark:text-white">{item.label}</div>
                    <div className="text-[10px] text-gray-500 dark:text-slate-400">{item.detail}</div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Underlying Chart Stage */}
        {chartMode !== 'option' && (
          <div
            className={`relative w-full overflow-hidden ${
              chartMode === 'split'
                ? showSubPane
                  ? 'h-[46%] border-b border-gray-300 dark:border-slate-800 sm:h-[48%]'
                  : 'h-[58%] border-b border-gray-300 dark:border-slate-800'
                : showSubPane
                  ? 'min-h-0 flex-1 border-b border-gray-300 dark:border-slate-800'
                  : 'h-full'
            }`}
          >
            <div ref={mainContainerRef} className="h-full w-full" />
          </div>
        )}

        {/* Dedicated Lower ADX (14) + RSI (14) Sub-Pane (~16% height, min 54px) */}
        {chartMode !== 'option' && showSubPane && (
          <div className="relative h-[16%] min-h-[54px] w-full shrink-0 overflow-hidden border-b border-gray-300 dark:border-slate-800">
            <div className="pointer-events-none absolute left-2 top-1 z-10 flex items-center gap-2 rounded bg-white/80 px-1.5 py-0.5 text-[9px] font-bold backdrop-blur-xs dark:bg-[#0D1210]/85">
              <span className="text-[#d97706] dark:text-[#fbbf24]">ADX(14) • Thr 22</span>
              <span className="text-[#9333ea] dark:text-[#a855f7]">RSI(14) • 60 / 40</span>
            </div>
            <div ref={subContainerRef} className="h-full w-full" />
          </div>
        )}

        {/* Synchronized ATM Strike Option Premium Chart */}
        {chartMode !== 'underlying' && (
          <div
            className={`relative w-full ${
              chartMode === 'split'
                ? showSubPane
                  ? 'h-[38%] sm:h-[36%]'
                  : 'h-[42%]'
                : 'h-full'
            }`}
          >
            <div className="classic-card pointer-events-none absolute left-2 top-1.5 z-10 flex items-center gap-1.5 rounded-md px-2 py-0.5 text-[10px] sm:left-3 sm:top-2 sm:gap-2 sm:rounded-lg sm:px-2.5 sm:py-1 sm:text-[11px]">
              <span className="font-extrabold text-gray-900 dark:text-white">
                <span className="hidden sm:inline">ATM Option Chart: </span>
                {boxDisplay.strikeLabel}
              </span>
              <span className="font-mono-num font-extrabold text-green-700 dark:text-green-400">
                ₹{formatNumber(liveOptionRate, 2)}
              </span>
              {showOptionVwap && (
                <span className="hidden text-gray-500 dark:text-slate-400 sm:inline">• Opt VWAP</span>
              )}
            </div>
            <div ref={optContainerRef} className="h-full w-full" />
          </div>
        )}

        {/* Labeled SVG Connecting Lines for Entry, Target 1, Target 2 & Stop Loss Hit */}
        {!isUsdRef && overlayLines.length > 0 && (
          <svg
            className="pointer-events-none absolute inset-0 z-20 h-full w-full"
            aria-hidden="true"
          >
            {overlayLines.map((ln) => {
              const pillW = Math.max(54, ln.label.length * 6.8 + 14);
              const pillH = 17;
              const midX = (ln.x + ln.anchorX) / 2;
              const midY = (ln.y + ln.anchorY) / 2;
              const labelY = ln.key === 'sl' ? midY + 14 : midY - 12;
              return (
                <g key={ln.key}>
                  <line
                    x1={ln.x}
                    y1={ln.y}
                    x2={ln.anchorX}
                    y2={ln.anchorY}
                    stroke={ln.color}
                    strokeWidth="2"
                    strokeDasharray={ln.dash}
                  />
                  <circle
                    cx={ln.x}
                    cy={ln.y}
                    r="5.5"
                    fill={ln.color}
                    stroke="#FFFFFF"
                    strokeWidth="1.5"
                  />
                  <circle cx={ln.anchorX} cy={ln.anchorY} r="3.5" fill={ln.color} />
                  {ln.key !== 'entry' && (
                    <g transform={`translate(${midX - pillW / 2}, ${labelY - pillH / 2})`}>
                      <rect
                        width={pillW}
                        height={pillH}
                        rx="5"
                        fill={ln.color}
                        stroke="#FFFFFF"
                        strokeWidth="1"
                        opacity="0.96"
                      />
                      <text
                        x={pillW / 2}
                        y={pillH / 2 + 3.5}
                        textAnchor="middle"
                        fill="#FFFFFF"
                        fontSize="9.5"
                        fontWeight="800"
                        fontFamily="Inter, sans-serif"
                      >
                        {ln.label}
                      </text>
                    </g>
                  )}
                </g>
              );
            })}
          </svg>
        )}

        {/* Compact Mobile Toggle Pill when collapsed so candles stay wide open */}
        {!isUsdRef && !mobileBoxExpanded && (
          <button
            type="button"
            onClick={() => setMobileBoxExpanded(true)}
            className={`absolute left-2 top-2 z-30 inline-flex items-center gap-1.5 rounded-lg border bg-white/95 px-2.5 py-1 text-[10px] font-extrabold shadow-lg backdrop-blur-md dark:bg-[#0d1417]/95 sm:hidden ${
              boxDisplay.callPut === 'CE'
                ? 'border-emerald-500/75 text-emerald-700 dark:text-emerald-300'
                : 'border-red-500/75 text-red-700 dark:text-red-300'
            }`}
          >
            <span>{boxDisplay.callPut}</span>
            <span className="font-mono-num text-gray-900 dark:text-white">
              {boxDisplay.entry !== null ? `E ₹${formatNumber(boxDisplay.entry, 0)}` : 'Waiting'}
            </span>
            {effectiveSignal && (
              <span
                className={`font-mono-num ${
                  boxDisplay.pnl >= 0
                    ? 'text-emerald-600 dark:text-emerald-400'
                    : 'text-red-600 dark:text-red-400'
                }`}
              >
                {formatInr(boxDisplay.pnl, true)}
              </span>
            )}
            <span className="text-gray-400">▾</span>
          </button>
        )}

        {/* Compact, Sleek, Hover-Zoom Movable Suggestion Box (LOCKED Entry/Targets/SL) */}
        {!isUsdRef && mobileBoxExpanded && (
        <div
          ref={boxRef}
          onPointerDown={handleBoxPointerDown}
          onPointerMove={handleBoxPointerMove}
          onPointerUp={handleBoxPointerUp}
          onMouseEnter={() => setIsBoxHovered(true)}
          onMouseLeave={() => setIsBoxHovered(false)}
          style={{
            left: `${boxPos.x}px`,
            top: `${boxPos.y}px`,
            transform: `scale(${isBoxHovered ? (isZoomedOut ? 1.02 : 1.18) : isZoomedOut ? 0.78 : 1})`,
            transformOrigin: 'top left',
          }}
          className={`absolute z-30 w-[238px] max-w-[88vw] cursor-grab select-none touch-none overflow-hidden rounded-xl border bg-white/95 shadow-xl backdrop-blur-md transition-all duration-200 ease-out active:cursor-grabbing dark:bg-[#0d1417]/95 sm:w-[266px] ${
            isBoxHovered ? 'z-40 shadow-2xl' : ''
          } ${
            boxDisplay.callPut === 'CE'
              ? 'border-emerald-500/75 dark:border-emerald-400/60'
              : 'border-red-500/75 dark:border-red-400/60'
          }`}
        >
          {/* Sleek Top Accent Gradient Bar */}
          <div
            className={`h-1 w-full ${
              boxDisplay.callPut === 'CE'
                ? 'bg-gradient-to-r from-emerald-400 via-teal-400 to-green-500'
                : 'bg-gradient-to-r from-red-500 via-rose-500 to-orange-400'
            }`}
          />

          <div className="p-2.5 leading-tight">
            {/* Compact Header */}
            <div className="flex items-start justify-between gap-1.5 border-b border-gray-200/80 pb-1.5 dark:border-slate-700/70">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-1 font-display text-xs font-black tracking-tight text-gray-900 dark:text-white">
                  <span
                    className={`rounded px-1.5 py-0.5 text-[9px] font-black ${
                      boxDisplay.callPut === 'CE'
                        ? 'bg-emerald-500/20 text-emerald-700 dark:text-emerald-300'
                        : 'bg-red-500/20 text-red-700 dark:text-red-300'
                    }`}
                  >
                    {boxDisplay.callPut}
                  </span>
                  <span className="truncate">{boxDisplay.scriptName}</span>
                  <span className="text-gray-400">•</span>
                  <span className="font-mono-num text-[10px] font-bold text-gray-600 dark:text-slate-300">
                    {boxDisplay.expDate}
                  </span>
                </div>
                <div className="mt-1 flex flex-wrap items-center gap-1">
                  <span className="font-mono-num rounded bg-gray-100 px-1.5 py-0.5 text-[9px] font-extrabold text-gray-900 dark:bg-slate-800 dark:text-white">
                    {boxDisplay.strikeLabel}
                  </span>
                  {boxDisplay.signalType && (
                    <span
                      className={`rounded px-1.5 py-0.5 text-[9px] font-extrabold ${
                        boxDisplay.signalType === "Rahul's Ind 1"
                          ? 'bg-amber-100 text-amber-800 dark:bg-amber-500/20 dark:text-amber-300'
                          : 'bg-cyan-100 text-cyan-800 dark:bg-cyan-500/20 dark:text-cyan-300'
                      }`}
                    >
                      {boxDisplay.signalType}
                    </span>
                  )}
                  {boxDisplay.hasLockedSignal && (
                    <span className="inline-flex items-center gap-0.5 rounded bg-gray-200/80 px-1 py-0.5 text-[8px] font-bold text-gray-700 dark:bg-slate-800 dark:text-slate-300">
                      <Lock className="h-2 w-2" /> LOCKED
                    </span>
                  )}
                </div>
                <div className="font-mono-num mt-1 flex flex-wrap items-center gap-x-1.5 text-[9px] font-semibold text-gray-500 dark:text-slate-400">
                  <span>{boxDisplay.entryDate}</span>
                  <span>•</span>
                  <span className="text-gray-700 dark:text-slate-200">
                    {formatShortTime(boxDisplay.entryTime)}
                  </span>
                  {boxDisplay.createdAt > 0 && (
                    <span className="text-gray-400 dark:text-slate-500">
                      ({formatRelativeAgo(boxDisplay.createdAt, nowMs)})
                    </span>
                  )}
                </div>
              </div>

              <div className="flex shrink-0 items-center gap-0.5 text-gray-400 dark:text-slate-500">
                <button
                  type="button"
                  aria-label="Minimize trade card"
                  onPointerDown={(e) => e.stopPropagation()}
                  onClick={(e) => {
                    e.stopPropagation();
                    setMobileBoxExpanded(false);
                  }}
                  className="rounded p-0.5 text-gray-500 hover:bg-gray-200 dark:text-slate-400 dark:hover:bg-slate-700 sm:hidden"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
                {isZoomedOut ? (
                  <ZoomIn className="h-3.5 w-3.5 text-emerald-500" />
                ) : (
                  <ZoomOut className="h-3.5 w-3.5" />
                )}
                <GripHorizontal className="h-3.5 w-3.5" />
              </div>
            </div>

            {/* Compact Tight-Spacing Grid */}
            <div className="font-mono-num mt-1.5 grid grid-cols-2 gap-1 text-[10px]">
              <div className={`flex items-center justify-between rounded-lg border px-2 py-1 ${ENTRY_BOX_CLASS}`}>
                <span className={`text-[9px] font-extrabold ${ENTRY_TEXT_CLASS}`}>ENTRY</span>
                <span className={`font-black ${ENTRY_TEXT_CLASS}`}>
                  {boxDisplay.entry !== null ? `₹${formatNumber(boxDisplay.entry, 2)}` : '--'}
                </span>
              </div>
              <div className="flex items-center justify-between rounded-lg border border-gray-200 bg-gray-50 px-2 py-1 dark:border-slate-700/70 dark:bg-slate-800/55">
                <span className="text-[9px] font-bold text-gray-500 dark:text-slate-400">LIVE</span>
                <span className="font-extrabold text-gray-900 dark:text-white">
                  ₹{formatNumber(boxDisplay.liveRate, 2)}
                </span>
              </div>
              <div className="flex items-center justify-between rounded-lg border border-emerald-300/70 bg-emerald-50 px-2 py-1 dark:border-emerald-500/35 dark:bg-emerald-500/12">
                <span className="text-[9px] font-bold text-emerald-700 dark:text-emerald-400">TRG-1</span>
                <span className="font-extrabold text-emerald-700 dark:text-emerald-300">
                  {boxDisplay.trg1 !== null ? `₹${formatNumber(boxDisplay.trg1, 2)}` : '--'}
                </span>
              </div>
              <div className="flex items-center justify-between rounded-lg border border-emerald-400/80 bg-emerald-100/80 px-2 py-1 dark:border-emerald-500/50 dark:bg-emerald-500/20">
                <span className="text-[9px] font-bold text-emerald-800 dark:text-emerald-300">TRG-2</span>
                <span className="font-extrabold text-emerald-800 dark:text-emerald-200">
                  {boxDisplay.trg2 !== null ? `₹${formatNumber(boxDisplay.trg2, 2)}` : '--'}
                </span>
              </div>
              <div className="flex items-center justify-between rounded-lg border border-red-300/80 bg-red-50 px-2 py-1 dark:border-red-500/35 dark:bg-red-500/12">
                <span className="text-[9px] font-bold text-red-700 dark:text-red-400">SL</span>
                <span className="font-extrabold text-red-700 dark:text-red-300">
                  {boxDisplay.sl !== null ? `₹${formatNumber(boxDisplay.sl, 2)}` : '--'}
                </span>
              </div>
              {effectiveSignal && (
                <div className="flex items-center justify-between rounded-lg border border-gray-200 bg-gray-50 px-2 py-1 dark:border-slate-700/70 dark:bg-slate-800/55">
                  <span className="text-[9px] font-bold text-gray-500 dark:text-slate-400">P/L</span>
                  <span
                    className={`font-black ${
                      boxDisplay.pnl >= 0
                        ? 'text-emerald-600 dark:text-emerald-400'
                        : 'text-red-600 dark:text-red-400'
                    }`}
                  >
                    {formatInr(boxDisplay.pnl, true)}
                  </span>
                </div>
              )}
            </div>

            {/* Centered Highlighted Bottom Suggestion Banner */}
            <div
              className={`mt-1.5 rounded-lg border px-2 py-1 text-center text-[10px] font-extrabold leading-snug tracking-tight ${
                boxDisplay.result === 'SL Hit' || boxDisplay.suggestion.includes('Exit')
                  ? 'border-red-400/70 bg-red-500/15 text-red-700 dark:border-red-500/50 dark:bg-red-500/20 dark:text-red-200'
                  : boxDisplay.result.includes('Tgt')
                    ? 'border-emerald-400/70 bg-emerald-500/15 text-emerald-800 dark:border-emerald-400/50 dark:bg-emerald-500/20 dark:text-emerald-200'
                    : 'border-amber-400/70 bg-amber-500/15 text-amber-800 dark:border-amber-400/50 dark:bg-amber-500/20 dark:text-amber-200'
              }`}
            >
              {boxDisplay.suggestion.replace(/\b(Monthly|Weekly)\s+Expiry\s*\(([^)]+)\)/gi, '$2')}
            </div>
          </div>
        </div>
        )}
      </div>
    </div>
  );
};

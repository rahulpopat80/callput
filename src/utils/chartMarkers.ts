import { ISeriesApi, LineStyle, SeriesMarker, Time } from 'lightweight-charts';
import { OHLCVBar, TradeSignal } from '../../shared/types';

export interface SignalChartEvents {
  entryBar: OHLCVBar;
  entryPrice: number;
  t1Bar: OHLCVBar | null;
  t1Price: number | null;
  t2Bar: OHLCVBar | null;
  t2Price: number | null;
  slBar: OHLCVBar | null;
  slPrice: number | null;
}

export function findNearestBar(bars: OHLCVBar[], targetSec: number): OHLCVBar {
  const first = bars[0];
  const last = bars[bars.length - 1];
  const clamped = Math.max(first.time, Math.min(last.time, targetSec));
  return bars.reduce((prev, cur) =>
    Math.abs(cur.time - clamped) < Math.abs(prev.time - clamped) ? cur : prev
  );
}

/**
 * Resolves exact Entry, Target 1, Target 2, and Stop Loss Hit candle coordinates
 * for any chart (underlying spot/fut OR option premium).
 */
export function resolveSignalChartEvents(
  sig: TradeSignal | null | undefined,
  bars: OHLCVBar[],
  isOptionSeries: boolean
): SignalChartEvents | null {
  if (!sig || bars.length === 0) return null;

  const entryBar = findNearestBar(bars, sig.entryCandleTime);
  const rawEntryPrice = isOptionSeries ? sig.entry : sig.entryCandlePrice;
  const entryPrice = Math.max(entryBar.low, Math.min(entryBar.high, rawEntryPrice));

  const hasT1 = Boolean(
    sig.t1Hit ||
      sig.t1HitAt ||
      sig.t1HitCandleTime ||
      sig.result === 'Tgt -1 Achieve' ||
      sig.result === 'Tgt -2 Achieve'
  );
  let t1Bar: OHLCVBar | null = null;
  let t1Price: number | null = null;
  if (hasT1) {
    const t1Sec =
      sig.t1HitCandleTime ??
      (sig.t1HitAt ? Math.floor(sig.t1HitAt / 1000) : undefined) ??
      (sig.result === 'Tgt -1 Achieve' ? sig.exitCandleTime : undefined);
    if (t1Sec) {
      t1Bar = findNearestBar(bars, t1Sec);
      t1Price = isOptionSeries ? sig.target1 : t1Bar.high;
    } else if (isOptionSeries) {
      // Fallback: find first bar after entry whose high crossed target1
      const crossed = bars.find(
        (b) => b.time >= entryBar.time && b.high >= sig.target1
      );
      if (crossed) {
        t1Bar = crossed;
        t1Price = sig.target1;
      }
    } else {
      t1Bar = entryBar;
      t1Price = t1Bar.high;
    }
  }

  const hasT2 = sig.result === 'Tgt -2 Achieve' || Boolean(sig.t2HitCandleTime);
  let t2Bar: OHLCVBar | null = null;
  let t2Price: number | null = null;
  if (hasT2) {
    const t2Sec =
      sig.t2HitCandleTime ??
      sig.exitCandleTime ??
      (sig.closedAt ? Math.floor(sig.closedAt / 1000) : undefined);
    if (t2Sec) {
      t2Bar = findNearestBar(bars, t2Sec);
      t2Price = isOptionSeries ? sig.target2 : t2Bar.high;
    }
  }

  const hasSl = sig.result === 'SL Hit' || Boolean(sig.slHitCandleTime);
  let slBar: OHLCVBar | null = null;
  let slPrice: number | null = null;
  if (hasSl) {
    const slSec =
      sig.slHitCandleTime ??
      sig.exitCandleTime ??
      (sig.closedAt ? Math.floor(sig.closedAt / 1000) : undefined);
    if (slSec) {
      slBar = findNearestBar(bars, slSec);
      slPrice = isOptionSeries ? sig.sl : slBar.low;
    }
  }

  return {
    entryBar,
    entryPrice,
    t1Bar,
    t1Price,
    t2Bar,
    t2Price,
    slBar,
    slPrice,
  };
}

/**
 * Builds crisp candlestick markers labeled ENTRY, Target 1, Target 2, and Stop Loss Hit.
 */
export function buildSignalMarkers(
  sig: TradeSignal | null | undefined,
  bars: OHLCVBar[],
  isOptionSeries: boolean
): SeriesMarker<Time>[] {
  const ev = resolveSignalChartEvents(sig, bars, isOptionSeries);
  if (!ev || !sig) return [];

  const markers: SeriesMarker<Time>[] = [
    {
      time: ev.entryBar.time as Time,
      position: sig.callPut === 'CE' ? 'belowBar' : 'aboveBar',
      color: '#2563EB',
      shape: sig.callPut === 'CE' ? 'arrowUp' : 'arrowDown',
      text: `ENTRY ${sig.callPut}`,
    },
  ];

  if (ev.t1Bar) {
    markers.push({
      time: ev.t1Bar.time as Time,
      position: 'aboveBar',
      color: '#10B981',
      shape: 'circle',
      text: 'Target 1',
    });
  }

  if (ev.t2Bar) {
    markers.push({
      time: ev.t2Bar.time as Time,
      position: 'aboveBar',
      color: '#16A34A',
      shape: 'circle',
      text: 'Target 2',
    });
  }

  if (ev.slBar) {
    markers.push({
      time: ev.slBar.time as Time,
      position: 'belowBar',
      color: '#DC2626',
      shape: 'circle',
      text: 'Stop Loss Hit',
    });
  }

  markers.sort((a, b) => Number(a.time) - Number(b.time));
  return markers;
}

/**
 * Applies labeled horizontal Entry / Target 1 / Target 2 / Stop Loss Hit lines on any series.
 */
export function applySignalPriceLines(
  series: ISeriesApi<'Candlestick'> | ISeriesApi<'Area'>,
  sig: TradeSignal | null | undefined,
  bars: OHLCVBar[],
  isOptionSeries: boolean,
  isLight: boolean
): void {
  const ev = resolveSignalChartEvents(sig, bars, isOptionSeries);
  if (!ev || !sig) return;

  series.createPriceLine({
    price: isOptionSeries ? sig.entry : ev.entryPrice,
    color: isLight ? '#2563EB' : '#38BDF8',
    lineWidth: 2,
    lineStyle: LineStyle.Solid,
    axisLabelVisible: true,
    title: 'ENTRY',
  });

  if (isOptionSeries) {
    series.createPriceLine({
      price: sig.target1,
      color: '#10B981',
      lineWidth: ev.t1Bar ? 2 : 1,
      lineStyle: ev.t1Bar ? LineStyle.Solid : LineStyle.Dashed,
      axisLabelVisible: true,
      title: 'Target 1',
    });
    series.createPriceLine({
      price: sig.target2,
      color: '#15803D',
      lineWidth: 2,
      lineStyle: ev.t2Bar ? LineStyle.Solid : LineStyle.Dashed,
      axisLabelVisible: true,
      title: 'Target 2',
    });
    series.createPriceLine({
      price: sig.sl,
      color: '#DC2626',
      lineWidth: 2,
      lineStyle: ev.slBar ? LineStyle.Solid : LineStyle.Dotted,
      axisLabelVisible: true,
      title: ev.slBar ? 'Stop Loss Hit' : 'SL',
    });
    return;
  }

  // Underlying spot/future chart: add distinct labeled horizontal outcome lines whenever hit
  if (ev.t1Price !== null) {
    series.createPriceLine({
      price: ev.t1Price,
      color: '#10B981',
      lineWidth: 2,
      lineStyle: LineStyle.Dashed,
      axisLabelVisible: true,
      title: 'Target 1',
    });
  }
  if (ev.t2Price !== null) {
    series.createPriceLine({
      price: ev.t2Price,
      color: '#16A34A',
      lineWidth: 2,
      lineStyle: LineStyle.Solid,
      axisLabelVisible: true,
      title: 'Target 2',
    });
  }
  if (ev.slPrice !== null) {
    series.createPriceLine({
      price: ev.slPrice,
      color: '#DC2626',
      lineWidth: 2,
      lineStyle: LineStyle.Solid,
      axisLabelVisible: true,
      title: 'Stop Loss Hit',
    });
  }
}

export async function toggleBrowserFullscreen(el: HTMLElement | null): Promise<boolean> {
  if (!el || typeof document === 'undefined') return false;
  try {
    if (document.fullscreenElement) {
      await document.exitFullscreen();
      return false;
    }
    if (el.requestFullscreen) {
      await el.requestFullscreen();
      return true;
    }
  } catch {
    // Fullscreen API can be restricted on iOS Safari; modal already covers full viewport
  }
  return Boolean(document.fullscreenElement);
}

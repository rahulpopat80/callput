import {
  ChartIndicatorSeries,
  DailyPivotLevels,
  ExpiryKind,
  IndicatorSnapshot,
  ModuleSettings,
  OHLCVBar,
  ScriptConfig,
} from '../shared/types.ts';
import { isDdMmmYyyyTradingDay, rollBackToTradingDay } from '../shared/marketHolidays.ts';

const MONTHS_UPPER = [
  'JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN',
  'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC',
];

export function getIstParts(ms: number): {
  year: number;
  month: number; // 1-12
  day: number;
  hour: number;
  minute: number;
  second: number;
  weekday: number; // 0=Sun..6=Sat
  dateKey: string; // YYYY-MM-DD
  ddMmYyyy: string; // DD/MM/YYYY
  ddMmmYyyy: string; // DDMMMYYYY
  time12: string; // hh:mm:ss AM/PM
  minutesOfDay: number;
} {
  // Shift ms by +05:30 to extract exact IST components via UTC getters
  const istDate = new Date(ms + 330 * 60 * 1000);
  const year = istDate.getUTCFullYear();
  const month = istDate.getUTCMonth() + 1;
  const day = istDate.getUTCDate();
  const hour = istDate.getUTCHours();
  const minute = istDate.getUTCMinutes();
  const second = istDate.getUTCSeconds();
  const weekday = istDate.getUTCDay();

  const dd = String(day).padStart(2, '0');
  const mm = String(month).padStart(2, '0');
  const hh12 = hour % 12 === 0 ? 12 : hour % 12;
  const ampm = hour >= 12 ? 'PM' : 'AM';
  const minStr = String(minute).padStart(2, '0');
  const secStr = String(second).padStart(2, '0');

  return {
    year,
    month,
    day,
    hour,
    minute,
    second,
    weekday,
    dateKey: `${year}-${mm}-${dd}`,
    ddMmYyyy: `${dd}/${mm}/${year}`,
    ddMmmYyyy: `${dd}${MONTHS_UPPER[month - 1]}${year}`,
    time12: `${String(hh12).padStart(2, '0')}:${minStr}:${secStr} ${ampm}`,
    minutesOfDay: hour * 60 + minute,
  };
}

function formatUtcDateAsExpiry(d: Date): string {
  const dd = String(d.getUTCDate()).padStart(2, '0');
  const mmm = MONTHS_UPPER[d.getUTCMonth()];
  const yyyy = d.getUTCFullYear();
  return `${dd}${mmm}${yyyy}`;
}

function getLastWeekdayOfMonth(year: number, month0: number, weekday: number): Date {
  // month0 is 0-11
  const lastDay = new Date(Date.UTC(year, month0 + 1, 0));
  while (lastDay.getUTCDay() !== weekday) {
    lastDay.setUTCDate(lastDay.getUTCDate() - 1);
  }
  return lastDay;
}

export function parseDdMmmYyyyToUtcMs(s: string): number | null {
  const m = /^(\d{2})([A-Z]{3})(\d{4})$/.exec(s.trim().toUpperCase());
  if (!m) return null;
  const dd = Number(m[1]);
  const monthIdx = MONTHS_UPPER.indexOf(m[2]);
  const yyyy = Number(m[3]);
  if (monthIdx === -1) return null;
  return Date.UTC(yyyy, monthIdx, dd);
}

export function computeExpiryForScript(
  script: ScriptConfig,
  nowMs: number,
  stockRollDaysBefore = 3,
  options?: { overrideExpDate?: string; forceMonthly?: boolean }
): {
  expDate: string;
  expiryKind: ExpiryKind;
  isTodayExpiry: boolean;
  isNextMonthRoll: boolean;
  daysToExpiry: number;
} {
  const ist = getIstParts(nowMs);
  const todayUtc = new Date(Date.UTC(ist.year, ist.month - 1, ist.day));

  if (options?.overrideExpDate && isDdMmmYyyyTradingDay(options.overrideExpDate)) {
    const expMs = parseDdMmmYyyyToUtcMs(options.overrideExpDate);
    if (expMs !== null && expMs >= todayUtc.getTime()) {
      const days = Math.round((expMs - todayUtc.getTime()) / (24 * 60 * 60 * 1000));
      return {
        expDate: options.overrideExpDate,
        expiryKind: script.expiryType === 'WEEKLY' && !options.forceMonthly ? 'WEEKLY' : 'MONTHLY',
        isTodayExpiry: days === 0,
        isNextMonthRoll: false,
        daysToExpiry: days,
      };
    }
  }

  if (script.expiryType === 'WEEKLY' && !options?.forceMonthly) {
    let diff = (script.expiryWeekday - ist.weekday + 7) % 7;
    let rawExp = new Date(todayUtc);
    rawExp.setUTCDate(rawExp.getUTCDate() + diff);
    let exp = rollBackToTradingDay(rawExp);
    if (exp.getTime() < todayUtc.getTime()) {
      rawExp = new Date(todayUtc);
      rawExp.setUTCDate(rawExp.getUTCDate() + diff + 7);
      exp = rollBackToTradingDay(rawExp);
    }
    diff = Math.round((exp.getTime() - todayUtc.getTime()) / (24 * 60 * 60 * 1000));
    const expDate = formatUtcDateAsExpiry(exp);
    const lastMonthly = rollBackToTradingDay(
      getLastWeekdayOfMonth(exp.getUTCFullYear(), exp.getUTCMonth(), script.expiryWeekday)
    );
    const isActuallyMonthly = exp.getTime() === lastMonthly.getTime();
    return {
      expDate,
      expiryKind: isActuallyMonthly ? 'MONTHLY' : 'WEEKLY',
      isTodayExpiry: diff === 0,
      isNextMonthRoll: false,
      daysToExpiry: diff,
    };
  }

  // MONTHLY expiry (always roll backward off weekends / Indian trading holidays)
  let exp = rollBackToTradingDay(
    getLastWeekdayOfMonth(ist.year, ist.month - 1, script.expiryWeekday)
  );
  if (exp.getTime() < todayUtc.getTime()) {
    const nextMonth0 = ist.month === 12 ? 0 : ist.month;
    const nextYear = ist.month === 12 ? ist.year + 1 : ist.year;
    exp = rollBackToTradingDay(
      getLastWeekdayOfMonth(nextYear, nextMonth0, script.expiryWeekday)
    );
  }

  let daysToExpiry = Math.round((exp.getTime() - todayUtc.getTime()) / (24 * 60 * 60 * 1000));
  let isNextMonthRoll = false;

  // Stock Option Physical Settlement Guard: roll to next month in last N days
  if (script.segment === 'STOCK' && daysToExpiry <= stockRollDaysBefore) {
    const curMonth0 = exp.getUTCMonth();
    const nextMonth0 = curMonth0 === 11 ? 0 : curMonth0 + 1;
    const nextYear = curMonth0 === 11 ? exp.getUTCFullYear() + 1 : exp.getUTCFullYear();
    exp = rollBackToTradingDay(
      getLastWeekdayOfMonth(nextYear, nextMonth0, script.expiryWeekday)
    );
    daysToExpiry = Math.round((exp.getTime() - todayUtc.getTime()) / (24 * 60 * 60 * 1000));
    isNextMonthRoll = true;
  }

  const expDate = formatUtcDateAsExpiry(exp);
  return {
    expDate,
    expiryKind: isNextMonthRoll ? 'NEXT MONTH' : 'MONTHLY',
    isTodayExpiry: !isNextMonthRoll && daysToExpiry === 0,
    isNextMonthRoll,
    daysToExpiry,
  };
}

export function computeEmaSeries(values: number[], period: number): number[] {
  if (values.length === 0) return [];
  const k = 2 / (period + 1);
  const out: number[] = new Array(values.length);
  let ema = values[0];
  out[0] = ema;
  for (let i = 1; i < values.length; i++) {
    ema = values[i] * k + ema * (1 - k);
    out[i] = ema;
  }
  return out;
}

/**
 * Standard EMA seeded with SMA(period) over the first `period` bars.
 */
export function computeSmaSeededEmaSeries(values: number[], period: number): number[] {
  const n = values.length;
  if (n === 0) return [];
  const k = 2 / (period + 1);
  const out: number[] = new Array(n);
  let sum = 0;
  for (let i = 0; i < n; i++) {
    if (i < period) {
      sum += values[i];
      out[i] = sum / (i + 1);
    } else {
      out[i] = values[i] * k + out[i - 1] * (1 - k);
    }
  }
  return out;
}

/**
 * Session VWAP resetting cumulative PV & Volume at 00:00 UTC calendar day boundary.
 */
export function computeUtcVwapSeries(bars: OHLCVBar[]): number[] {
  const out: number[] = new Array(bars.length);
  let currentDay = '';
  let cumPv = 0;
  let cumVol = 0;

  for (let i = 0; i < bars.length; i++) {
    const b = bars[i];
    const utcDay = new Date(b.time * 1000).toISOString().slice(0, 10);
    if (utcDay !== currentDay) {
      currentDay = utcDay;
      cumPv = 0;
      cumVol = 0;
    }
    const tp = (b.high + b.low + b.close) / 3;
    const vol = Math.max(1, b.volume || 0);
    cumPv += tp * vol;
    cumVol += vol;
    out[i] = cumVol > 0 ? cumPv / cumVol : tp;
  }
  return out;
}

export function computeSmaSeries(values: number[], period: number): number[] {
  const out: number[] = new Array(values.length);
  let sum = 0;
  for (let i = 0; i < values.length; i++) {
    sum += values[i];
    if (i >= period) sum -= values[i - period];
    const count = Math.min(i + 1, period);
    out[i] = sum / count;
  }
  return out;
}

export function computeTrueRange(bars: OHLCVBar[]): number[] {
  const tr: number[] = new Array(bars.length);
  for (let i = 0; i < bars.length; i++) {
    const b = bars[i];
    if (i === 0) {
      tr[i] = b.high - b.low;
    } else {
      const prevC = bars[i - 1].close;
      tr[i] = Math.max(
        b.high - b.low,
        Math.abs(b.high - prevC),
        Math.abs(b.low - prevC)
      );
    }
  }
  return tr;
}

export function computeWilderRma(values: number[], period: number): number[] {
  const out: number[] = new Array(values.length).fill(0);
  if (values.length === 0) return out;
  let sum = 0;
  for (let i = 0; i < values.length; i++) {
    if (i < period) {
      sum += values[i];
      out[i] = sum / (i + 1);
    } else {
      out[i] = (out[i - 1] * (period - 1) + values[i]) / period;
    }
  }
  return out;
}

export function computeSuperTrend(
  bars: OHLCVBar[],
  length: number,
  factor: number
): { value: number; dir: 1 | -1 }[] {
  if (bars.length === 0) return [];
  const tr = computeTrueRange(bars);
  const atr = computeWilderRma(tr, length);

  const out: { value: number; dir: 1 | -1 }[] = new Array(bars.length);
  let finalUpper = 0;
  let finalLower = 0;
  let dir: 1 | -1 = 1;

  for (let i = 0; i < bars.length; i++) {
    const b = bars[i];
    const hl2 = (b.high + b.low) / 2;
    const basicUpper = hl2 + factor * atr[i];
    const basicLower = hl2 - factor * atr[i];

    if (i === 0) {
      finalUpper = basicUpper;
      finalLower = basicLower;
      dir = b.close >= hl2 ? 1 : -1;
    } else {
      const prevC = bars[i - 1].close;
      finalUpper =
        basicUpper < finalUpper || prevC > finalUpper ? basicUpper : finalUpper;
      finalLower =
        basicLower > finalLower || prevC < finalLower ? basicLower : finalLower;

      if (dir === -1 && b.close > finalUpper) {
        dir = 1;
      } else if (dir === 1 && b.close < finalLower) {
        dir = -1;
      }
    }

    out[i] = {
      value: dir === 1 ? finalLower : finalUpper,
      dir,
    };
  }
  return out;
}

export function computeAdxWithDiSeries(
  bars: OHLCVBar[],
  length: number
): { adx: number[]; plusDi: number[]; minusDi: number[] } {
  const n = bars.length;
  if (n === 0) return { adx: [], plusDi: [], minusDi: [] };
  const tr = computeTrueRange(bars);
  const plusDm: number[] = new Array(n).fill(0);
  const minusDm: number[] = new Array(n).fill(0);

  for (let i = 1; i < n; i++) {
    const upMove = bars[i].high - bars[i - 1].high;
    const downMove = bars[i - 1].low - bars[i].low;
    plusDm[i] = upMove > downMove && upMove > 0 ? upMove : 0;
    minusDm[i] = downMove > upMove && downMove > 0 ? downMove : 0;
  }

  const trSmooth = computeWilderRma(tr, length);
  const plusSmooth = computeWilderRma(plusDm, length);
  const minusSmooth = computeWilderRma(minusDm, length);

  const plusDi: number[] = new Array(n).fill(0);
  const minusDi: number[] = new Array(n).fill(0);
  const dx: number[] = new Array(n).fill(0);
  for (let i = 0; i < n; i++) {
    if (trSmooth[i] <= 0) continue;
    const pdi = (100 * plusSmooth[i]) / trSmooth[i];
    const ndi = (100 * minusSmooth[i]) / trSmooth[i];
    plusDi[i] = pdi;
    minusDi[i] = ndi;
    const sum = pdi + ndi;
    dx[i] = sum > 0 ? (100 * Math.abs(pdi - ndi)) / sum : 0;
  }

  return {
    adx: computeWilderRma(dx, length),
    plusDi,
    minusDi,
  };
}

export function computeAdxSeries(bars: OHLCVBar[], length: number): number[] {
  return computeAdxWithDiSeries(bars, length).adx;
}

export function computeBollingerAndKeltner(
  bars: OHLCVBar[],
  bbPeriod = 20,
  bbMult = 2.0,
  kcPeriod = 20,
  kcAtrPeriod = 20,
  kcMult = 1.5,
  ttmLength = 20
): {
  bbUpper: number[];
  bbMid: number[];
  bbLower: number[];
  bbWidth: number[];
  kcUpper: number[];
  kcMid: number[];
  kcLower: number[];
  kcWidth: number[];
  squeezeOn: boolean[];
  ttmMomentum: number[];
} {
  const n = bars.length;
  const closes = bars.map((b) => b.close);
  const sma = computeSmaSeries(closes, bbPeriod);
  const kcMid = computeSmaSeededEmaSeries(closes, kcPeriod);
  const atrKc = computeWilderRma(computeTrueRange(bars), kcAtrPeriod);

  const bbUpper: number[] = new Array(n);
  const bbLower: number[] = new Array(n);
  const bbWidth: number[] = new Array(n);
  const kcUpper: number[] = new Array(n);
  const kcLower: number[] = new Array(n);
  const kcWidth: number[] = new Array(n);
  const squeezeOn: boolean[] = new Array(n);
  const dev: number[] = new Array(n);
  const ttmMomentum: number[] = new Array(n).fill(0);

  for (let i = 0; i < n; i++) {
    const start = Math.max(0, i - bbPeriod + 1);
    const len = i - start + 1;
    const mean = sma[i];
    let sqSum = 0;
    for (let j = start; j <= i; j++) {
      const diff = closes[j] - mean;
      sqSum += diff * diff;
    }
    const sd = Math.sqrt(sqSum / Math.max(1, len));
    bbUpper[i] = mean + bbMult * sd;
    bbLower[i] = mean - bbMult * sd;
    bbWidth[i] = bbUpper[i] - bbLower[i];

    kcUpper[i] = kcMid[i] + kcMult * atrKc[i];
    kcLower[i] = kcMid[i] - kcMult * atrKc[i];
    kcWidth[i] = kcUpper[i] - kcLower[i];

    squeezeOn[i] =
      (bbUpper[i] <= kcUpper[i] && bbLower[i] >= kcLower[i]) ||
      bbWidth[i] / Math.max(1e-9, kcWidth[i]) <= 1.02;

    // Donchian Midline(20) + dev[i]
    const dStart = Math.max(0, i - ttmLength + 1);
    let hi = -Infinity;
    let lo = Infinity;
    for (let j = dStart; j <= i; j++) {
      if (bars[j].high > hi) hi = bars[j].high;
      if (bars[j].low < lo) lo = bars[j].low;
    }
    const donchianMid = (hi + lo) / 2;
    dev[i] = closes[i] - (donchianMid + mean) / 2;

    // Linear regression endpoint value over last ttmLength bars
    const rStart = Math.max(0, i - ttmLength + 1);
    const m = i - rStart + 1;
    if (m <= 1) {
      ttmMomentum[i] = dev[i];
    } else {
      let sumX = 0;
      let sumY = 0;
      let sumXY = 0;
      let sumXX = 0;
      for (let k = 0; k < m; k++) {
        const y = dev[rStart + k];
        sumX += k;
        sumY += y;
        sumXY += k * y;
        sumXX += k * k;
      }
      const denom = m * sumXX - sumX * sumX;
      const slope = denom !== 0 ? (m * sumXY - sumX * sumY) / denom : 0;
      const intercept = (sumY - slope * sumX) / m;
      ttmMomentum[i] = intercept + slope * (m - 1);
    }
  }

  return {
    bbUpper,
    bbMid: sma,
    bbLower,
    bbWidth,
    kcUpper,
    kcMid,
    kcLower,
    kcWidth,
    squeezeOn,
    ttmMomentum,
  };
}

export function computeRsiSeries(closes: number[], length: number): number[] {
  const n = closes.length;
  if (n === 0) return [];
  const gains: number[] = new Array(n).fill(0);
  const losses: number[] = new Array(n).fill(0);

  for (let i = 1; i < n; i++) {
    const diff = closes[i] - closes[i - 1];
    gains[i] = diff > 0 ? diff : 0;
    losses[i] = diff < 0 ? -diff : 0;
  }

  const avgGain = computeWilderRma(gains, length);
  const avgLoss = computeWilderRma(losses, length);

  const rsi: number[] = new Array(n).fill(50);
  for (let i = 0; i < n; i++) {
    if (avgLoss[i] === 0) {
      rsi[i] = avgGain[i] === 0 ? 50 : 100;
    } else {
      const rs = avgGain[i] / avgLoss[i];
      rsi[i] = 100 - 100 / (1 + rs);
    }
  }
  return rsi;
}

export function computeSessionVwapSeries(
  bars: OHLCVBar[],
  use20SmaIfZeroVol: boolean
): { values: number[]; label: string } {
  if (bars.length === 0) return { values: [], label: 'Session VWAP' };

  const totalVol = bars.reduce((acc, b) => acc + (b.volume || 0), 0);
  if (totalVol === 0 && use20SmaIfZeroVol) {
    return {
      values: computeSmaSeries(bars.map((b) => b.close), 20),
      label: '20 SMA (Spot VWAP Alt)',
    };
  }

  const out: number[] = new Array(bars.length);
  let currentDay = '';
  let cumPv = 0;
  let cumVol = 0;

  for (let i = 0; i < bars.length; i++) {
    const b = bars[i];
    const dayKey = getIstParts(b.time * 1000).dateKey;
    if (dayKey !== currentDay) {
      currentDay = dayKey;
      cumPv = 0;
      cumVol = 0;
    }
    const tp = (b.high + b.low + b.close) / 3;
    const vol = b.volume > 0 ? b.volume : 1;
    cumPv += tp * vol;
    cumVol += vol;
    out[i] = cumVol > 0 ? cumPv / cumVol : tp;
  }
  return { values: out, label: 'Session VWAP' };
}

export function computeDailyPivots(bars: OHLCVBar[]): DailyPivotLevels {
  if (bars.length === 0) {
    return {
      pdh: 0, pdl: 0, pdc: 0, pivot: 0, tc: 0, bc: 0, r1: 0, r2: 0, s1: 0, s2: 0,
    };
  }

  // Group bars by IST dateKey
  const days = new Map<string, OHLCVBar[]>();
  for (const b of bars) {
    const key = getIstParts(b.time * 1000).dateKey;
    let list = days.get(key);
    if (!list) {
      list = [];
      days.set(key, list);
    }
    list.push(b);
  }

  const sortedKeys = Array.from(days.keys()).sort();
  // Use previous trading day if >= 2 days exist, otherwise current day's earlier bars
  const prevKey = sortedKeys.length >= 2 ? sortedKeys[sortedKeys.length - 2] : sortedKeys[0];
  const prevBars = days.get(prevKey)!;

  let pdh = -Infinity;
  let pdl = Infinity;
  for (const b of prevBars) {
    if (b.high > pdh) pdh = b.high;
    if (b.low < pdl) pdl = b.low;
  }
  const pdc = prevBars[prevBars.length - 1].close;

  const pivot = (pdh + pdl + pdc) / 3;
  const rawBc = (pdh + pdl) / 2;
  const rawTc = pivot - rawBc + pivot;
  const tc = Math.max(rawTc, rawBc);
  const bc = Math.min(rawTc, rawBc);
  const r1 = 2 * pivot - pdl;
  const s1 = 2 * pivot - pdh;
  const r2 = pivot + (pdh - pdl);
  const s2 = pivot - (pdh - pdl);

  return { pdh, pdl, pdc, pivot, tc, bc, r1, r2, s1, s2 };
}

export function computeOrb15Min(bars: OHLCVBar[]): {
  orbHigh: number | null;
  orbLow: number | null;
  first3Range: number | null;
} {
  if (bars.length === 0) return { orbHigh: null, orbLow: null, first3Range: null };
  const lastDayKey = getIstParts(bars[bars.length - 1].time * 1000).dateKey;
  const orbBars = bars.filter((b) => {
    const p = getIstParts(b.time * 1000);
    return p.dateKey === lastDayKey && p.minutesOfDay >= 9 * 60 + 15 && p.minutesOfDay < 9 * 60 + 30;
  });

  if (orbBars.length === 0) return { orbHigh: null, orbLow: null, first3Range: null };
  let orbHigh = -Infinity;
  let orbLow = Infinity;
  for (const b of orbBars) {
    if (b.high > orbHigh) orbHigh = b.high;
    if (b.low < orbLow) orbLow = b.low;
  }
  return { orbHigh, orbLow, first3Range: orbHigh - orbLow };
}

export function getSegmentIndicatorParams(
  script: ScriptConfig,
  settings: ModuleSettings
) {
  if (script.segment === 'INDEX') {
    const c = settings.indices;
    return {
      stLength: script.superTrendLengthOverride ?? c.superTrendLength,
      stFactor: script.superTrendFactorOverride ?? c.superTrendFactor,
      emaFast: c.emaFast,
      emaSlow: c.emaSlow,
      adxLength: c.adxLength,
      adxThreshold: c.adxThreshold,
      atrLength: c.atrLength,
      rsiLength: c.rsiLength,
      use20SmaFallback: Boolean(script.use20SmaFallback && c.sensexUse20SmaFallback),
      volSmaLength: 20,
    };
  }
  if (script.segment === 'MCX') {
    const c = settings.mcx;
    const defaultFactor = script.id === 'SILVERM' ? c.silverFactor : c.goldFactor;
    return {
      stLength: script.superTrendLengthOverride ?? c.superTrendLength,
      stFactor: script.superTrendFactorOverride ?? defaultFactor,
      emaFast: c.emaFast,
      emaSlow: c.emaSlow,
      adxLength: c.adxLength,
      adxThreshold: c.adxThreshold,
      atrLength: c.atrLength,
      rsiLength: c.rsiLength,
      use20SmaFallback: false,
      volSmaLength: 20,
    };
  }
  const c = settings.stocks;
  return {
    stLength: script.superTrendLengthOverride ?? 7,
    stFactor: script.superTrendFactorOverride ?? 2,
    emaFast: c.emaFast,
    emaSlow: c.emaSlow,
    adxLength: c.adxLength,
    adxThreshold: c.adxThreshold,
    atrLength: c.atrLength,
    rsiLength: c.rsiLength,
    use20SmaFallback: false,
    volSmaLength: c.volumeSmaLength,
  };
}

export function analyzeScriptIndicators(
  script: ScriptConfig,
  bars: OHLCVBar[],
  optionBars: OHLCVBar[],
  settings: ModuleSettings
): { snapshot: IndicatorSnapshot; series: ChartIndicatorSeries } {
  const params = getSegmentIndicatorParams(script, settings);
  const closes = bars.map((b) => b.close);
  const stSeries = computeSuperTrend(bars, params.stLength, params.stFactor);
  const vwapRes = computeSessionVwapSeries(bars, params.use20SmaFallback);
  const ema9Arr = computeEmaSeries(closes, params.emaFast);
  const ema21Arr = computeEmaSeries(closes, params.emaSlow);
  const adxWithDi = computeAdxWithDiSeries(bars, params.adxLength);
  const adxArr = adxWithDi.adx;
  const vwapUtcArr = computeUtcVwapSeries(bars);
  const ema9SeededArr = computeSmaSeededEmaSeries(closes, settings.aiDigital.emaFast);
  const ema21SeededArr = computeSmaSeededEmaSeries(closes, settings.aiDigital.emaSlow);
  const bbKc = computeBollingerAndKeltner(
    bars,
    settings.aiDigital.bbPeriod,
    settings.aiDigital.bbStdDev,
    settings.aiDigital.kcPeriod,
    settings.aiDigital.kcAtrPeriod,
    settings.aiDigital.kcMultiplier,
    settings.aiDigital.ttmLength
  );
  const tr = computeTrueRange(bars);
  const atrArr = computeWilderRma(tr, params.atrLength);
  const rsiArr = computeRsiSeries(closes, params.rsiLength);
  const volSmaArr = computeSmaSeries(
    bars.map((b) => b.volume || 0),
    params.volSmaLength
  );
  const pivots = computeDailyPivots(bars);
  const { orbHigh, orbLow, first3Range } = computeOrb15Min(bars);

  const optVwapRes = computeSessionVwapSeries(optionBars, false);

  const idx = Math.max(0, bars.length - 1);
  const prevIdx = Math.max(0, bars.length - 2);
  const curBar = bars[idx] ?? { time: 0, open: 0, high: 0, low: 0, close: 0, volume: 0 };
  const curAtr = atrArr[idx] ?? 0;
  const curEma9 = ema9Arr[idx] ?? curBar.close;
  const curVwap = vwapRes.values[idx] ?? curBar.close;
  const curVolSma = volSmaArr[idx] ?? 1;
  const rvol = curVolSma > 0 ? (curBar.volume || 0) / curVolSma : 1;

  // First 3 candles (9:15-9:30) large candle guard for Indices
  const istNow = getIstParts(curBar.time * 1000);
  const after930 = istNow.minutesOfDay >= 9 * 60 + 30 && istNow.minutesOfDay <= 10 * 60 + 15;
  const isLargeFirst3 =
    script.segment === 'INDEX' &&
    after930 &&
    first3Range !== null &&
    curAtr > 0 &&
    first3Range > 3.2 * curAtr;
  const nearEmaOrVwap =
    Math.abs(curBar.close - curEma9) <= 0.65 * curAtr ||
    Math.abs(curBar.close - curVwap) <= 0.65 * curAtr;
  const first3LargeCandleWait = Boolean(isLargeFirst3 && !nearEmaOrVwap);

  const snapshot: IndicatorSnapshot = {
    superTrendValue: stSeries[idx]?.value ?? curBar.close,
    superTrendDir: stSeries[idx]?.dir ?? 1,
    vwap: curVwap,
    vwapLabel: vwapRes.label,
    ema9: curEma9,
    ema21: ema21Arr[idx] ?? curBar.close,
    adx: adxArr[idx] ?? 20,
    adxRising: (adxArr[idx] ?? 0) > (adxArr[prevIdx] ?? 0),
    atr: curAtr,
    rsi: rsiArr[idx] ?? 50,
    rvol,
    orbHigh,
    orbLow,
    first3LargeCandleWait,
    pivots,
  };

  const series: ChartIndicatorSeries = {
    bars,
    optionBars,
    superTrend: bars.map((b, i) => ({
      time: b.time,
      value: stSeries[i]?.value ?? b.close,
      dir: stSeries[i]?.dir ?? 1,
    })),
    vwap: bars.map((b, i) => ({
      time: b.time,
      value: vwapRes.values[i] ?? b.close,
    })),
    optionVwap: optionBars.map((b, i) => ({
      time: b.time,
      value: optVwapRes.values[i] ?? b.close,
    })),
    ema9: bars.map((b, i) => ({
      time: b.time,
      value: ema9Arr[i] ?? b.close,
    })),
    ema21: bars.map((b, i) => ({
      time: b.time,
      value: ema21Arr[i] ?? b.close,
    })),
    adx: bars.map((b, i) => ({
      time: b.time,
      value: adxArr[i] ?? 20,
    })),
    rsi: bars.map((b, i) => ({
      time: b.time,
      value: rsiArr[i] ?? 50,
    })),
    pivots,
    orbHigh,
    orbLow,
    vwapLabel: vwapRes.label,
    vwapUtc: bars.map((b, i) => ({ time: b.time, value: vwapUtcArr[i] ?? b.close })),
    ema9Seeded: bars.map((b, i) => ({ time: b.time, value: ema9SeededArr[i] ?? b.close })),
    ema21Seeded: bars.map((b, i) => ({ time: b.time, value: ema21SeededArr[i] ?? b.close })),
    bbUpper: bars.map((b, i) => ({ time: b.time, value: bbKc.bbUpper[i] ?? b.close })),
    bbMid: bars.map((b, i) => ({ time: b.time, value: bbKc.bbMid[i] ?? b.close })),
    bbLower: bars.map((b, i) => ({ time: b.time, value: bbKc.bbLower[i] ?? b.close })),
    kcUpper: bars.map((b, i) => ({ time: b.time, value: bbKc.kcUpper[i] ?? b.close })),
    kcLower: bars.map((b, i) => ({ time: b.time, value: bbKc.kcLower[i] ?? b.close })),
    plusDi: bars.map((b, i) => ({ time: b.time, value: adxWithDi.plusDi[i] ?? 0 })),
    minusDi: bars.map((b, i) => ({ time: b.time, value: adxWithDi.minusDi[i] ?? 0 })),
  };

  return { snapshot, series };
}

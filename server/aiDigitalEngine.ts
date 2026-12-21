import crypto from 'node:crypto';
import {
  ChecklistItem,
  ModuleSettings,
  OHLCVBar,
  OptionSide,
  ScriptConfig,
  TradeSignal,
} from '../shared/types.ts';
import {
  computeAdxWithDiSeries,
  computeBollingerAndKeltner,
  computeExpiryForScript,
  computeRsiSeries,
  computeSmaSeededEmaSeries,
  computeSmaSeries,
  computeTrueRange,
  computeUtcVwapSeries,
  computeWilderRma,
  getIstParts,
} from './indicators.ts';
import { MarketDataManager } from './marketData.ts';
import { isOptionContractVerified } from '../shared/optionContractGuard.ts';

export interface AiDigitalPrecomputed {
  vwap: number[];
  ema9: number[];
  ema21: number[];
  bbUpper: number[];
  bbMid: number[];
  bbLower: number[];
  bbWidth: number[];
  kcUpper: number[];
  kcMid: number[];
  kcLower: number[];
  squeezeOn: boolean[];
  ttmMomentum: number[];
  adx: number[];
  plusDi: number[];
  minusDi: number[];
  rsi: number[];
  atr14: number[];
  atrBaseline: number[];
}

export function precomputeAiDigital(
  bars: OHLCVBar[],
  settings: ModuleSettings
): AiDigitalPrecomputed {
  const cfg = settings.aiDigital;
  const closes = bars.map((b) => b.close);
  const vwap = computeUtcVwapSeries(bars);
  const ema9 = computeSmaSeededEmaSeries(closes, cfg.emaFast);
  const ema21 = computeSmaSeededEmaSeries(closes, cfg.emaSlow);
  const bbKc = computeBollingerAndKeltner(
    bars,
    cfg.bbPeriod,
    cfg.bbStdDev,
    cfg.kcPeriod,
    cfg.kcAtrPeriod,
    cfg.kcMultiplier,
    cfg.ttmLength
  );
  const adxRes = computeAdxWithDiSeries(bars, cfg.adxLength);
  const rsi = computeRsiSeries(closes, cfg.rsiLength);
  const atr14 = computeWilderRma(computeTrueRange(bars), 14);
  const atrBaseline = computeSmaSeries(atr14, 20);

  return {
    vwap,
    ema9,
    ema21,
    bbUpper: bbKc.bbUpper,
    bbMid: bbKc.bbMid,
    bbLower: bbKc.bbLower,
    bbWidth: bbKc.bbWidth,
    kcUpper: bbKc.kcUpper,
    kcMid: bbKc.kcMid,
    kcLower: bbKc.kcLower,
    squeezeOn: bbKc.squeezeOn,
    ttmMomentum: bbKc.ttmMomentum,
    adx: adxRes.adx,
    plusDi: adxRes.plusDi,
    minusDi: adxRes.minusDi,
    rsi,
    atr14,
    atrBaseline,
  };
}

export function getAiDigitalCooldownBars(script: ScriptConfig): number {
  if (script.segment === 'MCX') return 10;
  if (script.segment === 'INDEX') return 7;
  return 6;
}

/**
 * Evaluates strictly closed candle index `i` (caller guarantees `i <= bars.length - 2`)
 * for Rahul's Ind 1 ("AI DIGITAL Strategy") with Zero-Repainting guarantee.
 */
export function evaluateAiDigitalAtClosedBar(
  script: ScriptConfig,
  bars: OHLCVBar[],
  pre: AiDigitalPrecomputed,
  i: number,
  settings: ModuleSettings,
  market: MarketDataManager,
  isHistoricalScan: boolean
): TradeSignal | null {
  const cfg = settings.aiDigital;
  if (!cfg.enabled) return null;
  // Strictly zero-repaint: must be closed candle (i <= bars.length - 2) and enough warmup
  if (i < 24 || i > bars.length - 2) return null;

  const bar = bars[i];
  const barRange = bar.high - bar.low;
  if (barRange <= 0) return null;

  const atr = pre.atr14[i];
  const atrBase = pre.atrBaseline[i];
  if (!atr || atr <= 0) return null;

  // Volatility contraction guard
  if (atr < atrBase * 0.72) return null;

  // Minimum underlying ATR floor
  const atrFloor =
    script.segment === 'MCX'
      ? 130
      : script.id === 'SENSEX'
        ? 55
        : script.segment === 'INDEX'
          ? 12
          : 0.5;
  if (atr < atrFloor) return null;

  // IST Session Windows & Index Midday Chop Block
  const barMs = bar.time * 1000;
  const ist = getIstParts(barMs);
  const mins = ist.minutesOfDay;

  if (script.segment === 'STOCK') {
    if (mins < 9 * 60 + 30 || mins > 15 * 60 + 30) return null;
  } else {
    // Indices & Bullions: 09:30 AM - 11:30 PM IST
    if (mins < 9 * 60 + 30 || mins > 23 * 60 + 30) return null;
  }
  if (cfg.middayChopBlock && script.segment === 'INDEX' && mins >= 690 && mins <= 809) {
    return null;
  }

  // ADX strictly > 22 & rising
  const adx = pre.adx[i];
  const prevAdx = pre.adx[i - 1];
  if (!(adx > cfg.adxThreshold && adx > prevAdx)) return null;

  // Anti-Wick Exhaustion max range check
  if (barRange > atr * 2.45) return null;
  const bodyRatio = Math.abs(bar.close - bar.open) / barRange;
  const closePos = (bar.close - bar.low) / barRange;
  const upperWickRatio = (bar.high - Math.max(bar.open, bar.close)) / barRange;
  const lowerWickRatio = (Math.min(bar.open, bar.close) - bar.low) / barRange;

  // 10-Candle Volume Spike Filter
  let posVolBars = 0;
  let volSum = 0;
  for (let k = i - cfg.volLookback; k < i; k++) {
    const v = bars[k].volume || 0;
    if (v > 0) posVolBars += 1;
    volSum += v;
  }
  const avgPrev10 = volSum / cfg.volLookback;
  const curVol = bar.volume || 0;
  const hasRealVol = posVolBars >= 5 && avgPrev10 > 0 && curVol > 0;
  const volRatio = hasRealVol ? curVol / avgPrev10 : 1.0;

  if (script.segment === 'MCX') {
    if (!hasRealVol || volRatio < cfg.mcxVolMult) return null;
  } else if (hasRealVol) {
    if (volRatio < cfg.indexStockVolMult) return null;
  } else {
    // Spot index without exchange volume fallback
    if (!(bodyRatio >= 0.45 && barRange >= atr * 0.8)) return null;
  }

  // TTM Squeeze 8-bar lookback & Release trigger
  let hadRecentSqueeze = false;
  for (let k = Math.max(0, i - cfg.squeezeLookback); k < i; k++) {
    if (pre.squeezeOn[k]) {
      hadRecentSqueeze = true;
      break;
    }
  }
  if (!hadRecentSqueeze) return null;

  const squeezeReleased =
    (!pre.squeezeOn[i] && pre.squeezeOn[i - 1]) ||
    (!pre.squeezeOn[i] &&
      (pre.bbUpper[i] > pre.kcUpper[i] || pre.bbLower[i] < pre.kcLower[i])) ||
    pre.bbWidth[i] > pre.bbWidth[i - 1] * 1.015 ||
    bar.close > pre.bbUpper[i] ||
    bar.close < pre.bbLower[i] ||
    bar.close > pre.kcUpper[i] ||
    bar.close < pre.kcLower[i];
  if (!squeezeReleased) return null;

  // 5-Bar Breakout Lookback bounds
  let maxPrev5Close = -Infinity;
  let minPrev5Close = Infinity;
  let swing5Low = Infinity;
  let swing5High = -Infinity;
  for (let k = i - 5; k < i; k++) {
    if (bars[k].close > maxPrev5Close) maxPrev5Close = bars[k].close;
    if (bars[k].close < minPrev5Close) minPrev5Close = bars[k].close;
    if (bars[k].low < swing5Low) swing5Low = bars[k].low;
    if (bars[k].high > swing5High) swing5High = bars[k].high;
  }

  const rsi = pre.rsi[i];
  const mom = pre.ttmMomentum[i];
  const prevMom = pre.ttmMomentum[i - 1];

  const isCall =
    bar.close > pre.vwap[i] &&
    bar.close > pre.ema21[i] &&
    pre.ema9[i] > pre.ema21[i] &&
    pre.ema9[i] >= pre.ema9[i - 1] &&
    mom > 0 &&
    mom >= prevMom &&
    (bar.close > pre.kcMid[i] || bar.close > pre.bbMid[i]) &&
    pre.plusDi[i] >= pre.minusDi[i] &&
    rsi > cfg.rsiCeMin &&
    rsi < cfg.rsiCeMax &&
    bar.close > maxPrev5Close &&
    bar.close > bar.open &&
    closePos >= 0.56 &&
    upperWickRatio <= 0.38;

  const isPut =
    bar.close < pre.vwap[i] &&
    bar.close < pre.ema21[i] &&
    pre.ema9[i] < pre.ema21[i] &&
    pre.ema9[i] <= pre.ema9[i - 1] &&
    mom < 0 &&
    mom <= prevMom &&
    (bar.close < pre.kcMid[i] || bar.close < pre.bbMid[i]) &&
    pre.minusDi[i] >= pre.plusDi[i] &&
    rsi > cfg.rsiPeMin &&
    rsi < cfg.rsiPeMax &&
    bar.close < minPrev5Close &&
    bar.close < bar.open &&
    closePos <= 0.44 &&
    lowerWickRatio <= 0.38;

  if (!isCall && !isPut) return null;
  const side: OptionSide = isCall ? 'CE' : 'PE';

  // Dynamic ATR(14) Stop Loss & Target Calibration
  const minP = Math.max(10, cfg.minProfitPts);
  const maxP = Math.max(minP + 10, cfg.maxProfitPts);
  const adxNorm = Math.min(1, Math.max(0, (adx - cfg.adxThreshold) / 22));
  const rsiRoom = isCall
    ? Math.min(1, Math.max(0, (cfg.rsiCeMax - rsi) / 20))
    : Math.min(1, Math.max(0, (rsi - cfg.rsiPeMin) / 20));
  const volNorm = Math.min(1, Math.max(0, (volRatio - 1) / 1.5));
  const candleNorm = Math.min(1, (bodyRatio + (isCall ? closePos : 1 - closePos)) * 0.5);
  const bbDistNorm = Math.min(
    1,
    Math.abs((isCall ? pre.bbUpper[i] : pre.bbLower[i]) - bar.close) / Math.max(1, atr * 2)
  );
  const strengthBlend =
    0.3 * adxNorm + 0.2 * rsiRoom + 0.2 * volNorm + 0.15 * candleNorm + 0.15 * bbDistNorm;

  const tgt1UnderlyingPts = minP + (maxP - minP) * Math.min(0.65, 0.2 + strengthBlend * 0.45);
  const tgt2UnderlyingPts = Math.min(
    maxP,
    Math.max(tgt1UnderlyingPts + 15, minP + (maxP - minP) * Math.min(1, 0.55 + strengthBlend * 0.45))
  );

  // Protective structure distance + ATR SL1/SL2 blend
  const structDist = isCall
    ? Math.max(
        Math.max(0, bar.close - swing5Low),
        Math.max(0, bar.close - pre.vwap[i]),
        Math.max(0, bar.close - pre.ema21[i])
      )
    : Math.max(
        Math.max(0, swing5High - bar.close),
        Math.max(0, pre.vwap[i] - bar.close),
        Math.max(0, pre.ema21[i] - bar.close)
      );

  const isIndex = script.segment === 'INDEX';
  const mult1 = isIndex ? 1.55 : 1.35;
  const mult2 = isIndex ? 2.35 : 2.1;
  const minStep = script.segment === 'MCX' ? 20 : script.segment === 'INDEX' ? 8 : 2;
  const sl1UnderlyingPts = Math.max(1.15 * atr, (atr * mult1 + structDist) * 0.5);
  const sl2UnderlyingPts = Math.max(
    sl1UnderlyingPts + Math.max(0.72 * atr, minStep),
    (atr * mult2 + structDist) * 0.55
  );

  // Conviction Score (0..99)
  const adxBonus = Math.min(10, Math.max(0, (adx - cfg.adxThreshold) * 0.55));
  const rsiBonus = isCall
    ? Math.min(8, Math.max(0, (rsi - cfg.rsiCeMin) * 0.45))
    : Math.min(8, Math.max(0, (cfg.rsiPeMax - rsi) * 0.45));
  const volBonus = Math.min(7, Math.max(0, (volRatio - 1.0) * 5.0));
  const convictionScore = Math.min(99, Math.round(74 + adxBonus + rsiBonus + volBonus));

  // Map to ATM Option Price & Targets/SL cleanly
  const strike = market.getAtmStrike(
    bar.close,
    script,
    side,
    script.segment === 'STOCK' ? settings.stocks.strikeSelection : 'ATM'
  );
  const signalRefMs = isHistoricalScan ? barMs : Date.now();
  const officialOptExp = market.getOfficialOptionExpiry(script.id);
  const verifiedLtp = market.getVerifiedOptionLtp(script.id, strike, side);
  const verification = isOptionContractVerified({
    feedMode: settings.execution.feedMode,
    segment: script.segment,
    officialExpDate: officialOptExp,
    officialLtp: verifiedLtp,
  });
  if (!verification.ok) {
    return null;
  }

  const rawOptPrice =
    settings.execution.feedMode === 'LIVE_HYBRID' && verifiedLtp && verifiedLtp > 0
      ? verifiedLtp
      : market.computeOptionPrice(bar.close, strike, side, script, signalRefMs, 0);
  const roundOpt = (v: number) =>
    script.segment === 'MCX' ? Math.round(v) : Math.round(v * 20) / 20;

  const entry = roundOpt(rawOptPrice);
  const atmDelta = 0.52;
  const optT1 = roundOpt(
    entry +
      (script.segment === 'STOCK'
        ? Math.max(entry * 0.08, atr * 0.85)
        : Math.max(18, tgt1UnderlyingPts * atmDelta * 0.55))
  );
  const optT2 = roundOpt(
    entry +
      (script.segment === 'STOCK'
        ? Math.max(entry * 0.14, atr * 1.45)
        : Math.max(32, tgt2UnderlyingPts * atmDelta * 0.65))
  );
  const optSl = roundOpt(
    Math.max(
      1,
      entry -
        (script.segment === 'STOCK'
          ? Math.max(entry * 0.06, atr * 0.7)
          : Math.max(12, Math.min(entry * 0.35, sl2UnderlyingPts * atmDelta * 0.35)))
    )
  );

  const expiryInfo = computeExpiryForScript(
    script,
    signalRefMs,
    settings.stocks.expiryRollDaysBefore,
    { overrideExpDate: officialOptExp }
  );
  const istNow = getIstParts(signalRefMs);
  const expLabel =
    expiryInfo.expiryKind === 'NEXT MONTH'
      ? `${expiryInfo.expDate} (Next-Month Roll)`
      : expiryInfo.expDate;

  const checklist: ChecklistItem[] = [
    {
      label: `Session VWAP (${side === 'CE' ? 'Close > VWAP' : 'Close < VWAP'})`,
      labelGu: `સેશન VWAP (${side === 'CE' ? 'ઉપર' : 'નીચે'})`,
      passed: true,
      detail: `Close ${bar.close.toFixed(1)} vs VWAP ${pre.vwap[i].toFixed(1)}`,
    },
    {
      label: `EMA 9/21 Slope (${side === 'CE' ? '9 > 21 Rising' : '9 < 21 Falling'})`,
      labelGu: 'EMA 9/21 ક્રોસ અને સ્લોપ',
      passed: true,
      detail: `EMA9 ${pre.ema9[i].toFixed(1)} | EMA21 ${pre.ema21[i].toFixed(1)}`,
    },
    {
      label: 'TTM Squeeze Release + LinReg Momentum',
      labelGu: 'TTM Squeeze બ્રેકઆઉટ રિલીઝ',
      passed: true,
      detail: `Mom ${mom.toFixed(2)} (prev ${prevMom.toFixed(2)})`,
    },
    {
      label: `ADX(14)>${cfg.adxThreshold} Rising + DI & RSI(14)`,
      labelGu: `ADX ${adx.toFixed(1)} + DI & RSI ${rsi.toFixed(1)}`,
      passed: true,
      detail: `ADX ${adx.toFixed(1)} | +DI ${pre.plusDi[i].toFixed(1)} / -DI ${pre.minusDi[i].toFixed(1)} | RSI ${rsi.toFixed(1)}`,
    },
    {
      label: `Vol Spike (${volRatio.toFixed(2)}x) + 5-Bar Breakout + Candle Quality`,
      labelGu: 'વોલ્યુમ સ્પાઇક + 5-કેન્ડલ બ્રેકઆઉટ',
      passed: true,
      detail: `Vol ${volRatio.toFixed(2)}x | ClosePos ${(closePos * 100).toFixed(0)}% | SL1/SL2 ${Math.round(sl1UnderlyingPts)}/${Math.round(sl2UnderlyingPts)}`,
    },
  ];

  return {
    id: `IND1-${script.id}-${side}-${bar.time}`,
    date: istNow.ddMmYyyy,
    time: istNow.time12,
    signalType: "Rahul's Ind 1",
    createdAt: signalRefMs,
    segment: script.segment,
    callPut: side,
    scriptId: script.id,
    scriptName: script.displayName,
    expDate: expiryInfo.expDate,
    expiryKind: expiryInfo.expiryKind,
    isTodayExpiry: expiryInfo.isTodayExpiry,
    isNextMonthRoll: expiryInfo.isNextMonthRoll,
    suggestion: `${expLabel} • AI DIGITAL Squeeze Release`,
    suggestionDetailGu: `${expLabel} — AI DIGITAL તમામ 5 ગેટ પાસ`,
    strikePrice: strike,
    strikeLabel: `${strike} ${side}`,
    lotSize: script.lotSize,
    pinned: false,
    entry,
    liveRate: entry,
    pnl: 0,
    target1: optT1,
    target2: optT2,
    sl: optSl,
    initialSl: optSl,
    t1Hit: false,
    result: 'OPEN',
    chancePct: convictionScore,
    underlyingEntryPrice: bar.close,
    underlyingLivePrice: bar.close,
    entryCandleTime: bar.time,
    entryCandlePrice: bar.close,
    optionAtr: Math.round(atr * 10) / 10,
    optionVwapAtEntry: Math.round(pre.vwap[i] * 10) / 10,
    checklist,
    reasons: [
      `AI DIGITAL Strategy (Closed Bar Zero-Repaint)`,
      `SL1: ${Math.round(sl1UnderlyingPts)} pts | SL2: ${Math.round(sl2UnderlyingPts)} pts | T1/T2: ${Math.round(tgt1UnderlyingPts)}/${Math.round(tgt2UnderlyingPts)} pts`,
    ],
  };
}

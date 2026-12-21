import crypto from 'node:crypto';
import {
  AccuracyMetrics,
  ChartIndicatorSeries,
  ChecklistItem,
  DashboardSnapshot,
  HeavyweightBreadth,
  IndicatorEngineType,
  MassageEntry,
  McxSessionStatus,
  ModuleSettings,
  OptionSide,
  ScriptConfig,
  SignalEventPacket,
  TickerQuote,
  TradeSignal,
} from '../shared/types.ts';
import {
  isContractOverResult,
  isOpenForTipsTab,
  sortTipsSignals,
} from '../shared/tipsRules.ts';
import {
  MIN_IND2_TGT_POINTS,
  estimateTgtPoints,
  meetsMinProfitPotential,
} from '../shared/tgtPoints.ts';
import { isOptionContractVerified } from '../shared/optionContractGuard.ts';
import {
  analyzeScriptIndicators,
  computeExpiryForScript,
  getIstParts,
} from './indicators.ts';
import {
  evaluateAiDigitalAtClosedBar,
  getAiDigitalCooldownBars,
  precomputeAiDigital,
} from './aiDigitalEngine.ts';
import { getTradingSessionStatus, isAllSignalsWindowOpen } from './marketHours.ts';
import { MarketDataManager } from './marketData.ts';
import {
  PersistedStore,
  buildDailyPositions,
  computeAccuracyMetrics,
  computeAccuracyMetricsByType,
  deduplicateStoreSignals,
  getLifetimeBestSummary,
  normalizeSignalDedupKey,
  purgeExpiredContractOver,
  purgeOldMassages,
  recordClosedSignalInLifetime,
  saveStore,
  syncAllClosedToLifetime,
} from './storage.ts';

export class SignalEngine {
  private lastSignalBarByScript = new Map<string, number>();
  private lastInd1BarIndexByScript = new Map<string, number>();
  private lastInd1BarTimeByScript = new Map<string, number>();

  constructor(
    private market: MarketDataManager,
    private store: PersistedStore,
    private getSettings: () => ModuleSettings,
    private emitEvent: (pkt: SignalEventPacket) => void
  ) {}

  private hasExactDuplicateSignal(candidate: TradeSignal): boolean {
    const key = normalizeSignalDedupKey(candidate);
    for (const s of this.store.openSignals) {
      if (normalizeSignalDedupKey(s) === key) return true;
    }
    for (const s of this.store.contractOverSignals) {
      if (normalizeSignalDedupKey(s) === key) return true;
    }
    return false;
  }

  public bootstrapFromRealSessionIfEmpty(): void {
    if (
      this.store.openSignals.length > 0 ||
      this.store.contractOverSignals.length > 0
    ) {
      return;
    }

    const settings = this.getSettings();
    const states = this.market.getAllStates();
    if (states.length === 0) return;

    // Scan the latest ~55 real 5-min bars of each top index & active script chronologically
    for (const state of states) {
      const { script, bars } = state;
      if (script.isReferenceOnly || script.segment === 'COMEX') continue;
      if (bars.length < 35) continue;

      const scanStart = Math.max(25, bars.length - 48);
      let activeSimTrade: TradeSignal | null = null;

      for (let i = scanStart; i < bars.length; i++) {
        const subBars = bars.slice(0, i + 1);
        const curBar = subBars[subBars.length - 1];

        if (activeSimTrade) {
          // Check if this real 5m candle hit Tgt-1 / Tgt-2 / SL
          const optHigh = this.market.computeOptionPrice(
            activeSimTrade.callPut === 'CE' ? curBar.high : curBar.low,
            activeSimTrade.strikePrice,
            activeSimTrade.callPut,
            script,
            curBar.time * 1000,
            0.015
          );
          const optLow = this.market.computeOptionPrice(
            activeSimTrade.callPut === 'CE' ? curBar.low : curBar.high,
            activeSimTrade.strikePrice,
            activeSimTrade.callPut,
            script,
            curBar.time * 1000,
            0
          );
          const optClose = this.market.computeOptionPrice(
            curBar.close,
            activeSimTrade.strikePrice,
            activeSimTrade.callPut,
            script,
            curBar.time * 1000,
            0.005
          );

          activeSimTrade.liveRate = optClose;
          activeSimTrade.underlyingLivePrice = curBar.close;

          if (!activeSimTrade.t1Hit && optLow <= activeSimTrade.sl) {
            activeSimTrade.result = 'SL Hit';
            activeSimTrade.liveRate = activeSimTrade.sl;
            activeSimTrade.pnl = Math.round(
              (activeSimTrade.sl - activeSimTrade.entry) * activeSimTrade.lotSize
            );
            activeSimTrade.closedAt = curBar.time * 1000;
            activeSimTrade.slHitCandleTime = curBar.time;
            activeSimTrade.slHitCandlePrice = curBar.close;
            activeSimTrade.exitCandleTime = curBar.time;
            activeSimTrade.exitCandlePrice = curBar.close;
            activeSimTrade.suggestion = 'SL Hit • Closed';
            this.store.contractOverSignals.unshift(activeSimTrade);
            this.recordMassageFromSignal('SL_HIT', activeSimTrade, curBar.time * 1000, false);
            activeSimTrade = null;
          } else if (!activeSimTrade.t1Hit && optHigh >= activeSimTrade.target1) {
            activeSimTrade.t1Hit = true;
            activeSimTrade.t1HitAt = curBar.time * 1000;
            activeSimTrade.t1HitCandleTime = curBar.time;
            activeSimTrade.t1HitCandlePrice = curBar.close;
            activeSimTrade.trailingSl = activeSimTrade.entry; // advisory only; do NOT close before Target-2 or SL Hit
            activeSimTrade.suggestion = `Tgt-1 Hit • Hold for Target-2 (₹${activeSimTrade.target2})`;
            if (optHigh >= activeSimTrade.target2) {
              activeSimTrade.result = 'Tgt -2 Achieve';
              activeSimTrade.liveRate = activeSimTrade.target2;
              activeSimTrade.pnl = Math.round(
                (activeSimTrade.target2 - activeSimTrade.entry) * activeSimTrade.lotSize
              );
              activeSimTrade.closedAt = curBar.time * 1000;
              activeSimTrade.t2HitCandleTime = curBar.time;
              activeSimTrade.t2HitCandlePrice = curBar.close;
              activeSimTrade.exitCandleTime = curBar.time;
              activeSimTrade.exitCandlePrice = curBar.close;
              activeSimTrade.suggestion = 'Tgt-2 Achieved • Full Profit Booked';
              this.store.contractOverSignals.unshift(activeSimTrade);
              this.recordMassageFromSignal('TARGET_HIT', activeSimTrade, curBar.time * 1000, false);
              activeSimTrade = null;
            }
            } else if (activeSimTrade.t1Hit) {
              // Hold strictly in Tips Tab until Tgt -2 Achieve (or SL Hit); do NOT close on trailing stop pullback!
              if (optHigh >= activeSimTrade.target2) {
                activeSimTrade.result = 'Tgt -2 Achieve';
                activeSimTrade.liveRate = activeSimTrade.target2;
                activeSimTrade.pnl = Math.round(
                  (activeSimTrade.target2 - activeSimTrade.entry) * activeSimTrade.lotSize
                );
                activeSimTrade.closedAt = curBar.time * 1000;
                activeSimTrade.t2HitCandleTime = curBar.time;
                activeSimTrade.t2HitCandlePrice = curBar.close;
                activeSimTrade.exitCandleTime = curBar.time;
                activeSimTrade.exitCandlePrice = curBar.close;
                activeSimTrade.suggestion = 'Tgt-2 Achieved • Full Profit Booked';
                this.store.contractOverSignals.unshift(activeSimTrade);
                this.recordMassageFromSignal('TARGET_HIT', activeSimTrade, curBar.time * 1000, false);
                activeSimTrade = null;
              } else if (optLow <= activeSimTrade.sl) {
                activeSimTrade.result = 'SL Hit';
                activeSimTrade.liveRate = activeSimTrade.sl;
                activeSimTrade.pnl = Math.round(
                  (activeSimTrade.sl - activeSimTrade.entry) * activeSimTrade.lotSize
                );
                activeSimTrade.closedAt = curBar.time * 1000;
                activeSimTrade.slHitCandleTime = curBar.time;
                activeSimTrade.slHitCandlePrice = curBar.close;
                activeSimTrade.exitCandleTime = curBar.time;
                activeSimTrade.exitCandlePrice = curBar.close;
                activeSimTrade.suggestion = 'SL Hit • Closed';
                this.store.contractOverSignals.unshift(activeSimTrade);
                this.recordMassageFromSignal('SL_HIT', activeSimTrade, curBar.time * 1000, false);
                activeSimTrade = null;
              }
            }
          continue;
        }

        // Limit historical backfill to max 2 trades per script so table stays clean & readable
        const existingCountForScript =
          this.store.openSignals.filter((s) => s.scriptId === script.id).length +
          this.store.contractOverSignals.filter((s) => s.scriptId === script.id).length;
        if (existingCountForScript >= 2) continue;

        // Enforce Rahul's Ind 1, Ind 2 & all suggestions strictly inside 09:00 AM - 11:30 PM IST & never on trading holidays/weekends
        if (
          settings.execution.feedMode !== 'ACTIVE_SIMULATOR' &&
          !isAllSignalsWindowOpen(curBar.time * 1000).allowed
        ) {
          continue;
        }

        const sig = this.evaluateBarsForSignal(script, subBars, settings, curBar.time * 1000, true);
        if (sig && !this.hasExactDuplicateSignal(sig)) {
          activeSimTrade = sig;
          this.lastSignalBarByScript.set(script.id, curBar.time);
          this.recordMassageFromSignal('NEW_SIGNAL', sig, curBar.time * 1000, false);
        }
      }

      if (activeSimTrade) {
        const curRate = this.market.computeOptionPrice(
          state.price,
          activeSimTrade.strikePrice,
          activeSimTrade.callPut,
          script,
          Date.now()
        );
        activeSimTrade.liveRate = curRate;
        activeSimTrade.underlyingLivePrice = state.price;
        activeSimTrade.pnl = Math.round(
          (curRate - activeSimTrade.entry) * activeSimTrade.lotSize
        );
        this.store.openSignals.unshift(activeSimTrade);
      }

      // Also scan chronologically for Rahul's Ind 1 (AI DIGITAL Strategy) on strictly closed bars (i <= bars.length - 2)
      if (settings.aiDigital.enabled && bars.length >= 30) {
        const pre = precomputeAiDigital(bars, settings);
        const cooldown = getAiDigitalCooldownBars(script);
        let lastFiredIdx = -999;
        let activeInd1Trade: TradeSignal | null = null;
        const ind1Start = Math.max(24, bars.length - 75);

        for (let i = ind1Start; i <= bars.length - 2; i++) {
          const curBar = bars[i];
          if (activeInd1Trade) {
            const optHigh = this.market.computeOptionPrice(
              activeInd1Trade.callPut === 'CE' ? curBar.high : curBar.low,
              activeInd1Trade.strikePrice,
              activeInd1Trade.callPut,
              script,
              curBar.time * 1000,
              0.015
            );
            const optLow = this.market.computeOptionPrice(
              activeInd1Trade.callPut === 'CE' ? curBar.low : curBar.high,
              activeInd1Trade.strikePrice,
              activeInd1Trade.callPut,
              script,
              curBar.time * 1000,
              0
            );
            if (!activeInd1Trade.t1Hit && optLow <= activeInd1Trade.sl) {
              activeInd1Trade.result = 'SL Hit';
              activeInd1Trade.liveRate = activeInd1Trade.sl;
              activeInd1Trade.pnl = Math.round(
                (activeInd1Trade.sl - activeInd1Trade.entry) * activeInd1Trade.lotSize
              );
              activeInd1Trade.closedAt = curBar.time * 1000;
              activeInd1Trade.slHitCandleTime = curBar.time;
              activeInd1Trade.slHitCandlePrice = curBar.close;
              activeInd1Trade.exitCandleTime = curBar.time;
              activeInd1Trade.exitCandlePrice = curBar.close;
              activeInd1Trade.suggestion = 'SL Hit • Closed';
              this.store.contractOverSignals.unshift(activeInd1Trade);
              this.recordMassageFromSignal('SL_HIT', activeInd1Trade, curBar.time * 1000, false);
              activeInd1Trade = null;
            } else if (!activeInd1Trade.t1Hit && optHigh >= activeInd1Trade.target1) {
              activeInd1Trade.t1Hit = true;
              activeInd1Trade.t1HitAt = curBar.time * 1000;
              activeInd1Trade.t1HitCandleTime = curBar.time;
              activeInd1Trade.t1HitCandlePrice = curBar.close;
              activeInd1Trade.trailingSl = activeInd1Trade.entry;
              activeInd1Trade.suggestion = `Tgt-1 Hit • Hold for Target-2 (₹${activeInd1Trade.target2})`;
              if (optHigh >= activeInd1Trade.target2) {
                activeInd1Trade.result = 'Tgt -2 Achieve';
                activeInd1Trade.liveRate = activeInd1Trade.target2;
                activeInd1Trade.pnl = Math.round(
                  (activeInd1Trade.target2 - activeInd1Trade.entry) * activeInd1Trade.lotSize
                );
                activeInd1Trade.closedAt = curBar.time * 1000;
                activeInd1Trade.t2HitCandleTime = curBar.time;
                activeInd1Trade.t2HitCandlePrice = curBar.close;
                activeInd1Trade.exitCandleTime = curBar.time;
                activeInd1Trade.exitCandlePrice = curBar.close;
                activeInd1Trade.suggestion = 'Tgt-2 Achieved • Full Profit Booked';
                this.store.contractOverSignals.unshift(activeInd1Trade);
                this.recordMassageFromSignal('TARGET_HIT', activeInd1Trade, curBar.time * 1000, false);
                activeInd1Trade = null;
              }
            } else if (activeInd1Trade.t1Hit) {
              // Hold strictly in Tips Tab until Tgt -2 Achieve or SL Hit
              if (optHigh >= activeInd1Trade.target2) {
                activeInd1Trade.result = 'Tgt -2 Achieve';
                activeInd1Trade.liveRate = activeInd1Trade.target2;
                activeInd1Trade.pnl = Math.round(
                  (activeInd1Trade.target2 - activeInd1Trade.entry) * activeInd1Trade.lotSize
                );
                activeInd1Trade.closedAt = curBar.time * 1000;
                activeInd1Trade.t2HitCandleTime = curBar.time;
                activeInd1Trade.t2HitCandlePrice = curBar.close;
                activeInd1Trade.exitCandleTime = curBar.time;
                activeInd1Trade.exitCandlePrice = curBar.close;
                activeInd1Trade.suggestion = 'Tgt-2 Achieved • Full Profit Booked';
                this.store.contractOverSignals.unshift(activeInd1Trade);
                this.recordMassageFromSignal('TARGET_HIT', activeInd1Trade, curBar.time * 1000, false);
                activeInd1Trade = null;
              } else if (optLow <= activeInd1Trade.sl) {
                activeInd1Trade.result = 'SL Hit';
                activeInd1Trade.liveRate = activeInd1Trade.sl;
                activeInd1Trade.pnl = Math.round(
                  (activeInd1Trade.sl - activeInd1Trade.entry) * activeInd1Trade.lotSize
                );
                activeInd1Trade.closedAt = curBar.time * 1000;
                activeInd1Trade.slHitCandleTime = curBar.time;
                activeInd1Trade.slHitCandlePrice = curBar.close;
                activeInd1Trade.exitCandleTime = curBar.time;
                activeInd1Trade.exitCandlePrice = curBar.close;
                activeInd1Trade.suggestion = 'SL Hit • Closed';
                this.store.contractOverSignals.unshift(activeInd1Trade);
                this.recordMassageFromSignal('SL_HIT', activeInd1Trade, curBar.time * 1000, false);
                activeInd1Trade = null;
              }
            }
            continue;
          }

          if (i - lastFiredIdx < cooldown) continue;
          if (
            settings.execution.feedMode !== 'ACTIVE_SIMULATOR' &&
            !isAllSignalsWindowOpen(curBar.time * 1000).allowed
          ) {
            continue;
          }
          const sig1 = evaluateAiDigitalAtClosedBar(
            script,
            bars,
            pre,
            i,
            settings,
            this.market,
            true
          );
          if (sig1 && !this.hasExactDuplicateSignal(sig1)) {
            lastFiredIdx = i;
            activeInd1Trade = sig1;
            this.lastInd1BarTimeByScript.set(script.id, curBar.time);
            this.recordMassageFromSignal('NEW_SIGNAL', sig1, curBar.time * 1000, false);
          }
        }

        if (activeInd1Trade) {
          const curRate = this.market.computeOptionPrice(
            state.price,
            activeInd1Trade.strikePrice,
            activeInd1Trade.callPut,
            script,
            Date.now()
          );
          activeInd1Trade.liveRate = curRate;
          activeInd1Trade.underlyingLivePrice = state.price;
          activeInd1Trade.pnl = Math.round(
            (curRate - activeInd1Trade.entry) * activeInd1Trade.lotSize
          );
          this.store.openSignals.unshift(activeInd1Trade);
        }
      }
    }

    // Cap initial open signals & contractOver nicely
    this.store.openSignals = this.store.openSignals.slice(0, 14);
    this.store.contractOverSignals = this.store.contractOverSignals.slice(0, 30);
    deduplicateStoreSignals(this.store);
    syncAllClosedToLifetime(this.store);
    saveStore(this.store);
  }

  public evaluateScriptForNewSignal(
    scriptId: string,
    nowMs = Date.now(),
    allowClosedScan = false
  ): TradeSignal | null {
    const state = this.market.getState(scriptId);
    if (!state || state.bars.length < 25) return null;
    if (state.script.isReferenceOnly || state.script.segment === 'COMEX') return null;
    if (!allowClosedScan && !this.market.isMarketOpen(state.script, nowMs)) {
      return null;
    }
    const settings = this.getSettings();

    // Respect MCX US Data Alert 5-minute blackout
    if (state.script.segment === 'MCX') {
      const mcxStatus = this.computeMcxStatus(nowMs);
      if (mcxStatus.isUsDataAlertActive) return null;
    }

    let firstCreated: TradeSignal | null = null;

    // Strictly enforce 09:00 AM – 11:30 PM IST & no suggestions on trading holidays/weekends for Ind 1, Ind 2 & all engines
    const allSignalsAllowed =
      settings.execution.feedMode === 'ACTIVE_SIMULATOR' ||
      isAllSignalsWindowOpen(nowMs).allowed;
    if (!allSignalsAllowed) {
      return null;
    }

    // 1) Evaluate Rahul's Ind 1 (AI DIGITAL Strategy) on strictly closed bar (bars.length - 2)
    if (settings.aiDigital.enabled && state.bars.length >= 26) {
      const closedIdx = state.bars.length - 2;
      const closedBar = state.bars[closedIdx];
      const cooldownSec = getAiDigitalCooldownBars(state.script) * 300;
      const prevInd1Time = this.lastInd1BarTimeByScript.get(scriptId) ?? 0;

      if (
        closedBar.time !== prevInd1Time &&
        closedBar.time - prevInd1Time >= cooldownSec
      ) {
        const pre = precomputeAiDigital(state.bars, settings);
        const sig1 = evaluateAiDigitalAtClosedBar(
          state.script,
          state.bars,
          pre,
          closedIdx,
          settings,
          this.market,
          false
        );
        if (sig1) {
          const dup1 = this.store.openSignals.find(
            (s) =>
              s.scriptId === sig1.scriptId &&
              s.callPut === sig1.callPut &&
              s.signalType === "Rahul's Ind 1" &&
              !s.t1Hit
          );
          if (!dup1 && !this.hasExactDuplicateSignal(sig1)) {
            this.lastInd1BarTimeByScript.set(scriptId, closedBar.time);
            this.store.openSignals.unshift(sig1);
            this.recordMassageFromSignal('NEW_SIGNAL', sig1, nowMs, true);
            saveStore(this.store);
            this.emitEvent({
              type: 'NEW_SIGNAL',
              signal: sig1,
              alertTitle: `[Rahul's Ind 1] ${sig1.callPut} • ${sig1.scriptName} (${sig1.strikeLabel})`,
              alertMessage: `Entry ₹${sig1.entry} | T1 ₹${sig1.target1} | T2 ₹${sig1.target2} | SL ₹${sig1.sl} | Chance ${sig1.chancePct}%`,
            });
            firstCreated = sig1;
          } else if (!dup1) {
            this.lastInd1BarTimeByScript.set(scriptId, closedBar.time);
            console.log(`[DEDUP] Blocked duplicate Rahul's Ind 1 signal: ${normalizeSignalDedupKey(sig1)}`);
          }
        }
      }
    }

    // 2) Evaluate Rahul's Ind 2 (SuperTrend / VWAP / CPR / ORB-RVOL Strategy)
    const lastBar = state.bars[state.bars.length - 1];
    if (this.lastSignalBarByScript.get(scriptId) !== lastBar.time) {
      const sig2 = this.evaluateBarsForSignal(state.script, state.bars, settings, nowMs, false);
      if (sig2) {
        const dup2 = this.store.openSignals.find(
          (s) =>
            s.scriptId === sig2.scriptId &&
            s.callPut === sig2.callPut &&
            s.signalType === "Rahul's Ind 2"
        );
        if (!dup2 && !this.hasExactDuplicateSignal(sig2)) {
          this.lastSignalBarByScript.set(scriptId, lastBar.time);
          this.store.openSignals.unshift(sig2);
          this.recordMassageFromSignal('NEW_SIGNAL', sig2, nowMs, true);
          saveStore(this.store);

          const sig2Est = estimateTgtPoints(sig2);
          this.emitEvent({
            type: 'NEW_SIGNAL',
            signal: sig2,
            alertTitle: `[Rahul's Ind 2] ${sig2.callPut} • ${sig2.scriptName} (${sig2.strikeLabel})`,
            alertMessage: `Entry ₹${sig2.entry} | TGT Pts +${sig2Est.expectedPts} | T1 ₹${sig2.target1} | T2 ₹${sig2.target2} | SL ₹${sig2.sl} | Chance ${sig2.chancePct}%`,
          });
          if (!firstCreated) firstCreated = sig2;
        } else if (!dup2) {
          this.lastSignalBarByScript.set(scriptId, lastBar.time);
          console.log(`[DEDUP] Blocked duplicate Rahul's Ind 2 signal: ${normalizeSignalDedupKey(sig2)}`);
        }
      }
    }

    return firstCreated;
  }

  private evaluateBarsForSignal(
    script: ScriptConfig,
    bars: typeof this.market extends MarketDataManager ? any : never,
    settings: ModuleSettings,
    nowMs: number,
    isHistoricalScan: boolean
  ): TradeSignal | null {
    if (bars.length < 25) return null;
    const curBar = bars[bars.length - 1];
    const prevBar = bars[bars.length - 2];

    // Preliminary ATM check to synthesize option bars for CE and PE
    const atmStrike = this.market.getAtmStrike(
      curBar.close,
      script,
      undefined,
      script.segment === 'STOCK' ? settings.stocks.strikeSelection : 'ATM'
    );

    const optBarsCe = this.market.synthesizeOptionBars(bars, atmStrike, 'CE', script);
    const ceAnalysis = analyzeScriptIndicators(script, bars, optBarsCe, settings);
    const snap = ceAnalysis.snapshot;

    // Determine candidate direction from SuperTrend & EMA alignment
    let side: OptionSide | null = null;
    if (snap.superTrendDir === 1 && snap.ema9 > snap.ema21) {
      side = 'CE';
    } else if (snap.superTrendDir === -1 && snap.ema9 < snap.ema21) {
      side = 'PE';
    }
    if (!side) return null;

    const strike =
      script.segment === 'STOCK'
        ? this.market.getAtmStrike(curBar.close, script, side, settings.stocks.strikeSelection)
        : atmStrike;

    const optBars =
      side === 'CE' && strike === atmStrike
        ? optBarsCe
        : this.market.synthesizeOptionBars(bars, strike, side, script);

    const { snapshot, series } = analyzeScriptIndicators(script, bars, optBars, settings);
    const curOptBar = optBars[optBars.length - 1];
    const curOptVwap = series.optionVwap[series.optionVwap.length - 1]?.value ?? curOptBar.close;

    // Compute Option ATR(14) directly on Option 5m bars
    const optTr: number[] = optBars.map((b, i) =>
      i === 0
        ? b.high - b.low
        : Math.max(
            b.high - b.low,
            Math.abs(b.high - optBars[i - 1].close),
            Math.abs(b.low - optBars[i - 1].close)
          )
    );
    const atrPeriod =
      script.segment === 'INDEX'
        ? settings.indices.atrLength
        : script.segment === 'MCX'
          ? settings.mcx.atrLength
          : settings.stocks.atrLength;
    let optAtr = optTr[0] || 5;
    for (let i = 1; i < optTr.length; i++) {
      if (i < atrPeriod) {
        optAtr = (optAtr * i + optTr[i]) / (i + 1);
      } else {
        optAtr = (optAtr * (atrPeriod - 1) + optTr[i]) / atrPeriod;
      }
    }
    optAtr = Math.max(script.segment === 'MCX' ? 22 : script.id === 'NIFTY50' ? 10 : 5, optAtr);

    // Build exact segment rule checks & 5-point final checklist
    const checklist: ChecklistItem[] = [];
    const reasons: string[] = [];
    let score = 0;

    if (script.segment === 'INDEX') {
      const cfg = settings.indices;
      // 1. VWAP & CPR
      const trendOk =
        side === 'CE'
          ? curBar.close > snapshot.vwap && curBar.close > snapshot.pivots.tc
          : curBar.close < snapshot.vwap && curBar.close < snapshot.pivots.bc;
      checklist.push({
        label: `Trend (${snapshot.vwapLabel} + CPR ${side === 'CE' ? 'TC' : 'BC'})`,
        labelGu: `ટ્રેન્ડ (${snapshot.vwapLabel} અને CPR ${side === 'CE' ? 'TC ઉપર' : 'BC નીચે'})`,
        passed: trendOk,
        detail: `${curBar.close.toFixed(1)} vs ${snapshot.vwapLabel} ${snapshot.vwap.toFixed(1)} / CPR ${
          side === 'CE' ? snapshot.pivots.tc.toFixed(1) : snapshot.pivots.bc.toFixed(1)
        }`,
      });
      if (!trendOk) return null;
      score += 24;

      // 2. SuperTrend & EMA + Trigger
      const stEmaOk =
        side === 'CE'
          ? snapshot.superTrendDir === 1 && snapshot.ema9 > snapshot.ema21
          : snapshot.superTrendDir === -1 && snapshot.ema9 < snapshot.ema21;
      const triggerOk = side === 'CE' ? curBar.close > prevBar.high || curBar.high > prevBar.high : curBar.close < prevBar.low || curBar.low < prevBar.low;
      if (!stEmaOk || !triggerOk) return null;
      if (cfg.enableFirst3CandleRetestGuard && snapshot.first3LargeCandleWait) return null;
      score += 20;

      // 3. Momentum ADX & RSI 60/40
      const adxOk = snapshot.adx > cfg.adxThreshold && (!cfg.adxMustRise || snapshot.adxRising || isHistoricalScan);
      const rsiOk = side === 'CE' ? snapshot.rsi >= cfg.rsiCeMin : snapshot.rsi <= cfg.rsiPeMax;
      checklist.push({
        label: `Momentum (ADX>${cfg.adxThreshold} & RSI ${side === 'CE' ? `>${cfg.rsiCeMin}` : `<${cfg.rsiPeMax}`})`,
        labelGu: `મોમેન્ટમ (ADX ${snapshot.adx.toFixed(1)} & RSI ${snapshot.rsi.toFixed(1)})`,
        passed: adxOk && rsiOk,
        detail: `ADX ${snapshot.adx.toFixed(1)} | RSI ${snapshot.rsi.toFixed(1)}`,
      });
      if (!adxOk) return null;
      if (!rsiOk && !isHistoricalScan) return null;
      score += rsiOk ? 20 : 10;

      // 4. Option VWAP
      const optVwapOk = curOptBar.close >= curOptVwap;
      checklist.push({
        label: 'Option Chart > Option VWAP',
        labelGu: 'ઓપ્શન પ્રીમિયમ તેના VWAP ની ઉપર',
        passed: optVwapOk,
        detail: `Opt ₹${curOptBar.close.toFixed(1)} vs VWAP ₹${curOptVwap.toFixed(1)}`,
      });
      if (cfg.enableOptionVwapFilter && !optVwapOk) return null;
      if (optVwapOk) score += 16;

      // 5. Room to Move + Breadth
      const roundStep = script.roundNumberStep ?? cfg.roundNumberStep;
      const nextRound =
        side === 'CE'
          ? Math.ceil(curBar.close / roundStep) * roundStep
          : Math.floor(curBar.close / roundStep) * roundStep;
      const distToRound = Math.abs(nextRound - curBar.close);
      const hasRoom = !cfg.enableRoundNumberCheck || distToRound > 0.35 * snapshot.atr;
      checklist.push({
        label: 'Room to Move (CPR / PDH-PDL / Round Level)',
        labelGu: 'જગ્યા (CPR / PDH-PDL / 500 રાઉન્ડ લેવલ)',
        passed: hasRoom,
        detail: `Next Round ${nextRound} (${distToRound.toFixed(0)} pts away)`,
      });
      if (hasRoom) score += 10;

      // Breadth bonus/filter for NIFTY50 & BANKNIFTY
      if (script.id === 'NIFTY50' || script.id === 'BANKNIFTY') {
        const b = this.computeBreadth().find((x) => x.indexId === script.id);
        const aligned =
          !b ||
          (side === 'CE' && b.bias !== 'BEARISH') ||
          (side === 'PE' && b.bias !== 'BULLISH');
        if (cfg.enableHeavyweightBreadthFilter && !aligned && !isHistoricalScan) return null;
        if (aligned) score += 10;
        reasons.push(
          `Breadth: ${b ? `${b.bullishCount}/${b.total} Bullish` : 'Synced'}`
        );
      } else {
        score += 10;
      }

      // Risk-reward checklist item
      checklist.push({
        label: `Risk-Reward ≥ 1:${cfg.tgt1AtrMultiplier} (ATR ${optAtr.toFixed(1)})`,
        labelGu: `રિસ્ક-રિવોર્ડ ≥ 1:${cfg.tgt1AtrMultiplier}`,
        passed: true,
        detail: `SL 1x ATR | T1 ${cfg.tgt1AtrMultiplier}x | T2 ${cfg.tgt2AtrMultiplier}x`,
      });
    } else if (script.segment === 'MCX') {
      const cfg = settings.mcx;
      const trendOk =
        side === 'CE'
          ? curBar.close > snapshot.vwap && curBar.close > snapshot.pivots.tc
          : curBar.close < snapshot.vwap && curBar.close < snapshot.pivots.bc;
      checklist.push({
        label: `Trend (Session VWAP + CPR ${side === 'CE' ? 'TC' : 'BC'})`,
        labelGu: `ટ્રેન્ડ (VWAP અને CPR ${side === 'CE' ? 'TC ઉપર' : 'BC નીચે'})`,
        passed: trendOk,
        detail: `${curBar.close.toFixed(0)} vs VWAP ${snapshot.vwap.toFixed(0)}`,
      });
      if (!trendOk) return null;
      score += 25;

      const triggerOk =
        side === 'CE'
          ? curBar.close > prevBar.high || curBar.high > prevBar.high
          : curBar.close < prevBar.low || curBar.low < prevBar.low;
      if (!triggerOk) return null;
      score += 20;

      const adxOk = snapshot.adx > cfg.adxThreshold;
      const rsiOk = side === 'CE' ? snapshot.rsi >= cfg.rsiCeMin : snapshot.rsi <= cfg.rsiPeMax;
      checklist.push({
        label: `Momentum (ADX>${cfg.adxThreshold} & RSI ${side === 'CE' ? `>${cfg.rsiCeMin}` : `<${cfg.rsiPeMax}`})`,
        labelGu: `મોમેન્ટમ (ADX ${snapshot.adx.toFixed(1)} & RSI ${snapshot.rsi.toFixed(1)})`,
        passed: adxOk && rsiOk,
        detail: `ADX ${snapshot.adx.toFixed(1)} | RSI ${snapshot.rsi.toFixed(1)}`,
      });
      if (!adxOk) return null;
      if (!rsiOk && !isHistoricalScan) return null;
      score += rsiOk ? 20 : 12;

      const optVwapOk = curOptBar.close >= curOptVwap;
      checklist.push({
        label: 'Option Chart > Option VWAP',
        labelGu: 'ઓપ્શન પ્રીમિયમ તેના VWAP ની ઉપર',
        passed: optVwapOk,
        detail: `Opt ₹${curOptBar.close.toFixed(1)} vs VWAP ₹${curOptVwap.toFixed(1)}`,
      });
      if (cfg.enableOptionVwapFilter && !optVwapOk) return null;
      if (optVwapOk) score += 15;

      const mcxSess = this.computeMcxStatus(nowMs);
      const roomOk = !mcxSess.isUsDataAlertActive;
      checklist.push({
        label: mcxSess.isPrimeHours ? 'MCX Prime Session (5:30–10:30 PM)' : 'Session & US Data Safe Window',
        labelGu: mcxSess.isPrimeHours ? 'MCX પ્રાઇમ સેશન (5:30–10:30 PM)' : 'US ડેટા એલર્ટ સેફ વિન્ડો',
        passed: roomOk,
        detail: mcxSess.isPrimeHours ? 'High COMEX Momentum' : 'Standard Session',
      });
      score += mcxSess.isPrimeHours ? 20 : 12;

      checklist.push({
        label: `Risk-Reward ≥ 1:${cfg.tgt1AtrMultiplier} (ATR ${optAtr.toFixed(1)})`,
        labelGu: `રિસ્ક-રિવોર્ડ ≥ 1:${cfg.tgt1AtrMultiplier}`,
        passed: true,
        detail: `SL 1x ATR | T1 ${cfg.tgt1AtrMultiplier}x | T2 ${cfg.tgt2AtrMultiplier}x`,
      });
    } else {
      // STOCK SEGMENT: 15-Min ORB + Session VWAP + RVOL >= 2.0 + PDH/PDL + Dual EMA + ADX + RSI
      const cfg = settings.stocks;
      const orbPass =
        snapshot.orbHigh !== null && snapshot.orbLow !== null
          ? side === 'CE'
            ? curBar.close > snapshot.orbHigh
            : curBar.close < snapshot.orbLow
          : true;
      const vwapPass =
        side === 'CE' ? curBar.close > snapshot.vwap : curBar.close < snapshot.vwap;
      const pdPass =
        !cfg.requirePdhPdlBreakout ||
        (side === 'CE'
          ? curBar.close > snapshot.pivots.pdh
          : curBar.close < snapshot.pivots.pdl);

      checklist.push({
        label: 'Trend (15m ORB + VWAP + PDH/PDL)',
        labelGu: 'ટ્રેન્ડ (15m ORB + VWAP + PDH/PDL)',
        passed: orbPass && vwapPass && pdPass,
        detail: `Close ${curBar.close.toFixed(1)} | ORB ${snapshot.orbHigh?.toFixed(1) ?? '-'}/${snapshot.orbLow?.toFixed(1) ?? '-'}`,
      });
      if (!orbPass || !vwapPass || !pdPass) return null;
      score += 24;

      const rvolOk = snapshot.rvol >= cfg.minRvol;
      const triggerOk =
        side === 'CE'
          ? curBar.close > prevBar.high || curBar.high > prevBar.high
          : curBar.close < prevBar.low || curBar.low < prevBar.low;
      if (!rvolOk && !isHistoricalScan) return null;
      if (!triggerOk) return null;
      score += rvolOk ? 20 : 10;

      const adxOk = snapshot.adx > cfg.adxThreshold;
      const rsiOk = side === 'CE' ? snapshot.rsi >= cfg.rsiCeMin : snapshot.rsi <= cfg.rsiPeMax;
      checklist.push({
        label: `Momentum (RVOL ${snapshot.rvol.toFixed(1)}x, ADX>${cfg.adxThreshold}, RSI)`,
        labelGu: `મોમેન્ટમ (RVOL ${snapshot.rvol.toFixed(1)}x, ADX ${snapshot.adx.toFixed(1)})`,
        passed: adxOk && rsiOk,
        detail: `RVOL ${snapshot.rvol.toFixed(2)}x | ADX ${snapshot.adx.toFixed(1)} | RSI ${snapshot.rsi.toFixed(1)}`,
      });
      if (!adxOk) return null;
      if (!rsiOk && !isHistoricalScan) return null;
      score += 20;

      const optVwapOk = curOptBar.close >= curOptVwap;
      checklist.push({
        label: 'Option Chart > Option VWAP',
        labelGu: 'ઓપ્શન પ્રીમિયમ તેના VWAP ની ઉપર',
        passed: optVwapOk,
        detail: `Opt ₹${curOptBar.close.toFixed(1)} vs VWAP ₹${curOptVwap.toFixed(1)}`,
      });
      if (cfg.enableOptionVwapFilter && !optVwapOk) return null;
      if (optVwapOk) score += 16;

      checklist.push({
        label: 'Room to Move (No Immediate Pivot Block)',
        labelGu: 'જગ્યા (Pivot / PDH-PDL બ્રેકઆઉટ)',
        passed: true,
        detail: `R1 ${snapshot.pivots.r1.toFixed(1)} / S1 ${snapshot.pivots.s1.toFixed(1)}`,
      });
      score += 10;

      checklist.push({
        label: `Risk-Reward ≥ 1:${cfg.tgt1AtrMultiplier} (ATR ${optAtr.toFixed(1)})`,
        labelGu: `રિસ્ક-રિવોર્ડ ≥ 1:${cfg.tgt1AtrMultiplier}`,
        passed: true,
        detail: `SL 1x ATR | T1 ${cfg.tgt1AtrMultiplier}x | T2 ${cfg.tgt2AtrMultiplier}x`,
      });
      score += 10;
    }

    const chancePct = Math.min(97, Math.max(60, Math.round(score)));
    if (chancePct < settings.execution.minChanceThreshold) return null;

    const mults =
      script.segment === 'INDEX'
        ? {
            sl: settings.indices.slAtrMultiplier,
            t1: settings.indices.tgt1AtrMultiplier,
            t2: settings.indices.tgt2AtrMultiplier,
          }
        : script.segment === 'MCX'
          ? {
              sl: settings.mcx.slAtrMultiplier,
              t1: settings.mcx.tgt1AtrMultiplier,
              t2: settings.mcx.tgt2AtrMultiplier,
            }
          : {
              sl: settings.stocks.slAtrMultiplier,
              t1: settings.stocks.tgt1AtrMultiplier,
              t2: settings.stocks.tgt2AtrMultiplier,
            };

    const ist = getIstParts(nowMs);
    const officialOptExp = this.market.getOfficialOptionExpiry(script.id);
    const verifiedLtp = this.market.getVerifiedOptionLtp(script.id, strike, side);
    const verification = isOptionContractVerified({
      feedMode: settings.execution.feedMode,
      segment: script.segment,
      officialExpDate: officialOptExp,
      officialLtp: verifiedLtp,
    });
    if (!verification.ok) {
      if (!isHistoricalScan) {
        console.log(
          `[VERIFY] Skipped ${script.id} ${strike} ${side}: ${verification.reason}`
        );
      }
      return null;
    }

    const entry = this.roundOpt(
      settings.execution.feedMode === 'LIVE_HYBRID' && verifiedLtp && verifiedLtp > 0
        ? verifiedLtp
        : curOptBar.close,
      script
    );
    const sl = this.roundOpt(Math.max(1, entry - mults.sl * optAtr), script);
    const target1 = this.roundOpt(entry + mults.t1 * optAtr, script);
    const target2 = this.roundOpt(entry + mults.t2 * optAtr, script);

    const expiryInfo = computeExpiryForScript(
      script,
      nowMs,
      settings.stocks.expiryRollDaysBefore,
      {
        overrideExpDate: officialOptExp,
        forceMonthly:
          script.segment === 'INDEX' &&
          script.expiryType === 'WEEKLY' &&
          ist.minutesOfDay >= 14 * 60 + 45 &&
          snapshot.adx >= 28,
      }
    );

    const expLabelText =
      expiryInfo.expiryKind === 'NEXT MONTH'
        ? `${expiryInfo.expDate} (Next-Month Roll)`
        : expiryInfo.expDate;

    const sig: TradeSignal = {
      id: `SIG-${script.id}-${side}-${curBar.time}`,
      date: ist.ddMmYyyy,
      time: ist.time12,
      signalType: "Rahul's Ind 2",
      createdAt: nowMs,
      segment: script.segment,
      callPut: side,
      scriptId: script.id,
      scriptName: script.displayName,
      expDate: expiryInfo.expDate,
      expiryKind: expiryInfo.expiryKind,
      isTodayExpiry: expiryInfo.isTodayExpiry,
      isNextMonthRoll: expiryInfo.isNextMonthRoll,
      suggestion: `${expLabelText} • Indicators 100% Aligned`,
      suggestionDetailGu: `${expLabelText} — તમામ ઇન્ડીકેટર્સ 100% સંમત છે`,
      strikePrice: strike,
      strikeLabel: `${strike} ${side}`,
      lotSize: script.lotSize,
      pinned: false,
      entry,
      liveRate: entry,
      pnl: 0,
      target1,
      target2,
      sl,
      initialSl: sl,
      t1Hit: false,
      result: 'OPEN',
      chancePct,
      underlyingEntryPrice: curBar.close,
      underlyingLivePrice: curBar.close,
      entryCandleTime: curBar.time,
      entryCandlePrice: curBar.close,
      optionAtr: Math.round(optAtr * 10) / 10,
      optionVwapAtEntry: Math.round(curOptVwap * 10) / 10,
      checklist,
      reasons,
    };

    // Strict Rahul's Ind 2 rule: only create suggestion box & Tips Tab entry when
    // real logic-backed profit potential ("TGT Points") is at least 30 points.
    const tgtEst = estimateTgtPoints(sig);
    const hasMinProfit = meetsMinProfitPotential(sig, MIN_IND2_TGT_POINTS);
    checklist.push({
      label: `Min Profit Potential ≥ ${MIN_IND2_TGT_POINTS} pts (Est. +${tgtEst.expectedPts})`,
      labelGu: `ઓછામાં ઓછો ${MIN_IND2_TGT_POINTS} પોઇન્ટ પ્રોફિટ (અંદાજ +${tgtEst.expectedPts})`,
      passed: hasMinProfit,
      detail: `TGT Pts +${tgtEst.expectedPts} | T1 +${tgtEst.t1Pts} | T2 +${tgtEst.t2Pts}`,
    });
    if (!hasMinProfit) {
      return null;
    }

    return sig;
  }

  public tickOpenSignals(nowMs = Date.now()): void {
    const settings = this.getSettings();
    const stillOpen: TradeSignal[] = [];
    const newlyClosed: TradeSignal[] = [];

    for (const sig of this.store.openSignals) {
      const state = this.market.getState(sig.scriptId);
      if (!state || !this.market.isMarketOpen(state.script, nowMs)) {
        stillOpen.push(sig);
        continue;
      }

      const verifiedLtpNow = this.market.getVerifiedOptionLtp(
        sig.scriptId,
        sig.strikePrice,
        sig.callPut
      );
      if (settings.execution.feedMode === 'LIVE_HYBRID' && !verifiedLtpNow) {
        // Keep open signal safely in Tips Tab when live exchange option quote is temporarily unavailable
        // — never falsely trigger SL Hit or Tgt-2 Achieve from a synthetic price jump!
        sig.underlyingLivePrice = state.price;
        stillOpen.push(sig);
        continue;
      }

      const liveRate = this.market.computeOptionPrice(
        state.price,
        sig.strikePrice,
        sig.callPut,
        state.script,
        nowMs
      );
      sig.liveRate = liveRate;
      sig.underlyingLivePrice = state.price;

      const latestBar = state.bars[state.bars.length - 1];
      sig.pnl = Math.round((liveRate - sig.entry) * sig.lotSize);

      const prevSuggestion = sig.suggestion;
      // Update dynamic Suggestion text based on live price & indicators (NEVER mutating locked entry/target1/target2/sl!)
      this.updateDynamicSuggestion(sig, state.bars, settings, nowMs);
      if (
        sig.suggestion !== prevSuggestion &&
        (sig.suggestion.includes('Exit') ||
          sig.suggestion.includes('Hold ') ||
          sig.suggestion.includes('Increase') ||
          sig.suggestion.includes('Decrease'))
      ) {
        this.recordMassageFromSignal('SUGGESTION_UPDATE', sig, nowMs, true);
      }

      // Strict Tips Tab rule: keep EVERY position OPEN in Tips Tab until Tgt -2 Achieve OR SL Hit!
      if (liveRate <= sig.sl) {
        sig.result = 'SL Hit';
        sig.liveRate = sig.sl;
        sig.pnl = Math.round((sig.sl - sig.entry) * sig.lotSize);
        sig.closedAt = nowMs;
        sig.slHitCandleTime = latestBar?.time ?? Math.floor(nowMs / 1000);
        sig.slHitCandlePrice = state.price;
        sig.exitCandleTime = sig.slHitCandleTime;
        sig.exitCandlePrice = state.price;
        sig.suggestion = 'SL Hit • Moved to Contract Over';
        newlyClosed.push(sig);
        continue;
      }

      if (!sig.t1Hit && liveRate >= sig.target1) {
        sig.t1Hit = true;
        sig.t1HitAt = nowMs;
        sig.t1HitCandleTime = latestBar?.time ?? Math.floor(nowMs / 1000);
        sig.t1HitCandlePrice = state.price;
        sig.trailingSl = sig.entry;
        sig.suggestion = `Tgt-1 Hit • Hold for Target-2 (₹${sig.target2})`;
        this.recordMassageFromSignal('TARGET_HIT', sig, nowMs, true);
        saveStore(this.store);
        this.emitEvent({
          type: 'SIGNAL_UPDATED',
          signal: sig,
          alertTitle: `Target 1 Achieved • ${sig.scriptName} ${sig.strikeLabel}`,
          alertMessage: `T1 ₹${sig.target1} hit! Hold for Target-2 ₹${sig.target2}`,
        });
      }

      if (liveRate >= sig.target2) {
        sig.result = 'Tgt -2 Achieve';
        sig.liveRate = sig.target2;
        sig.pnl = Math.round((sig.target2 - sig.entry) * sig.lotSize);
        sig.closedAt = nowMs;
        sig.t2HitCandleTime = latestBar?.time ?? Math.floor(nowMs / 1000);
        sig.t2HitCandlePrice = state.price;
        sig.exitCandleTime = sig.t2HitCandleTime;
        sig.exitCandlePrice = state.price;
        sig.suggestion = 'Tgt-2 Achieved • Full Trend Captured';
        newlyClosed.push(sig);
        continue;
      }

      stillOpen.push(sig);
    }

    if (newlyClosed.length > 0) {
      this.store.openSignals = stillOpen;
      for (const closed of newlyClosed) {
        this.store.contractOverSignals.unshift(closed);
        recordClosedSignalInLifetime(closed);
        this.recordMassageFromSignal(
          closed.result === 'SL Hit' ? 'SL_HIT' : 'TARGET_HIT',
          closed,
          nowMs,
          true
        );
        this.emitEvent({
          type: 'SIGNAL_CLOSED',
          signal: closed,
          alertTitle: `${closed.result} • ${closed.scriptName} ${closed.strikeLabel}`,
          alertMessage: `P/L: ${closed.pnl >= 0 ? '+' : ''}₹${closed.pnl.toLocaleString(
            'en-IN'
          )} | Moved to CONTRACT OVER`,
        });
      }
      deduplicateStoreSignals(this.store);
      saveStore(this.store);
    }
  }

  private updateDynamicSuggestion(
    sig: TradeSignal,
    bars: any[],
    settings: ModuleSettings,
    nowMs: number
  ): void {
    const state = this.market.getState(sig.scriptId);
    if (!state || bars.length < 25) return;

    const optBars = this.market.synthesizeOptionBars(
      bars,
      sig.strikePrice,
      sig.callPut,
      state.script
    );
    const { snapshot } = analyzeScriptIndicators(state.script, bars, optBars, settings);
    const curPrice = state.price;
    const ist = getIstParts(nowMs);

    // 1. Check reversal -> Exit
    const isBull = sig.callPut === 'CE';
    const reversed = isBull
      ? snapshot.superTrendDir === -1 && curPrice < snapshot.vwap && snapshot.ema9 < snapshot.ema21
      : snapshot.superTrendDir === 1 && curPrice > snapshot.vwap && snapshot.ema9 > snapshot.ema21;

    if (reversed && !sig.t1Hit) {
      sig.suggestion = 'Exit (VWAP & SuperTrend Reversed)';
      sig.chancePct = Math.max(22, sig.chancePct - 18);
      return;
    }

    // 2. If Tgt-1 Hit -> hold for Target-2 (never auto-close early on trailing pullback)
    if (sig.t1Hit) {
      const curTrail = sig.trailingSl ?? sig.entry;
      const midTrail = this.roundOpt((sig.entry + sig.liveRate) * 0.5, state.script);
      if (sig.liveRate > sig.entry + sig.optionAtr * 1.9 && midTrail > curTrail) {
        sig.trailingSl = midTrail;
      }
      sig.suggestion = `Tgt-1 Hit • Hold for Target-2 (₹${sig.target2})`;
      return;
    }

    // 3. Strong momentum -> Increase Target advisory
    const gainPct = ((sig.liveRate - sig.entry) / Math.max(1, sig.entry)) * 100;
    if (snapshot.adx > 34 && gainPct > 12) {
      const extraPts = Math.round(sig.optionAtr * 0.75);
      sig.suggestion = `Strong Momentum • Increase Target (+${extraPts} pts)`;
      sig.chancePct = Math.min(96, Math.max(sig.chancePct, 86));
      return;
    }

    // 4. Near major Round Number before Target -> Decrease Target advisory
    if (sig.segment === 'INDEX') {
      const step = state.script.roundNumberStep ?? settings.indices.roundNumberStep;
      const nearestRound = Math.round(curPrice / step) * step;
      if (Math.abs(curPrice - nearestRound) < 0.35 * snapshot.atr) {
        const trimPts = Math.max(5, Math.round(sig.optionAtr * 0.35));
        sig.suggestion = `Near ${nearestRound} Round Level • Decrease Target (-${trimPts} pts)`;
        return;
      }
    }

    // 5. Mild weakness -> Tighten Stop Loss advisory
    const mildPullback = isBull
      ? curPrice < snapshot.ema9 && curPrice > snapshot.vwap
      : curPrice > snapshot.ema9 && curPrice < snapshot.vwap;
    if (mildPullback && sig.liveRate < sig.entry * 0.96) {
      const tightenPts = Math.max(3, Math.round(sig.optionAtr * 0.25));
      sig.suggestion = `Pullback Watch • Decrease Stop Loss (-${tightenPts} pts Tighten)`;
      return;
    }

    // 6. Late-day strong alignment -> Hold 1 / 2 / 3 Day
    const expiry = computeExpiryForScript(
      state.script,
      nowMs,
      settings.stocks.expiryRollDaysBefore,
      { overrideExpDate: this.market.getOfficialOptionExpiry(state.script.id) }
    );
    const lateSession =
      sig.segment === 'MCX'
        ? ist.minutesOfDay >= 21 * 60 + 45
        : ist.minutesOfDay >= 14 * 60 + 50;
    if (lateSession && expiry.daysToExpiry >= 3 && gainPct > 5 && snapshot.adx >= 25) {
      const holdDays = expiry.daysToExpiry >= 7 ? 3 : expiry.daysToExpiry >= 5 ? 2 : 1;
      sig.holdingDaysSuggested = holdDays;
      sig.suggestion = `${sig.expDate} • Strong Trend Hold ${holdDays} Day`;
      return;
    }

    const expTag =
      sig.expiryKind === 'NEXT MONTH'
        ? `${sig.expDate} (Next-Month Roll)`
        : sig.expDate;
    sig.suggestion =
      sig.signalType === "Rahul's Ind 1"
        ? `${expTag} • AI DIGITAL Squeeze Release`
        : `${expTag} • Indicators 100% Aligned`;
  }

  private recordMassageFromSignal(
    kind: MassageEntry['kind'],
    sig: TradeSignal,
    nowMs: number,
    broadcast: boolean
  ): void {
    const ist = getIstParts(nowMs);
    const todayKey = getIstParts(Date.now()).dateKey;
    // Massages keeps ONLY 1 day (today IST) notifications; ignore historical previous-day bars
    if (ist.dateKey !== todayKey) return;

    // Strictly block Rahul's Ind 1, Ind 2 & all new suggestion broadcasts outside 09:00 AM–11:30 PM IST or on weekends/holidays
    const settings = this.getSettings();
    if (
      settings.execution.feedMode !== 'ACTIVE_SIMULATOR' &&
      kind === 'NEW_SIGNAL' &&
      !isAllSignalsWindowOpen(nowMs).allowed
    ) {
      return;
    }

    if (kind === 'NEW_SIGNAL') {
      const sigKey = normalizeSignalDedupKey(sig);
      const dupMsg = this.store.massages.some(
        (m) =>
          m.kind === 'NEW_SIGNAL' &&
          m.signalSnapshot &&
          normalizeSignalDedupKey(m.signalSnapshot) === sigKey
      );
      if (dupMsg) return;
    }

    const expTag =
      sig.expiryKind === 'NEXT MONTH' ? `${sig.expDate} (Next-Month)` : sig.expDate;
    const title =
      kind === 'NEW_SIGNAL'
        ? `[${sig.signalType}] NEW ${sig.callPut} • ${sig.scriptName} (${sig.strikeLabel})`
        : kind === 'TARGET_HIT'
          ? `[${sig.signalType}] ${sig.result.toUpperCase()} • ${sig.scriptName} (${sig.strikeLabel})`
          : kind === 'SL_HIT'
            ? `[${sig.signalType}] SL HIT • ${sig.scriptName} (${sig.strikeLabel})`
            : `[${sig.signalType}] UPDATE • ${sig.scriptName} (${sig.strikeLabel})`;

    const fullMessage =
      `[${sig.signalType}] ${sig.callPut} ${sig.scriptName} | ${expTag} | Strike: ${sig.strikeLabel} | Lot: ${sig.lotSize} | ` +
      `Entry: ₹${sig.entry} | Target-1: ₹${sig.target1} | Target-2: ₹${sig.target2} | SL: ₹${sig.sl} | ` +
      `Chance: ${sig.chancePct}% | Suggestion: ${sig.suggestion}`;

    const entry: MassageEntry = {
      id: `MSG-${crypto.randomUUID().slice(0, 8)}`,
      istDateKey: ist.dateKey,
      date: ist.ddMmYyyy,
      time: ist.time12,
      signalType: sig.signalType,
      createdAt: nowMs,
      kind,
      scriptId: sig.scriptId,
      scriptName: sig.scriptName,
      segment: sig.segment,
      callPut: sig.callPut,
      expDate: sig.expDate,
      expiryKind: sig.expiryKind,
      strikeLabel: sig.strikeLabel,
      title,
      fullMessage,
      signalSnapshot: structuredClone(sig),
    };

    this.store.massages.unshift(entry);
    this.store.massages = this.store.massages.slice(0, 200);
    if (broadcast) {
      saveStore(this.store);
      this.emitEvent({ type: 'NEW_MASSAGE', massage: entry });
    }
  }

  public togglePin(signalId: string): TradeSignal | null {
    const found = this.store.openSignals.find((s) => s.id === signalId);
    if (!found) return null;
    found.pinned = !found.pinned;
    saveStore(this.store);
    this.emitEvent({ type: 'SIGNAL_UPDATED', signal: found });
    return found;
  }

  public manualCloseSignal(signalId: string, _outcome?: 'TGT1' | 'EXIT'): TradeSignal | null {
    // Enforce strict Tips Tab rule: open positions stay in Tips Tab until Tgt -2 Achieve or SL Hit!
    const found = this.store.openSignals.find((s) => s.id === signalId);
    if (!found) return null;
    if (found.liveRate < found.target2 && found.liveRate > found.sl) {
      return null;
    }
    const idx = this.store.openSignals.findIndex((s) => s.id === signalId);
    if (idx === -1) return null;
    const sig = this.store.openSignals[idx];
    const nowMs = Date.now();
    const state = this.market.getState(sig.scriptId);
    const latestBar = state?.bars[state.bars.length - 1];

    sig.closedAt = nowMs;
    sig.exitCandleTime = latestBar?.time ?? Math.floor(nowMs / 1000);
    sig.exitCandlePrice = state?.price ?? sig.underlyingLivePrice;

    if (sig.liveRate >= sig.target2) {
      sig.result = 'Tgt -2 Achieve';
      sig.liveRate = sig.target2;
      sig.pnl = Math.round((sig.target2 - sig.entry) * sig.lotSize);
      sig.t2HitCandleTime = sig.exitCandleTime;
      sig.t2HitCandlePrice = sig.exitCandlePrice;
      sig.suggestion = 'Tgt-2 Achieved • Full Trend Captured';
    } else {
      sig.result = 'SL Hit';
      sig.liveRate = sig.sl;
      sig.pnl = Math.round((sig.sl - sig.entry) * sig.lotSize);
      sig.slHitCandleTime = sig.exitCandleTime;
      sig.slHitCandlePrice = sig.exitCandlePrice;
      sig.suggestion = 'SL Hit • Closed';
    }

    this.store.openSignals.splice(idx, 1);
    this.store.contractOverSignals.unshift(sig);
    recordClosedSignalInLifetime(sig);
    this.recordMassageFromSignal(
      sig.result === 'SL Hit' ? 'SL_HIT' : 'TARGET_HIT',
      sig,
      nowMs,
      true
    );
    saveStore(this.store);

    this.emitEvent({
      type: 'SIGNAL_CLOSED',
      signal: sig,
      alertTitle: `${sig.result} • ${sig.scriptName}`,
      alertMessage: `Closed at ₹${sig.liveRate} (P/L ₹${sig.pnl})`,
    });
    return sig;
  }

  public getSortedOpenSignals(): TradeSignal[] {
    return sortTipsSignals(this.store.openSignals.filter(isOpenForTipsTab));
  }

  public computeBreadth(): HeavyweightBreadth[] {
    const settings = this.getSettings();
    const groups: ('NIFTY50' | 'BANKNIFTY')[] = ['NIFTY50', 'BANKNIFTY'];

    return groups.map((indexId) => {
      const members = settings.scripts.filter((s) =>
        s.isHeavyweightFor?.includes(indexId)
      );
      let bullishCount = 0;
      let bearishCount = 0;
      const stocks = members.map((m) => {
        const st = this.market.getState(m.id);
        if (!st || st.bars.length === 0) {
          return { id: m.id, price: 0, changePct: 0, aboveVwap: true };
        }
        const optBars = this.market.synthesizeOptionBars(st.bars, st.price, 'CE', m);
        const { snapshot } = analyzeScriptIndicators(m, st.bars, optBars, settings);
        const changePct = st.prevClose > 0 ? ((st.price - st.prevClose) / st.prevClose) * 100 : 0;
        const aboveVwap = st.price >= snapshot.vwap;
        if (changePct >= 0 && aboveVwap) bullishCount += 1;
        else if (changePct < 0 && !aboveVwap) bearishCount += 1;
        return {
          id: m.id,
          price: st.price,
          changePct: Math.round(changePct * 100) / 100,
          aboveVwap,
        };
      });

      const bias =
        bullishCount >= Math.ceil(members.length * 0.65)
          ? 'BULLISH'
          : bearishCount >= Math.ceil(members.length * 0.65)
            ? 'BEARISH'
            : 'MIXED';

      return {
        indexId,
        bullishCount,
        bearishCount,
        total: members.length,
        bias,
        stocks,
      };
    });
  }

  public computeMcxStatus(nowMs = Date.now()): McxSessionStatus {
    const cfg = this.getSettings().mcx;
    const ist = getIstParts(nowMs);
    const parseHHMM = (s: string) => {
      const [h, m] = s.split(':').map(Number);
      return (h || 0) * 60 + (m || 0);
    };
    const startMin = parseHHMM(cfg.primeHoursStart);
    const endMin = parseHHMM(cfg.primeHoursEnd);
    const isPrimeHours = ist.minutesOfDay >= startMin && ist.minutesOfDay <= endMin;
    const isLowVolumeHours = ist.minutesOfDay >= 9 * 60 && ist.minutesOfDay < 16 * 60 + 30;

    let isUsDataAlertActive = false;
    let usDataAlertMessage: string | null = null;
    let nextUsDataTime: string | null = null;

    for (const tStr of cfg.usDataAlertTimes) {
      const targetMin = parseHHMM(tStr);
      const diff = targetMin - ist.minutesOfDay;
      if (diff >= -2 && diff <= cfg.usDataBlockMinutesBefore) {
        isUsDataAlertActive = true;
        usDataAlertMessage = `US Data Alert (${tStr} IST): Avoid new MCX trades ${cfg.usDataBlockMinutesBefore}m prior to CPI/NFP/Fed volatility spike`;
      }
      if (diff > 0 && (!nextUsDataTime || diff < parseHHMM(nextUsDataTime) - ist.minutesOfDay)) {
        nextUsDataTime = tStr;
      }
    }

    return {
      isPrimeHours,
      isLowVolumeHours,
      isUsDataAlertActive,
      usDataAlertMessage,
      nextUsDataTime,
    };
  }

  public getTickerQuotes(nowMs = Date.now()): TickerQuote[] {
    const settings = this.getSettings();
    const quotes: TickerQuote[] = [];

    for (const script of settings.scripts) {
      if (!script.enabled) continue;
      const st = this.market.getState(script.id);
      if (!st || st.bars.length === 0) continue;

      const atmStrike = this.market.getAtmStrike(st.price, script);
      const atmCePrice = this.market.computeOptionPrice(st.price, atmStrike, 'CE', script, nowMs);
      const atmPePrice = this.market.computeOptionPrice(st.price, atmStrike, 'PE', script, nowMs);

      const optBars = this.market.synthesizeOptionBars(st.bars, atmStrike, 'CE', script);
      const { snapshot } = analyzeScriptIndicators(script, st.bars, optBars, settings);
      const exp = computeExpiryForScript(
        script,
        nowMs,
        settings.stocks.expiryRollDaysBefore,
        { overrideExpDate: this.market.getOfficialOptionExpiry(script.id) }
      );

      const change = st.price - st.prevClose;
      const changePct = st.prevClose > 0 ? (change / st.prevClose) * 100 : 0;

      quotes.push({
        id: script.id,
        displayName: script.displayName,
        segment: script.segment,
        isTopIndex: Boolean(script.isTopIndex),
        price: st.price,
        prevClose: st.prevClose,
        change: Math.round(change * 100) / 100,
        changePct: Math.round(changePct * 100) / 100,
        atmStrike,
        atmCePrice,
        atmPePrice,
        superTrendDir: snapshot.superTrendDir,
        adx: Math.round(snapshot.adx * 10) / 10,
        rsi: Math.round(snapshot.rsi * 10) / 10,
        vwap: Math.round(snapshot.vwap * 100) / 100,
        vwapLabel: snapshot.vwapLabel,
        dayHigh: st.dayHigh,
        dayLow: st.dayLow,
        isTodayExpiry: exp.isTodayExpiry,
        expDate: exp.expDate,
        expiryKind: exp.expiryKind,
        isMarketOpen: this.market.isMarketOpen(script, nowMs),
        lastUpdateMs: nowMs,
        currency: script.currency ?? 'INR',
        isReferenceOnly: Boolean(script.isReferenceOnly),
        quoteUnit: script.quoteUnit,
        usdInr: script.segment === 'COMEX' ? Math.round(this.market.getUsdInr() * 100) / 100 : undefined,
        sourceTag: this.market.getSourceTag(script),
      });
    }
    return quotes;
  }

  public getChartSeriesForScript(
    scriptId: string,
    strike?: number,
    side: OptionSide = 'CE'
  ): ChartIndicatorSeries | null {
    const st = this.market.getState(scriptId);
    if (!st) return null;
    const settings = this.getSettings();
    const chosenStrike = strike ?? this.market.getAtmStrike(st.price, st.script);
    const optBars = this.market.synthesizeOptionBars(st.bars, chosenStrike, side, st.script);
    const { series } = analyzeScriptIndicators(st.script, st.bars, optBars, settings);
    return series;
  }

  public getAccuracy(): AccuracyMetrics {
    return computeAccuracyMetrics(this.store);
  }

  public getAccuracyByType(signalType: IndicatorEngineType): AccuracyMetrics {
    return computeAccuracyMetricsByType(this.store, signalType);
  }

  public getDashboardSnapshot(nowMs = Date.now()): DashboardSnapshot {
    deduplicateStoreSignals(this.store);
    purgeExpiredContractOver(
      this.store,
      this.getSettings().execution.contractOverRetentionDays,
      nowMs
    );
    purgeOldMassages(this.store, nowMs);
    syncAllClosedToLifetime(this.store);
    return {
      tickers: this.getTickerQuotes(nowMs),
      openSignals: this.getSortedOpenSignals(),
      contractOverSignals: [...this.store.contractOverSignals]
        .filter((s) => isContractOverResult(s.result))
        .sort((a, b) => (b.closedAt ?? b.createdAt) - (a.closedAt ?? a.createdAt)),
      dailyPositions: buildDailyPositions(this.store),
      massages: [...this.store.massages].sort((a, b) => b.createdAt - a.createdAt),
      accuracy: this.getAccuracy(),
      accuracyInd1: this.getAccuracyByType("Rahul's Ind 1"),
      accuracyInd2: this.getAccuracyByType("Rahul's Ind 2"),
      breadth: this.computeBreadth(),
      mcxStatus: this.computeMcxStatus(nowMs),
      tradingStatus: getTradingSessionStatus(nowMs),
      optionDepth: this.market.getAllOptionDepth5(nowMs),
      lifetimeBest: getLifetimeBestSummary(),
      settings: this.getSettings(),
      feedMode: this.getSettings().execution.feedMode,
      serverTimeMs: nowMs,
      dataSourceLabel: this.market.getSourceStatusLabel(nowMs),
    };
  }

  private roundOpt(v: number, script: ScriptConfig): number {
    return script.segment === 'MCX'
      ? Math.round(v)
      : Math.round(v * 20) / 20; // nearest ₹0.05 NSE/BSE option tick!
  }
}

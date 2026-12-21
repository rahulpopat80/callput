import {
  ModuleSettings,
  OHLCVBar,
  OptionDepth5Summary,
  OptionDepthBucket,
  OptionSide,
  ScriptConfig,
  UniversalSearchItem,
} from '../shared/types.ts';
import { computeExpiryForScript, getIstParts } from './indicators.ts';
import { getHolidayInfo } from './marketHours.ts';
import { isDdMmmYyyyTradingDay } from '../shared/marketHolidays.ts';

interface YahooMeta {
  regularMarketPrice?: number;
  chartPreviousClose?: number;
  previousClose?: number;
}

interface McxWatchRow {
  Symbol: string;
  ExpiryDate: string;
  Open: number;
  Low: number;
  LTP: number;
  High: number;
  PreviousClose: number;
  Volume: number;
  OpenInterest?: number;
  InstrumentName: string;
  StrikePrice: number;
  OptionType: string;
}

export interface ScriptMarketState {
  script: ScriptConfig;
  bars: OHLCVBar[];
  price: number;
  anchorPrice: number;
  prevClose: number;
  dayHigh: number;
  dayLow: number;
  officialOptionExpiry?: string;
  lastExchangeSyncMs: number;
  trendBias: number;
  simBarStartMs: number;
}

const BROWSER_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0.0.0 Safari/537.36';

const MONTHS_UPPER = [
  'JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN',
  'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC',
];

const GROWW_OC_SLUGS: Record<string, string> = {
  NIFTY50: 'nifty',
  BANKNIFTY: 'nifty-bank',
  SENSEX: 'sp-bse-sensex',
  RELIANCE: 'reliance-industries-ltd',
  HDFCBANK: 'hdfc-bank-ltd',
  ICICIBANK: 'icici-bank-ltd',
  INFY: 'infosys-ltd',
  SBIN: 'state-bank-of-india',
  KOTAKBANK: 'kotak-mahindra-bank-ltd',
  LT: 'larsen-toubro-ltd',
  TRENT: 'trent-ltd',
  HCLTECH: 'hcl-technologies-ltd',
};

const MCX_YAHOO_PROXY: Record<string, string> = {
  GOLD: 'GC=F',
  GOLDM: 'GC=F',
  GOLDTEN: 'GC=F',
  GOLDGUINEA: 'GC=F',
  GOLDPETAL: 'GC=F',
  SILVER: 'SI=F',
  SILVERM: 'SI=F',
  SILVERMIC: 'SI=F',
  CRUDEOIL: 'CL=F',
  CRUDEOILM: 'CL=F',
  NATURALGAS: 'NG=F',
  NATGASMINI: 'NG=F',
  COPPER: 'HG=F',
  ALUMINIUM: 'ALI=F',
  ALUMINI: 'ALI=F',
  ZINC: 'ZNC=F',
  ZINCMINI: 'ZNC=F',
};

function ddMmmYyyyToIso(d: string): string | undefined {
  const m = /^(\d{2})([A-Z]{3})(\d{4})$/.exec(d.trim().toUpperCase());
  if (!m) return undefined;
  const idx = MONTHS_UPPER.indexOf(m[2]);
  if (idx < 0) return undefined;
  return `${m[3]}-${String(idx + 1).padStart(2, '0')}-${m[1]}`;
}

function isoToDdMmmYyyy(iso: string): string | undefined {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso.trim());
  if (!m) return undefined;
  const monthIdx = Number(m[2]) - 1;
  if (monthIdx < 0 || monthIdx > 11) return undefined;
  return `${m[3]}${MONTHS_UPPER[monthIdx]}${m[1]}`;
}

export class MarketDataManager {
  private states = new Map<string, ScriptMarketState>();
  // Official Exchange Live Option LTPs: key = `${symbol}_${strike}_${side}`
  private liveOptionLtpMap = new Map<string, number>();
  // Official Exchange Live Option Chain Stats (Volume + OI per strike)
  private liveOptionStatsMap = new Map<
    string,
    Map<number, { ceVol: number; ceOi: number; peVol: number; peOi: number }>
  >();
  private officialExpiryMap = new Map<string, string>();
  private liveOptionLtpUpdatedMs = new Map<string, number>();
  private mcxCatalogRows: McxWatchRow[] = [];
  private mcxScaleFactor = new Map<string, number>();
  private swissquoteRatio = new Map<'GOLDM' | 'SILVERM', number>();
  private swissquoteSpotUsd = new Map<'GOLDM' | 'SILVERM', number>();
  private growwLastSyncByScript = new Map<string, number>();
  private mcxFutExpiryIso = new Map<'GOLDM' | 'SILVERM', string>([
    ['GOLDM', '2027-01-05'],
    ['SILVERM', '2027-02-26'],
  ]);
  private mcxOptExpiryIso = new Map<'GOLDM' | 'SILVERM', string>();
  private lastMcxOptDiscoveryMs = 0;
  private lastMcxOptQuoteSyncMs = 0;
  private openSignalStrikesProvider: () => Array<{ scriptId: string; strike: number; side: OptionSide }> = () => [];
  private yahooDailyChangePct = new Map<'XAUUSD' | 'XAGUSD', number>();
  private lastStockOcSyncMs = 0;
  private usdInr = 92.3;

  private isMcxOnline = false;
  private isMoneycontrolOnline = false;
  private isSwissquoteOnline = false;
  private isGrowwOnline = false;
  private hasSensexOfficialSync = false;

  private swissquoteTimer: NodeJS.Timeout | null = null;
  private exchangeSyncTimer: NodeJS.Timeout | null = null;
  private slowBarsTimer: NodeJS.Timeout | null = null;

  private sqInFlight = false;
  private exchangeInFlight = false;

  constructor(private getSettings: () => ModuleSettings) {}

  private lastOnDemandQuoteMs = 0;
  private lastOnDemandBarsMs = 0;

  public async init(startBackgroundTimers = true): Promise<void> {
    // Seed Swissquote XAU/USD & XAG/USD spot BEFORE Yahoo GC=F / SI=F bars so basis scales cleanly
    await this.pollSwissquoteAndParity().catch(() => {});
    await this.syncHistoricalYahooBars().catch(() => {});
    await this.syncOfficialExchangeQuotes(true).catch(() => {});

    const now = Date.now();
    this.lastOnDemandQuoteMs = now;
    this.lastOnDemandBarsMs = now;

    if (!startBackgroundTimers) return;

    // Exact 5 Hz (200ms) real-time Swissquote XAU/USD & XAG/USD live tick stream
    this.swissquoteTimer = setInterval(() => {
      void this.pollSwissquoteAndParity();
    }, 200);

    // Exact 5 Hz (200ms) official exchange poll (Groww indices/stocks, Moneycontrol MCX, MCX India option chain)
    this.exchangeSyncTimer = setInterval(() => {
      void this.syncOfficialExchangeQuotes(false);
    }, 200);

    // Refresh 5-min historical candle buffers from Yahoo query1/query2 every 30s
    this.slowBarsTimer = setInterval(() => {
      void this.syncHistoricalYahooBars();
    }, 30000);
  }

  public async refreshLiveOnDemand(nowMs = Date.now()): Promise<void> {
    const tasks: Promise<unknown>[] = [];
    if (nowMs - this.lastOnDemandQuoteMs >= 200) {
      this.lastOnDemandQuoteMs = nowMs;
      tasks.push(this.pollSwissquoteAndParity(), this.syncOfficialExchangeQuotes(false));
    }
    if (nowMs - this.lastOnDemandBarsMs >= 30000) {
      this.lastOnDemandBarsMs = nowMs;
      tasks.push(this.syncHistoricalYahooBars());
    }
    if (tasks.length > 0) {
      await Promise.allSettled(tasks);
    }
  }

  public stop(): void {
    if (this.swissquoteTimer) clearInterval(this.swissquoteTimer);
    if (this.exchangeSyncTimer) clearInterval(this.exchangeSyncTimer);
    if (this.slowBarsTimer) clearInterval(this.slowBarsTimer);
    this.swissquoteTimer = null;
    this.exchangeSyncTimer = null;
    this.slowBarsTimer = null;
  }

  public isMarketOpen(script: ScriptConfig, nowMs = Date.now()): boolean {
    if (this.getSettings().execution.feedMode === 'ACTIVE_SIMULATOR') {
      return true;
    }
    const ist = getIstParts(nowMs);
    if (script.segment === 'COMEX') {
      // International XAU/USD & XAG/USD spot: open Mon 03:30 IST through Sat 03:30 IST
      if (ist.weekday === 0) return false;
      if (ist.weekday === 6) return ist.minutesOfDay < 3 * 60 + 30;
      if (ist.weekday === 1) return ist.minutesOfDay >= 3 * 60 + 30;
      return true;
    }
    if (ist.weekday === 0 || ist.weekday === 6) return false;
    const holiday = getHolidayInfo(nowMs);
    if (holiday.isHoliday) return false;
    if (script.segment === 'MCX') {
      return ist.minutesOfDay >= 9 * 60 && ist.minutesOfDay <= 23 * 60 + 55;
    }
    return ist.minutesOfDay >= 9 * 60 + 15 && ist.minutesOfDay <= 15 * 60 + 30;
  }

  public getUsdInr(): number {
    return this.usdInr;
  }

  public getSourceTag(script: ScriptConfig): string {
    if (script.segment === 'COMEX') {
      return this.isSwissquoteOnline ? 'Swissquote+Yahoo' : 'Yahoo GC=F/SI=F';
    }
    if (script.segment === 'MCX') {
      return this.isMoneycontrolOnline
        ? `MCX/MC${this.isSwissquoteOnline ? '+SQ' : ''}`
        : `MCX${this.isSwissquoteOnline ? '+SQ' : ''}`;
    }
    return (this.growwLastSyncByScript.get(script.id) ?? 0) > 0 ? 'Groww' : 'NSE/BSE/TV';
  }

  public getSourceStatusLabel(nowMs = Date.now()): string {
    if (this.getSettings().execution.feedMode === 'ACTIVE_SIMULATOR') {
      return 'Simulator Testing Mode (4–5 Hz Active Stream)';
    }
    const nseOpen = this.isMarketOpen(
      {
        id: 'NIFTY50',
        displayName: 'NIFTY50',
        yahooSymbol: '^NSEI',
        segment: 'INDEX',
        lotSize: 65,
        strikeStep: 50,
        expiryType: 'WEEKLY',
        expiryWeekday: 2,
        enabled: true,
        decimals: 2,
      },
      nowMs
    );
    const mcxOpen = this.isMarketOpen(
      {
        id: 'GOLDM',
        displayName: 'GOLD MINI',
        yahooSymbol: 'GC=F',
        segment: 'MCX',
        lotSize: 10,
        strikeStep: 100,
        expiryType: 'MONTHLY',
        expiryWeekday: 5,
        enabled: true,
        decimals: 0,
      },
      nowMs
    );
    const holiday = getHolidayInfo(nowMs);
    const holidayTag = holiday.isHoliday ? ` • HOLIDAY: ${holiday.holidayName}` : '';
    const feeds = [
      nseOpen
        ? `${this.isGrowwOnline ? 'Groww PRIMARY' : 'NSE/BSE'} LIVE (5 Hz)`
        : `${holiday.isHoliday ? 'NSE/BSE Holiday' : this.isGrowwOnline ? 'Groww Close' : 'NSE/BSE Closed'}`,
      mcxOpen
        ? `MCX${this.isMoneycontrolOnline ? '+MC' : ''}${this.isSwissquoteOnline ? '+Swissquote 5Hz' : ''} LIVE`
        : holiday.isHoliday
          ? 'MCX Holiday'
          : 'MCX Closed',
      this.isSwissquoteOnline ? 'USD Spot Swissquote+Yahoo LIVE' : 'Yahoo GC=F/SI=F',
    ];
    return `Public Feeds (${feeds.join(' • ')})${holidayTag}`;
  }

  public getState(scriptId: string): ScriptMarketState | undefined {
    return this.states.get(scriptId);
  }

  public getAllStates(): ScriptMarketState[] {
    return Array.from(this.states.values());
  }

  public setOpenSignalStrikesProvider(
    fn: () => Array<{ scriptId: string; strike: number; side: OptionSide }>
  ): void {
    this.openSignalStrikesProvider = fn;
  }

  public getOfficialOptionExpiry(scriptId: string): string | undefined {
    const exp = this.officialExpiryMap.get(scriptId);
    if (!exp || !isDdMmmYyyyTradingDay(exp)) return undefined;
    return exp;
  }

  public getVerifiedOptionLtp(
    scriptId: string,
    strike: number,
    side: OptionSide
  ): number | undefined {
    const ltp = this.liveOptionLtpMap.get(`${scriptId}_${strike}_${side}`);
    return typeof ltp === 'number' && Number.isFinite(ltp) && ltp > 0 ? ltp : undefined;
  }

  public getVerifiedOptionContract(
    scriptId: string,
    strike: number,
    side: OptionSide
  ): { ltp?: number; expDate?: string; isVerified: boolean } {
    const expDate = this.getOfficialOptionExpiry(scriptId);
    const ltp = this.getVerifiedOptionLtp(scriptId, strike, side);
    return {
      ltp,
      expDate,
      isVerified: Boolean(expDate && ltp && ltp > 0),
    };
  }

  private async fetchYahooChart(
    symbol: string,
    range = '5d',
    interval = '5m'
  ): Promise<{ meta: YahooMeta; bars: OHLCVBar[] } | null> {
    const hosts = ['query1.finance.yahoo.com', 'query2.finance.yahoo.com'];
    for (const host of hosts) {
      try {
        const url = `https://${host}/v8/finance/chart/${encodeURIComponent(
          symbol
        )}?interval=${interval}&range=${range}`;
        const res = await fetch(url, {
          headers: { 'User-Agent': BROWSER_UA },
          signal: AbortSignal.timeout(5500),
        });
        if (!res.ok) continue;
        const json = (await res.json()) as {
          chart?: {
            result?: Array<{
              meta?: YahooMeta;
              timestamp?: number[];
              indicators?: {
                quote?: Array<{
                  open?: Array<number | null>;
                  high?: Array<number | null>;
                  low?: Array<number | null>;
                  close?: Array<number | null>;
                  volume?: Array<number | null>;
                }>;
              };
            }>;
          };
        };
        const result = json?.chart?.result?.[0];
        if (!result || !result.timestamp) continue;

        const meta = result.meta ?? {};
        const quote = result.indicators?.quote?.[0] ?? {};
        const ts = result.timestamp;
        const opens = quote.open ?? [];
        const highs = quote.high ?? [];
        const lows = quote.low ?? [];
        const closes = quote.close ?? [];
        const volumes = quote.volume ?? [];

        const dedup = new Map<number, OHLCVBar>();
        let lastValidClose = meta.chartPreviousClose ?? 0;

        for (let i = 0; i < ts.length; i++) {
          const t = ts[i];
          const c = closes[i];
          const o = opens[i];
          const h = highs[i];
          const l = lows[i];
          if (t == null || c == null || !Number.isFinite(c)) continue;
          const closeVal = c;
          const openVal = o != null && Number.isFinite(o) ? o : lastValidClose || closeVal;
          const highVal =
            h != null && Number.isFinite(h) ? Math.max(h, openVal, closeVal) : Math.max(openVal, closeVal);
          const lowVal =
            l != null && Number.isFinite(l) ? Math.min(l, openVal, closeVal) : Math.min(openVal, closeVal);
          const volVal = volumes[i] != null && Number.isFinite(volumes[i]!) ? Math.max(0, volumes[i]!) : 0;

          dedup.set(t, {
            time: t,
            open: openVal,
            high: highVal,
            low: lowVal,
            close: closeVal,
            volume: volVal,
          });
          lastValidClose = closeVal;
        }

        const bars = Array.from(dedup.values()).sort((a, b) => a.time - b.time);
        if (bars.length > 0) return { meta, bars };
      } catch {
        // try backup host query2
      }
    }
    return null;
  }

  private async syncHistoricalYahooBars(): Promise<void> {
    const settings = this.getSettings();
    const isSim = settings.execution.feedMode === 'ACTIVE_SIMULATOR';

    // Update USDINR parity from Yahoo INR=X or TradingView FX_IDC:USDINR
    const fx = await this.fetchYahooChart('INR=X', '1d', '5m');
    if (fx?.meta?.regularMarketPrice) {
      this.usdInr = fx.meta.regularMarketPrice;
    }

    await Promise.all(
      settings.scripts
        .filter((s) => s.enabled)
        .map(async (script) => {
          const existing = this.states.get(script.id);
          if (isSim && existing && existing.bars.length > 30) {
            existing.script = script;
            return;
          }

          const data = await this.fetchYahooChart(script.yahooSymbol, '5d', '5m');
          if (!data) {
            if (!existing) this.initFallbackState(script);
            return;
          }

          const yahooSpot = data.meta.regularMarketPrice ?? data.bars[data.bars.length - 1].close;
          const yahooPrevRaw = data.meta.previousClose ?? data.meta.chartPreviousClose ?? yahooSpot;
          if ((script.id === 'XAUUSD' || script.id === 'XAGUSD') && yahooPrevRaw > 0) {
            this.yahooDailyChangePct.set(script.id, (yahooSpot - yahooPrevRaw) / yahooPrevRaw);
          }

          let scale = 1;
          if (script.segment === 'COMEX') {
            const sqKey = script.id === 'XAUUSD' ? 'GOLDM' : 'SILVERM';
            const sqSpot = this.swissquoteSpotUsd.get(sqKey);
            scale = sqSpot && yahooSpot > 0 ? sqSpot / yahooSpot : 1;
          } else if (script.segment === 'MCX') {
            scale = this.mcxScaleFactor.get(script.id) ?? (script.id === 'GOLDM' ? 34.1 : 3560.0);
          }

          const scaledBars = data.bars.map((b) => ({
            time: b.time,
            open: this.roundPrice(b.open * scale, script.decimals),
            high: this.roundPrice(b.high * scale, script.decimals),
            low: this.roundPrice(b.low * scale, script.decimals),
            close: this.roundPrice(b.close * scale, script.decimals),
            volume:
              b.volume > 0 ? b.volume : script.segment === 'MCX' || script.segment === 'COMEX' ? 850 : 0,
          }));

          const spot = this.roundPrice(yahooSpot * scale, script.decimals);
          const lastDayKey = getIstParts(scaledBars[scaledBars.length - 1].time * 1000).dateKey;
          const prevDayBars = scaledBars.filter(
            (b) => getIstParts(b.time * 1000).dateKey < lastDayKey
          );
          const prevClose =
            script.segment === 'COMEX' && yahooPrevRaw > 0
              ? this.roundPrice(yahooPrevRaw * scale, script.decimals)
              : prevDayBars.length > 0
                ? prevDayBars[prevDayBars.length - 1].close
                : this.roundPrice(yahooPrevRaw * scale, script.decimals);

          const todayBars = scaledBars.filter(
            (b) => getIstParts(b.time * 1000).dateKey === lastDayKey
          );
          const dayHigh = todayBars.length > 0 ? Math.max(...todayBars.map((b) => b.high)) : spot;
          const dayLow = todayBars.length > 0 ? Math.min(...todayBars.map((b) => b.low)) : spot;

          if (!existing) {
            this.states.set(script.id, {
              script,
              bars: scaledBars,
              price: spot,
              anchorPrice: spot,
              prevClose,
              dayHigh,
              dayLow,
              lastExchangeSyncMs: Date.now(),
              trendBias: 1,
              simBarStartMs: Date.now(),
            });
          } else {
            existing.script = script;
            const barMap = new Map<number, OHLCVBar>();
            for (const b of scaledBars) barMap.set(b.time, b);
            const latestExisting = existing.bars[existing.bars.length - 1];
            const latestYahoo = scaledBars[scaledBars.length - 1];
            if (latestExisting && latestYahoo && latestExisting.time >= latestYahoo.time) {
              barMap.set(latestExisting.time, latestExisting);
            }
            existing.bars = Array.from(barMap.values()).sort((a, b) => a.time - b.time);
          }
        })
    );
  }

  /**
   * High-frequency 220ms (4-5x/sec) Swissquote XAU/USD & XAG/USD live spot stream
   * mapped smoothly onto official MCX Gold Mini & Silver Mini INR prices.
   */
  private async pollSwissquoteAndParity(): Promise<void> {
    if (this.sqInFlight) return;
    const settings = this.getSettings();
    if (settings.execution.feedMode === 'ACTIVE_SIMULATOR') return;
    const goldCfg = settings.scripts.find((s) => s.id === 'GOLDM');
    const silverCfg = settings.scripts.find((s) => s.id === 'SILVERM');
    const xauCfg = settings.scripts.find((s) => s.id === 'XAUUSD');
    const xagCfg = settings.scripts.find((s) => s.id === 'XAGUSD');
    const nowMs = Date.now();
    const mcxOpen =
      (goldCfg ? this.isMarketOpen(goldCfg, nowMs) : false) ||
      (silverCfg ? this.isMarketOpen(silverCfg, nowMs) : false);
    const comexOpen =
      (xauCfg ? this.isMarketOpen(xauCfg, nowMs) : false) ||
      (xagCfg ? this.isMarketOpen(xagCfg, nowMs) : false);
    if (!mcxOpen && !comexOpen) {
      return;
    }

    this.sqInFlight = true;
    try {
      const fetchSq = async (metal: 'XAU' | 'XAG'): Promise<number | null> => {
        try {
          const r = await fetch(
            `https://forex-data-feed.swissquote.com/public-quotes/bboquotes/instrument/${metal}/USD`,
            { signal: AbortSignal.timeout(900) }
          );
          if (!r.ok) return null;
          const j = (await r.json()) as Array<{
            spreadProfilePrices?: Array<{ bid?: number; ask?: number }>;
          }>;
          const p = j?.[0]?.spreadProfilePrices?.[0];
          if (p && p.bid && p.ask) return (p.bid + p.ask) / 2;
        } catch {
          // ignore transient timeouts on sub-second poll
        }
        return null;
      };

      const [xauMid, xagMid] = await Promise.all([fetchSq('XAU'), fetchSq('XAG')]);

      if (xauMid && xauMid > 0) {
        this.isSwissquoteOnline = true;
        this.swissquoteSpotUsd.set('GOLDM', xauMid);
        // 1. Update live GOLD ($ USD) reference box directly from Swissquote XAU/USD
        const xauSt = this.states.get('XAUUSD');
        if (xauSt && comexOpen) {
          const roundedUsd = this.roundPrice(xauMid, xauSt.script.decimals);
          xauSt.price = roundedUsd;
          xauSt.anchorPrice = roundedUsd;
          const pct = this.yahooDailyChangePct.get('XAUUSD');
          if (pct !== undefined && Math.abs(pct) < 0.25 && (!xauSt.prevClose || xauSt.prevClose <= 0)) {
            xauSt.prevClose = this.roundPrice(roundedUsd / (1 + pct), xauSt.script.decimals);
          }
          if (roundedUsd > xauSt.dayHigh) xauSt.dayHigh = roundedUsd;
          if (roundedUsd < xauSt.dayLow) xauSt.dayLow = roundedUsd;
          xauSt.lastExchangeSyncMs = nowMs;
          this.applyLivePriceToBar(xauSt, roundedUsd, nowMs);
        }
        // 2. Map live Swissquote delta smoothly onto Moneycontrol/MCX Gold Mini INR
        const st = this.states.get('GOLDM');
        if (st && mcxOpen) {
          const ratio =
            this.swissquoteRatio.get('GOLDM') ??
            (st.anchorPrice > 0 ? st.anchorPrice / xauMid : (10 / 31.1034768) * this.usdInr * 1.07);
          const liveInr = Math.round(xauMid * ratio);
          st.price = liveInr;
          if (liveInr > st.dayHigh) st.dayHigh = liveInr;
          if (liveInr < st.dayLow) st.dayLow = liveInr;
          st.lastExchangeSyncMs = nowMs;
          this.applyLivePriceToBar(st, liveInr, nowMs);
        }
      }

      if (xagMid && xagMid > 0) {
        this.isSwissquoteOnline = true;
        this.swissquoteSpotUsd.set('SILVERM', xagMid);
        // 1. Update live SILVER ($ USD) reference box directly from Swissquote XAG/USD
        const xagSt = this.states.get('XAGUSD');
        if (xagSt && comexOpen) {
          const roundedUsd = this.roundPrice(xagMid, xagSt.script.decimals);
          xagSt.price = roundedUsd;
          xagSt.anchorPrice = roundedUsd;
          const pct = this.yahooDailyChangePct.get('XAGUSD');
          if (pct !== undefined && Math.abs(pct) < 0.25 && (!xagSt.prevClose || xagSt.prevClose <= 0)) {
            xagSt.prevClose = this.roundPrice(roundedUsd / (1 + pct), xagSt.script.decimals);
          }
          if (roundedUsd > xagSt.dayHigh) xagSt.dayHigh = roundedUsd;
          if (roundedUsd < xagSt.dayLow) xagSt.dayLow = roundedUsd;
          xagSt.lastExchangeSyncMs = nowMs;
          this.applyLivePriceToBar(xagSt, roundedUsd, nowMs);
        }
        // 2. Map live Swissquote delta smoothly onto Moneycontrol/MCX Silver Mini INR
        const st = this.states.get('SILVERM');
        if (st && mcxOpen) {
          const ratio =
            this.swissquoteRatio.get('SILVERM') ??
            (st.anchorPrice > 0 ? st.anchorPrice / xagMid : (1000 / 31.1034768) * this.usdInr * 1.085);
          const liveInr = Math.round(xagMid * ratio);
          st.price = liveInr;
          if (liveInr > st.dayHigh) st.dayHigh = liveInr;
          if (liveInr < st.dayLow) st.dayLow = liveInr;
          st.lastExchangeSyncMs = nowMs;
          this.applyLivePriceToBar(st, liveInr, nowMs);
        }
      }
    } finally {
      this.sqInFlight = false;
    }
  }

  private async syncOfficialExchangeQuotes(forceAll: boolean): Promise<void> {
    if (this.exchangeInFlight) return;
    const settings = this.getSettings();
    if (settings.execution.feedMode === 'ACTIVE_SIMULATOR') return;

    this.exchangeInFlight = true;
    const nowMs = Date.now();
    try {
      const nseOpen = forceAll || !this.hasSensexOfficialSync || this.isMarketOpen(settings.scripts[1], nowMs);
      const mcxOpen = forceAll || this.isMarketOpen(settings.scripts[3], nowMs);

      const tasks: Promise<void>[] = [];
      if (mcxOpen) {
        tasks.push(this.syncMcxAndComexQuotes(nowMs));
        tasks.push(this.syncMcxOfficialExpiriesAndOptions(nowMs, forceAll));
      }
      if (nseOpen) tasks.push(this.syncGrowwNseBseTradingView(nowMs));

      await Promise.all(tasks);
    } finally {
      this.exchangeInFlight = false;
    }
  }

  /**
   * Auto-discovers real current-month MCX option expiries (Groww search API, zero hardcoding)
   * and fetches real live MCX option strike LTP, OI, and Volume from Moneycontrol
   * because mcxindia.com blocks cloud/Vercel IPs with Akamai HTTP 403.
   */
  private async syncMcxOfficialExpiriesAndOptions(nowMs: number, force = false): Promise<void> {
    const todayIstIso = getIstParts(nowMs).dateKey;
    const mcxs: Array<'GOLDM' | 'SILVERM'> = ['GOLDM', 'SILVERM'];

    // 1. Discover exact active non-expired MCX option expiry date (every 5 min or if missing)
    const needDiscovery =
      force ||
      mcxs.some((sym) => !this.mcxOptExpiryIso.get(sym) || (this.mcxOptExpiryIso.get(sym) || '') < todayIstIso) ||
      nowMs - this.lastMcxOptDiscoveryMs >= 5 * 60 * 1000;

    if (needDiscovery) {
      this.lastMcxOptDiscoveryMs = nowMs;
      await Promise.all(
        mcxs.map(async (sym) => {
          const st = this.states.get(sym);
          if (!st || st.price <= 0) return;
          const atm = this.getAtmStrike(st.price, st.script);
          try {
            const url = `https://groww.in/v1/api/search/v3/query/global/st_p_query?page=0&query=${encodeURIComponent(
              `${sym} ${atm}`
            )}&size=12`;
            const r = await fetch(url, {
              headers: { 'User-Agent': BROWSER_UA },
              signal: AbortSignal.timeout(4000),
            });
            if (!r.ok) return;
            const j = (await r.json()) as {
              data?: {
                content?: Array<{
                  search_id?: string;
                  exchange?: string;
                  expiry?: string;
                }>;
              };
            };
            const prefix = `mcx_${sym.toLowerCase()}`;
            const validExpiries = Array.from(
              new Set(
                (j?.data?.content || [])
                  .filter(
                    (c) =>
                      c.exchange === 'MCX' &&
                      typeof c.search_id === 'string' &&
                      c.search_id.toLowerCase().startsWith(prefix) &&
                      typeof c.expiry === 'string' &&
                      /^\d{4}-\d{2}-\d{2}$/.test(c.expiry) &&
                      c.expiry >= todayIstIso
                  )
                  .map((c) => c.expiry as string)
              )
            ).sort();
            const nearestIso = validExpiries[0];
            if (nearestIso) {
              const ddMmm = isoToDdMmmYyyy(nearestIso);
              if (ddMmm && isDdMmmYyyyTradingDay(ddMmm)) {
                this.mcxOptExpiryIso.set(sym, nearestIso);
                this.officialExpiryMap.set(sym, ddMmm);
                st.officialOptionExpiry = ddMmm;
              }
            }
          } catch {
            // keep previously discovered expiry if available
          }
        })
      );
    }

    // 2. Fetch real live MCX option LTP, OI & Volume from Moneycontrol (every 2.5s or force on boot)
    if (!force && nowMs - this.lastMcxOptQuoteSyncMs < 2500) return;
    this.lastMcxOptQuoteSyncMs = nowMs;

    const openStrikes = this.openSignalStrikesProvider();
    const jobs: Array<{ sym: 'GOLDM' | 'SILVERM'; expIso: string; strike: number; side: OptionSide }> = [];
    const seenJob = new Set<string>();
    const addJob = (sym: 'GOLDM' | 'SILVERM', expIso: string, strike: number, side: OptionSide) => {
      if (!Number.isFinite(strike) || strike <= 0) return;
      const key = `${sym}_${strike}_${side}`;
      if (seenJob.has(key)) return;
      seenJob.add(key);
      jobs.push({ sym, expIso, strike, side });
    };

    for (const sym of mcxs) {
      const st = this.states.get(sym);
      const expIso = this.mcxOptExpiryIso.get(sym);
      if (!st || !expIso || st.price <= 0) continue;
      const step = sym === 'GOLDM' ? 500 : 1000;
      const atm = this.getAtmStrike(st.price, st.script);
      for (const offset of [-1, 0, 1]) {
        addJob(sym, expIso, atm + offset * step, 'CE');
        addJob(sym, expIso, atm + offset * step, 'PE');
      }
      for (const os of openStrikes) {
        if (os.scriptId === sym) {
          addJob(sym, expIso, os.strike, os.side);
        }
      }
    }

    if (jobs.length === 0) return;

    await Promise.allSettled(
      jobs.map(async ({ sym, expIso, strike, side }) => {
        try {
          const url = `https://priceapi.moneycontrol.com/pricefeed/mcx/commodityoptions/${sym}?expiry=${expIso}&strikePrice=${strike}.00&optionType=${side}`;
          const r = await fetch(url, {
            headers: { 'User-Agent': BROWSER_UA, Referer: 'https://www.moneycontrol.com/' },
            signal: AbortSignal.timeout(4000),
          });
          if (!r.ok) return;
          const j = (await r.json()) as {
            code?: string;
            data?: {
              lastPrice?: string;
              tradedVol?: string;
              openInt?: string;
              EXPIRY?: string;
              lotSize?: string;
            };
          };
          if (j?.code !== '200' || !j.data) return;
          const ltp = Number(String(j.data.lastPrice || '').replace(/,/g, ''));
          if (Number.isFinite(ltp) && ltp > 0) {
            const key = `${sym}_${strike}_${side}`;
            this.liveOptionLtpMap.set(key, ltp);
            this.liveOptionLtpUpdatedMs.set(key, Date.now());
            this.isMoneycontrolOnline = true;
          }
          if (j.data.EXPIRY && /^\d{4}-\d{2}-\d{2}$/.test(j.data.EXPIRY)) {
            const ddMmm = isoToDdMmmYyyy(j.data.EXPIRY);
            if (ddMmm && isDdMmmYyyyTradingDay(ddMmm)) {
              this.mcxOptExpiryIso.set(sym, j.data.EXPIRY);
              this.officialExpiryMap.set(sym, ddMmm);
              const st = this.states.get(sym);
              if (st) st.officialOptionExpiry = ddMmm;
            }
          }
          const vol = Number(String(j.data.tradedVol || '').replace(/,/g, '')) || 0;
          const oi = Number(String(j.data.openInt || '').replace(/,/g, '')) || 0;
          let byStrike = this.liveOptionStatsMap.get(sym);
          if (!byStrike) {
            byStrike = new Map();
            this.liveOptionStatsMap.set(sym, byStrike);
          }
          const cur = byStrike.get(strike) ?? { ceVol: 0, ceOi: 0, peVol: 0, peOi: 0 };
          if (side === 'CE') {
            cur.ceVol = vol;
            cur.ceOi = oi;
          } else {
            cur.peVol = vol;
            cur.peOi = oi;
          }
          byStrike.set(strike, cur);
        } catch {
          // ignore transient MC option timeout
        }
      })
    );
  }

  private async syncMcxAndComexQuotes(nowMs: number): Promise<void> {
    // 1. Primary Real-Time MCX Futures from Moneycontrol (sub-second accurate LTP & prevClose)
    //    (Note: Groww MCX quote endpoints require authenticated brokerage login.)
    const mcSynced = new Set<'GOLDM' | 'SILVERM'>();
    await Promise.all(
      (['GOLDM', 'SILVERM'] as const).map(async (sym) => {
        try {
          const expIso = this.mcxFutExpiryIso.get(sym) ?? (sym === 'GOLDM' ? '2027-01-05' : '2027-02-26');
          const rMc = await fetch(
            `https://priceapi.moneycontrol.com/pricefeed/mcx/commodityfutures/${sym}?expiry=${expIso}`,
            { headers: { 'User-Agent': BROWSER_UA }, signal: AbortSignal.timeout(3000) }
          );
          if (!rMc.ok) return;
          const mc = (await rMc.json()) as {
            data?: {
              lastPrice?: string;
              prevClose?: string;
              highPrice?: string;
              lowPrice?: string;
            };
          };
          const ltp = Number((mc?.data?.lastPrice || '').replace(/,/g, '')) || 0;
          const prev = Number((mc?.data?.prevClose || '').replace(/,/g, '')) || 0;
          const high = Number((mc?.data?.highPrice || '').replace(/,/g, '')) || 0;
          const low = Number((mc?.data?.lowPrice || '').replace(/,/g, '')) || 0;
          const st = this.states.get(sym);
          if (ltp > 0 && st) {
            this.isMoneycontrolOnline = true;
            mcSynced.add(sym);
            const lastBar = st.bars[st.bars.length - 1];
            if (lastBar && lastBar.close > 0 && !this.mcxScaleFactor.has(sym)) {
              const ratio = ltp / lastBar.close;
              if (ratio > 0.5 && ratio < 2.0) {
                for (const b of st.bars) {
                  b.open = this.roundPrice(b.open * ratio, st.script.decimals);
                  b.high = this.roundPrice(b.high * ratio, st.script.decimals);
                  b.low = this.roundPrice(b.low * ratio, st.script.decimals);
                  b.close = this.roundPrice(b.close * ratio, st.script.decimals);
                }
              }
            }
            const comexBase = this.yahooRawSpotCache.get(sym);
            if (comexBase && comexBase > 0) this.mcxScaleFactor.set(sym, ltp / comexBase);
            const sqUsd = this.swissquoteSpotUsd.get(sym);
            if (sqUsd && sqUsd > 0) this.swissquoteRatio.set(sym, ltp / sqUsd);

            st.anchorPrice = ltp;
            if (!this.isSwissquoteOnline) st.price = ltp;
            if (prev > 0) st.prevClose = prev;
            if (high > 0) st.dayHigh = high;
            if (low > 0) st.dayLow = low;
            st.lastExchangeSyncMs = nowMs;
          }
        } catch {
          // fallback to MCX India GetMarketWatch below
        }
      })
    );

    // 2. TradingView COMEX & USDINR parity (backup for GC=F / SI=F / INR=X)
    try {
      const [tvFut, tvFx] = await Promise.all([
        fetch('https://scanner.tradingview.com/futures/scan', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'User-Agent': BROWSER_UA },
          body: JSON.stringify({
            symbols: { tickers: ['COMEX:GC1!', 'COMEX:SI1!'] },
            columns: ['close', 'change', 'change_abs', 'high', 'low'],
          }),
          signal: AbortSignal.timeout(3000),
        }),
        fetch('https://scanner.tradingview.com/forex/scan', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'User-Agent': BROWSER_UA },
          body: JSON.stringify({
            symbols: { tickers: ['FX_IDC:USDINR'] },
            columns: ['close'],
          }),
          signal: AbortSignal.timeout(3000),
        }),
      ]);
      if (tvFx.ok) {
        const fxJson = (await tvFx.json()) as { data?: Array<{ d?: number[] }> };
        const rate = fxJson?.data?.[0]?.d?.[0];
        if (rate && rate > 0) this.usdInr = rate;
      }
      if (tvFut.ok) {
        const fJson = (await tvFut.json()) as { data?: Array<{ s: string; d: number[] }> };
        for (const item of fJson.data || []) {
          const sym = item.s === 'COMEX:GC1!' ? 'GOLDM' : item.s === 'COMEX:SI1!' ? 'SILVERM' : null;
          if (sym && item.d?.[0]) {
            this.yahooRawSpotCache.set(sym, item.d[0]);
          }
        }
      }
    } catch {
      // ignore
    }

    // 2. MCX India Live Futures & Option Chain (with Moneycontrol fallback)
    try {
      const res = await fetch(
        'https://www.mcxindia.com/market-data/market-watch/GetMarketWatch?culture=en',
        {
          headers: {
            'User-Agent': BROWSER_UA,
            Referer: 'https://www.mcxindia.com/market-data/market-watch',
            'X-Requested-With': 'XMLHttpRequest',
          },
          signal: AbortSignal.timeout(5000),
        }
      );
      if (!res.ok) return;
      const json = (await res.json()) as { data?: { Data?: McxWatchRow[] } };
      const rows = json?.data?.Data;
      if (!Array.isArray(rows) || rows.length === 0) return;

      this.isMcxOnline = true;
      this.mcxCatalogRows = rows;

      for (const sym of ['GOLDM', 'SILVERM'] as const) {
        const futRows = rows
          .filter((r) => r.Symbol === sym && r.InstrumentName === 'FUTCOM' && r.LTP > 0)
          .sort((a, b) => (b.Volume || 0) - (a.Volume || 0));
        const activeFut = futRows[0];
        const st = this.states.get(sym);
        if (activeFut && st) {
          const activeIso = ddMmmYyyyToIso(activeFut.ExpiryDate);
          if (activeIso) this.mcxFutExpiryIso.set(sym, activeIso);

          if (!mcSynced.has(sym)) {
            const lastBar = st.bars[st.bars.length - 1];
            if (lastBar && lastBar.close > 0 && !this.mcxScaleFactor.has(sym)) {
              const ratio = activeFut.LTP / lastBar.close;
              if (ratio > 0.5 && ratio < 2.0) {
                for (const b of st.bars) {
                  b.open = this.roundPrice(b.open * ratio, st.script.decimals);
                  b.high = this.roundPrice(b.high * ratio, st.script.decimals);
                  b.low = this.roundPrice(b.low * ratio, st.script.decimals);
                  b.close = this.roundPrice(b.close * ratio, st.script.decimals);
                }
              }
            }

            const comexBase = this.yahooRawSpotCache.get(sym);
            if (comexBase && comexBase > 0) {
              this.mcxScaleFactor.set(sym, activeFut.LTP / comexBase);
            }

            const sqUsd = this.swissquoteSpotUsd.get(sym);
            if (sqUsd && sqUsd > 0) {
              this.swissquoteRatio.set(sym, activeFut.LTP / sqUsd);
            }

            st.anchorPrice = activeFut.LTP;
            if (!this.isSwissquoteOnline) {
              st.price = activeFut.LTP;
            }
            st.prevClose = activeFut.PreviousClose || st.prevClose;
            st.dayHigh = activeFut.High || Math.max(st.dayHigh, activeFut.LTP);
            st.dayLow = activeFut.Low || Math.min(st.dayLow, activeFut.LTP);
            st.lastExchangeSyncMs = nowMs;
          }
        }

        const optRows = rows.filter(
          (r) =>
            r.Symbol === sym &&
            r.InstrumentName === 'OPTFUT' &&
            (r.OptionType === 'CE' || r.OptionType === 'PE') &&
            r.LTP > 0
        );
        if (optRows.length > 0) {
          const expVol = new Map<string, number>();
          for (const o of optRows) {
            expVol.set(o.ExpiryDate, (expVol.get(o.ExpiryDate) || 0) + (o.Volume || 0));
          }
          const topExpiry = Array.from(expVol.entries()).sort((a, b) => b[1] - a[1])[0]?.[0];
          if (topExpiry && isDdMmmYyyyTradingDay(topExpiry)) {
            if (!this.mcxOptExpiryIso.get(sym)) {
              this.officialExpiryMap.set(sym, topExpiry);
              if (st) st.officialOptionExpiry = topExpiry;
            }
            for (const o of optRows) {
              if (o.ExpiryDate === topExpiry) {
                this.liveOptionLtpMap.set(`${sym}_${o.StrikePrice}_${o.OptionType}`, o.LTP);
                this.liveOptionLtpUpdatedMs.set(`${sym}_${o.StrikePrice}_${o.OptionType}`, nowMs);
                let byStrike = this.liveOptionStatsMap.get(sym);
                if (!byStrike) {
                  byStrike = new Map();
                  this.liveOptionStatsMap.set(sym, byStrike);
                }
                const cur = byStrike.get(o.StrikePrice) ?? { ceVol: 0, ceOi: 0, peVol: 0, peOi: 0 };
                if (o.OptionType === 'CE') {
                  cur.ceVol = Number(o.Volume) || 0;
                  cur.ceOi = Number(o.OpenInterest) || 0;
                } else {
                  cur.peVol = Number(o.Volume) || 0;
                  cur.peOi = Number(o.OpenInterest) || 0;
                }
                byStrike.set(o.StrikePrice, cur);
              }
            }
          }
        }
      }
    } catch {
      // ignore transient errors
    }
  }

  private yahooRawSpotCache = new Map<string, number>();

  private async syncGrowwNseBseTradingView(nowMs: number): Promise<void> {
    const settings = this.getSettings();
    const shouldSyncStockOc = nowMs - this.lastStockOcSyncMs >= 3000;
    if (shouldSyncStockOc) this.lastStockOcSyncMs = nowMs;

    // 1. STRICT PRIMARY: Groww Live Indices (NIFTY, BANKNIFTY, SENSEX) + Stocks + Option Chains
    await Promise.all([
      (async () => {
        try {
          const [rN, rB, rS] = await Promise.all([
            fetch(
              'https://groww.in/v1/api/stocks_data/v1/accord_points/exchange/NSE/segment/CASH/latest_indices_ohlc/NIFTY',
              { headers: { 'User-Agent': BROWSER_UA }, signal: AbortSignal.timeout(3500) }
            ),
            fetch(
              'https://groww.in/v1/api/stocks_data/v1/accord_points/exchange/NSE/segment/CASH/latest_indices_ohlc/BANKNIFTY',
              { headers: { 'User-Agent': BROWSER_UA }, signal: AbortSignal.timeout(3500) }
            ),
            fetch(
              'https://groww.in/v1/api/stocks_data/v1/accord_points/exchange/BSE/segment/CASH/latest_indices_ohlc/SENSEX',
              { headers: { 'User-Agent': BROWSER_UA }, signal: AbortSignal.timeout(3500) }
            ),
          ]);
          for (const [id, r] of [
            ['NIFTY50', rN],
            ['BANKNIFTY', rB],
            ['SENSEX', rS],
          ] as const) {
            if (!r.ok) continue;
            const g = (await r.json()) as {
              value?: number;
              indexIndicativePrice?: number;
              close?: number;
              high?: number;
              low?: number;
            };
            const ltp = g.value || g.indexIndicativePrice;
            const st = this.states.get(id);
            if (st && ltp && ltp > 0) {
              this.isGrowwOnline = true;
              if (id === 'SENSEX') this.hasSensexOfficialSync = true;
              this.growwLastSyncByScript.set(id, nowMs);
              st.price = ltp;
              st.anchorPrice = ltp;
              if (g.close && g.close > 0) st.prevClose = g.close;
              if (g.high && g.high > 0) st.dayHigh = g.high;
              if (g.low && g.low > 0) st.dayLow = g.low;
              st.lastExchangeSyncMs = nowMs;
              this.applyLivePriceToBar(st, ltp, nowMs);
            }
          }
        } catch {
          // fallback below
        }
      })(),
      // Groww Live Option Chain for NIFTY, BANKNIFTY, and SENSEX (strict primary)
      this.syncGrowwOptionChain('NIFTY50', GROWW_OC_SLUGS.NIFTY50),
      this.syncGrowwOptionChain('BANKNIFTY', GROWW_OC_SLUGS.BANKNIFTY),
      this.syncGrowwOptionChain('SENSEX', GROWW_OC_SLUGS.SENSEX),
      // Groww Live Option Chains for ALL NSE Stocks (throttled every 3s)
      ...(shouldSyncStockOc
        ? settings.scripts
            .filter((s) => s.enabled && s.segment === 'STOCK' && GROWW_OC_SLUGS[s.id])
            .map((sc) => this.syncGrowwOptionChain(sc.id, GROWW_OC_SLUGS[sc.id]))
        : []),
      // Groww Live NSE Equity OHLC (STRICT PRIMARY)
      ...settings.scripts
        .filter((s) => s.enabled && s.segment === 'STOCK')
        .map(async (sc) => {
          try {
            const rG = await fetch(
              `https://groww.in/v1/api/stocks_data/v1/accord_points/exchange/NSE/segment/CASH/latest_prices_ohlc/${encodeURIComponent(
                sc.id
              )}`,
              { headers: { 'User-Agent': BROWSER_UA }, signal: AbortSignal.timeout(3500) }
            );
            if (!rG.ok) return;
            const g = (await rG.json()) as {
              ltp?: number;
              close?: number;
              high?: number;
              low?: number;
            };
            const st = this.states.get(sc.id);
            if (st && g.ltp && g.ltp > 0) {
              this.isGrowwOnline = true;
              this.growwLastSyncByScript.set(sc.id, nowMs);
              st.price = g.ltp;
              st.anchorPrice = g.ltp;
              if (g.close && g.close > 0) st.prevClose = g.close;
              if (g.high && g.high > 0) st.dayHigh = g.high;
              if (g.low && g.low > 0) st.dayLow = g.low;
              st.lastExchangeSyncMs = nowMs;
              this.applyLivePriceToBar(st, g.ltp, nowMs);
            }
          } catch {
            // ignore
          }
        }),
    ]);

    // 2. Fallback only when Groww did NOT update a script within the last 5 seconds
    const isGrowwFresh = (id: string) => nowMs - (this.growwLastSyncByScript.get(id) ?? 0) <= 5000;
    const staleSymbols = ['SENSEX', 'NIFTY50', 'BANKNIFTY', ...settings.scripts.filter((s) => s.enabled && s.segment === 'STOCK').map((s) => s.id)].filter(
      (id) => !isGrowwFresh(id)
    );
    if (staleSymbols.length === 0) return;

    await Promise.all([
      (async () => {
        try {
          const rTv = await fetch('https://scanner.tradingview.com/india/scan', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'User-Agent': BROWSER_UA },
            body: JSON.stringify({
              symbols: {
                tickers: [
                  'BSE:SENSEX',
                  'NSE:NIFTY',
                  'NSE:BANKNIFTY',
                  'NSE:RELIANCE',
                  'NSE:HDFCBANK',
                  'NSE:ICICIBANK',
                  'NSE:INFY',
                  'NSE:SBIN',
                  'NSE:KOTAKBANK',
                  'NSE:LT',
                  'NSE:TRENT',
                  'NSE:HCLTECH',
                ],
              },
              columns: ['close', 'change', 'change_abs', 'high', 'low'],
            }),
            signal: AbortSignal.timeout(6500),
          });
          if (!rTv.ok) return;
          const j = (await rTv.json()) as { data?: Array<{ s: string; d: number[] }> };
          for (const item of j.data || []) {
            const sym = item.s
              .replace('BSE:', '')
              .replace('NSE:', '')
              .replace('NIFTY', 'NIFTY50')
              .replace('BANKNIFTY50', 'BANKNIFTY');
            if (isGrowwFresh(sym)) continue;
            const st = this.states.get(sym);
            const close = item.d?.[0];
            const chgAbs = item.d?.[2];
            const high = item.d?.[3];
            const low = item.d?.[4];
            if (st && close && close > 0) {
              if (sym === 'SENSEX') this.hasSensexOfficialSync = true;
              st.price = close;
              st.anchorPrice = close;
              if (Number.isFinite(chgAbs)) st.prevClose = this.roundPrice(close - chgAbs, st.script.decimals);
              if (high && high > 0) st.dayHigh = high;
              if (low && low > 0) st.dayLow = low;
              st.lastExchangeSyncMs = nowMs;
              this.applyLivePriceToBar(st, close, nowMs);
            }
          }
        } catch {
          // ignore
        }
      })(),
      !isGrowwFresh('SENSEX')
        ? (async () => {
            try {
              const rBse = await fetch(
                'https://api.bseindia.com/BseIndiaAPI/api/GetLinknew/w?code=16',
                {
                  headers: { 'User-Agent': BROWSER_UA, Referer: 'https://www.bseindia.com/' },
                  signal: AbortSignal.timeout(6500),
                }
              );
              if (rBse.ok) {
                const bse = (await rBse.json()) as {
                  CurrValue?: string;
                  Prev_Close?: string;
                  High?: string;
                  Low?: string;
                };
                const parseN = (s?: string) => Number((s || '').replace(/,/g, '')) || 0;
                const curr = parseN(bse.CurrValue);
                const prev = parseN(bse.Prev_Close);
                const st = this.states.get('SENSEX');
                if (curr > 0 && st && !isGrowwFresh('SENSEX')) {
                  this.hasSensexOfficialSync = true;
                  st.price = curr;
                  st.anchorPrice = curr;
                  if (prev > 0) st.prevClose = prev;
                  const h = parseN(bse.High);
                  const l = parseN(bse.Low);
                  if (h > 0) st.dayHigh = h;
                  if (l > 0) st.dayLow = l;
                  st.lastExchangeSyncMs = nowMs;
                  this.applyLivePriceToBar(st, curr, nowMs);
                }
              }
            } catch {
              try {
                const rMc = await fetch(
                  'https://priceapi.moneycontrol.com/pricefeed/notapplicable/inidicesindia/in%3BSEN',
                  { headers: { 'User-Agent': BROWSER_UA }, signal: AbortSignal.timeout(3500) }
                );
                if (rMc.ok) {
                  const mc = (await rMc.json()) as { data?: { pricecurrent?: string; priceprevclose?: string } };
                  const curr = Number((mc?.data?.pricecurrent || '').replace(/,/g, '')) || 0;
                  const prev = Number((mc?.data?.priceprevclose || '').replace(/,/g, '')) || 0;
                  const st = this.states.get('SENSEX');
                  if (curr > 0 && st && !isGrowwFresh('SENSEX')) {
                    st.price = curr;
                    st.anchorPrice = curr;
                    if (prev > 0) st.prevClose = prev;
                  }
                }
              } catch {
                // ignore
              }
            }
          })()
        : Promise.resolve(),
    ]);
  }

  private async syncGrowwOptionChain(scriptId: string, slug: string): Promise<void> {
    try {
      const r = await fetch(
        `https://groww.in/v1/api/option_chain_service/v1/option_chain/derivatives/${slug}`,
        { headers: { 'User-Agent': BROWSER_UA }, signal: AbortSignal.timeout(4500) }
      );
      if (!r.ok) return;
      const j = (await r.json()) as {
        optionChain?: {
          expiryDetailsDto?: { currentExpiry?: string; expiryLotSize?: number };
          optionChains?: Array<{
            strikePrice?: number;
            callOption?: { strikePrice?: number; ltp?: number; volume?: number; openInterest?: number };
            putOption?: { strikePrice?: number; ltp?: number; volume?: number; openInterest?: number };
          }>;
        };
      };
      const oc = j?.optionChain;
      if (!oc) return;
      if (oc.expiryDetailsDto?.currentExpiry) {
        const exp = isoToDdMmmYyyy(oc.expiryDetailsDto.currentExpiry);
        if (exp) this.officialExpiryMap.set(scriptId, exp);
      }
      const liveLot = oc.expiryDetailsDto?.expiryLotSize;
      const stForLot = this.states.get(scriptId);
      if (stForLot && liveLot && liveLot > 0) {
        stForLot.script.lotSize = liveLot;
      }
      let byStrike = this.liveOptionStatsMap.get(scriptId);
      if (!byStrike) {
        byStrike = new Map();
        this.liveOptionStatsMap.set(scriptId, byStrike);
      }
      for (const row of oc.optionChains || []) {
        const rawStrike = row.strikePrice ?? row.callOption?.strikePrice ?? row.putOption?.strikePrice;
        if (!rawStrike) continue;
        // Groww stores strikePrice in paise (x100)
        const strike = Math.round(rawStrike / 100);
        if (row.callOption?.ltp && row.callOption.ltp > 0) {
          this.liveOptionLtpMap.set(`${scriptId}_${strike}_CE`, row.callOption.ltp);
          this.liveOptionLtpUpdatedMs.set(`${scriptId}_${strike}_CE`, Date.now());
        }
        if (row.putOption?.ltp && row.putOption.ltp > 0) {
          this.liveOptionLtpMap.set(`${scriptId}_${strike}_PE`, row.putOption.ltp);
          this.liveOptionLtpUpdatedMs.set(`${scriptId}_${strike}_PE`, Date.now());
        }
        const cur = byStrike.get(strike) ?? { ceVol: 0, ceOi: 0, peVol: 0, peOi: 0 };
        if (row.callOption) {
          cur.ceVol = Number(row.callOption.volume) || 0;
          cur.ceOi = Number(row.callOption.openInterest) || 0;
        }
        if (row.putOption) {
          cur.peVol = Number(row.putOption.volume) || 0;
          cur.peOi = Number(row.putOption.openInterest) || 0;
        }
        byStrike.set(strike, cur);
      }
    } catch {
      // ignore
    }
  }

  private applyLivePriceToBar(st: ScriptMarketState, price: number, nowMs: number): void {
    if (st.bars.length === 0) return;
    const lastBar = st.bars[st.bars.length - 1];
    const bucketSec = Math.floor(nowMs / 1000 / 300) * 300;
    if (this.isMarketOpen(st.script, nowMs) && bucketSec > lastBar.time) {
      st.bars.push({
        time: bucketSec,
        open: lastBar.close,
        high: Math.max(lastBar.close, price),
        low: Math.min(lastBar.close, price),
        close: price,
        volume: st.script.id === 'SENSEX' && st.script.use20SmaFallback ? 0 : 250,
      });
      if (st.bars.length > 420) st.bars.shift();
    } else {
      lastBar.close = price;
      if (price > lastBar.high) lastBar.high = price;
      if (price < lastBar.low) lastBar.low = price;
    }
  }

  private initFallbackState(script: ScriptConfig): void {
    const basePrices: Record<string, number> = {
      SENSEX: 83654.4,
      NIFTY50: 25728.55,
      BANKNIFTY: 63909.6,
      GOLDM: 124551,
      SILVERM: 152003,
      XAUUSD: 3649.3,
      XAGUSD: 42.77,
      RELIANCE: 1246,
      HDFCBANK: 876.45,
      ICICIBANK: 1636.3,
      INFY: 1098.9,
      SBIN: 1112,
      KOTAKBANK: 520.85,
      LT: 4324.8,
      TRENT: 3195.9,
      HCLTECH: 1446.1,
    };
    const base = basePrices[script.id] ?? 1500;
    const nowSec = Math.floor(Date.now() / 1000);
    const startSec = nowSec - 120 * 300;
    const bars: OHLCVBar[] = [];
    let p = base * 0.994;
    for (let i = 0; i < 120; i++) {
      const t = startSec + i * 300;
      const move = (Math.sin(i / 7) * 0.001 + (Math.random() - 0.48) * 0.0012) * p;
      const o = p;
      const c = this.roundPrice(p + move, script.decimals);
      const h = this.roundPrice(Math.max(o, c) * (1 + Math.random() * 0.0006), script.decimals);
      const l = this.roundPrice(Math.min(o, c) * (1 - Math.random() * 0.0006), script.decimals);
      bars.push({
        time: t,
        open: o,
        high: h,
        low: l,
        close: c,
        volume: script.id === 'SENSEX' ? 0 : Math.round(5000 + Math.random() * 15000),
      });
      p = c;
    }
    this.states.set(script.id, {
      script,
      bars,
      price: base,
      anchorPrice: base,
      prevClose: this.roundPrice(base * 0.996, script.decimals),
      dayHigh: Math.max(...bars.slice(-40).map((b) => b.high)),
      dayLow: Math.min(...bars.slice(-40).map((b) => b.low)),
      lastExchangeSyncMs: Date.now(),
      trendBias: 1,
      simBarStartMs: Date.now(),
    });
  }

  public tickAll(nowMs: number): { newBarScripts: string[] } {
    const settings = this.getSettings();
    const isSim = settings.execution.feedMode === 'ACTIVE_SIMULATOR';
    const newBarScripts: string[] = [];

    if (!isSim) {
      for (const state of this.states.values()) {
        if (!this.isMarketOpen(state.script, nowMs)) continue;
        const prevBarsLen = state.bars.length;
        this.applyLivePriceToBar(state, state.price, nowMs);
        if (state.bars.length > prevBarsLen) {
          newBarScripts.push(state.script.id);
        }
      }
      return { newBarScripts };
    }

    for (const state of this.states.values()) {
      const { script, bars } = state;
      if (bars.length === 0) continue;

      const lastBar = bars[bars.length - 1];
      if (Math.random() < 0.015) {
        state.trendBias = Math.random() > 0.45 ? 1 : -1;
      }
      const volFactor =
        script.segment === 'MCX' ? 0.00045 : script.segment === 'INDEX' ? 0.00032 : 0.0005;
      const drift = state.trendBias * volFactor * 0.28 * state.price;
      const noise = (Math.random() - 0.5) * volFactor * state.price;
      const nextPrice = this.roundPrice(Math.max(10, state.price + drift + noise), script.decimals);
      state.price = nextPrice;

      if (nowMs - state.simBarStartMs >= 10000) {
        const nextBarTime = lastBar.time + 300;
        const isSurge = Math.random() < 0.22;
        const baseVol = Math.max(
          1200,
          bars.slice(-20).reduce((s, b) => s + b.volume, 0) / 20 || 8000
        );
        const barVol =
          script.id === 'SENSEX' && script.use20SmaFallback
            ? 0
            : Math.round(baseVol * (isSurge ? 2.25 + Math.random() * 0.8 : 0.7 + Math.random() * 0.7));
        bars.push({
          time: nextBarTime,
          open: lastBar.close,
          high: Math.max(lastBar.close, nextPrice),
          low: Math.min(lastBar.close, nextPrice),
          close: nextPrice,
          volume: barVol,
        });
        if (bars.length > 420) bars.shift();
        state.simBarStartMs = nowMs;
        newBarScripts.push(script.id);
      } else {
        lastBar.close = nextPrice;
        if (nextPrice > lastBar.high) lastBar.high = nextPrice;
        if (nextPrice < lastBar.low) lastBar.low = nextPrice;
      }

      if (state.price > state.dayHigh) state.dayHigh = state.price;
      if (state.price < state.dayLow) state.dayLow = state.price;
    }

    return { newBarScripts };
  }

  public getAtmStrike(
    spot: number,
    script: ScriptConfig,
    side?: OptionSide,
    strikeSelection: 'ATM' | 'ITM_1' = 'ATM'
  ): number {
    const step =
      script.id === 'GOLDM'
        ? 500
        : script.id === 'SILVERM'
          ? 1000
          : script.strikeStep || 50;
    const atm = Math.round(spot / step) * step;
    if (strikeSelection === 'ITM_1' && side) {
      return side === 'CE' ? atm - step : atm + step;
    }
    return atm;
  }

  public computeOptionPrice(
    spot: number,
    strike: number,
    side: OptionSide,
    script: ScriptConfig,
    nowMs = Date.now(),
    ivBoost = 0
  ): number {
    const st = this.states.get(script.id);
    if (
      this.getSettings().execution.feedMode === 'LIVE_HYBRID' &&
      ivBoost === 0 &&
      st
    ) {
      const officialLtp = this.liveOptionLtpMap.get(`${script.id}_${strike}_${side}`);
      if (officialLtp && officialLtp > 0) {
        // Adjust official option LTP smoothly with sub-second live spot delta (approx 0.52 ATM delta)
        const spotDelta = spot - st.anchorPrice;
        const deltaAdj = side === 'CE' ? spotDelta * 0.52 : -spotDelta * 0.52;
        return this.roundPrice(
          Math.max(1, officialLtp + deltaAdj),
          script.segment === 'MCX' ? 1 : 2
        );
      }
    }

    const { daysToExpiry } = computeExpiryForScript(
      script,
      nowMs,
      this.getSettings().stocks.expiryRollDaysBefore,
      { overrideExpDate: this.officialExpiryMap.get(script.id) }
    );
    const tDays = Math.max(0.35, daysToExpiry + 0.45);
    const intrinsic = side === 'CE' ? Math.max(0, spot - strike) : Math.max(0, strike - spot);

    let annualIv = 0.145 + ivBoost;
    if (script.id === 'BANKNIFTY') annualIv = 0.165 + ivBoost;
    else if (script.id === 'SENSEX') annualIv = 0.15 + ivBoost;
    else if (script.id === 'GOLDM') annualIv = 0.19 + ivBoost;
    else if (script.id === 'SILVERM') annualIv = 0.27 + ivBoost;
    else if (script.segment === 'STOCK') annualIv = 0.28 + ivBoost;

    const sqrtT = Math.sqrt(tDays / 365);
    const atmTimeVal = spot * annualIv * sqrtT * 0.4;
    const moneynessDist = Math.abs(spot - strike) / Math.max(1, spot * annualIv * sqrtT);
    const decayFactor = Math.exp(-0.5 * moneynessDist * moneynessDist * 0.9);
    const timeValue = Math.max(2, atmTimeVal * decayFactor);

    const raw = intrinsic + timeValue;
    return this.roundPrice(raw, script.segment === 'MCX' ? 1 : 2);
  }

  public synthesizeOptionBars(
    bars: OHLCVBar[],
    strike: number,
    side: OptionSide,
    script: ScriptConfig
  ): OHLCVBar[] {
    const n = bars.length;
    const raw = bars.map((b, idx) => {
      const rangePct = b.open > 0 ? (b.high - b.low) / b.open : 0;
      const ivBoost = Math.min(0.06, rangePct * 3.5);
      // Use consistent theoretical pricing (forceTheory = ivBoost + 1e-6 so anchor matches!)
      const o = this.computeOptionPrice(b.open, strike, side, script, b.time * 1000, Math.max(0.0001, ivBoost * 0.5));
      const c = this.computeOptionPrice(b.close, strike, side, script, b.time * 1000, Math.max(0.0001, ivBoost));
      const pHigh = this.computeOptionPrice(
        side === 'CE' ? b.high : b.low,
        strike,
        side,
        script,
        b.time * 1000,
        Math.max(0.0001, ivBoost * 1.1)
      );
      const pLow = this.computeOptionPrice(
        side === 'CE' ? b.low : b.high,
        strike,
        side,
        script,
        b.time * 1000,
        Math.max(0.0001, ivBoost * 0.3)
      );
      const high = Math.max(o, c, pHigh);
      const low = Math.min(o, c, pLow);
      const baseOptVol = Math.max(500, Math.round((b.volume || 2000) * (0.4 + (idx / Math.max(1, n)) * 0.6)));
      return {
        time: b.time,
        open: o,
        high,
        low,
        close: c,
        volume: baseOptVol,
      };
    });

    const officialLtp =
      this.getSettings().execution.feedMode === 'LIVE_HYBRID'
        ? this.liveOptionLtpMap.get(`${script.id}_${strike}_${side}`)
        : undefined;
    const dec = script.segment === 'MCX' ? 1 : 2;
    if (officialLtp && officialLtp > 0 && raw.length > 0 && raw[raw.length - 1].close > 0) {
      const ratio = Math.min(10, Math.max(0.1, officialLtp / raw[raw.length - 1].close));
      return raw.map((bar) => ({
        ...bar,
        open: this.roundPrice(Math.max(0.5, bar.open * ratio), dec),
        high: this.roundPrice(Math.max(0.5, bar.high * ratio), dec),
        low: this.roundPrice(Math.max(0.5, bar.low * ratio), dec),
        close: this.roundPrice(Math.max(0.5, bar.close * ratio), dec),
      }));
    }
    return raw;
  }

  public async searchUniversal(query: string): Promise<UniversalSearchItem[]> {
    const q = query.trim();
    if (!q) {
      // Return popular quick-access NSE stocks, indices, and MCX futures when empty
      return Array.from(this.states.values())
        .filter((s) => s.script.enabled)
        .slice(0, 12)
        .map((st) => ({
          id: `LOCAL-${st.script.id}`,
          title: st.script.displayName,
          subtitle: `${st.script.segment} • ${st.script.currency === 'USD' ? '$' : '₹'}${st.price}`,
          exchange:
            st.script.segment === 'MCX'
              ? 'MCX'
              : st.script.segment === 'COMEX'
                ? 'GLOBAL'
                : st.script.id === 'SENSEX'
                  ? 'BSE'
                  : 'NSE',
          entityType:
            st.script.segment === 'MCX'
              ? 'MCX_FUT'
              : st.script.segment === 'INDEX' || st.script.segment === 'COMEX'
                ? 'INDEX'
                : 'STOCK',
          symbol: st.script.id,
          yahooSymbol: st.script.yahooSymbol,
          ltp: st.price,
          changePct: st.prevClose > 0 ? Math.round(((st.price - st.prevClose) / st.prevClose) * 10000) / 100 : 0,
          builtInScriptId: st.script.id,
          source: 'LOCAL',
        }));
    }

    const qUpper = q.toUpperCase();
    const tokens = qUpper.split(/\s+/).filter(Boolean);
    const matchesAll = (haystack: string) => tokens.every((tk) => haystack.includes(tk));
    const results: UniversalSearchItem[] = [];
    const seen = new Set<string>();
    const pushItem = (it: UniversalSearchItem) => {
      if (seen.has(it.id)) return;
      seen.add(it.id);
      results.push(it);
    };

    // 1. Built-in scripts (Indices, MCX, NSE heavyweights, USD spot)
    for (const st of this.states.values()) {
      const hay = `${st.script.id} ${st.script.displayName} ${st.script.segment}`.toUpperCase();
      if (matchesAll(hay)) {
        pushItem({
          id: `LOCAL-${st.script.id}`,
          title: st.script.displayName,
          subtitle: `${st.script.segment} • ${st.script.currency === 'USD' ? '$' : '₹'}${st.price}`,
          exchange:
            st.script.segment === 'MCX'
              ? 'MCX'
              : st.script.segment === 'COMEX'
                ? 'GLOBAL'
                : st.script.id === 'SENSEX'
                  ? 'BSE'
                  : 'NSE',
          entityType:
            st.script.segment === 'MCX'
              ? 'MCX_FUT'
              : st.script.segment === 'INDEX' || st.script.segment === 'COMEX'
                ? 'INDEX'
                : 'STOCK',
          symbol: st.script.id,
          yahooSymbol: st.script.yahooSymbol,
          ltp: st.price,
          changePct: st.prevClose > 0 ? Math.round(((st.price - st.prevClose) / st.prevClose) * 10000) / 100 : 0,
          builtInScriptId: st.script.id,
          source: 'LOCAL',
        });
      }
    }

    // 2. Cached ALL MCX Futures (FUTCOM) & ALL MCX Strike Options (OPTFUT)
    const mcxFutMatches: UniversalSearchItem[] = [];
    const mcxOptMatches: UniversalSearchItem[] = [];
    for (const r of this.mcxCatalogRows) {
      if (r.LTP <= 0) continue;
      if (r.InstrumentName === 'FUTCOM') {
        const hay = `${r.Symbol} ${r.ExpiryDate} FUT FUTURE MCX`.toUpperCase();
        if (matchesAll(hay) && mcxFutMatches.length < 10) {
          mcxFutMatches.push({
            id: `MCX-FUT-${r.Symbol}-${r.ExpiryDate}`,
            title: `${r.Symbol} ${r.ExpiryDate} FUT`,
            subtitle: `MCX Future • LTP ₹${r.LTP.toLocaleString('en-IN')}`,
            exchange: 'MCX',
            entityType: 'MCX_FUT',
            symbol: r.Symbol,
            yahooSymbol: MCX_YAHOO_PROXY[r.Symbol] ?? 'GC=F',
            expDate: r.ExpiryDate,
            ltp: r.LTP,
            changePct: r.PreviousClose > 0 ? Math.round(((r.LTP - r.PreviousClose) / r.PreviousClose) * 10000) / 100 : 0,
            source: 'MCX',
          });
        }
      } else if (r.InstrumentName === 'OPTFUT' && (r.OptionType === 'CE' || r.OptionType === 'PE')) {
        const hay = `${r.Symbol} ${r.StrikePrice} ${r.OptionType} ${r.OptionType === 'CE' ? 'CALL' : 'PUT'} ${r.ExpiryDate} MCX`.toUpperCase();
        if (matchesAll(hay) && mcxOptMatches.length < 10) {
          mcxOptMatches.push({
            id: `MCX-OPT-${r.Symbol}-${r.ExpiryDate}-${r.StrikePrice}-${r.OptionType}`,
            title: `${r.Symbol} ${r.StrikePrice} ${r.OptionType}`,
            subtitle: `MCX Option • ${r.ExpiryDate} • ₹${r.LTP.toLocaleString('en-IN')}`,
            exchange: 'MCX',
            entityType: 'MCX_OPT',
            symbol: r.Symbol,
            yahooSymbol: MCX_YAHOO_PROXY[r.Symbol] ?? 'GC=F',
            expDate: r.ExpiryDate,
            strikePrice: r.StrikePrice,
            optionSide: r.OptionType as OptionSide,
            ltp: r.LTP,
            changePct: r.PreviousClose > 0 ? Math.round(((r.LTP - r.PreviousClose) / r.PreviousClose) * 10000) / 100 : 0,
            source: 'MCX',
          });
        }
      }
    }
    for (const m of mcxFutMatches) pushItem(m);
    for (const m of mcxOptMatches) pushItem(m);

    // 3. Live Groww Global Search (ALL NSE listed companies, Futures, Call/Put Option Strikes!)
    try {
      const rG = await fetch(
        `https://groww.in/v1/api/search/v3/query/global/st_p_query?page=0&query=${encodeURIComponent(q)}&size=20`,
        { headers: { 'User-Agent': BROWSER_UA }, signal: AbortSignal.timeout(3500) }
      );
      if (rG.ok) {
        const j = (await rG.json()) as {
          data?: {
            content?: Array<{
              title?: string;
              exchange?: string | null;
              entity_type?: string | null;
              nse_scrip_code?: string | null;
              id?: string | null;
              search_id?: string | null;
              expiry?: string | null;
            }>;
          };
        };
        for (const item of j?.data?.content || []) {
          const title = (item.title || '').trim();
          const eType = (item.entity_type || '').toUpperCase();
          if (!title || eType === 'OPTION_CHAIN' || eType === 'MUTUAL_FUND' || eType === 'ETF') {
            if (eType !== 'STOCKS' && eType !== 'OPTION' && eType !== 'FUTURE' && eType !== 'INDEX') {
              continue;
            }
          }
          if (eType === 'STOCKS' && item.nse_scrip_code) {
            const nseSym = item.nse_scrip_code.toUpperCase();
            pushItem({
              id: `GROWW-STK-${nseSym}`,
              title: `${nseSym} — ${title}`,
              subtitle: `NSE Listed Equity • ${nseSym}`,
              exchange: 'NSE',
              entityType: 'STOCK',
              symbol: nseSym,
              yahooSymbol: `${nseSym}.NS`,
              builtInScriptId: this.states.has(nseSym) ? nseSym : undefined,
              source: 'GROWW',
            });
          } else if (eType === 'INDEX') {
            const rawSym = (item.nse_scrip_code || item.title || '').toUpperCase();
            pushItem({
              id: `GROWW-IDX-${item.id || rawSym}`,
              title,
              subtitle: `${item.exchange || 'NSE/BSE'} Index`,
              exchange: item.exchange === 'BSE' ? 'BSE' : 'NSE',
              entityType: 'INDEX',
              symbol: rawSym,
              yahooSymbol: rawSym.includes('SENSEX') ? '^BSESN' : rawSym.includes('BANK') ? '^NSEBANK' : '^NSEI',
              builtInScriptId: rawSym.includes('SENSEX')
                ? 'SENSEX'
                : rawSym.includes('BANKNIFTY')
                  ? 'BANKNIFTY'
                  : rawSym.includes('NIFTY 50')
                    ? 'NIFTY50'
                    : undefined,
              source: 'GROWW',
            });
          } else if (eType === 'OPTION' || eType === 'FUTURE') {
            const ex = item.exchange === 'MCX' ? 'MCX' : item.exchange === 'BSE' ? 'BSE' : 'NSE';
            const expFmt = item.expiry ? isoToDdMmmYyyy(item.expiry) : undefined;
            const sideMatch = /\b(Call|Put|CE|PE)\b/i.exec(title);
            const optSide: OptionSide | undefined = sideMatch
              ? /Put|PE/i.test(sideMatch[1])
                ? 'PE'
                : 'CE'
              : undefined;
            const strikeMatch = /(\d+(?:\.\d+)?)\s*(?:Call|Put|CE|PE)/i.exec(title);
            const strikeVal = strikeMatch ? Number(strikeMatch[1]) : undefined;
            const symMatch = /^([A-Z0-9&_-]+)/i.exec(title);
            const baseSym = (item.id?.startsWith('MCX_')
              ? item.id.replace(/^MCX_/, '').split(/\d/)[0]
              : symMatch?.[1] || ''
            ).toUpperCase();
            const isMcx = ex === 'MCX';
            pushItem({
              id: `GROWW-${eType}-${item.id || title}`,
              title,
              subtitle: `${ex} ${eType === 'OPTION' ? 'Option' : 'Future'}${expFmt ? ` • ${expFmt}` : ''}`,
              exchange: ex,
              entityType: isMcx
                ? eType === 'OPTION'
                  ? 'MCX_OPT'
                  : 'MCX_FUT'
                : eType === 'OPTION'
                  ? 'OPTION'
                  : 'FUTURE',
              symbol: baseSym || title,
              yahooSymbol: isMcx
                ? MCX_YAHOO_PROXY[baseSym] ?? 'GC=F'
                : baseSym.includes('SENSEX')
                  ? '^BSESN'
                  : baseSym.includes('BANKNIFTY')
                    ? '^NSEBANK'
                    : baseSym === 'NIFTY'
                      ? '^NSEI'
                      : `${baseSym}.NS`,
              expDate: expFmt,
              strikePrice: strikeVal,
              optionSide: optSide,
              source: 'GROWW',
            });
          }
        }
      }
    } catch {
      // Keep local + MCX results even if Groww search times out
    }

    return results.slice(0, 32);
  }

  public async fetchUniversalChartInput(params: {
    symbol: string;
    yahooSymbol?: string;
    entityType: string;
    exchange: string;
    strikePrice?: number;
    optionSide?: OptionSide;
    expDate?: string;
    ltp?: number;
  }): Promise<{
    bars: OHLCVBar[];
    price: number;
    prevClose: number;
    change: number;
    changePct: number;
    dayHigh: number;
    dayLow: number;
    isMarketOpen: boolean;
    currency: 'INR' | 'USD';
    script: ScriptConfig;
  } | null> {
    const sym = params.symbol.toUpperCase();
    const isMcx = params.exchange === 'MCX' || params.entityType.startsWith('MCX');
    const isOpt = params.entityType === 'OPTION' || params.entityType === 'MCX_OPT';
    const yahooSym =
      params.yahooSymbol ||
      (isMcx
        ? MCX_YAHOO_PROXY[sym] ?? 'GC=F'
        : sym === 'SENSEX'
          ? '^BSESN'
          : sym === 'BANKNIFTY'
            ? '^NSEBANK'
            : sym === 'NIFTY' || sym === 'NIFTY50'
              ? '^NSEI'
              : `${sym}.NS`);

    const yData = await this.fetchYahooChart(yahooSym, '5d', '5m');
    if (!yData || yData.bars.length === 0) return null;

    let bars = yData.bars;
    let price = yData.meta.regularMarketPrice ?? bars[bars.length - 1].close;
    let prevClose = yData.meta.previousClose ?? yData.meta.chartPreviousClose ?? price;

    // Fetch live Groww price for NSE equities when available
    if (!isMcx && !isOpt && params.exchange === 'NSE' && params.entityType === 'STOCK') {
      try {
        const rG = await fetch(
          `https://groww.in/v1/api/stocks_data/v1/accord_points/exchange/NSE/segment/CASH/latest_prices_ohlc/${encodeURIComponent(sym)}`,
          { headers: { 'User-Agent': BROWSER_UA }, signal: AbortSignal.timeout(3000) }
        );
        if (rG.ok) {
          const g = (await rG.json()) as { ltp?: number; close?: number };
          if (g.ltp && g.ltp > 0) price = g.ltp;
          if (g.close && g.close > 0) prevClose = g.close;
        }
      } catch {
        // use Yahoo quote
      }
    }

    // Check live MCX LTP or Groww/MCX option LTP override
    let targetLtp = params.ltp && params.ltp > 0 ? params.ltp : 0;
    if (isMcx && !targetLtp) {
      const mRow = this.mcxCatalogRows.find(
        (r) =>
          r.Symbol === sym &&
          (!params.expDate || r.ExpiryDate === params.expDate) &&
          (isOpt
            ? r.InstrumentName === 'OPTFUT' &&
              r.StrikePrice === params.strikePrice &&
              r.OptionType === params.optionSide
            : r.InstrumentName === 'FUTCOM') &&
          r.LTP > 0
      );
      if (mRow) {
        targetLtp = mRow.LTP;
        if (mRow.PreviousClose > 0) prevClose = mRow.PreviousClose;
      }
    }
    const lookupSym = sym === 'NIFTY' ? 'NIFTY50' : sym;
    if (isOpt && !targetLtp && params.strikePrice && params.optionSide) {
      const cached =
        this.liveOptionLtpMap.get(`${lookupSym}_${params.strikePrice}_${params.optionSide}`) ??
        this.liveOptionLtpMap.get(`${sym}_${params.strikePrice}_${params.optionSide}`);
      if (cached && cached > 0) targetLtp = cached;
    }

    // Scale proxy futures bars cleanly to actual MCX ₹ LTP
    if (isMcx && !isOpt && targetLtp > 0 && bars[bars.length - 1].close > 0) {
      const ratio = targetLtp / bars[bars.length - 1].close;
      bars = bars.map((b) => ({
        ...b,
        open: this.roundPrice(b.open * ratio, 1),
        high: this.roundPrice(b.high * ratio, 1),
        low: this.roundPrice(b.low * ratio, 1),
        close: this.roundPrice(b.close * ratio, 1),
      }));
      price = targetLtp;
      if (prevClose === (yData.meta.previousClose ?? yData.meta.chartPreviousClose)) {
        prevClose = this.roundPrice(prevClose * ratio, 1);
      }
    }

    const script: ScriptConfig = {
      id: lookupSym,
      displayName: sym,
      yahooSymbol: yahooSym,
      segment: isMcx ? 'MCX' : params.entityType === 'INDEX' || lookupSym === 'NIFTY50' || lookupSym === 'BANKNIFTY' || lookupSym === 'SENSEX' ? 'INDEX' : 'STOCK',
      lotSize: 1,
      strikeStep: 50,
      expiryType: lookupSym === 'NIFTY50' || lookupSym === 'SENSEX' ? 'WEEKLY' : 'MONTHLY',
      expiryWeekday: 2,
      enabled: true,
      decimals: isMcx && !isOpt ? 0 : 2,
    };

    // If Option contract, derive smooth 5m option candles anchored to live option LTP!
    if (isOpt && params.strikePrice && params.optionSide) {
      const optSeed = targetLtp > 0 ? targetLtp : undefined;
      if (optSeed) {
        this.liveOptionLtpMap.set(`${lookupSym}_${params.strikePrice}_${params.optionSide}`, optSeed);
      }
      bars = this.synthesizeOptionBars(bars, params.strikePrice, params.optionSide, script);
      price = bars[bars.length - 1].close;
      const lastDay = getIstParts(bars[bars.length - 1].time * 1000).dateKey;
      const prevDayBars = bars.filter((b) => getIstParts(b.time * 1000).dateKey < lastDay);
      if (prevDayBars.length > 0) prevClose = prevDayBars[prevDayBars.length - 1].close;
    }

    const lastDayKey = getIstParts(bars[bars.length - 1].time * 1000).dateKey;
    const todayBars = bars.filter((b) => getIstParts(b.time * 1000).dateKey === lastDayKey);
    const dayHigh = todayBars.length > 0 ? Math.max(...todayBars.map((b) => b.high)) : price;
    const dayLow = todayBars.length > 0 ? Math.min(...todayBars.map((b) => b.low)) : price;
    const change = Math.round((price - prevClose) * 100) / 100;
    const changePct = prevClose > 0 ? Math.round((change / prevClose) * 10000) / 100 : 0;

    return {
      bars,
      price,
      prevClose,
      change,
      changePct,
      dayHigh,
      dayLow,
      isMarketOpen: this.isMarketOpen(script),
      currency: 'INR',
      script,
    };
  }

  public getOptionDepth5Summary(scriptId: string, nowMs = Date.now()): OptionDepth5Summary | null {
    const st = this.states.get(scriptId);
    if (!st || st.script.isReferenceOnly || st.script.segment === 'COMEX') return null;
    const byStrike = this.liveOptionStatsMap.get(scriptId);
    const atmStrike = this.getAtmStrike(st.price, st.script);
    const step =
      st.script.id === 'GOLDM'
        ? 500
        : st.script.id === 'SILVERM'
          ? 1000
          : st.script.strikeStep || 50;

    const allStrikes = byStrike ? Array.from(byStrike.keys()).sort((a, b) => a - b) : [];
    const belowRaw = allStrikes.filter((k) => k < atmStrike);
    const aboveRaw = allStrikes.filter((k) => k > atmStrike);

    const below5 =
      belowRaw.length > 0
        ? belowRaw.slice(-5)
        : [5, 4, 3, 2, 1].map((i) => atmStrike - i * step);
    const above5 =
      aboveRaw.length > 0
        ? aboveRaw.slice(0, 5)
        : [1, 2, 3, 4, 5].map((i) => atmStrike + i * step);

    const makeBucket = (strikes: number[], side: 'CE' | 'PE'): OptionDepthBucket => {
      let volume = 0;
      let oi = 0;
      if (byStrike) {
        for (const k of strikes) {
          const rec = byStrike.get(k);
          if (!rec) continue;
          volume += side === 'CE' ? rec.ceVol : rec.peVol;
          oi += side === 'CE' ? rec.ceOi : rec.peOi;
        }
      }
      return {
        volume,
        oi,
        strikeMin: strikes[0] ?? 0,
        strikeMax: strikes[strikes.length - 1] ?? 0,
        count: strikes.length,
      };
    };

    return {
      scriptId,
      displayName: st.script.displayName,
      atmStrike,
      expDate: this.officialExpiryMap.get(scriptId),
      callItm5: makeBucket(below5, 'CE'),
      callOtm5: makeBucket(above5, 'CE'),
      putItm5: makeBucket(above5, 'PE'),
      putOtm5: makeBucket(below5, 'PE'),
      updatedAtMs: nowMs,
    };
  }

  public getAllOptionDepth5(nowMs = Date.now()): Record<string, OptionDepth5Summary> {
    const out: Record<string, OptionDepth5Summary> = {};
    for (const st of this.states.values()) {
      if (!st.script.enabled || st.script.isReferenceOnly || st.script.segment === 'COMEX') continue;
      const summary = this.getOptionDepth5Summary(st.script.id, nowMs);
      if (summary) out[st.script.id] = summary;
    }
    return out;
  }

  private roundPrice(val: number, decimals: number): number {
    const factor = Math.pow(10, decimals);
    return Math.round(val * factor) / factor;
  }
}

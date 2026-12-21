export type SegmentType = 'INDEX' | 'MCX' | 'STOCK' | 'COMEX';
export type OptionSide = 'CE' | 'PE';
export type SignalResult = 'OPEN' | 'Tgt -1 Achieve' | 'Tgt -2 Achieve' | 'SL Hit';
export type FeedMode = 'LIVE_HYBRID' | 'ACTIVE_SIMULATOR';
export type ExpiryKind = 'WEEKLY' | 'MONTHLY' | 'NEXT MONTH';
export type ThemeMode = 'light' | 'dark';
export type IndicatorEngineType = "Rahul's Ind 1" | "Rahul's Ind 2";

export interface ScriptConfig {
  id: string;
  displayName: string;
  yahooSymbol: string;
  segment: SegmentType;
  lotSize: number;
  strikeStep: number;
  expiryType: 'WEEKLY' | 'MONTHLY';
  expiryWeekday: number; // 0=Sun..6=Sat
  superTrendLengthOverride?: number;
  superTrendFactorOverride?: number;
  use20SmaFallback?: boolean;
  roundNumberStep?: number;
  enabled: boolean;
  isTopIndex?: boolean;
  isHeavyweightFor?: ('NIFTY50' | 'BANKNIFTY')[];
  priceScale?: number; // e.g. COMEX to MCX INR conversion factor if applicable
  currency?: 'INR' | 'USD';
  isReferenceOnly?: boolean; // e.g. international USD spot boxes (no Indian CE/PE signals)
  quoteUnit?: string; // e.g. 'USD/oz'
  decimals: number;
}

export interface IndexRulesConfig {
  superTrendLength: number;
  superTrendFactor: number;
  emaFast: number;
  emaSlow: number;
  adxLength: number;
  adxThreshold: number;
  adxMustRise: boolean;
  atrLength: number;
  rsiLength: number;
  rsiCeMin: number;
  rsiPeMax: number;
  enableOptionVwapFilter: boolean;
  enableHeavyweightBreadthFilter: boolean;
  enableRoundNumberCheck: boolean;
  roundNumberStep: number;
  enableFirst3CandleRetestGuard: boolean;
  sensexUse20SmaFallback: boolean;
  slAtrMultiplier: number;
  tgt1AtrMultiplier: number;
  tgt2AtrMultiplier: number;
}

export interface McxRulesConfig {
  superTrendLength: number;
  goldFactor: number;
  silverFactor: number;
  emaFast: number;
  emaSlow: number;
  adxLength: number;
  adxThreshold: number;
  atrLength: number;
  rsiLength: number;
  rsiCeMin: number;
  rsiPeMax: number;
  enableOptionVwapFilter: boolean;
  primeHoursStart: string; // "17:30"
  primeHoursEnd: string;   // "22:30"
  usDataAlertTimes: string[]; // ["18:00", "19:00", "20:30"]
  usDataBlockMinutesBefore: number; // 5
  slAtrMultiplier: number;
  tgt1AtrMultiplier: number;
  tgt2AtrMultiplier: number;
}

export interface StockRulesConfig {
  orbStart: string; // "09:15"
  orbEnd: string;   // "09:30"
  volumeSmaLength: number;
  minRvol: number;  // 2.0
  emaFast: number;
  emaSlow: number;
  adxLength: number;
  adxThreshold: number;
  atrLength: number;
  rsiLength: number;
  rsiCeMin: number;
  rsiPeMax: number;
  requirePdhPdlBreakout: boolean;
  enableOptionVwapFilter: boolean;
  strikeSelection: 'ATM' | 'ITM_1';
  minMovePct: number;
  minDailyAtrPct: number;
  expiryRollDaysBefore: number; // 3
  slAtrMultiplier: number;
  tgt1AtrMultiplier: number;
  tgt2AtrMultiplier: number;
}

export interface ExecutionConfig {
  tickIntervalMs: number; // 220ms (~4.5 updates/sec)
  onTarget1Behavior: 'TRAIL_TO_TGT2' | 'CLOSE_ON_TGT1';
  contractOverRetentionDays: number; // 10
  feedMode: FeedMode;
  soundEnabled: boolean;
  minChanceThreshold: number;
}

export interface AiDigitalConfig {
  enabled: boolean;
  emaFast: number;          // 9
  emaSlow: number;          // 21
  bbPeriod: number;         // 20
  bbStdDev: number;         // 2.0
  kcPeriod: number;         // 20
  kcAtrPeriod: number;      // 20
  kcMultiplier: number;     // 1.5
  ttmLength: number;        // 20
  squeezeLookback: number;  // 8
  adxLength: number;        // 14
  adxThreshold: number;     // 22
  rsiLength: number;        // 14
  rsiCeMin: number;         // 60
  rsiCeMax: number;         // 84
  rsiPeMin: number;         // 16
  rsiPeMax: number;         // 40
  volLookback: number;      // 10
  mcxVolMult: number;       // 1.5
  indexStockVolMult: number;// 1.05
  minProfitPts: number;     // 50
  maxProfitPts: number;     // 100
  middayChopBlock: boolean; // true (11:30 AM - 01:30 PM IST for Indices)
}

export interface ModuleSettings {
  indices: IndexRulesConfig;
  mcx: McxRulesConfig;
  stocks: StockRulesConfig;
  aiDigital: AiDigitalConfig;
  execution: ExecutionConfig;
  scripts: ScriptConfig[];
}

export interface OHLCVBar {
  time: number; // unix seconds
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

export interface DailyPivotLevels {
  pdh: number;
  pdl: number;
  pdc: number;
  pivot: number;
  tc: number;
  bc: number;
  r1: number;
  r2: number;
  s1: number;
  s2: number;
}

export interface IndicatorSnapshot {
  superTrendValue: number;
  superTrendDir: 1 | -1; // 1 = Bullish (Green), -1 = Bearish (Red)
  vwap: number;
  vwapLabel: string; // "VWAP" or "20 SMA"
  ema9: number;
  ema21: number;
  adx: number;
  adxRising: boolean;
  atr: number;
  rsi: number;
  rvol: number;
  orbHigh: number | null;
  orbLow: number | null;
  first3LargeCandleWait: boolean;
  pivots: DailyPivotLevels;
}

export interface ChartIndicatorSeries {
  bars: OHLCVBar[];
  optionBars: OHLCVBar[];
  superTrend: { time: number; value: number; dir: 1 | -1 }[];
  vwap: { time: number; value: number }[];
  optionVwap: { time: number; value: number }[];
  ema9: { time: number; value: number }[];
  ema21: { time: number; value: number }[];
  adx: { time: number; value: number }[];
  rsi: { time: number; value: number }[];
  pivots: DailyPivotLevels;
  orbHigh: number | null;
  orbLow: number | null;
  vwapLabel: string;
  // Rahul's Ind 1 (AI DIGITAL Strategy) Overlays & Sub-Pane Series
  vwapUtc: { time: number; value: number }[];
  ema9Seeded: { time: number; value: number }[];
  ema21Seeded: { time: number; value: number }[];
  bbUpper: { time: number; value: number }[];
  bbMid: { time: number; value: number }[];
  bbLower: { time: number; value: number }[];
  kcUpper: { time: number; value: number }[];
  kcLower: { time: number; value: number }[];
  plusDi: { time: number; value: number }[];
  minusDi: { time: number; value: number }[];
}

export interface ChecklistItem {
  label: string;
  labelGu: string;
  passed: boolean;
  detail: string;
}

export interface TradeSignal {
  id: string;
  date: string;       // DD/MM/YYYY
  time: string;       // hh:mm:ss AM/PM
  signalType: IndicatorEngineType;
  createdAt: number;  // unix ms
  closedAt?: number;  // unix ms
  segment: SegmentType;
  callPut: OptionSide;
  scriptId: string;
  scriptName: string;
  expDate: string;    // e.g. 24DEC2026
  expiryKind: ExpiryKind;
  isTodayExpiry: boolean;
  isNextMonthRoll?: boolean;
  suggestion: string;
  suggestionDetailGu?: string;
  strikePrice: number;
  strikeLabel: string; // e.g. "25750 CE"
  lotSize: number;
  pinned: boolean;     // Check Box clicked => stays at top
  entry: number;       // LOCKED Option entry price (immutable after trigger)
  liveRate: number;    // Live option rate
  pnl: number;         // (liveRate - entry) * lotSize (adjusted for booked Tgt1 50% if trailing)
  target1: number;     // LOCKED Target-1 price (immutable after trigger)
  target2: number;     // LOCKED Target-2 price (immutable after trigger)
  sl: number;          // LOCKED Stop Loss price (immutable after trigger)
  initialSl: number;
  trailingSl?: number; // Live trailing SL advisory without mutating locked SL
  t1Hit: boolean;
  t1HitAt?: number;
  result: SignalResult;
  chancePct: number;
  // Underlying & candle tracking for chart & 2 SVG connecting lines
  underlyingEntryPrice: number;
  underlyingLivePrice: number;
  entryCandleTime: number;      // unix seconds on 5m chart
  entryCandlePrice: number;     // underlying price on entry candle
  t1HitCandleTime?: number;     // unix seconds on 5m chart when Target-1 achieved
  t1HitCandlePrice?: number;    // underlying price on Target-1 candle
  t2HitCandleTime?: number;     // unix seconds on 5m chart when Target-2 achieved
  t2HitCandlePrice?: number;    // underlying price on Target-2 candle
  slHitCandleTime?: number;     // unix seconds on 5m chart when SL Hit
  slHitCandlePrice?: number;    // underlying price on SL Hit candle
  exitCandleTime?: number;      // unix seconds on 5m chart when Tgt/SL hit
  exitCandlePrice?: number;     // underlying price on exit candle
  optionAtr: number;
  optionVwapAtEntry: number;
  checklist: ChecklistItem[];
  reasons: string[];
  holdingDaysSuggested?: number;
}

export interface DailyPositionRow {
  date: string; // DD/MM/YYYY
  sortKey: string; // YYYY-MM-DD
  totalSuggestions: number;
  successEntry: number;
  failEntry: number;
  openPosition: number;
  profitRs: number;
  lossRs: number;
  netPosition: number;
  ind1ProfitRs?: number;
  ind1LossRs?: number;
  ind2ProfitRs?: number;
  ind2LossRs?: number;
}

export interface TickerQuote {
  id: string;
  displayName: string;
  segment: SegmentType;
  isTopIndex: boolean;
  price: number;
  prevClose: number;
  change: number;
  changePct: number;
  atmStrike: number;
  atmCePrice: number;
  atmPePrice: number;
  superTrendDir: 1 | -1;
  adx: number;
  rsi: number;
  vwap: number;
  vwapLabel: string;
  dayHigh: number;
  dayLow: number;
  isTodayExpiry: boolean;
  expDate: string;
  expiryKind: ExpiryKind;
  isMarketOpen: boolean;
  lastUpdateMs: number;
  currency?: 'INR' | 'USD';
  isReferenceOnly?: boolean;
  quoteUnit?: string;
  usdInr?: number;
  sourceTag?: string;
}

export interface HeavyweightBreadth {
  indexId: 'NIFTY50' | 'BANKNIFTY';
  bullishCount: number;
  bearishCount: number;
  total: number;
  bias: 'BULLISH' | 'BEARISH' | 'MIXED';
  stocks: {
    id: string;
    price: number;
    changePct: number;
    aboveVwap: boolean;
  }[];
}

export interface McxSessionStatus {
  isPrimeHours: boolean;
  isLowVolumeHours: boolean;
  isUsDataAlertActive: boolean;
  usDataAlertMessage: string | null;
  nextUsDataTime: string | null;
}

export interface TradingSessionStatus {
  isTradingHoliday: boolean;
  holidayName: string | null;
  isWeekend: boolean;
  isInd2WindowOpen: boolean;
  ind2WindowLabel: string;
  ind2BlockReason: string | null;
}

export interface PushSubscriptionRecord {
  id: string;
  endpoint: string;
  expirationTime: number | null;
  keys: {
    p256dh: string;
    auth: string;
  };
  userEmail?: string;
  loginId?: string;
  userAgent?: string;
  createdAt: number;
  updatedAt: number;
}

export interface AccuracyMetrics {
  totalSuggestions: number;
  successCount: number;
  failCount: number;
  openCount: number;
  accuracyPct: number;
  totalProfitRs: number;
  totalLossRs: number;
  netPnlRs: number;
  tgt1Count: number;
  tgt2Count: number;
}

export interface MassageEntry {
  id: string;
  istDateKey: string; // YYYY-MM-DD IST (auto-deleted at 12:00 AM midnight IST)
  date: string;       // DD/MM/YYYY
  time: string;       // hh:mm:ss AM/PM
  signalType?: IndicatorEngineType;
  createdAt: number;
  kind: 'NEW_SIGNAL' | 'TARGET_HIT' | 'SL_HIT' | 'SUGGESTION_UPDATE' | 'ALERT';
  scriptId: string;
  scriptName: string;
  segment: SegmentType;
  callPut?: OptionSide;
  expDate?: string;
  expiryKind?: ExpiryKind;
  strikeLabel?: string;
  title: string;
  fullMessage: string;
  signalSnapshot?: TradeSignal;
}

export interface OptionDepthBucket {
  volume: number;
  oi: number;
  strikeMin: number;
  strikeMax: number;
  count: number;
}

export interface OptionDepth5Summary {
  scriptId: string;
  displayName: string;
  atmStrike: number;
  expDate?: string;
  callItm5: OptionDepthBucket; // ATM below (5 strikes)
  callOtm5: OptionDepthBucket; // ATM above (5 strikes)
  putItm5: OptionDepthBucket;  // ATM above (5 strikes)
  putOtm5: OptionDepthBucket;  // ATM below (5 strikes)
  updatedAtMs: number;
}

export interface LifetimeScriptStat {
  signalType: IndicatorEngineType;
  scriptId: string;
  scriptName: string;
  totalClosed: number;
  wins: number;
  losses: number;
  profitRs: number;
  lossRs: number;
  netPnlRs: number;
  accuracyPct: number;
  lastUpdatedDate: string;
  lastUpdatedMs: number;
}

export interface LifetimeBestSummary {
  ind1Best: LifetimeScriptStat | null;
  ind2Best: LifetimeScriptStat | null;
  ind1Ranking: LifetimeScriptStat[];
  ind2Ranking: LifetimeScriptStat[];
  totalArchivedTrades: number;
  lastUpdatedDate: string;
}

export interface DashboardSnapshot {
  tickers: TickerQuote[];
  openSignals: TradeSignal[];
  contractOverSignals: TradeSignal[];
  dailyPositions: DailyPositionRow[];
  massages: MassageEntry[];
  accuracy: AccuracyMetrics;
  accuracyInd1: AccuracyMetrics;
  accuracyInd2: AccuracyMetrics;
  breadth: HeavyweightBreadth[];
  mcxStatus: McxSessionStatus;
  tradingStatus?: TradingSessionStatus;
  optionDepth: Record<string, OptionDepth5Summary>;
  lifetimeBest: LifetimeBestSummary;
  settings: ModuleSettings;
  feedMode: FeedMode;
  serverTimeMs: number;
  dataSourceLabel: string;
}

export interface SignalEventItem {
  eventId: string;
  timestamp: number;
  type: 'NEW_SIGNAL' | 'SIGNAL_CLOSED' | 'SIGNAL_UPDATED';
  signal?: TradeSignal;
  alertTitle?: string;
  alertMessage?: string;
}

export interface TickUpdatePacket {
  type: 'TICK_BATCH';
  serverTimeMs: number;
  tickers: TickerQuote[];
  signalUpdates: {
    id: string;
    liveRate: number;
    pnl: number;
    underlyingLivePrice: number;
    suggestion: string;
    trailingSl?: number;
    t1Hit: boolean;
    chancePct: number;
  }[];
  signalEvents?: SignalEventItem[];
  accuracy: AccuracyMetrics;
  accuracyInd1: AccuracyMetrics;
  accuracyInd2: AccuracyMetrics;
  mcxStatus: McxSessionStatus;
  tradingStatus?: TradingSessionStatus;
  breadth: HeavyweightBreadth[];
  optionDepth: Record<string, OptionDepth5Summary>;
}

export interface UniversalSearchItem {
  id: string;
  title: string;
  subtitle: string;
  exchange: 'NSE' | 'BSE' | 'MCX' | 'GLOBAL';
  entityType: 'STOCK' | 'INDEX' | 'FUTURE' | 'OPTION' | 'MCX_FUT' | 'MCX_OPT';
  symbol: string;
  yahooSymbol?: string;
  expDate?: string;
  strikePrice?: number;
  optionSide?: OptionSide;
  ltp?: number;
  changePct?: number;
  builtInScriptId?: string;
  source: 'LOCAL' | 'MCX' | 'GROWW';
}

export interface SignalEventPacket {
  type: 'NEW_SIGNAL' | 'SIGNAL_CLOSED' | 'SIGNAL_UPDATED' | 'NEW_MASSAGE' | 'SNAPSHOT';
  signal?: TradeSignal;
  massage?: MassageEntry;
  snapshot?: DashboardSnapshot;
  alertTitle?: string;
  alertMessage?: string;
}

import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  Bell,
  CheckCircle2,
  RefreshCw,
  RotateCcw,
  Save,
  Send,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import { ModuleSettings } from '../../shared/types';
import {
  PushDiagnosticsClient,
  PushTestResult,
  fetchPushDiagnostics,
} from '../lib/webPush';
import { apiUrl } from '../utils/auth';

interface SettingsModalProps {
  settings: ModuleSettings;
  pushSubscribed: boolean;
  pushBusy: boolean;
  onTogglePush: () => Promise<void>;
  onSendTestPush: () => Promise<PushTestResult>;
  onClose: () => void;
  onSave: (next: ModuleSettings) => Promise<void>;
  onReset: () => Promise<void>;
}

type SettingsTab = 'aiDigital' | 'indices' | 'mcx' | 'stocks' | 'scripts' | 'execution';

const WEEKDAYS = [
  { val: 1, label: 'Mon' },
  { val: 2, label: 'Tue' },
  { val: 3, label: 'Wed' },
  { val: 4, label: 'Thu' },
  { val: 5, label: 'Fri' },
];

export const SettingsModal: React.FC<SettingsModalProps> = ({
  settings,
  pushSubscribed,
  pushBusy,
  onTogglePush,
  onSendTestPush,
  onClose,
  onSave,
  onReset,
}) => {
  const [draft, setDraft] = useState<ModuleSettings>(() => structuredClone(settings));
  const [tab, setTab] = useState<SettingsTab>('indices');
  const [saving, setSaving] = useState(false);
  const [pushDiag, setPushDiag] = useState<PushDiagnosticsClient | null>(null);
  const [diagLoading, setDiagLoading] = useState(false);
  const [testingPush, setTestingPush] = useState(false);
  const [testResult, setTestResult] = useState<PushTestResult | null>(null);

  const loadPushDiag = useCallback(async (refresh = false) => {
    setDiagLoading(true);
    try {
      const diag = await fetchPushDiagnostics(apiUrl(''), refresh);
      setPushDiag(diag);
    } finally {
      setDiagLoading(false);
    }
  }, []);

  useEffect(() => {
    if (tab === 'execution' && !pushDiag) {
      void loadPushDiag(true);
    }
  }, [tab, pushDiag, loadPushDiag]);

  const handleTestPush = async () => {
    setTestingPush(true);
    setTestResult(null);
    try {
      const res = await onSendTestPush();
      setTestResult(res);
      void loadPushDiag(true);
    } finally {
      setTestingPush(false);
    }
  };

  const browserPermission =
    typeof window !== 'undefined' && 'Notification' in window
      ? Notification.permission
      : 'unsupported';

  const handleSave = async () => {
    setSaving(true);
    try {
      await onSave(draft);
      onClose();
    } finally {
      setSaving(false);
    }
  };

  const handleReset = async () => {
    setSaving(true);
    try {
      await onReset();
      onClose();
    } finally {
      setSaving(false);
    }
  };

  const numField = (
    label: string,
    value: number,
    onChange: (n: number) => void,
    step = 1,
    min = 0
  ) => (
    <label className="classic-subtle flex flex-col gap-1 rounded-xl p-2.5">
      <span className="text-[11px] font-semibold text-gray-700 dark:text-slate-300">{label}</span>
      <input
        type="number"
        step={step}
        min={min}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        className="font-mono-num rounded-lg border border-gray-300 bg-white px-2.5 py-1.5 text-xs font-bold text-gray-900 outline-none focus:border-gray-600 dark:border-slate-700 dark:bg-slate-950 dark:text-white dark:focus:border-slate-500"
      />
    </label>
  );

  const toggleField = (
    label: string,
    desc: string,
    checked: boolean,
    onChange: (v: boolean) => void
  ) => (
    <label className="classic-subtle flex cursor-pointer items-center justify-between gap-3 rounded-xl p-3">
      <div>
        <div className="text-xs font-bold text-gray-900 dark:text-white">{label}</div>
        <div className="text-[11px] text-gray-500 dark:text-slate-400">{desc}</div>
      </div>
      <input
        type="checkbox"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
        className="h-4 w-4 accent-green-600"
      />
    </label>
  );

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-2 backdrop-blur-xs sm:p-4">
      <div className="classic-card flex max-h-[92vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-gray-200 px-4 py-3.5 dark:border-slate-800 sm:px-6">
          <div className="flex items-center gap-2.5">
            <SlidersHorizontal className="h-5 w-5 text-gray-700 dark:text-slate-300" />
            <div>
              <h2 className="font-display text-base font-extrabold text-gray-900 dark:text-white sm:text-lg">
                Editable Indicator Settings &amp; Trading Rules
              </h2>
              <p className="text-[11px] text-gray-500 dark:text-slate-400">
                Modify any indicator period, threshold, SL/Target ATR multiplier, US Data window, or lot size anytime.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-gray-500 hover:bg-gray-100 hover:text-gray-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-white"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Tab Nav */}
        <div className="flex gap-1.5 overflow-x-auto border-b border-gray-200 bg-gray-100 px-4 py-2.5 dark:border-slate-800 dark:bg-slate-900/60">
          {(
            [
              ['aiDigital', "Rahul's Ind 1 (AI DIGITAL)"],
              ['indices', "Ind 2: Indices (NIFTY/BN/SENSEX)"],
              ['mcx', "Ind 2: MCX (GOLDM/SILVERM)"],
              ['stocks', "Ind 2: NSE Stocks (ORB/RVOL)"],
              ['scripts', 'Scripts, Lots & Expiries'],
              ['execution', 'Feed, Alerts & Retention'],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => setTab(id)}
              className={`whitespace-nowrap rounded-lg px-3 py-1.5 text-xs font-bold transition ${
                tab === id
                  ? 'bg-white text-gray-900 shadow-xs ring-1 ring-gray-300 dark:bg-slate-800 dark:text-white dark:ring-slate-600'
                  : 'text-gray-600 hover:bg-gray-200/70 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-200'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-6">
          {tab === 'aiDigital' && (
            <div className="space-y-4">
              <div className="classic-subtle rounded-xl p-3 text-xs text-gray-700 dark:text-slate-300">
                <strong className="text-amber-600 dark:text-amber-400">
                  Rahul&apos;s Ind 1 — AI DIGITAL Strategy (5m Closed-Candle Zero-Repainting):
                </strong>{' '}
                Session VWAP (UTC Reset) + SMA-Seeded EMA (9/21) + TTM Squeeze (BB 20,2 &amp; KC
                20,1.5 + LinReg 20) + ADX(14) &amp; RSI(14) + 10-Bar Volume Spike + Dynamic ATR
                Targets.
              </div>

              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                {toggleField(
                  "Enable Rahul's Ind 1 (AI DIGITAL)",
                  'Generate signals alongside Ind 2 using Zero-Repainting closed 5m candles',
                  draft.aiDigital.enabled,
                  (v) =>
                    setDraft({
                      ...draft,
                      aiDigital: { ...draft.aiDigital, enabled: v },
                    })
                )}
                {toggleField(
                  'Index Midday Chop Block (11:30–13:30 IST)',
                  'Block NIFTY, BANK NIFTY & SENSEX entries during midday consolidation',
                  draft.aiDigital.middayChopBlock,
                  (v) =>
                    setDraft({
                      ...draft,
                      aiDigital: { ...draft.aiDigital, middayChopBlock: v },
                    })
                )}
              </div>

              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4">
                {numField('Min Profit Target (Pts)', draft.aiDigital.minProfitPts, (v) =>
                  setDraft({ ...draft, aiDigital: { ...draft.aiDigital, minProfitPts: v } })
                )}
                {numField('Max Profit Target (Pts)', draft.aiDigital.maxProfitPts, (v) =>
                  setDraft({ ...draft, aiDigital: { ...draft.aiDigital, maxProfitPts: v } })
                )}
                {numField('ADX Min Threshold', draft.aiDigital.adxThreshold, (v) =>
                  setDraft({ ...draft, aiDigital: { ...draft.aiDigital, adxThreshold: v } })
                )}
                {numField('RSI CE Min (>60)', draft.aiDigital.rsiCeMin, (v) =>
                  setDraft({ ...draft, aiDigital: { ...draft.aiDigital, rsiCeMin: v } })
                )}
                {numField('RSI CE Max (<84)', draft.aiDigital.rsiCeMax, (v) =>
                  setDraft({ ...draft, aiDigital: { ...draft.aiDigital, rsiCeMax: v } })
                )}
                {numField('RSI PE Min (>16)', draft.aiDigital.rsiPeMin, (v) =>
                  setDraft({ ...draft, aiDigital: { ...draft.aiDigital, rsiPeMin: v } })
                )}
                {numField('RSI PE Max (<40)', draft.aiDigital.rsiPeMax, (v) =>
                  setDraft({ ...draft, aiDigital: { ...draft.aiDigital, rsiPeMax: v } })
                )}
                {numField('BB Period', draft.aiDigital.bbPeriod, (v) =>
                  setDraft({ ...draft, aiDigital: { ...draft.aiDigital, bbPeriod: v } })
                )}
                {numField(
                  'BB StdDev Mult',
                  draft.aiDigital.bbStdDev,
                  (v) => setDraft({ ...draft, aiDigital: { ...draft.aiDigital, bbStdDev: v } }),
                  0.1
                )}
                {numField('KC Period', draft.aiDigital.kcPeriod, (v) =>
                  setDraft({ ...draft, aiDigital: { ...draft.aiDigital, kcPeriod: v } })
                )}
                {numField(
                  'KC ATR Mult',
                  draft.aiDigital.kcMultiplier,
                  (v) => setDraft({ ...draft, aiDigital: { ...draft.aiDigital, kcMultiplier: v } }),
                  0.1
                )}
                {numField('Squeeze Lookback Bars', draft.aiDigital.squeezeLookback, (v) =>
                  setDraft({ ...draft, aiDigital: { ...draft.aiDigital, squeezeLookback: v } })
                )}
                {numField(
                  'MCX Vol Spike (1.5x)',
                  draft.aiDigital.mcxVolMult,
                  (v) => setDraft({ ...draft, aiDigital: { ...draft.aiDigital, mcxVolMult: v } }),
                  0.05
                )}
                {numField(
                  'Index/Stock Vol (1.05x)',
                  draft.aiDigital.indexStockVolMult,
                  (v) =>
                    setDraft({
                      ...draft,
                      aiDigital: { ...draft.aiDigital, indexStockVolMult: v },
                    }),
                  0.05
                )}
                {numField('Fast EMA (9)', draft.aiDigital.emaFast, (v) =>
                  setDraft({ ...draft, aiDigital: { ...draft.aiDigital, emaFast: v } })
                )}
                {numField('Slow EMA (21)', draft.aiDigital.emaSlow, (v) =>
                  setDraft({ ...draft, aiDigital: { ...draft.aiDigital, emaSlow: v } })
                )}
              </div>
            </div>
          )}

          {tab === 'indices' && (
            <div className="space-y-4">
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4">
                {numField('SuperTrend Length', draft.indices.superTrendLength, (v) =>
                  setDraft({ ...draft, indices: { ...draft.indices, superTrendLength: v } })
                )}
                {numField(
                  'SuperTrend Factor',
                  draft.indices.superTrendFactor,
                  (v) =>
                    setDraft({ ...draft, indices: { ...draft.indices, superTrendFactor: v } }),
                  0.1
                )}
                {numField('Fast EMA', draft.indices.emaFast, (v) =>
                  setDraft({ ...draft, indices: { ...draft.indices, emaFast: v } })
                )}
                {numField('Slow EMA', draft.indices.emaSlow, (v) =>
                  setDraft({ ...draft, indices: { ...draft.indices, emaSlow: v } })
                )}
                {numField('ADX Length', draft.indices.adxLength, (v) =>
                  setDraft({ ...draft, indices: { ...draft.indices, adxLength: v } })
                )}
                {numField('ADX Min Level', draft.indices.adxThreshold, (v) =>
                  setDraft({ ...draft, indices: { ...draft.indices, adxThreshold: v } })
                )}
                {numField('ATR Length', draft.indices.atrLength, (v) =>
                  setDraft({ ...draft, indices: { ...draft.indices, atrLength: v } })
                )}
                {numField('RSI Length', draft.indices.rsiLength, (v) =>
                  setDraft({ ...draft, indices: { ...draft.indices, rsiLength: v } })
                )}
                {numField('RSI CE Min (>60)', draft.indices.rsiCeMin, (v) =>
                  setDraft({ ...draft, indices: { ...draft.indices, rsiCeMin: v } })
                )}
                {numField('RSI PE Max (<40)', draft.indices.rsiPeMax, (v) =>
                  setDraft({ ...draft, indices: { ...draft.indices, rsiPeMax: v } })
                )}
                {numField('Round Number Step', draft.indices.roundNumberStep, (v) =>
                  setDraft({ ...draft, indices: { ...draft.indices, roundNumberStep: v } }),
                  50
                )}
                {numField(
                  'SL ATR Mult (1.0x)',
                  draft.indices.slAtrMultiplier,
                  (v) => setDraft({ ...draft, indices: { ...draft.indices, slAtrMultiplier: v } }),
                  0.1
                )}
                {numField(
                  'Target-1 ATR (1.5x)',
                  draft.indices.tgt1AtrMultiplier,
                  (v) =>
                    setDraft({ ...draft, indices: { ...draft.indices, tgt1AtrMultiplier: v } }),
                  0.1
                )}
                {numField(
                  'Target-2 ATR (2.5x)',
                  draft.indices.tgt2AtrMultiplier,
                  (v) =>
                    setDraft({ ...draft, indices: { ...draft.indices, tgt2AtrMultiplier: v } }),
                  0.1
                )}
              </div>

              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                {toggleField(
                  'Option Chart VWAP Confirmation',
                  'Enter only when Option Premium trades above its own Session VWAP',
                  draft.indices.enableOptionVwapFilter,
                  (v) =>
                    setDraft({ ...draft, indices: { ...draft.indices, enableOptionVwapFilter: v } })
                )}
                {toggleField(
                  'Heavyweight Breadth Filter',
                  'Require RELIANCE/HDFC/ICICI/INFY (Nifty) or Banking top 4 alignment',
                  draft.indices.enableHeavyweightBreadthFilter,
                  (v) =>
                    setDraft({
                      ...draft,
                      indices: { ...draft.indices, enableHeavyweightBreadthFilter: v },
                    })
                )}
                {toggleField(
                  'SENSEX 20 SMA VWAP Fallback',
                  'Automatically use 20 SMA when SENSEX Spot has 0 volume',
                  draft.indices.sensexUse20SmaFallback,
                  (v) =>
                    setDraft({ ...draft, indices: { ...draft.indices, sensexUse20SmaFallback: v } })
                )}
                {toggleField(
                  '9:15–9:30 First-3-Candle Retest Guard',
                  'Wait for pullback to 9 EMA / VWAP if first 3 candles are oversized',
                  draft.indices.enableFirst3CandleRetestGuard,
                  (v) =>
                    setDraft({
                      ...draft,
                      indices: { ...draft.indices, enableFirst3CandleRetestGuard: v },
                    })
                )}
              </div>
            </div>
          )}

          {tab === 'mcx' && (
            <div className="space-y-4">
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4">
                {numField('SuperTrend Length', draft.mcx.superTrendLength, (v) =>
                  setDraft({ ...draft, mcx: { ...draft.mcx, superTrendLength: v } })
                )}
                {numField(
                  'GOLDM Factor (2.0)',
                  draft.mcx.goldFactor,
                  (v) => setDraft({ ...draft, mcx: { ...draft.mcx, goldFactor: v } }),
                  0.1
                )}
                {numField(
                  'SILVERM Factor (2.5 Pro)',
                  draft.mcx.silverFactor,
                  (v) => setDraft({ ...draft, mcx: { ...draft.mcx, silverFactor: v } }),
                  0.1
                )}
                {numField('Fast EMA', draft.mcx.emaFast, (v) =>
                  setDraft({ ...draft, mcx: { ...draft.mcx, emaFast: v } })
                )}
                {numField('Slow EMA', draft.mcx.emaSlow, (v) =>
                  setDraft({ ...draft, mcx: { ...draft.mcx, emaSlow: v } })
                )}
                {numField('ADX Min Level', draft.mcx.adxThreshold, (v) =>
                  setDraft({ ...draft, mcx: { ...draft.mcx, adxThreshold: v } })
                )}
                {numField('RSI CE Min (>60)', draft.mcx.rsiCeMin, (v) =>
                  setDraft({ ...draft, mcx: { ...draft.mcx, rsiCeMin: v } })
                )}
                {numField('RSI PE Max (<40)', draft.mcx.rsiPeMax, (v) =>
                  setDraft({ ...draft, mcx: { ...draft.mcx, rsiPeMax: v } })
                )}
                {numField('US Data Block (Min Prior)', draft.mcx.usDataBlockMinutesBefore, (v) =>
                  setDraft({ ...draft, mcx: { ...draft.mcx, usDataBlockMinutesBefore: v } })
                )}
                {numField(
                  'SL ATR Mult',
                  draft.mcx.slAtrMultiplier,
                  (v) => setDraft({ ...draft, mcx: { ...draft.mcx, slAtrMultiplier: v } }),
                  0.1
                )}
                {numField(
                  'Tgt-1 ATR Mult',
                  draft.mcx.tgt1AtrMultiplier,
                  (v) => setDraft({ ...draft, mcx: { ...draft.mcx, tgt1AtrMultiplier: v } }),
                  0.1
                )}
                {numField(
                  'Tgt-2 ATR Mult',
                  draft.mcx.tgt2AtrMultiplier,
                  (v) => setDraft({ ...draft, mcx: { ...draft.mcx, tgt2AtrMultiplier: v } }),
                  0.1
                )}
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <label className="classic-subtle flex flex-col gap-1 rounded-xl p-2.5">
                  <span className="text-[11px] font-semibold text-gray-700 dark:text-slate-300">Prime Hours Start (IST)</span>
                  <input
                    type="text"
                    value={draft.mcx.primeHoursStart}
                    onChange={(e) =>
                      setDraft({ ...draft, mcx: { ...draft.mcx, primeHoursStart: e.target.value } })
                    }
                    className="font-mono-num rounded-lg border border-gray-300 bg-white px-2.5 py-1.5 text-xs font-bold text-gray-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                  />
                </label>
                <label className="classic-subtle flex flex-col gap-1 rounded-xl p-2.5">
                  <span className="text-[11px] font-semibold text-gray-700 dark:text-slate-300">Prime Hours End (IST)</span>
                  <input
                    type="text"
                    value={draft.mcx.primeHoursEnd}
                    onChange={(e) =>
                      setDraft({ ...draft, mcx: { ...draft.mcx, primeHoursEnd: e.target.value } })
                    }
                    className="font-mono-num rounded-lg border border-gray-300 bg-white px-2.5 py-1.5 text-xs font-bold text-gray-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                  />
                </label>
                <label className="classic-subtle flex flex-col gap-1 rounded-xl p-2.5">
                  <span className="text-[11px] font-semibold text-gray-700 dark:text-slate-300">
                    US Data Times (Comma-sep IST)
                  </span>
                  <input
                    type="text"
                    value={draft.mcx.usDataAlertTimes.join(', ')}
                    onChange={(e) =>
                      setDraft({
                        ...draft,
                        mcx: {
                          ...draft.mcx,
                          usDataAlertTimes: e.target.value
                            .split(',')
                            .map((s) => s.trim())
                            .filter(Boolean),
                        },
                      })
                    }
                    className="font-mono-num rounded-lg border border-gray-300 bg-white px-2.5 py-1.5 text-xs font-bold text-gray-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                  />
                </label>
              </div>
            </div>
          )}

          {tab === 'stocks' && (
            <div className="space-y-4">
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4">
                {numField('Volume SMA Length', draft.stocks.volumeSmaLength, (v) =>
                  setDraft({ ...draft, stocks: { ...draft.stocks, volumeSmaLength: v } })
                )}
                {numField(
                  'Min RVOL (2.0x)',
                  draft.stocks.minRvol,
                  (v) => setDraft({ ...draft, stocks: { ...draft.stocks, minRvol: v } }),
                  0.1
                )}
                {numField('Fast EMA', draft.stocks.emaFast, (v) =>
                  setDraft({ ...draft, stocks: { ...draft.stocks, emaFast: v } })
                )}
                {numField('Slow EMA', draft.stocks.emaSlow, (v) =>
                  setDraft({ ...draft, stocks: { ...draft.stocks, emaSlow: v } })
                )}
                {numField('ADX Min Level', draft.stocks.adxThreshold, (v) =>
                  setDraft({ ...draft, stocks: { ...draft.stocks, adxThreshold: v } })
                )}
                {numField('RSI CE Min (>60)', draft.stocks.rsiCeMin, (v) =>
                  setDraft({ ...draft, stocks: { ...draft.stocks, rsiCeMin: v } })
                )}
                {numField('RSI PE Max (<40)', draft.stocks.rsiPeMax, (v) =>
                  setDraft({ ...draft, stocks: { ...draft.stocks, rsiPeMax: v } })
                )}
                {numField('Expiry Roll Days (3)', draft.stocks.expiryRollDaysBefore, (v) =>
                  setDraft({ ...draft, stocks: { ...draft.stocks, expiryRollDaysBefore: v } })
                )}
                {numField(
                  'SL ATR Mult',
                  draft.stocks.slAtrMultiplier,
                  (v) => setDraft({ ...draft, stocks: { ...draft.stocks, slAtrMultiplier: v } }),
                  0.1
                )}
                {numField(
                  'Tgt-1 ATR Mult',
                  draft.stocks.tgt1AtrMultiplier,
                  (v) => setDraft({ ...draft, stocks: { ...draft.stocks, tgt1AtrMultiplier: v } }),
                  0.1
                )}
                {numField(
                  'Tgt-2 ATR Mult',
                  draft.stocks.tgt2AtrMultiplier,
                  (v) => setDraft({ ...draft, stocks: { ...draft.stocks, tgt2AtrMultiplier: v } }),
                  0.1
                )}
                <label className="classic-subtle flex flex-col gap-1 rounded-xl p-2.5">
                  <span className="text-[11px] font-semibold text-gray-700 dark:text-slate-300">Option Strike Choice</span>
                  <select
                    value={draft.stocks.strikeSelection}
                    onChange={(e) =>
                      setDraft({
                        ...draft,
                        stocks: {
                          ...draft.stocks,
                          strikeSelection: e.target.value as 'ATM' | 'ITM_1',
                        },
                      })
                    }
                    className="rounded-lg border border-gray-300 bg-white px-2.5 py-1.5 text-xs font-bold text-gray-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                  >
                    <option value="ATM">ATM (At-The-Money)</option>
                    <option value="ITM_1">1-Step ITM (Higher Liquidity)</option>
                  </select>
                </label>
              </div>

              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                {toggleField(
                  'Require PDH / PDL Breakout (Pro)',
                  'Stock must break Previous Day High (CE) or Previous Day Low (PE)',
                  draft.stocks.requirePdhPdlBreakout,
                  (v) =>
                    setDraft({ ...draft, stocks: { ...draft.stocks, requirePdhPdlBreakout: v } })
                )}
                {toggleField(
                  'Option Chart VWAP Filter',
                  'Confirm Stock Option Premium > Option Session VWAP',
                  draft.stocks.enableOptionVwapFilter,
                  (v) =>
                    setDraft({ ...draft, stocks: { ...draft.stocks, enableOptionVwapFilter: v } })
                )}
              </div>
            </div>
          )}

          {tab === 'scripts' && (
            <div className="overflow-x-auto rounded-xl border border-gray-200 dark:border-slate-800">
              <table className="w-full min-w-[680px] text-left text-xs">
                <thead className="classic-thead text-[11px] uppercase">
                  <tr>
                    <th className="px-3 py-2.5">Active</th>
                    <th className="px-3 py-2.5">Script</th>
                    <th className="px-3 py-2.5">Segment</th>
                    <th className="px-3 py-2.5">Lot Size</th>
                    <th className="px-3 py-2.5">Strike Step</th>
                    <th className="px-3 py-2.5">Expiry Type</th>
                    <th className="px-3 py-2.5">Weekday</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-200 dark:divide-slate-800">
                  {draft.scripts.map((sc, idx) => (
                    <tr key={sc.id}>
                      <td className="px-3 py-2">
                        <input
                          type="checkbox"
                          checked={sc.enabled}
                          onChange={(e) => {
                            const next = [...draft.scripts];
                            next[idx] = { ...sc, enabled: e.target.checked };
                            setDraft({ ...draft, scripts: next });
                          }}
                          className="h-4 w-4 accent-green-600"
                        />
                      </td>
                      <td className="px-3 py-2 font-bold text-gray-900 dark:text-white">{sc.displayName}</td>
                      <td className="px-3 py-2 text-gray-500 dark:text-slate-400">{sc.segment}</td>
                      <td className="px-3 py-2">
                        <input
                          type="number"
                          value={sc.lotSize}
                          onChange={(e) => {
                            const next = [...draft.scripts];
                            next[idx] = { ...sc, lotSize: Number(e.target.value) };
                            setDraft({ ...draft, scripts: next });
                          }}
                          className="font-mono-num w-20 rounded border border-gray-300 bg-white px-2 py-1 text-gray-900 dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                        />
                      </td>
                      <td className="px-3 py-2">
                        <input
                          type="number"
                          value={sc.strikeStep}
                          onChange={(e) => {
                            const next = [...draft.scripts];
                            next[idx] = { ...sc, strikeStep: Number(e.target.value) };
                            setDraft({ ...draft, scripts: next });
                          }}
                          className="font-mono-num w-20 rounded border border-gray-300 bg-white px-2 py-1 text-gray-900 dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                        />
                      </td>
                      <td className="px-3 py-2">
                        <select
                          value={sc.expiryType}
                          onChange={(e) => {
                            const next = [...draft.scripts];
                            next[idx] = {
                              ...sc,
                              expiryType: e.target.value as 'WEEKLY' | 'MONTHLY',
                            };
                            setDraft({ ...draft, scripts: next });
                          }}
                          className="rounded border border-gray-300 bg-white px-2 py-1 text-gray-900 dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                        >
                          <option value="WEEKLY">WEEKLY</option>
                          <option value="MONTHLY">MONTHLY</option>
                        </select>
                      </td>
                      <td className="px-3 py-2">
                        <select
                          value={sc.expiryWeekday}
                          onChange={(e) => {
                            const next = [...draft.scripts];
                            next[idx] = { ...sc, expiryWeekday: Number(e.target.value) };
                            setDraft({ ...draft, scripts: next });
                          }}
                          className="rounded border border-gray-300 bg-white px-2 py-1 text-gray-900 dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                        >
                          {WEEKDAYS.map((w) => (
                            <option key={w.val} value={w.val}>
                              {w.label}
                            </option>
                          ))}
                        </select>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {tab === 'execution' && (
            <div className="space-y-4">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                {numField(
                  'Live Tick Interval (200–250ms = 4–5x/sec)',
                  draft.execution.tickIntervalMs,
                  (v) =>
                    setDraft({
                      ...draft,
                      execution: { ...draft.execution, tickIntervalMs: v },
                    }),
                  10,
                  200
                )}
                {numField(
                  'CONTRACT OVER Retention (Days)',
                  draft.execution.contractOverRetentionDays,
                  (v) =>
                    setDraft({
                      ...draft,
                      execution: { ...draft.execution, contractOverRetentionDays: v },
                    })
                )}
                {numField(
                  'Min Indicator Alignment Chance (%)',
                  draft.execution.minChanceThreshold,
                  (v) =>
                    setDraft({
                      ...draft,
                      execution: { ...draft.execution, minChanceThreshold: v },
                    })
                )}
                <div className="classic-subtle flex flex-col gap-1 rounded-xl p-2.5">
                  <span className="text-[11px] font-semibold text-gray-700 dark:text-slate-300">
                    CONTRACT OVER Move Rule (Enforced)
                  </span>
                  <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-1.5 text-xs font-bold text-emerald-700 dark:text-emerald-300">
                    Keep in Tips Tab after Target-1 • Move to CONTRACT OVER only on Target-2 Achieve or SL Hit
                  </div>
                </div>
                <div className="classic-subtle flex flex-col gap-1 rounded-xl p-2.5">
                  <span className="text-[11px] font-semibold text-gray-700 dark:text-slate-300">
                    Rahul’s Ind 2 Min Profit Gate (Enforced)
                  </span>
                  <div className="rounded-lg border border-cyan-500/30 bg-cyan-500/10 px-2.5 py-1.5 text-xs font-bold text-cyan-700 dark:text-cyan-300">
                    Minimum 30 TGT Points profit potential required to create a suggestion box or Tips Tab entry
                  </div>
                </div>
              </div>

              {toggleField(
                'Screen Notification Audio Chime',
                'Play chime when new indicator suggestion triggers or Target/SL hits',
                draft.execution.soundEnabled,
                (v) =>
                  setDraft({
                    ...draft,
                    execution: { ...draft.execution, soundEnabled: v },
                  })
              )}

              {/* Push Notifications & Multi-Device Diagnostics */}
              <div className="classic-subtle space-y-3 rounded-xl p-3.5 sm:p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Bell className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
                    <div>
                      <div className="text-xs font-extrabold text-gray-900 dark:text-white">
                        Push Notifications &amp; Multi-Device Diagnostics
                      </div>
                      <div className="text-[11px] text-gray-500 dark:text-slate-400">
                        Verify background &amp; closed-app alert delivery across all signed-in devices.
                      </div>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      disabled={diagLoading}
                      onClick={() => void loadPushDiag(true)}
                      className="inline-flex items-center gap-1 rounded-lg border border-gray-300 bg-white px-2.5 py-1.5 text-[11px] font-bold text-gray-700 hover:bg-gray-50 disabled:opacity-60 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                    >
                      <RefreshCw className={`h-3 w-3 ${diagLoading ? 'animate-spin' : ''}`} />
                      <span>Refresh</span>
                    </button>
                    <button
                      type="button"
                      disabled={pushBusy}
                      onClick={() => {
                        void onTogglePush().then(() => void loadPushDiag(true));
                      }}
                      className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-[11px] font-bold text-white disabled:opacity-60 ${
                        pushSubscribed
                          ? 'bg-slate-700 hover:bg-slate-800 dark:bg-slate-600'
                          : 'bg-emerald-600 hover:bg-emerald-700'
                      }`}
                    >
                      <span>
                        {pushBusy
                          ? 'Working...'
                          : pushSubscribed
                            ? 'Disable This Device'
                            : 'Enable This Device'}
                      </span>
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-4">
                  <div className="rounded-lg border border-gray-200 bg-white p-2.5 dark:border-slate-700/80 dark:bg-slate-900/70">
                    <div className="text-[10px] font-semibold uppercase tracking-wide text-gray-500 dark:text-slate-400">
                      Browser Permission
                    </div>
                    <div
                      className={`mt-1 flex items-center gap-1 text-xs font-extrabold ${
                        browserPermission === 'granted'
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : browserPermission === 'denied'
                            ? 'text-rose-600 dark:text-rose-400'
                            : 'text-amber-600 dark:text-amber-400'
                      }`}
                    >
                      {browserPermission === 'granted' ? (
                        <CheckCircle2 className="h-3.5 w-3.5" />
                      ) : (
                        <AlertCircle className="h-3.5 w-3.5" />
                      )}
                      <span className="capitalize">{browserPermission}</span>
                    </div>
                  </div>

                  <div className="rounded-lg border border-gray-200 bg-white p-2.5 dark:border-slate-700/80 dark:bg-slate-900/70">
                    <div className="text-[10px] font-semibold uppercase tracking-wide text-gray-500 dark:text-slate-400">
                      This Device
                    </div>
                    <div
                      className={`mt-1 flex items-center gap-1 text-xs font-extrabold ${
                        pushSubscribed
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : 'text-amber-600 dark:text-amber-400'
                      }`}
                    >
                      {pushSubscribed ? (
                        <CheckCircle2 className="h-3.5 w-3.5" />
                      ) : (
                        <AlertCircle className="h-3.5 w-3.5" />
                      )}
                      <span>{pushSubscribed ? 'Subscribed' : 'Not Subscribed'}</span>
                    </div>
                  </div>

                  <div className="rounded-lg border border-gray-200 bg-white p-2.5 dark:border-slate-700/80 dark:bg-slate-900/70">
                    <div className="text-[10px] font-semibold uppercase tracking-wide text-gray-500 dark:text-slate-400">
                      VAPID Keypair
                    </div>
                    <div
                      className={`mt-1 flex items-center gap-1 text-xs font-extrabold ${
                        pushDiag?.vapidKeypairValid
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : 'text-rose-600 dark:text-rose-400'
                      }`}
                    >
                      {pushDiag?.vapidKeypairValid ? (
                        <CheckCircle2 className="h-3.5 w-3.5" />
                      ) : (
                        <AlertCircle className="h-3.5 w-3.5" />
                      )}
                      <span>
                        {diagLoading && !pushDiag
                          ? 'Checking...'
                          : pushDiag?.vapidKeypairValid
                            ? 'Matched OK'
                            : 'Mismatch / Missing'}
                      </span>
                    </div>
                  </div>

                  <div className="rounded-lg border border-gray-200 bg-white p-2.5 dark:border-slate-700/80 dark:bg-slate-900/70">
                    <div className="text-[10px] font-semibold uppercase tracking-wide text-gray-500 dark:text-slate-400">
                      Firestore Device Sync
                    </div>
                    <div
                      className={`mt-1 flex items-center gap-1 text-xs font-extrabold ${
                        pushDiag?.firestoreConnected
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : 'text-amber-600 dark:text-amber-400'
                      }`}
                    >
                      {pushDiag?.firestoreConnected ? (
                        <CheckCircle2 className="h-3.5 w-3.5" />
                      ) : (
                        <AlertCircle className="h-3.5 w-3.5" />
                      )}
                      <span>
                        {diagLoading && !pushDiag
                          ? 'Checking...'
                          : pushDiag?.firestoreConnected
                            ? `Connected (${pushDiag.subscriptionCount})`
                            : `Local Only (${pushDiag?.subscriptionCount ?? 0})`}
                      </span>
                    </div>
                  </div>
                </div>

                {pushDiag?.vapidError && (
                  <div className="rounded-lg border border-rose-400/50 bg-rose-50 px-3 py-2 text-[11px] font-semibold text-rose-800 dark:border-rose-500/40 dark:bg-rose-500/10 dark:text-rose-200">
                    <strong>VAPID Error:</strong> {pushDiag.vapidError}
                  </div>
                )}

                {pushDiag?.firestoreError && (
                  <div className="rounded-lg border border-amber-400/50 bg-amber-50 px-3 py-2 text-[11px] font-semibold text-amber-900 dark:border-amber-500/40 dark:bg-amber-500/10 dark:text-amber-200">
                    <strong>Firestore Sync Error:</strong> {pushDiag.firestoreError}
                  </div>
                )}

                {pushDiag && pushDiag.missingEnv.length > 0 && (
                  <div className="rounded-lg border border-amber-400/50 bg-amber-50 px-3 py-2 text-[11px] font-semibold text-amber-900 dark:border-amber-500/40 dark:bg-amber-500/10 dark:text-amber-200">
                    <strong>Missing Server Env Vars:</strong> {pushDiag.missingEnv.join(', ')}
                  </div>
                )}

                <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                  <span className="text-[11px] text-gray-500 dark:text-slate-400">
                    Registered devices:{' '}
                    <strong className="font-mono-num text-gray-900 dark:text-white">
                      {pushDiag?.subscriptionCount ?? '—'}
                    </strong>
                  </span>
                  <button
                    type="button"
                    disabled={testingPush}
                    onClick={() => void handleTestPush()}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-cyan-600 px-3.5 py-2 text-xs font-extrabold text-white shadow-xs transition hover:bg-cyan-700 disabled:opacity-60"
                  >
                    <Send className="h-3.5 w-3.5" />
                    <span>
                      {testingPush ? 'Sending Test Push...' : 'Send Test Push to All Devices'}
                    </span>
                  </button>
                </div>

                {testResult && (
                  <div
                    className={`rounded-lg border px-3 py-2 text-[11px] font-semibold ${
                      (testResult.sent ?? 0) > 0 && (testResult.failed ?? 0) === 0
                        ? 'border-emerald-400/50 bg-emerald-50 text-emerald-900 dark:border-emerald-500/40 dark:bg-emerald-500/10 dark:text-emerald-200'
                        : 'border-rose-400/50 bg-rose-50 text-rose-900 dark:border-rose-500/40 dark:bg-rose-500/10 dark:text-rose-200'
                    }`}
                  >
                    <div className="font-mono-num">
                      Result — Sent: {testResult.sent ?? 0} • Failed: {testResult.failed ?? 0} •
                      Expired Removed: {testResult.removed ?? 0} • Registered:{' '}
                      {testResult.subscriptionCount ?? 0}
                    </div>
                    {testResult.errorDetails && testResult.errorDetails.length > 0 && (
                      <ul className="mt-1 list-disc space-y-0.5 pl-4 font-normal">
                        {testResult.errorDetails.map((e, i) => (
                          <li key={i}>{e}</li>
                        ))}
                      </ul>
                    )}
                    {!testResult.errorDetails?.length && testResult.error && (
                      <div className="mt-1 font-normal">{testResult.error}</div>
                    )}
                  </div>
                )}
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-gray-200 bg-gray-100 px-4 py-3 dark:border-slate-800 dark:bg-slate-900/60 sm:px-6">
          <button
            type="button"
            disabled={saving}
            onClick={handleReset}
            className="inline-flex items-center gap-1.5 rounded-xl border border-gray-300 bg-white px-3.5 py-2 text-xs font-bold text-gray-700 hover:bg-gray-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            <span>Reset Defaults</span>
          </button>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl border border-gray-300 bg-white px-4 py-2 text-xs font-bold text-gray-700 hover:bg-gray-50 dark:border-slate-700 dark:bg-transparent dark:text-slate-300 dark:hover:bg-slate-800"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={saving}
              onClick={handleSave}
              className="inline-flex items-center gap-1.5 rounded-xl bg-green-600 px-5 py-2 text-xs font-extrabold text-white shadow-sm hover:bg-green-700"
            >
              <Save className="h-3.5 w-3.5" />
              <span>{saving ? 'Saving...' : 'Save & Apply Rules'}</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

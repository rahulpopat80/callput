import React, { useState } from 'react';
import {
  AlertTriangle,
  Award,
  Clock,
  Flame,
  RefreshCw,
  ShieldAlert,
  Target,
  TrendingUp,
  Trophy,
} from 'lucide-react';
import {
  AccuracyMetrics,
  HeavyweightBreadth,
  LifetimeBestSummary,
  McxSessionStatus,
} from '../../shared/types';
import { formatInr } from '../utils/format';

interface AccuracyMeterProps {
  accuracy: AccuracyMetrics;
  accuracyInd1: AccuracyMetrics;
  accuracyInd2: AccuracyMetrics;
  lifetimeBest?: LifetimeBestSummary;
  breadth: HeavyweightBreadth[];
  mcxStatus: McxSessionStatus;
  onTriggerScan: () => void;
}

const GAUGE_SEGMENTS: Array<{ startDeg: number; endDeg: number; color: string }> = [
  { startDeg: 180, endDeg: 145.6, color: '#EE3216' }, // Red (0-20%)
  { startDeg: 142.4, endDeg: 109.6, color: '#FF8A00' }, // Orange (20-40%)
  { startDeg: 106.4, endDeg: 73.6, color: '#FFD400' }, // Yellow (40-60%)
  { startDeg: 70.4, endDeg: 37.6, color: '#77D100' }, // Lime (60-80%)
  { startDeg: 34.4, endDeg: 0, color: '#02C21A' }, // Green (80-100%)
];

function polarPt(cx: number, cy: number, r: number, angleDeg: number) {
  const rad = (angleDeg * Math.PI) / 180;
  return { x: cx + r * Math.cos(rad), y: cy - r * Math.sin(rad) };
}

function buildSectorPath(
  cx: number,
  cy: number,
  innerR: number,
  outerR: number,
  startDeg: number,
  endDeg: number
): string {
  const oStart = polarPt(cx, cy, outerR, startDeg);
  const oEnd = polarPt(cx, cy, outerR, endDeg);
  const iEnd = polarPt(cx, cy, innerR, endDeg);
  const iStart = polarPt(cx, cy, innerR, startDeg);
  return [
    `M ${oStart.x.toFixed(2)} ${oStart.y.toFixed(2)}`,
    `A ${outerR} ${outerR} 0 0 1 ${oEnd.x.toFixed(2)} ${oEnd.y.toFixed(2)}`,
    `L ${iEnd.x.toFixed(2)} ${iEnd.y.toFixed(2)}`,
    `A ${innerR} ${innerR} 0 0 0 ${iStart.x.toFixed(2)} ${iStart.y.toFixed(2)}`,
    'Z',
  ].join(' ');
}

function segmentColorForPct(pct: number, hasClosed: boolean): string {
  if (!hasClosed) return '#64748B';
  if (pct < 20) return '#EE3216';
  if (pct < 40) return '#FF8A00';
  if (pct < 60) return '#EAB308';
  if (pct < 80) return '#77D100';
  return '#02C21A';
}

const MiniGaugeCard: React.FC<{
  title: string;
  subtitle: string;
  accent: 'amber' | 'cyan';
  metrics: AccuracyMetrics;
}> = ({ title, subtitle, accent, metrics }) => {
  const pct = Math.min(100, Math.max(0, metrics.accuracyPct));
  const needleAngle = -90 + (pct / 100) * 180;
  const hasClosed = metrics.successCount + metrics.failCount > 0;
  const pctColor = segmentColorForPct(pct, hasClosed);
  const badgeClass =
    accent === 'amber'
      ? 'bg-amber-100 text-amber-800 dark:bg-amber-500/20 dark:text-amber-300'
      : 'bg-cyan-100 text-cyan-800 dark:bg-cyan-500/20 dark:text-cyan-300';

  return (
    <div className="classic-subtle flex min-w-0 flex-col justify-between gap-2 rounded-xl p-2 sm:p-2.5">
      <div className="flex flex-wrap items-center justify-between gap-1">
        <span className={`rounded px-1.5 py-0.5 text-[10px] font-extrabold ${badgeClass}`}>
          {title}
        </span>
        <span className="font-mono-num text-[10px] font-semibold text-gray-500 dark:text-slate-400">
          {subtitle}
        </span>
      </div>

      {/* 5-Segment Speedometer Gauge (Matching Reference Image-2) */}
      <div className="relative mx-auto flex w-full max-w-[172px] flex-col items-center justify-center">
        <svg viewBox="0 0 160 94" className="w-full overflow-visible">
          {GAUGE_SEGMENTS.map((seg, idx) => (
            <path
              key={idx}
              d={buildSectorPath(80, 80, 44, 72, seg.startDeg, seg.endDeg)}
              fill={seg.color}
            />
          ))}

          {/* Tapered Teardrop Pointer Needle with Hollow Pivot Ring */}
          <g
            transform={`translate(80, 80) rotate(${needleAngle})`}
            className="transition-transform duration-700 ease-out"
          >
            <path
              d="M -8.5 0 A 8.5 8.5 0 1 0 8.5 0 L 1.6 -53 A 1.6 1.6 0 0 0 -1.6 -53 Z"
              className="fill-[#13293d] stroke-white/80 dark:fill-slate-100 dark:stroke-[#0f171c]"
              strokeWidth="1"
            />
            <circle
              cx="0"
              cy="0"
              r="3.8"
              className="fill-white dark:fill-[#131a18]"
            />
          </g>
        </svg>

        <div className="mt-1 text-center">
          <div className="font-mono-num text-lg font-extrabold leading-tight" style={{ color: pctColor }}>
            {pct.toFixed(1)}%
          </div>
          <div className="text-[9px] font-bold uppercase tracking-wider text-gray-500 dark:text-slate-400">
            {metrics.totalSuggestions} Signals
          </div>
        </div>
      </div>

      {/* Compact Metrics Grid */}
      <div className="grid grid-cols-2 gap-1.5 text-[10px]">
        <div className="rounded-lg border border-green-200 bg-green-50/70 px-2 py-1.5 dark:border-emerald-500/25 dark:bg-emerald-500/10">
          <div className="flex items-center justify-between font-bold text-green-700 dark:text-emerald-400">
            <span>Hit</span>
            <Target className="h-3 w-3" />
          </div>
          <div className="font-mono-num font-extrabold text-green-700 dark:text-emerald-400">
            {metrics.successCount}{' '}
            <span className="text-[9px] font-semibold opacity-80">
              ({metrics.tgt1Count}/{metrics.tgt2Count})
            </span>
          </div>
        </div>

        <div className="rounded-lg border border-red-200 bg-red-50/70 px-2 py-1.5 dark:border-red-500/25 dark:bg-red-500/10">
          <div className="flex items-center justify-between font-bold text-red-700 dark:text-red-400">
            <span>SL Hit</span>
            <ShieldAlert className="h-3 w-3" />
          </div>
          <div className="font-mono-num font-extrabold text-red-700 dark:text-red-400">
            {metrics.failCount}
          </div>
        </div>

        <div className="rounded-lg border border-gray-200 bg-white/80 px-2 py-1 dark:border-[#222e2a] dark:bg-[#131a18]">
          <div className="flex items-center justify-between font-semibold text-gray-600 dark:text-slate-400">
            <span>Open</span>
            <Award className="h-2.5 w-2.5" />
          </div>
          <div className="font-mono-num font-extrabold text-gray-900 dark:text-white">
            {metrics.openCount}
          </div>
        </div>

        <div className="rounded-lg border border-gray-200 bg-white/80 px-2 py-1 dark:border-[#222e2a] dark:bg-[#131a18]">
          <div className="flex items-center justify-between font-semibold text-gray-600 dark:text-slate-400">
            <span>Net</span>
            <TrendingUp className="h-2.5 w-2.5" />
          </div>
          <div
            className={`font-mono-num truncate font-extrabold ${
              metrics.netPnlRs >= 0
                ? 'text-green-600 dark:text-emerald-400'
                : 'text-red-600 dark:text-red-400'
            }`}
          >
            {formatInr(metrics.netPnlRs, true)}
          </div>
        </div>
      </div>
    </div>
  );
};

export const AccuracyMeter: React.FC<AccuracyMeterProps> = ({
  accuracy,
  accuracyInd1,
  accuracyInd2,
  lifetimeBest,
  breadth,
  mcxStatus,
  onTriggerScan,
}) => {
  const [panelTab, setPanelTab] = useState<'meter' | 'breadth'>('meter');

  return (
    <div className="classic-card flex flex-col justify-between gap-3 rounded-2xl p-4">
      {/* Top Pill Switcher modeled on Image-3 right-hand Create Order tabs */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="inline-flex rounded-xl border border-gray-300 bg-gray-100 p-0.5 dark:border-[#222e2a] dark:bg-[#17201d]">
          <button
            type="button"
            onClick={() => setPanelTab('meter')}
            className={`rounded-lg px-2.5 py-1.5 text-[11px] font-extrabold transition sm:px-3 sm:text-xs ${
              panelTab === 'meter'
                ? 'bg-emerald-500 text-slate-950'
                : 'text-gray-600 dark:text-slate-400'
            }`}
          >
            Accuracy Meter
          </button>
          <button
            type="button"
            onClick={() => setPanelTab('breadth')}
            className={`rounded-lg px-2.5 py-1.5 text-[11px] font-extrabold transition sm:px-3 sm:text-xs ${
              panelTab === 'breadth'
                ? 'bg-emerald-500 text-slate-950'
                : 'text-gray-600 dark:text-slate-400'
            }`}
          >
            Breadth &amp; MCX
          </button>
        </div>

        <span className="font-mono-num text-[11px] font-bold text-gray-500 dark:text-slate-400">
          {accuracy.totalSuggestions} Total Signals
        </span>
      </div>

      {panelTab === 'meter' ? (
        <div className="flex flex-1 flex-col justify-between gap-2.5">
          {/* Separate Accuracy Meters for Rahul's Ind 1 and Rahul's Ind 2 */}
          <div className="grid grid-cols-1 gap-2 min-[380px]:grid-cols-2 sm:gap-2.5">
            <MiniGaugeCard
              title="Rahul's Ind 1"
              subtitle="AI DIGITAL"
              accent="amber"
              metrics={accuracyInd1}
            />
            <MiniGaugeCard
              title="Rahul's Ind 2"
              subtitle="ST / CPR / ORB"
              accent="cyan"
              metrics={accuracyInd2}
            />
          </div>

          {/* Combined Summary Line */}
          <div className="classic-subtle flex flex-wrap items-center justify-between gap-2 rounded-xl px-3 py-2 text-[11px]">
            <span className="font-bold text-gray-700 dark:text-slate-300">
              Combined: {accuracy.successCount} Hit / {accuracy.failCount} SL •{' '}
              {accuracy.accuracyPct.toFixed(1)}%
            </span>
            <span
              className={`font-mono-num font-extrabold ${
                accuracy.netPnlRs >= 0
                  ? 'text-green-600 dark:text-emerald-400'
                  : 'text-red-600 dark:text-red-400'
              }`}
            >
              {formatInr(accuracy.netPnlRs, true)}
            </span>
          </div>

          {/* Permanent Lifetime #1 Script Strip */}
          {(lifetimeBest?.ind1Best || lifetimeBest?.ind2Best) && (
            <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
              {lifetimeBest?.ind1Best && (
                <div className="flex items-center justify-between gap-1.5 rounded-lg border border-amber-500/35 bg-amber-50/70 px-2 py-1 text-[10px] dark:bg-amber-500/10">
                  <span className="flex items-center gap-1 truncate font-bold text-amber-800 dark:text-amber-300">
                    <Trophy className="h-3 w-3 shrink-0" />
                    <span className="truncate">Ind 1 #1: {lifetimeBest.ind1Best.scriptName}</span>
                  </span>
                  <span
                    className={`font-mono-num shrink-0 font-extrabold ${
                      lifetimeBest.ind1Best.netPnlRs >= 0
                        ? 'text-green-700 dark:text-emerald-400'
                        : 'text-red-600 dark:text-red-400'
                    }`}
                  >
                    {formatInr(lifetimeBest.ind1Best.netPnlRs, true)}
                  </span>
                </div>
              )}
              {lifetimeBest?.ind2Best && (
                <div className="flex items-center justify-between gap-1.5 rounded-lg border border-cyan-500/35 bg-cyan-50/70 px-2 py-1 text-[10px] dark:bg-cyan-500/10">
                  <span className="flex items-center gap-1 truncate font-bold text-cyan-800 dark:text-cyan-300">
                    <Trophy className="h-3 w-3 shrink-0" />
                    <span className="truncate">Ind 2 #1: {lifetimeBest.ind2Best.scriptName}</span>
                  </span>
                  <span
                    className={`font-mono-num shrink-0 font-extrabold ${
                      lifetimeBest.ind2Best.netPnlRs >= 0
                        ? 'text-green-700 dark:text-emerald-400'
                        : 'text-red-600 dark:text-red-400'
                    }`}
                  >
                    {formatInr(lifetimeBest.ind2Best.netPnlRs, true)}
                  </span>
                </div>
              )}
            </div>
          )}
        </div>
      ) : (
        <div className="flex flex-1 flex-col justify-between gap-2.5">
          {breadth.map((b) => (
            <div key={b.indexId} className="classic-subtle rounded-xl p-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-extrabold text-gray-900 dark:text-white">
                  {b.indexId} Heavyweights
                </span>
                <span
                  className={`rounded px-1.5 py-0.5 text-[10px] font-bold ${
                    b.bias === 'BULLISH'
                      ? 'bg-green-100 text-green-700 dark:bg-emerald-500/20 dark:text-emerald-400'
                      : b.bias === 'BEARISH'
                        ? 'bg-red-100 text-red-700 dark:bg-red-500/20 dark:text-red-400'
                        : 'bg-gray-200 text-gray-700 dark:bg-slate-800 dark:text-slate-300'
                  }`}
                >
                  {b.bias} ({b.bullishCount}/{b.total})
                </span>
              </div>
              <div className="mt-2 flex flex-wrap gap-1.5">
                {b.stocks.map((st) => (
                  <span
                    key={st.id}
                    className={`font-mono-num rounded border px-2 py-0.5 text-[10px] font-bold ${
                      st.aboveVwap && st.changePct >= 0
                        ? 'border-green-300 bg-green-50 text-green-700 dark:border-emerald-500/30 dark:bg-emerald-500/10 dark:text-emerald-400'
                        : !st.aboveVwap && st.changePct < 0
                          ? 'border-red-300 bg-red-50 text-red-700 dark:border-red-500/30 dark:bg-red-500/10 dark:text-red-400'
                          : 'border-gray-300 bg-white text-gray-700 dark:border-[#24322d] dark:bg-[#131a18] dark:text-slate-300'
                    }`}
                  >
                    {st.id.replace('BANK', '')} {st.changePct >= 0 ? '+' : ''}
                    {st.changePct.toFixed(1)}%
                  </span>
                ))}
              </div>
            </div>
          ))}
        </div>
      )}

      {/* MCX Status Strip + Emerald CTA Button (Matching Image-3 bottom CTA) */}
      <div className="space-y-2">
        <div
          className={`flex items-center justify-between gap-2 rounded-xl border px-3 py-2 text-[11px] ${
            mcxStatus.isUsDataAlertActive
              ? 'border-red-400 bg-red-50 text-red-800 dark:border-red-500/50 dark:bg-red-500/15 dark:text-red-200 animate-pulse'
              : mcxStatus.isPrimeHours
                ? 'border-green-300 bg-green-50 text-green-800 dark:border-emerald-500/35 dark:bg-emerald-500/10 dark:text-emerald-300'
                : 'border-gray-200 bg-gray-100 text-gray-700 dark:border-[#222e2a] dark:bg-[#17201d] dark:text-slate-300'
          }`}
        >
          <span className="flex min-w-0 items-center gap-1.5 font-semibold">
            {mcxStatus.isUsDataAlertActive ? (
              <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-red-600 dark:text-red-400" />
            ) : mcxStatus.isPrimeHours ? (
              <Flame className="h-3.5 w-3.5 shrink-0 text-green-600 dark:text-emerald-400" />
            ) : (
              <Clock className="h-3.5 w-3.5 shrink-0" />
            )}
            <span className="truncate">
              {mcxStatus.isUsDataAlertActive
                ? mcxStatus.usDataAlertMessage
                : mcxStatus.isPrimeHours
                  ? 'MCX Prime Session Live (5:30–10:30 PM)'
                  : 'MCX Standard Session'}
            </span>
          </span>
          {mcxStatus.nextUsDataTime && (
            <span className="font-mono-num shrink-0 font-bold">
              US: {mcxStatus.nextUsDataTime}
            </span>
          )}
        </div>

        <button
          type="button"
          onClick={onTriggerScan}
          className="flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-500 py-2.5 text-xs font-extrabold text-slate-950 shadow-sm transition hover:bg-emerald-400"
        >
          <RefreshCw className="h-3.5 w-3.5" />
          <span>Scan All 5-Min Indicators Now</span>
        </button>
      </div>
    </div>
  );
};

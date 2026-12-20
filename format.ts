export function formatNumber(val: number, decimals = 2): string {
  if (!Number.isFinite(val)) return '-';
  return val.toLocaleString('en-IN', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
}

export function formatInr(val: number, showSign = false): string {
  if (!Number.isFinite(val)) return '₹0';
  const abs = Math.abs(Math.round(val)).toLocaleString('en-IN');
  if (val < 0) return `-₹${abs}`;
  if (showSign && val > 0) return `+₹${abs}`;
  return `₹${abs}`;
}

export function formatRemainingDays(createdOrClosedAt: number, retentionDays: number): string {
  const expiresAt = createdOrClosedAt + retentionDays * 24 * 60 * 60 * 1000;
  const diffMs = Math.max(0, expiresAt - Date.now());
  const days = Math.ceil(diffMs / (24 * 60 * 60 * 1000));
  return `${days}d left`;
}

/**
 * Formats "12:35:00 PM" -> "12:35 PM" (strips seconds for clean display).
 */
export function formatShortTime(timeStr: string): string {
  if (!timeStr) return '';
  const cleaned = timeStr.trim();
  const m = cleaned.match(/^(\d{1,2}):(\d{2})(?::\d{2})?\s*(AM|PM)?$/i);
  if (!m) return cleaned;
  const hh = m[1];
  const mm = m[2];
  const mer = m[3] ? ` ${m[3].toUpperCase()}` : '';
  return `${hh}:${mm}${mer}`;
}

/**
 * Formats elapsed time since entry arrived, e.g. "Just now", "1 Min ago", "2 Hr 15 Min ago", "1 Day 3 Hr ago".
 */
export function formatRelativeAgo(timestampMs: number, nowMs = Date.now()): string {
  if (!Number.isFinite(timestampMs) || timestampMs <= 0) return '';
  const diffMs = Math.max(0, nowMs - timestampMs);
  const totalMins = Math.floor(diffMs / 60000);
  if (totalMins < 1) return 'Just now';
  if (totalMins < 60) return `${totalMins} Min ago`;
  const totalHrs = Math.floor(totalMins / 60);
  const remMins = totalMins % 60;
  if (totalHrs < 24) {
    return remMins > 0 ? `${totalHrs} Hr ${remMins} Min ago` : `${totalHrs} Hr ago`;
  }
  const days = Math.floor(totalHrs / 24);
  const remHrs = totalHrs % 24;
  return remHrs > 0 ? `${days} Day ${remHrs} Hr ago` : `${days} Day ago`;
}

/**
 * Formats Narration exactly as requested, e.g. "SBIN,29 DEC 2026,1020.00,PE".
 */
export function formatNarration(sig: {
  scriptId?: string;
  scriptName?: string;
  expDate?: string;
  strikePrice: number;
  callPut: 'CE' | 'PE';
}): string {
  const rawScript = String(sig.scriptId || sig.scriptName || '').trim().toUpperCase().replace(/\s+/g, '');
  const rawExp = String(sig.expDate || '').trim().toUpperCase();
  const formattedExp = rawExp.replace(/^(\d{2})([A-Z]{3})(\d{4})$/, '$1 $2 $3');
  const strikeStr = Number.isFinite(Number(sig.strikePrice))
    ? Number(sig.strikePrice).toFixed(2)
    : '0.00';
  return `${rawScript},${formattedExp},${strikeStr},${sig.callPut}`;
}

export const ENTRY_TEXT_CLASS = 'text-violet-700 dark:text-violet-300';
export const ENTRY_BOX_CLASS =
  'border-violet-300/80 bg-violet-50/90 dark:border-violet-400/40 dark:bg-violet-500/15';

export function playAlertChime(kind: 'NEW' | 'WIN' | 'SL'): void {
  try {
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.connect(gain);
    gain.connect(ctx.destination);

    if (kind === 'NEW') {
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(660, ctx.currentTime);
      osc.frequency.exponentialRampToValueAtTime(880, ctx.currentTime + 0.14);
    } else if (kind === 'WIN') {
      osc.type = 'sine';
      osc.frequency.setValueAtTime(587.33, ctx.currentTime);
      osc.frequency.exponentialRampToValueAtTime(1046.5, ctx.currentTime + 0.18);
    } else {
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(360, ctx.currentTime);
      osc.frequency.exponentialRampToValueAtTime(220, ctx.currentTime + 0.22);
    }

    gain.gain.setValueAtTime(0.08, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.26);
    osc.start();
    osc.stop(ctx.currentTime + 0.28);
  } catch {
    // Ignore autoplay restrictions before user interaction
  }
}

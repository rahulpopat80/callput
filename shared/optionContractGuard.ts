import type { FeedMode, SegmentType } from './types';
import { isDdMmmYyyyTradingDay } from './marketHolidays';

export interface OptionContractVerification {
  ok: boolean;
  reason?: string;
}

/**
 * Strict LIVE_HYBRID guard before creating any new Tips Tab suggestion:
 * - Never emit a suggestion with an unverified or holiday/weekend expiry (e.g. 25DEC2026).
 * - Never emit a suggestion with a synthetic guessed option price when live market LTP
 *   is missing (prevents bogus entries like ₹1,873 when actual option trades at ₹3,183).
 * - ACTIVE_SIMULATOR mode bypasses this guard for offline/weekend testing.
 */
export function isOptionContractVerified(opts: {
  feedMode: FeedMode;
  segment: SegmentType;
  officialExpDate?: string;
  officialLtp?: number;
}): OptionContractVerification {
  if (opts.feedMode === 'ACTIVE_SIMULATOR') {
    return { ok: true };
  }
  if (opts.segment === 'COMEX') {
    return { ok: true };
  }
  if (!opts.officialExpDate || !isDdMmmYyyyTradingDay(opts.officialExpDate)) {
    return {
      ok: false,
      reason: `Unverified or holiday expiry (${opts.officialExpDate || 'missing'})`,
    };
  }
  if (!Number.isFinite(opts.officialLtp) || (opts.officialLtp ?? 0) <= 0) {
    return {
      ok: false,
      reason: 'Live option strike LTP not yet verified from exchange feed',
    };
  }
  return { ok: true };
}

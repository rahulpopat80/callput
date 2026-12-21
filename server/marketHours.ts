import { TradingSessionStatus } from '../shared/types.ts';
import { INDIAN_TRADING_HOLIDAYS } from '../shared/marketHolidays.ts';
import { getIstParts } from './indicators.ts';

export { INDIAN_TRADING_HOLIDAYS };

// Allowed suggestion & notification window (IST): 09:00 AM – 11:30 PM for Rahul's Ind 1, Ind 2 & all engines
export const IND2_WINDOW_START_MINUTES = 9 * 60; // 09:00 IST
export const IND2_WINDOW_END_MINUTES = 23 * 60 + 30; // 23:30 IST

export function getHolidayInfo(nowMs = Date.now()): {
  dateKey: string;
  isWeekend: boolean;
  isHoliday: boolean;
  holidayName: string | null;
} {
  const ist = getIstParts(nowMs);
  const isWeekend = ist.weekday === 0 || ist.weekday === 6;
  const holidayName = INDIAN_TRADING_HOLIDAYS[ist.dateKey] ?? null;
  return {
    dateKey: ist.dateKey,
    isWeekend,
    isHoliday: Boolean(holidayName),
    holidayName,
  };
}

/**
 * Checks whether Rahul's Ind 1, Ind 2, and all other engines are allowed to emit
 * MCX, Equity, or Option suggestions & notifications at the given timestamp:
 * - Blocked on weekends (Saturday & Sunday)
 * - Blocked on Indian trading holidays
 * - Allowed strictly between 09:00 AM IST and 11:30 PM IST
 */
export function isAllSignalsWindowOpen(nowMs = Date.now()): {
  allowed: boolean;
  reason: string | null;
} {
  const ist = getIstParts(nowMs);
  const holiday = getHolidayInfo(nowMs);

  if (holiday.isWeekend) {
    return {
      allowed: false,
      reason: 'Weekend (Market Closed) — No Rahul’s Ind 1, Ind 2 or other suggestions today',
    };
  }
  if (holiday.isHoliday) {
    return {
      allowed: false,
      reason: `Trading Holiday (${holiday.holidayName}) — No Rahul’s Ind 1, Ind 2 or other suggestions today`,
    };
  }
  if (ist.minutesOfDay < IND2_WINDOW_START_MINUTES || ist.minutesOfDay > IND2_WINDOW_END_MINUTES) {
    return {
      allowed: false,
      reason: "Rahul's Ind 1, Ind 2 & all suggestions run strictly 9:00 AM – 11:30 PM IST",
    };
  }
  return { allowed: true, reason: null };
}

// Backwards-compatible alias
export const isInd2SignalWindowOpen = isAllSignalsWindowOpen;

export function getTradingSessionStatus(nowMs = Date.now()): TradingSessionStatus {
  const holiday = getHolidayInfo(nowMs);
  const windowStatus = isAllSignalsWindowOpen(nowMs);
  return {
    isTradingHoliday: holiday.isHoliday,
    holidayName: holiday.holidayName,
    isWeekend: holiday.isWeekend,
    isInd2WindowOpen: windowStatus.allowed,
    ind2WindowLabel: '09:00 AM – 11:30 PM IST',
    ind2BlockReason: windowStatus.reason,
  };
}

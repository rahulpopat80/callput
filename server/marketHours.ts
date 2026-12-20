import { TradingSessionStatus } from '../shared/types.ts';
import { getIstParts } from './indicators.ts';

/**
 * Indian Exchange Trading Holidays (NSE / BSE / MCX) — YYYY-MM-DD (IST)
 * Covers 2025, 2026, and 2027.
 */
export const INDIAN_TRADING_HOLIDAYS: Record<string, string> = {
  // 2025
  '2025-02-26': 'Mahashivratri',
  '2025-03-14': 'Holi',
  '2025-03-31': 'Id-ul-Fitr (Ramzan Id)',
  '2025-04-10': 'Shri Mahavir Jayanti',
  '2025-04-14': 'Dr. Baba Saheb Ambedkar Jayanti',
  '2025-04-18': 'Good Friday',
  '2025-05-01': 'Maharashtra Day',
  '2025-08-15': 'Independence Day',
  '2025-08-27': 'Ganesh Chaturthi',
  '2025-10-02': 'Mahatma Gandhi Jayanti / Dussehra',
  '2025-10-21': 'Diwali Laxmi Pujan',
  '2025-10-22': 'Diwali Balipratipada',
  '2025-11-05': 'Prakash Gurpurb Sri Guru Nanak Dev',
  '2025-12-25': 'Christmas',

  // 2026
  '2026-01-26': 'Republic Day',
  '2026-03-03': 'Holi',
  '2026-03-26': 'Shri Ram Navami',
  '2026-03-31': 'Shri Mahavir Jayanti',
  '2026-04-03': 'Good Friday',
  '2026-04-14': 'Dr. Baba Saheb Ambedkar Jayanti',
  '2026-05-01': 'Maharashtra Day',
  '2026-05-28': 'Bakri Id',
  '2026-06-26': 'Muharram',
  '2026-09-14': 'Ganesh Chaturthi',
  '2026-10-02': 'Mahatma Gandhi Jayanti',
  '2026-10-20': 'Dussehra',
  '2026-11-10': 'Diwali Balipratipada',
  '2026-11-24': 'Prakash Gurpurb Sri Guru Nanak Dev',
  '2026-12-25': 'Christmas',

  // 2027
  '2027-01-26': 'Republic Day',
  '2027-03-06': 'Mahashivratri',
  '2027-03-22': 'Holi',
  '2027-03-26': 'Good Friday',
  '2027-04-14': 'Dr. Baba Saheb Ambedkar Jayanti',
  '2027-04-15': 'Shri Ram Navami',
  '2027-04-19': 'Shri Mahavir Jayanti',
  '2027-05-01': 'Maharashtra Day',
  '2027-08-15': 'Independence Day',
  '2027-09-04': 'Ganesh Chaturthi',
  '2027-10-02': 'Mahatma Gandhi Jayanti',
  '2027-10-09': 'Dussehra',
  '2027-10-29': 'Diwali Laxmi Pujan',
  '2027-11-14': 'Prakash Gurpurb Sri Guru Nanak Dev',
  '2027-12-25': 'Christmas',
};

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

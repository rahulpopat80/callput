/**
 * Indian Exchange Trading Holidays (NSE / BSE / MCX) — YYYY-MM-DD (IST)
 * Shared across server and client so expiry fallback & market-hours logic
 * never land on a weekend or exchange trading holiday (e.g. 25DEC2026 Christmas).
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

const MONTHS_UPPER = [
  'JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN',
  'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC',
];

export function formatUtcDateKey(date: Date): string {
  const y = date.getUTCFullYear();
  const m = String(date.getUTCMonth() + 1).padStart(2, '0');
  const d = String(date.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function isUtcWeekendOrHoliday(date: Date): boolean {
  const wd = date.getUTCDay();
  if (wd === 0 || wd === 6) return true;
  return Boolean(INDIAN_TRADING_HOLIDAYS[formatUtcDateKey(date)]);
}

/**
 * Rolls a UTC calendar date backwards until it lands on a valid Indian trading day
 * (matches NSE/BSE/MCX holiday adjustment rule when an expiry falls on a holiday).
 */
export function rollBackToTradingDay(date: Date): Date {
  const out = new Date(date.getTime());
  for (let i = 0; i < 14; i++) {
    if (!isUtcWeekendOrHoliday(out)) return out;
    out.setUTCDate(out.getUTCDate() - 1);
  }
  return out;
}

export function isDdMmmYyyyTradingDay(expDate?: string): boolean {
  if (!expDate) return false;
  const m = /^(\d{2})([A-Z]{3})(\d{4})$/.exec(expDate.trim().toUpperCase());
  if (!m) return false;
  const dd = Number(m[1]);
  const monthIdx = MONTHS_UPPER.indexOf(m[2]);
  const yyyy = Number(m[3]);
  if (monthIdx < 0) return false;
  const d = new Date(Date.UTC(yyyy, monthIdx, dd));
  if (d.getUTCFullYear() !== yyyy || d.getUTCMonth() !== monthIdx || d.getUTCDate() !== dd) {
    return false;
  }
  return !isUtcWeekendOrHoliday(d);
}

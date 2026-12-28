/**
 * Calendar handling.
 *
 * Timestamps are stored as UTC epoch milliseconds. German tax rules, however,
 * work with *calendar days in Germany* (holding period, tax year boundaries),
 * so every tax-relevant date is derived via {@link berlinDateOf}.
 *
 * A {@link LocalDate} is an ISO string "YYYY-MM-DD"; lexicographic order equals
 * chronological order, which keeps comparisons trivial and serialisation free.
 */

export type LocalDate = string;

export const TAX_TIME_ZONE = 'Europe/Berlin';

const berlinFormatter = new Intl.DateTimeFormat('en-CA', {
  timeZone: TAX_TIME_ZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

const HOUR_MS = 3_600_000;
/**
 * Berlin's offset from UTC is a whole number of hours (since 1893) and changes on
 * a full UTC hour, so every timestamp of one UTC hour has the same German date:
 * the date is formatted once per hour and remembered (formatting is slow and
 * large histories ask hundreds of thousands of times).
 */
const byHour = new Map<number, LocalDate>();
const CACHE_LIMIT = 500_000;

/** Calendar date in Germany for a UTC timestamp. */
export function berlinDateOf(timestampMs: number): LocalDate {
  const hour = Math.floor(timestampMs / HOUR_MS);
  let date = byHour.get(hour);
  if (date === undefined) {
    // en-CA formats as YYYY-MM-DD
    date = berlinFormatter.format(new Date(hour * HOUR_MS));
    if (byHour.size >= CACHE_LIMIT) byHour.clear();
    byHour.set(hour, date);
  }
  return date;
}

const berlinClock = new Intl.DateTimeFormat('en-GB', { timeZone: TAX_TIME_ZONE, hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' });

/** Time of day in Germany for a UTC timestamp: "09:05:07". */
export function berlinTimeOf(timestampMs: number): string {
  return berlinClock.format(new Date(timestampMs));
}

/**
 * The moments (UTC milliseconds) at which a German clock showed this date and time ("09:05", "09:05:07", "09:05:07.250"):
 * one, two in the hour that comes twice when summer time ends, none in the hour left out when it begins. What is finer than
 * a millisecond is cut off.
 */
export function berlinMoments(date: LocalDate, time = '12:00'): number[] {
  const clock = clockAt(date, time);
  const second = new Date(clock).toISOString().slice(0, 19).replace('T', ' ');
  return [clock - 2 * HOUR_MS, clock - HOUR_MS].filter((at) => `${berlinDateOf(at)} ${berlinTimeOf(at)}` === second);
}

/**
 * The moment (UTC milliseconds) a German clock showed this date and time. The hour that comes twice when summer time ends
 * is the first of the two; the one left out when it begins is the hour after.
 */
export function berlinTimestamp(date: LocalDate, time = '12:00'): number {
  return berlinMoments(date, time)[0] ?? clockAt(date, time) - HOUR_MS;
}

/** A date and time as if they were UTC. */
function clockAt(date: LocalDate, time: string): number {
  const { year, month, day } = parseLocalDate(date);
  const [h = 0, m = 0, s = 0] = time.replace(/\.\d*$/, '').split(':').map(Number);
  const fraction = /\.(\d+)$/.exec(time)?.[1] ?? '';
  return Date.UTC(year, month - 1, day, h, m, s, Number(fraction.slice(0, 3).padEnd(3, '0')));
}

/** The last moment of 31 December in Germany (UTC+1 in winter). */
export const yearEndAt = (year: number): number => Date.UTC(year, 11, 31, 22, 59, 59, 999);

/** The last moment of a calendar day in Germany: 23:59:59.999 in winter (UTC+1) or summer time (UTC+2). */
export function berlinDayEndAt(date: LocalDate): number {
  const [y, m, d] = [Number(date.slice(0, 4)), Number(date.slice(5, 7)) - 1, Number(date.slice(8, 10))];
  const winter = Date.UTC(y, m, d, 22, 59, 59, 999);
  // in summer time that moment is already the next day in Germany
  return berlinDateOf(winter) === date ? winter : Date.UTC(y, m, d, 21, 59, 59, 999);
}

/** Calendar date in UTC for a timestamp (used for UTC-based price candles). */
export function utcDateOf(timestampMs: number): LocalDate {
  return new Date(timestampMs).toISOString().slice(0, 10);
}

/** Whether the text is a day of the calendar: "2024-02-29", not "2025-02-29", "2025-1-1" or "01.01.2025". */
export function isLocalDate(text: string): boolean {
  const [, year, month, day] = (/^(\d{4})-(\d{2})-(\d{2})$/.exec(text) ?? []).map(Number);
  return year !== undefined && month! >= 1 && month! <= 12 && day! >= 1 && day! <= daysInMonth(year, month!);
}

export function parseLocalDate(date: LocalDate): { year: number; month: number; day: number } {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  if (!match) throw new Error(`Invalid local date: ${date}`);
  return { year: Number(match[1]), month: Number(match[2]), day: Number(match[3]) };
}

export function formatLocalDate(year: number, month: number, day: number): LocalDate {
  return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

export function daysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

/** Add whole days (may be negative) to a calendar date. */
export function addDays(date: LocalDate, days: number): LocalDate {
  const { year, month, day } = parseLocalDate(date);
  const d = new Date(Date.UTC(year, month - 1, day + days));
  return d.toISOString().slice(0, 10);
}

/**
 * Same calendar day `years` later. If that day does not exist (29 February),
 * the last day of the month is used — mirrors § 188 Abs. 3 BGB.
 */
export function addYearsClamped(date: LocalDate, years: number): LocalDate {
  const { year, month, day } = parseLocalDate(date);
  const targetYear = year + years;
  return formatLocalDate(targetYear, month, Math.min(day, daysInMonth(targetYear, month)));
}

/** Number of calendar days from `from` to `to` (positive if `to` is later). */
export function daysBetween(from: LocalDate, to: LocalDate): number {
  const a = parseLocalDate(from);
  const b = parseLocalDate(to);
  return Math.round(
    (Date.UTC(b.year, b.month - 1, b.day) - Date.UTC(a.year, a.month - 1, a.day)) / 86_400_000,
  );
}

export function yearOf(date: LocalDate): number {
  return parseLocalDate(date).year;
}

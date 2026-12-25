import { addDays, addYearsClamped, daysBetween, type LocalDate } from '../../model/index.js';

/**
 * § 23 Abs. 1 Satz 1 Nr. 2 EStG: taxable if "der Zeitraum zwischen Anschaffung
 * und Veräußerung nicht mehr als ein Jahr beträgt".
 *
 * Counting per § 108 AO / § 187 Abs. 1 BGB (acquisition day not counted) and
 * § 188 Abs. 2, 3 BGB (period ends with the day that has the same date one
 * year later; if that date does not exist, the last day of the month):
 *
 *   acquired 2024-03-15 → period ends 2025-03-15 → tax-free from 2025-03-16
 *   acquired 2024-02-29 → period ends 2025-02-28 → tax-free from 2025-03-01
 */
export const HOLDING_PERIOD_YEARS = 1;

export function holdingPeriodEnd(acquired: LocalDate): LocalDate {
  return addYearsClamped(acquired, HOLDING_PERIOD_YEARS);
}

export function taxFreeFrom(acquired: LocalDate): LocalDate {
  return addDays(holdingPeriodEnd(acquired), 1);
}

export function isWithinHoldingPeriod(acquired: LocalDate, disposed: LocalDate): boolean {
  return disposed <= holdingPeriodEnd(acquired);
}

export function daysHeld(acquired: LocalDate, disposed: LocalDate): number {
  return daysBetween(acquired, disposed);
}

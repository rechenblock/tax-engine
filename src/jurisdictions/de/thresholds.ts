import { Decimal } from '../../model/index.js';

/**
 * Freigrenzen (exemption limits). Both are *limits*, not allowances: an amount
 * strictly below the limit is fully tax-free, at or above it the full amount is
 * taxable.
 */

/** § 23 Abs. 3 Satz 5 EStG — 600 € until 2023, 1,000 € from 2024 (Wachstumschancengesetz). */
export function privateSalesLimit(year: number): Decimal {
  return new Decimal(year >= 2024 ? 1000 : 600);
}

/** § 22 Nr. 3 Satz 2 EStG — 256 €. */
export function otherIncomeLimit(_year: number): Decimal {
  return new Decimal(256);
}

/**
 * § 20 Abs. 9 Satz 1 EStG — Sparer-Pauschbetrag (single person): 801 € until 2022,
 * 1,000 € from 2023 (Jahressteuergesetz 2022). Unlike the Freigrenzen it is an
 * allowance: only the income above it is taxed.
 */
export function saverAllowance(year: number): Decimal {
  return new Decimal(year >= 2023 ? 1000 : 801);
}

/** § 20 Abs. 9 Satz 2 EStG — the allowance of spouses assessed together: twice that of one, half for each (Satz 3). */
export function jointSaverAllowance(year: number): Decimal {
  return saverAllowance(year).times(2);
}

/** § 32d Abs. 1 Satz 1 EStG — Abgeltungsteuer 25 %; plus 5,5 % solidarity surcharge on it (§ 4 SolzG). */
export const FLAT_TAX_RATE = new Decimal('0.25');
export const SOLIDARITY_SURCHARGE_RATE = new Decimal('0.055');

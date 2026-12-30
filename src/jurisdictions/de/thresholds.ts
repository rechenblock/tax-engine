import { Decimal, type LocalDate } from '../../model/index.js';

/**
 * Every value and every date of the law that changes with time, each with where it stands. Nowhere else in this folder is
 * a year compared with a number; the lines of the forms are in forms.ts, the reform draft is in reform.ts.
 */

/** The newest year these values were compared with the law for: before the forms of a later year are added (thresholds.test.ts). */
export const VALUES_CHECKED_UNTIL = 2026;

/** Euros for as long as they hold: `until` is the last year (or day); the last row holds until the law changes. */
type Dated<K extends number | string> = readonly { until?: K; eur: number }[];

function valueAt<K extends number | string>(rows: Dated<K>, at: K): Decimal {
  return new Decimal(rows.find((r) => r.until === undefined || at <= r.until)!.eur);
}

/* Exemption limits (Freigrenzen): what they mean is in freigrenze.ts ---------- */

/** § 23 Abs. 3 Satz 5 EStG. */
const PRIVATE_SALES: Dated<number> = [
  { until: 2023, eur: 600 },
  { eur: 1000 }, // Wachstumschancengesetz
];

/** § 22 Nr. 3 Satz 2 EStG. */
const OTHER_INCOME: Dated<number> = [{ eur: 256 }];

export const privateSalesLimit = (year: number): Decimal => valueAt(PRIVATE_SALES, year);
export const otherIncomeLimit = (year: number): Decimal => valueAt(OTHER_INCOME, year);

/* Capital income (§ 20 EStG) -------------------------------------------------- */

/**
 * § 20 Abs. 9 Satz 1 EStG — Sparer-Pauschbetrag of one person. Unlike the Freigrenzen it is an allowance: only the income
 * above it is taxed.
 */
const SAVER_ALLOWANCE: Dated<number> = [
  { until: 2022, eur: 801 },
  { eur: 1000 }, // Jahressteuergesetz 2022
];

export const saverAllowance = (year: number): Decimal => valueAt(SAVER_ALLOWANCE, year);

/** § 20 Abs. 9 Satz 2 EStG — the allowance of spouses assessed together: twice that of one, half for each (Satz 3). */
export const jointSaverAllowance = (year: number): Decimal => saverAllowance(year).times(2);

/** § 32d Abs. 1 Satz 1 EStG — Abgeltungsteuer 25 %; plus 5,5 % solidarity surcharge on it (§ 4 SolzG). */
const FLAT_TAX_RATE = new Decimal('0.25');
const SOLIDARITY_SURCHARGE_RATE = new Decimal('0.055');

/**
 * Flat tax with solidarity surcharge, without church tax: an estimate. The surcharge is a tax of its own, of which fractions of
 * a cent are left out (§ 4 Satz 3 SolzG); no rule was found for the cents of the flat tax itself.
 */
export function flatTax(taxable: Decimal): Decimal {
  const tax = taxable.times(FLAT_TAX_RATE).toDecimalPlaces(2);
  return tax.plus(tax.times(SOLIDARITY_SURCHARGE_RATE).toDecimalPlaces(2, Decimal.ROUND_DOWN));
}

/** § 20 Abs. 6 Satz 3 Halbsatz 2 EStG (JStG 2022); before, no loss passed between spouses (BFH 23.11.2021, VIII R 22/18). */
export const CAPITAL_LOSSES_SHARED_FROM = 2022;

/**
 * § 20 Abs. 6 S. 5 EStG a. F. (losses from Termingeschäfte only against their gains, max. 20,000 € a year) applied to
 * losses from 2021 and is "auf alle offenen Fälle nicht mehr anzuwenden" (§ 52 Abs. 28 S. 25 EStG, JStG 2024).
 */
export const hadDerivativeLossCap = (year: number): boolean => year >= 2021 && year <= 2023;

/* Losses across years (§ 10d EStG) -------------------------------------------- */

/** The caps of § 10d (carry-back amount, minimum taxation) start at 1 million €: not applied here, but named (not-calculated.ts). */
export const LOSS_CAP = new Decimal(1_000_000);

/** The last year whose loss could be kept from the carry-back in part ("ganz oder teilweise", § 10d Abs. 1 S. 5 EStG a. F.; § 52 Abs. 18b). */
export const LAST_PARTIAL_WAIVER = 2021;

/* Beside the tax -------------------------------------------------------------- */

/** § 67 AWV — a payment of more than this to or from abroad is reported, by the reporting month. */
const REPORTED_ABROAD: Dated<LocalDate> = [{ until: '2024-12-31', eur: 12_500 }, { eur: 50_000 }];

export const awvThreshold = (date: LocalDate): Decimal => valueAt(REPORTED_ABROAD, date);

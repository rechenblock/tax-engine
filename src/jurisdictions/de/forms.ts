import { Decimal } from '../../model/index.js';
import { euroTotal } from '../../model/euros.js';

/**
 * Anlage SO line numbers per tax year. They move every year, so they live in a
 * table — never hard-code a line number elsewhere.
 *
 * Verified against the official form PDFs:
 *  - 2023 (2023AnlSO131–133): "Einheiten virtueller Währungen und/oder sonstige Token", the first year with a crypto
 *    section; the same lines as 2024 (loss carry-back waiver into 2022)
 *  - 2024: the same section
 *  - 2025: "Kryptowerte"
 *  - 2026: 2026AnlSO131–133 in a print from before the official PDF was out, checked line by line against the tax
 *    administration's Anleitung and its help for 2026 (docs/rules-de.md, "Sources"). From this year on the crypto section
 *    is filled in per coin and platform.
 * Years without a verified layout fall back to the closest known one and are
 * flagged as provisional in the report.
 */

/**
 * The amount fields of Anlage SO and Anlage KAP take whole euros (",–"). The Anleitung: cents are rounded in the
 * taxpayer's favour unless the form asks for cents, so income is rounded down and costs (or losses entered as
 * positive amounts) up. A line that is a difference of other lines is the difference of their rounded amounts.
 */
export function wholeEuros(value: Decimal | string, side: 'income' | 'cost'): Decimal {
  return euroTotal(new Decimal(value)).toDecimalPlaces(0, side === 'income' ? Decimal.ROUND_FLOOR : Decimal.ROUND_CEIL);
}

interface AnlageSoCommon {
  year: number;
  provisional: boolean;
  /** Year of the verified form the lines come from. */
  basedOn: number;
  /** § 22 Nr. 3 — services */
  servicesCryptoIncome: string; // Einnahmen im Zusammenhang mit Kryptowerten
  servicesOther: string; // Einnahmen aus weiteren Leistungen (the first of two lines)
  servicesTotal: string; // Summe der Einnahmen (from 2026 without crypto)
  servicesCosts: string; // Werbungskosten zu den Einnahmen (from 2026 without crypto)
  /** § 23 — private sales of crypto */
  salesProceeds: string;
  salesCost: string;
  salesFees: string;
  /** "Andere Wirtschaftsgüter", for example foreign money. */
  otherAssetsDescription: string;
  otherAssetsProceeds: string;
  otherAssetsCost: string;
  otherAssetsFees: string;
  otherAssetsGain: string;
  /** "Ich beantrage von einem Verlustrücktrag nach § 10d EStG in das Jahr … abzusehen" (Kz 806/807). */
  lossCarryBackWaiver: string;
}

/** Until 2025: one block for all crypto sales of the year, with their gain, and a line that attributes it to the spouses. */
export interface AnlageSoSummary extends AnlageSoCommon {
  crypto: 'summary';
  servicesYes: string; // "Haben Sie Einkünfte … erzielt? 1 = Ja"
  servicesResult: string; // Einkünfte
  salesYes: string;
  salesDescription: string;
  salesDates: string;
  salesGain: string;
  salesAllocation: string; // Zurechnung (Kz 114/115) = crypto gain + other assets gain
  salesSeparateList: string; // weitere Veräußerungen laut gesonderter Aufstellung (Kz 116/117)
  otherAssetsDates: string;
}

/** From 2026: an entry per coin and platform without its gain, a column for each spouse, and the tax-free sales beside it. */
export interface AnlageSoPerCoin extends AnlageSoCommon {
  crypto: 'per-coin';
  servicesCryptoCosts: string; // Werbungskosten im Zusammenhang mit Kryptowerten
  salesCoin: string; // Bezeichnung des Kryptowerts
  salesPlatform: string; // Name der Handelsplattform
  salesAfterHoldingPeriod: string; // Veräußerungspreise außerhalb der Veräußerungsfrist, only with an entry in the lines above
  otherAssetsAcquired: string;
  otherAssetsSold: string;
}

export type AnlageSoLayout = AnlageSoSummary | AnlageSoPerCoin;

type Lines<L> = L extends AnlageSoLayout ? Omit<L, 'year' | 'provisional' | 'basedOn'> : never;

const LAYOUT_2023_2024: Lines<AnlageSoLayout> = {
  crypto: 'summary',
  servicesYes: '10',
  servicesCryptoIncome: '11',
  servicesOther: '12',
  servicesTotal: '14',
  servicesCosts: '15',
  servicesResult: '16',
  salesYes: '41',
  salesDescription: '42',
  salesDates: '43',
  salesProceeds: '44',
  salesCost: '45',
  salesFees: '46',
  salesGain: '47',
  salesAllocation: '54',
  salesSeparateList: '55',
  otherAssetsDescription: '48',
  otherAssetsDates: '49',
  otherAssetsProceeds: '50',
  otherAssetsCost: '51',
  otherAssetsFees: '52',
  otherAssetsGain: '53',
  lossCarryBackWaiver: '62',
};

const LAYOUTS: Record<number, Lines<AnlageSoLayout>> = {
  2023: LAYOUT_2023_2024,
  2024: LAYOUT_2023_2024,
  2025: {
    crypto: 'summary',
    servicesYes: '14',
    servicesCryptoIncome: '15',
    servicesOther: '16',
    servicesTotal: '18',
    servicesCosts: '19',
    servicesResult: '20',
    salesYes: '45',
    salesDescription: '46',
    salesDates: '47',
    salesProceeds: '48',
    salesCost: '49',
    salesFees: '50',
    salesGain: '51',
    salesAllocation: '58',
    salesSeparateList: '59',
    otherAssetsDescription: '52',
    otherAssetsDates: '53',
    otherAssetsProceeds: '54',
    otherAssetsCost: '55',
    otherAssetsFees: '56',
    otherAssetsGain: '57',
    lossCarryBackWaiver: '66',
  },
  2026: {
    crypto: 'per-coin',
    servicesCryptoIncome: '14',
    servicesCryptoCosts: '15',
    servicesOther: '16',
    servicesTotal: '18',
    servicesCosts: '19',
    salesCoin: '44',
    salesPlatform: '45',
    salesProceeds: '46',
    salesCost: '47',
    salesFees: '48',
    salesAfterHoldingPeriod: '49',
    otherAssetsDescription: '50',
    otherAssetsAcquired: '51',
    otherAssetsSold: '52',
    otherAssetsProceeds: '53',
    otherAssetsCost: '54',
    otherAssetsFees: '55',
    otherAssetsGain: '56',
    lossCarryBackWaiver: '58',
  },
};

/** The newest year whose forms are in the tables. */
const NEWEST = 2026;

export function anlageSoLayout(year: number): AnlageSoLayout | undefined {
  const exact = LAYOUTS[year];
  if (exact) return { year, provisional: false, basedOn: year, ...exact };
  if (year > NEWEST) return { year, provisional: true, basedOn: NEWEST, ...LAYOUTS[NEWEST]! };
  // Until 2022 the form had no crypto section: crypto went under "andere Wirtschaftsgüter", income under "Leistungen".
  return undefined;
}

/**
 * Anlage KAP lines for capital income that was *not* subject to German
 * withholding (foreign platforms), section "Kapitalerträge, die nicht dem
 * inländischen Steuerabzug unterlegen haben". Line and Kennzahl (person A).
 *
 * Verified against the official forms:
 *  - 2024 (2024AnlKAP051, September 2024): Termingeschäft gains go into line 19 and
 *    again into line 21; Termingeschäft losses only into line 24, not into line 19
 *    (Anleitung 2024 zu Zeilen 18 und 19).
 *  - 2025 (2025AnlKAP051, Oktober 2025): lines 21, 24 and 25 are "frei" after the
 *    Jahressteuergesetz 2024 repealed the loss cap; line 19 takes the net result and
 *    line 22 the losses contained in it.
 *  - 2026 (2026AnlKAP051, read like the Anlage SO of that year): the freed lines are gone, so the rest moved up. The help
 *    of the tax administration names lines 14, 15 and 16 to 21; its sentence on Termingeschäfte in lines 21 and 24 is
 *    left over from 2024 (21 is interest on late payment now).
 */
export interface AnlageKapLayout {
  year: number;
  provisional: boolean;
  /** Year of the verified form the lines come from. */
  basedOn: number;
  /** "Ich beantrage die Günstigerprüfung für sämtliche Kapitalerträge." */
  favourableTest: { line: string; kz: string };
  /** "In Anspruch genommener Sparer-Pauschbetrag, der auf die in der Anlage KAP nicht erklärten Kapitalerträge entfällt (ggf. „0“)"; of both spouses where only one files the form: kap-allowance.ts */
  allowanceUsedElsewhere: { line: string; kz: string };
  /** "Ausländische Kapitalerträge" */
  foreignIncome: { line: string; kz: string };
  /**
   * "separate": derivative gains in foreignIncome and derivativeGains, losses only in derivativeLosses (until 2024).
   * "netted": net result in foreignIncome, its losses in containedLosses (from 2025).
   */
  derivativeLosses: { mode: 'separate'; gains: { line: string; kz: string }; losses: { line: string; kz: string } } | { mode: 'netted'; contained: { line: string; kz: string } };
}

const KAP_LAYOUTS: Record<number, Omit<AnlageKapLayout, 'year' | 'provisional' | 'basedOn'>> = {
  2024: {
    favourableTest: { line: '4', kz: '201' },
    allowanceUsedElsewhere: { line: '17', kz: '218' },
    foreignIncome: { line: '19', kz: '234' },
    derivativeLosses: { mode: 'separate', gains: { line: '21', kz: '631' }, losses: { line: '24', kz: '635' } },
  },
  2025: {
    favourableTest: { line: '4', kz: '201' },
    allowanceUsedElsewhere: { line: '17', kz: '218' },
    foreignIncome: { line: '19', kz: '234' },
    derivativeLosses: { mode: 'netted', contained: { line: '22', kz: '235' } },
  },
  2026: {
    favourableTest: { line: '4', kz: '201' },
    allowanceUsedElsewhere: { line: '14', kz: '218' },
    foreignIncome: { line: '16', kz: '234' },
    derivativeLosses: { mode: 'netted', contained: { line: '18', kz: '235' } },
  },
};

export function anlageKapLayout(year: number): AnlageKapLayout | undefined {
  const exact = KAP_LAYOUTS[year];
  if (exact) return { year, provisional: false, basedOn: year, ...exact };
  if (year > NEWEST) return { year, provisional: true, basedOn: NEWEST, ...KAP_LAYOUTS[NEWEST]! };
  // Earlier layouts are not verified (the Termingeschäft lines changed with the 2021 loss cap).
  return undefined;
}

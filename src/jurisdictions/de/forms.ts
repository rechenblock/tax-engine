import { Decimal } from '../../model/index.js';

/**
 * Anlage SO line numbers per tax year. They move every year, so they live in a
 * table — never hard-code a line number elsewhere.
 *
 * Verified against the official form PDFs:
 *  - 2023 (2023AnlSO131–133): "Einheiten virtueller Währungen und/oder sonstige Token", the first year with a crypto
 *    section; the same lines as 2024 (loss carry-back waiver into 2022)
 *  - 2024: the same section
 *  - 2025: "Kryptowerte"
 * Years without a verified layout fall back to the closest known one and are
 * flagged as provisional in the report.
 */

/**
 * The amount fields of Anlage SO and Anlage KAP take whole euros (",–"). The Anleitung: cents are rounded in the
 * taxpayer's favour unless the form asks for cents, so income is rounded down and costs (or losses entered as
 * positive amounts) up. A line that is a difference of other lines is the difference of their rounded amounts.
 */
export function wholeEuros(value: Decimal | string, side: 'income' | 'cost'): Decimal {
  return new Decimal(value).toDecimalPlaces(0, side === 'income' ? Decimal.ROUND_FLOOR : Decimal.ROUND_CEIL);
}

export interface AnlageSoLayout {
  year: number;
  provisional: boolean;
  /** § 22 Nr. 3 — services */
  servicesYes: string; // "Haben Sie Einkünfte … erzielt? 1 = Ja"
  servicesCryptoIncome: string; // Einnahmen im Zusammenhang mit Kryptowerten
  servicesOther: string; // Einnahmen aus weiteren Leistungen (the first of two lines)
  servicesTotal: string; // Summe der Einnahmen
  servicesCosts: string; // Werbungskosten zu den Einnahmen
  servicesResult: string; // Einkünfte
  /** § 23 — private sales of crypto */
  salesYes: string;
  salesDescription: string;
  salesDates: string;
  salesProceeds: string;
  salesCost: string;
  salesFees: string;
  salesGain: string;
  salesAllocation: string; // Zurechnung (Kz 114/115) = crypto gain + other assets gain
  salesSeparateList: string; // weitere Veräußerungen laut gesonderter Aufstellung (Kz 116/117)
  /** "Andere Wirtschaftsgüter", for example foreign money: the same fields; the gain is also summed into salesAllocation. */
  otherAssetsDescription: string;
  otherAssetsDates: string;
  otherAssetsProceeds: string;
  otherAssetsCost: string;
  otherAssetsFees: string;
  otherAssetsGain: string;
  /** "Ich beantrage von einem Verlustrücktrag nach § 10d EStG in das Jahr … abzusehen" (Kz 806/807). */
  lossCarryBackWaiver: string;
}

const LAYOUT_2023_2024: Omit<AnlageSoLayout, 'year' | 'provisional'> = {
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

const LAYOUTS: Record<number, Omit<AnlageSoLayout, 'year' | 'provisional'>> = {
  2023: LAYOUT_2023_2024,
  2024: LAYOUT_2023_2024,
  2025: {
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
};

export function anlageSoLayout(year: number): AnlageSoLayout | undefined {
  const exact = LAYOUTS[year];
  if (exact) return { year, provisional: false, ...exact };
  if (year > 2025) return { year, provisional: true, ...LAYOUTS[2025]! };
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
 */
export interface AnlageKapLayout {
  year: number;
  provisional: boolean;
  /** Year of the verified form the lines come from. */
  basedOn: number;
  /** "Ich beantrage die Günstigerprüfung für sämtliche Kapitalerträge." */
  favourableTest: { line: string; kz: string };
  /** "In Anspruch genommener Sparer-Pauschbetrag, der auf die in der Anlage KAP nicht erklärten Kapitalerträge entfällt (ggf. „0“)" */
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
};

export function anlageKapLayout(year: number): AnlageKapLayout | undefined {
  const exact = KAP_LAYOUTS[year];
  if (exact) return { year, provisional: false, basedOn: year, ...exact };
  if (year > 2025) return { year, provisional: true, basedOn: 2025, ...KAP_LAYOUTS[2025]! };
  // Earlier layouts are not verified (the Termingeschäft lines changed with the 2021 loss cap).
  return undefined;
}

import { impossibleFigures } from '../prepare/figures-given.js';
import type { EngineSettings, TaxInputs, TaxYearInput, UserOverrides } from '../types.js';

/** What `--input` may hold. */
export interface InputFile {
  settings?: Partial<EngineSettings>;
  overrides?: UserOverrides;
  taxInputs?: TaxInputs;
}

/** The values a setting can have, or a check that names what it expects. The compiler asks for a new setting here. */
type Allowed = readonly unknown[] | ((value: unknown, place: string) => string[]);

const says = (place: string, value: unknown, expected: string) => `${place}: ${JSON.stringify(value)} is not ${expected}`;
const number = (value: unknown, place: string) => (typeof value === 'number' && Number.isFinite(value) && value >= 0 ? [] : [says(place, value, 'a number of at least 0')]);
const trueOrFalse = (value: unknown, place: string) => (typeof value === 'boolean' ? [] : [says(place, value, 'true or false')]);

const SETTINGS: Record<keyof Required<EngineSettings>, Allowed> = {
  jurisdiction: ['DE'],
  costBasisScope: ['per-wallet', 'universal'],
  transferMatchWindowMs: number,
  transferMinReceivedRatio: number,
  cryptoFeeTreatment: ['disposal', 'neutral'],
  swapFees: ['selling-cost', 'acquisition-cost'],
  trackForeignFiat: trueOrFalse,
  airdropSaleTaxable: trueOrFalse,
  derivativeLossSettlement: ['disposal', 'neutral'],
  cryptoLoans: ['loan', 'market-value'],
  receiptTokens: ['neutral', 'swap'],
  liquidityPools: ['neutral', 'swap'],
  cryptoReform2027: ['off', 'draft'],
  lostCoins: ['neutral', 'loss'],
  forcedLiquidation: ['disposal', 'neutral'],
  predictionMarkets: ['private-sale', 'derivative', 'bet'],
  residentSince: () => [], // impossibleFigures
  securityTokens: (value, place) => (isObject(value) ? Object.entries(value).flatMap(([coin, answer]) => trueOrFalse(answer, `${place}.${coin}`)) : [says(place, value, 'an object')]),
};

const OVERRIDES: Record<keyof Required<UserOverrides>, true> = {
  transactionValuesEur: true,
  ignoredTransactionIds: true,
  spamAssets: true,
  manualTransferLinks: true,
  rejectedTransferLinks: true,
  manualTradeLinks: true,
  labels: true,
  statedBalances: true,
  priceChoices: true,
  manualPrices: true,
  priceSources: true,
  giftOrigins: true,
  airdropAnswers: true,
  timestamps: true,
  fees: true,
  replacements: true,
  reasons: true,
  tokenSales: true,
  confirmed: true,
  protocols: true,
};

const YEAR_FIGURES: Record<keyof Required<TaxYearInput>, true> = {
  otherPrivateSalesEur: true,
  otherServicesIncomeEur: true,
  servicesCostsEur: true,
  waiveLossCarryBack: true,
  otherCapitalIncomeEur: true,
  allowanceUsedElsewhereEur: true,
};

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);
const isYear = (value: unknown) => Number.isInteger(value) && Number(value) >= 1900 && Number(value) < 3000;

/** What stands in the file and is not known or no value: a name with a typing mistake would change nothing, and nobody would be told. */
export function inputProblems(file: unknown): string[] {
  const known = ['settings', 'overrides', 'taxInputs'];
  if (!isObject(file) || known.some((part) => file[part] !== undefined && !isObject(file[part]))) return ['{ "settings": {}, "overrides": {}, "taxInputs": {} } is expected'];
  const { settings = {}, overrides = {}, taxInputs = {} } = file as Record<string, Record<string, unknown>>;
  const problems = [
    ...Object.keys(file).filter((name) => !known.includes(name)).map((name) => `${name} is not known: ${known.join(', ')}`),
    ...Object.entries(settings).flatMap(([name, value]) => settingProblems(name, value)),
    ...Object.keys(overrides).filter((name) => !Object.hasOwn(OVERRIDES, name)).map((name) => `overrides.${name} is not known (UserOverrides in src/types.ts)`),
    ...figureProblems(taxInputs),
  ];
  return [...problems, ...impossibleFigures(file as InputFile)];
}

function settingProblems(name: string, value: unknown): string[] {
  const place = `settings.${name}`;
  if (!Object.hasOwn(SETTINGS, name)) return [`${place} is not known (docs/settings.md)`];
  const allowed = SETTINGS[name as keyof EngineSettings];
  if (typeof allowed === 'function') return allowed(value, place);
  return allowed.includes(value) ? [] : [says(place, value, `one of ${allowed.join(', ')}`)];
}

function figureProblems({ years = {}, lossCarryForward, ...unknown }: Record<string, unknown>): string[] {
  const named = (place: string) => `taxInputs.${place} is not known (TaxInputs in src/types.ts)`;
  const problems = Object.keys(unknown).map(named);
  for (const [year, figures] of Object.entries(isObject(years) ? years : { years })) {
    const place = `years.${year}`;
    if (!isYear(Number(year)) || !isObject(figures)) problems.push(`taxInputs.${place} is no year`);
    else {
      problems.push(...Object.keys(figures).filter((name) => !Object.hasOwn(YEAR_FIGURES, name)).map((name) => named(`${place}.${name}`)));
      if (figures['waiveLossCarryBack'] !== undefined) problems.push(...trueOrFalse(figures['waiveLossCarryBack'], `taxInputs.${place}.waiveLossCarryBack`));
    }
  }
  if (lossCarryForward === undefined) return problems;
  const { year, amountEur, ...rest } = isObject(lossCarryForward) ? lossCarryForward : {};
  if (!isYear(year)) problems.push(`taxInputs.lossCarryForward.year: ${JSON.stringify(year)} is no year`);
  if (amountEur === undefined) problems.push('taxInputs.lossCarryForward.amountEur is missing');
  return [...problems, ...Object.keys(rest).map((name) => named(`lossCarryForward.${name}`))];
}

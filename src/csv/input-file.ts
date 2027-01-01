import { isNumber, isPossibleTime, isPossibleValue } from '../corrections.js';
import { Decimal, isLocalDate, TX_LABELS } from '../model/index.js';
import { impossibleFigures, isYearName } from '../prepare/figures-given.js';
import type { EngineSettings, TaxInputs, TaxYearInput, UserOverrides } from '../types.js';

/** What stands beside a table (docs/csv-format.md, "Settings, corrections, other figures"): the file of `--input`. */
export interface InputFile {
  settings?: Partial<EngineSettings>;
  overrides?: UserOverrides;
  taxInputs?: TaxInputs;
}

/** The values a setting can have, or a check that names what it expects. The compiler asks for a new setting here. */
type Allowed = readonly unknown[] | Check;

const says = (place: string, value: unknown, expected: string) => `${place}: ${JSON.stringify(value)} is not ${expected}`;
const number = (value: unknown, place: string) => (typeof value === 'number' && Number.isFinite(value) && value >= 0 ? [] : [says(place, value, 'a number of at least 0')]);
const trueOrFalse = (value: unknown, place: string) => (typeof value === 'boolean' ? [] : [says(place, value, 'true or false')]);

export const SETTINGS: Record<keyof Required<EngineSettings>, Allowed> = {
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

/** What is wrong with a value, each with the place it stands at. */
type Check = (value: unknown, place: string) => string[];

const that = (possible: (value: unknown) => boolean, expected: string): Check => (value, place) => (possible(value) ? [] : [says(place, value, expected)]);
const oneOf = (...values: readonly unknown[]): Check => that((v) => values.includes(v), `one of ${values.join(', ')}`);
const text = that((v) => typeof v === 'string', 'a text');
/** Also as a number: the calculation takes both. */
const isAmount = (v: unknown): v is string => (typeof v === 'string' || typeof v === 'number') && isNumber(v as string);
const euros = that((v) => isAmount(v) && isPossibleValue(v), 'an amount of euros of at least 0 (1234.56)');
const quantity = that((v) => isAmount(v) && new Decimal(v).gt(0), 'an amount above 0 (1234.56)');
const time = that((v) => typeof v === 'number' && isPossibleTime(v), 'a moment in milliseconds since 1970 (UTC)');
const listOf = (each: Check): Check => (value, place) => (Array.isArray(value) ? value.flatMap((v, i) => each(v, `${place}[${i}]`)) : [says(place, value, 'a list')]);
const recordOf = (each: Check): Check => (value, place) => (isObject(value) ? Object.entries(value).flatMap(([key, v]) => each(v, `${place}.${key}`)) : [says(place, value, 'an object')]);
const withFields = (fields: Record<string, Check>, optional: Record<string, Check> = {}): Check => (value, place) => {
  if (!isObject(value)) return [says(place, value, 'an object')];
  const known = { ...fields, ...optional };
  return [
    ...Object.keys(fields).filter((name) => value[name] === undefined).map((name) => `${place}.${name} is missing`),
    ...Object.entries(value).flatMap(([name, v]) => (Object.hasOwn(known, name) ? known[name]!(v, `${place}.${name}`) : [unknownIn(`${place}.${name}`)])),
  ];
};
const unknownIn = (place: string) => `${place} is not known (UserOverrides in src/types.ts)`;
const answer = withFields({ id: text, group: text, about: text }, { placeholder: oneOf(true) });
const transfers = listOf(withFields({ withdrawalId: text, depositId: text }, { answer }));

/**
 * A correction that is none is not applied by the calculation, and nobody would learn that it was not; a value that is none
 * would even have taken the place of the one in the table. The compiler asks for a new kind here.
 */
const OVERRIDES: Record<keyof Required<UserOverrides>, Check> = {
  transactionValuesEur: recordOf(euros),
  ignoredTransactionIds: listOf(text),
  spamAssets: listOf(text),
  manualTransferLinks: transfers,
  rejectedTransferLinks: listOf(withFields({ withdrawalId: text, depositId: text })),
  manualTradeLinks: listOf(withFields({ outgoingId: text, incomingId: text }, { answer })),
  labels: recordOf(that((v) => typeof v === 'string' && Object.hasOwn(TX_LABELS, v), 'a type (docs/csv-format.md)')),
  statedBalances: listOf(withFields({ wallet: text, asset: text, at: time, amount: that(isAmount, 'an amount (1234.56)') }, { source: oneOf('entered', 'account-closed') })),
  priceChoices: recordOf(oneOf('primary', 'check')),
  manualPrices: recordOf(withFields({ eur: euros }, { reason: text, evidence: text })),
  priceSources: recordOf(text),
  giftOrigins: recordOf(listOf(withFields({ amount: quantity, acquiredDate: that((v) => typeof v === 'string' && isLocalDate(v), 'a day (2025-01-31)'), costEur: euros }))),
  airdropAnswers: recordOf(oneOf('nothing', 'service', 'raffle')),
  timestamps: recordOf(time),
  fees: recordOf((fee, place) => (fee === null ? [] : withFields({ asset: text, amount: quantity })(fee, place))),
  replacements: recordOf(text),
  reasons: recordOf(withFields({ reason: text }, { evidence: text })),
  tokenSales: listOf(withFields({ paymentId: text, deliveryIds: listOf(text) }, { total: quantity, contractDate: oneOf(true) })),
  confirmed: recordOf(oneOf(true)),
  protocols: recordOf(text),
  accepted: listOf(withFields({ code: text, txIds: listOf(text) }, { wallet: text, asset: text, amount: quantity })),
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

/** What stands in the file and is not known or no value: a name with a typing mistake would change nothing, and nobody would be told. */
export function inputProblems(file: unknown): string[] {
  const known = ['settings', 'overrides', 'taxInputs'];
  if (!isObject(file) || known.some((part) => file[part] !== undefined && !isObject(file[part]))) return ['{ "settings": {}, "overrides": {}, "taxInputs": {} } is expected'];
  const { settings = {}, overrides = {}, taxInputs = {} } = file as Record<string, Record<string, unknown>>;
  const problems = [
    ...Object.keys(file).filter((name) => !known.includes(name)).map((name) => `${name} is not known: ${known.join(', ')}`),
    ...Object.entries(settings).flatMap(([name, value]) => settingProblems(name, value)),
    ...Object.entries(overrides).flatMap(([name, value]) =>
      Object.hasOwn(OVERRIDES, name) ? OVERRIDES[name as keyof UserOverrides](value, `overrides.${name}`) : [unknownIn(`overrides.${name}`)],
    ),
    ...figureProblems(taxInputs),
  ];
  return [...new Set([...problems, ...impossibleFigures(file as InputFile)])];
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
    if (!isYearName(year) || !isObject(figures)) problems.push(`taxInputs.${place} is no year`);
    else {
      problems.push(...Object.keys(figures).filter((name) => !Object.hasOwn(YEAR_FIGURES, name)).map((name) => named(`${place}.${name}`)));
      if (figures['waiveLossCarryBack'] !== undefined) problems.push(...trueOrFalse(figures['waiveLossCarryBack'], `taxInputs.${place}.waiveLossCarryBack`));
    }
  }
  // what is no year in it, impossibleFigures names
  if (lossCarryForward !== undefined && !isObject(lossCarryForward)) problems.push('taxInputs.lossCarryForward: the notices are given by year ({ "2023": "1200" })');
  return problems;
}

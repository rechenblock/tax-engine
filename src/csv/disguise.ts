import {
  berlinDateOf,
  berlinDayEndAt,
  berlinTimestamp,
  chainHashOf,
  Decimal,
  type AssetAmount,
  type AssetSymbol,
  type DecimalString,
  type Transaction,
  type WalletId,
} from '../model/index.js';
import { entryOf } from '../model/records.js';
import { matchTransfers } from '../prepare/transfers.js';
import { DEFAULT_SETTINGS, type TaxInputs, type TaxYearInput, type UserOverrides } from '../types.js';
import type { PriceTable } from '../valuation/price-table.js';

/**
 * A table of one's own as the beginning of a test case that can be shown (docs/cases.md). What names a person or leads to
 * them is replaced: wallets, protocols, ids and blockchain transactions become letters and numbers, notes and reasons go,
 * the time of day becomes the order within the day, all amounts and euro values are multiplied by one factor. Coins, types,
 * days and prices stay, because the calculation rests on them; a transfer recognised by its times gets an invented hash
 * instead. That is a disguise and no anonymity: a day and a coin can still be recognised by somebody who knows the history,
 * so what is not needed for the case belongs deleted, and the days changed.
 */

export interface DisguiseInput {
  transactions: readonly Transaction[];
  valuesEur?: Readonly<Record<string, DecimalString>>;
  prices?: PriceTable;
  overrides?: UserOverrides;
  taxInputs?: TaxInputs;
}

export interface Disguised {
  transactions: Transaction[];
  valuesEur: Record<string, DecimalString>;
  prices: PriceTable;
  overrides: UserOverrides;
  taxInputs: TaxInputs;
}

/** 06:00, after the hour a clock change leaves out or repeats. */
const FIRST_SECOND = 6 * 3600;
const LAST_PLACE = 18 * 3600 - 1;

/** 0 → A, 25 → Z, 26 → AA. */
function letters(n: number): string {
  return (n >= 26 ? letters(Math.floor(n / 26) - 1) : '') + String.fromCharCode(65 + (n % 26));
}

/** Gives each different value the next name; the same value the same one. */
function naming(name: (n: number) => string): (value: string) => string {
  const known = new Map<string, string>();
  return (value) => {
    const given = known.get(value) ?? name(known.size);
    known.set(value, given);
    return given;
  };
}

/** How each kind of thing is replaced. */
interface Cover {
  wallet(name: WalletId): WalletId;
  protocol(name: string): string;
  /** The new id of a transaction; undefined for one that is not in the table. */
  id(old: string): string | undefined;
  scaled(value: DecimalString): DecimalString;
}

export function disguise(input: DisguiseInput, options: { factor: DecimalString }): Disguised {
  const { transactions, valuesEur = {}, prices = {}, overrides = {}, taxInputs = {} } = input;
  const factor = new Decimal(options.factor);
  if (!factor.isFinite() || !factor.isPositive() || factor.isZero()) throw new Error(`the factor "${options.factor}" is not above zero`);

  // a corrected time is the order the calculation goes by: the table gets it, the correction is not needed any more
  const timeOf = (t: Transaction) => entryOf(overrides.timestamps, t.id) ?? t.timestamp;
  const ordered = transactions.map((t, i) => ({ t, i })).sort((a, b) => timeOf(a.t) - timeOf(b.t) || a.i - b.i);
  const ids = new Map(ordered.map(({ t }, i) => [t.id, `row-${i + 1}`]));
  const cover: Cover = {
    wallet: naming((n) => `Wallet ${letters(n)}`),
    protocol: naming((n) => `Protocol ${letters(n)}`),
    id: (old) => ids.get(old),
    scaled: (value) => new Decimal(value).times(factor).toString(),
  };
  const hash = naming((n) => `0x${(n + 1).toString(16).padStart(64, '0')}`);
  const transferOf = transferNames(transactions);
  const side = (a: AssetAmount): AssetAmount => ({ asset: a.asset, amount: cover.scaled(a.amount) });

  // rows of one moment stay together: the coins of a pool go in and come back at once
  const moments = new Map<string, Map<number, number>>();
  for (const { t } of ordered) {
    const day = berlinDateOf(timeOf(t));
    const ofDay = moments.get(day) ?? new Map<number, number>();
    if (!ofDay.has(timeOf(t))) ofDay.set(timeOf(t), ofDay.size);
    moments.set(day, ofDay);
  }
  const list = ordered.map(({ t }, i): Transaction => {
    const day = berlinDateOf(timeOf(t));
    const place = moments.get(day)!.get(timeOf(t))!;
    const seconds = FIRST_SECOND + Math.min(place, LAST_PLACE); // one second apart: the day stays the same however many there are
    const clock = [Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60, seconds % 60].map((n) => String(n).padStart(2, '0')).join(':');
    const chainTx = chainHashOf(t.externalId) ?? transferOf.get(t.id);
    return {
      id: ids.get(t.id)!,
      timestamp: berlinTimestamp(day, clock),
      wallet: cover.wallet(t.wallet),
      label: t.label,
      ...(t.incoming ? { incoming: side(t.incoming) } : {}),
      ...(t.outgoing ? { outgoing: side(t.outgoing) } : {}),
      ...(t.fee ? { fee: side(t.fee) } : {}),
      ...(chainTx ? { externalId: hash(chainTx) } : {}),
      ...(t.protocol ? { protocol: cover.protocol(t.protocol) } : {}),
      source: { importer: t.source.importer, fileName: 'transactions.csv', line: i + 2, rawLabel: t.label },
    };
  });
  return {
    transactions: list,
    valuesEur: byId(valuesEur, cover, cover.scaled),
    prices: pricesByDay(transactions, prices),
    overrides: coveredOverrides(overrides, cover),
    taxInputs: coveredTaxInputs(taxInputs, cover),
  };
}

/** Both ends of a transfer that only its times show → one name. Coins that came back or arrived late need none: their days stay. */
function transferNames(transactions: readonly Transaction[]): Map<string, string> {
  const matches = matchTransfers([...transactions], DEFAULT_SETTINGS).filter((m) => m.how === 'auto' && !m.byHash && !m.late && !m.cameBack);
  return new Map(matches.flatMap((m) => [m.withdrawalId, m.depositId].map((id) => [id, `transfer ${m.withdrawalId}`] as const)));
}

/** Prices of a moment would give the time of day away: they become prices of the day where the day has none of its own. */
function pricesByDay(transactions: readonly Transaction[], prices: PriceTable): PriceTable {
  const used = new Set(transactions.flatMap((t) => [t.incoming, t.outgoing, t.fee].flatMap((a) => (a ? [a.asset] : []))));
  return Object.fromEntries(
    Object.entries(prices)
      .filter(([asset]) => used.has(asset))
      .map(([asset, list]): [AssetSymbol, Record<string, DecimalString>] => {
        const days = Object.entries(list).map(([at, eur]) => [at.length === 10 ? at : berlinDateOf(Date.parse(at)), eur, at.length] as const);
        return [asset, Object.fromEntries(days.sort((a, b) => b[2] - a[2]).map(([day, eur]) => [day, eur]))];
      }),
  );
}

/** A record by transaction id, or by "id|what", under the new ids; what belongs to no row of the table goes. */
function byId<T>(record: Readonly<Record<string, T>>, cover: Cover, value: (v: T) => T = (v) => v): Record<string, T> {
  return Object.fromEntries(
    Object.entries(record).flatMap(([key, v]) => {
      const bar = key.lastIndexOf('|');
      const [old, rest] = bar < 0 ? [key, ''] : [key.slice(0, bar), key.slice(bar)];
      const id = cover.id(old);
      return id === undefined ? [] : [[`${id}${rest}`, value(v)]];
    }),
  );
}

type CoverOverride = { [K in keyof UserOverrides]-?: (value: NonNullable<UserOverrides[K]>, cover: Cover) => UserOverrides[K] };

/** Every kind of correction, so that a new one does not compile until somebody has thought about what it gives away. */
const OVERRIDES: CoverOverride = {
  transactionValuesEur: (v, c) => byId(v, c, c.scaled),
  ignoredTransactionIds: (v, c) => v.flatMap((id) => c.id(id) ?? []),
  spamAssets: (v) => v,
  manualTransferLinks: (v, c) => links(v, c),
  rejectedTransferLinks: (v, c) => links(v, c),
  manualTradeLinks: (v, c) => links(v, c),
  labels: (v, c) => byId(v, c),
  statedBalances: (v, c) => v.map((b) => ({ ...b, wallet: c.wallet(b.wallet), at: berlinDayEndAt(berlinDateOf(b.at)), amount: c.scaled(b.amount) })),
  priceChoices: (v, c) => byId(v, c),
  manualPrices: () => undefined, // an hour and a reason: belongs into the prices of the case
  priceSources: () => undefined, // for whoever looks up prices
  giftOrigins: (v, c) => byId(v, c, (parts) => parts.map((p) => ({ ...p, amount: c.scaled(p.amount), costEur: c.scaled(p.costEur) }))),
  airdropAnswers: (v, c) => byId(v, c),
  timestamps: () => undefined, // applied: the rows stand in that order
  fees: (v, c) => byId(v, c, (fee) => fee && { asset: fee.asset, amount: c.scaled(fee.amount) }),
  replacements: (v, c) => byId(Object.fromEntries(Object.entries(v).flatMap(([old, entry]) => (c.id(entry) ? [[old, c.id(entry)!]] : []))), c),
  reasons: () => undefined, // in the person's own words
  tokenSales: (v, c) => v.flatMap((s) => {
    const paymentId = c.id(s.paymentId);
    return paymentId === undefined ? [] : [{ ...s, paymentId, deliveryIds: s.deliveryIds.flatMap((id) => c.id(id) ?? []), ...(s.total === undefined ? {} : { total: c.scaled(s.total) }) }];
  }),
  confirmed: (v, c) => byId(v, c),
  protocols: (v, c) => byId(v, c, c.protocol),
  accepted: (v, c) => v.flatMap((q) => {
    const txIds = q.txIds.flatMap((id) => c.id(id) ?? []);
    return txIds.length < q.txIds.length ? [] : [{ ...q, txIds, ...(q.wallet === undefined ? {} : { wallet: c.wallet(q.wallet) }), ...(q.amount === undefined ? {} : { amount: c.scaled(q.amount) }) }];
  }),
};

/** Pairs of transactions under their new ids; the answer a pair came from is the application's and goes. */
function links<T extends object>(list: readonly (T & { answer?: unknown })[], cover: Cover): T[] {
  return list.flatMap(({ answer: _, ...link }) => {
    const ids = Object.entries(link as Record<string, string>).map(([end, id]) => [end, cover.id(id)] as const);
    return ids.some(([, id]) => id === undefined) ? [] : [Object.fromEntries(ids) as T];
  });
}

function coveredOverrides(overrides: UserOverrides, cover: Cover): UserOverrides {
  const covered = Object.entries(overrides).flatMap(([kind, value]) => {
    const change = OVERRIDES[kind as keyof UserOverrides] as ((v: unknown, c: Cover) => unknown) | undefined;
    const next = value === undefined ? undefined : change?.(value, cover);
    return next === undefined || Object.keys(next as object).length === 0 ? [] : [[kind, next] as const];
  });
  return Object.fromEntries(covered) as UserOverrides;
}

/** Every amount, also one a JSON file gives as a number (1500) and not as text ("1500"): the calculation takes both. */
function coveredTaxInputs({ years, lossCarryForward }: TaxInputs, cover: Cover): TaxInputs {
  const year = (figures: TaxYearInput): TaxYearInput => Object.fromEntries(Object.entries(figures).map(([name, v]) => [name, typeof v === 'boolean' ? v : cover.scaled(v)]));
  return {
    ...(years ? { years: Object.fromEntries(Object.entries(years).map(([y, figures]) => [y, year(figures)])) } : {}),
    ...(lossCarryForward ? { lossCarryForward: Object.fromEntries(Object.entries(lossCarryForward).map(([y, eur]) => [y, cover.scaled(eur)])) } : {}),
  };
}

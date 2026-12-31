import { BASE_CURRENCY, Decimal, berlinDateOf, compatibleLabels, isLocalDate, pushTo, type AssetAmount, type AssetSymbol, type DecimalString, type LocalDate, type Transaction, type TxLabel } from './model/index.js';
import { entryOf } from './model/records.js';
import {
  manualPriceKey,
  parseConfirmKey,
  parseManualPriceKey,
  parsePriceChoiceKey,
  reasonKey,
  type AirdropAnswer,
  type ConfirmedAssumption,
  type CorrectionReason,
  type GiftOrigin,
  type ManualPrice,
  type PriceChoice,
  type ReasonedCorrection,
  type TokenSale,
  type UserOverrides,
} from './types.js';

/**
 * What the user changed, as facts. `UserOverrides` is how corrections are stored: maps by transaction, by coin and hour,
 * lists of links. Whoever tells about them — the tax report, the transaction list for the tax office and its count, a
 * transaction's details on a screen — takes them from {@link correctionsOf} and only puts them into words, so that all of
 * them name the same corrections (BMF Rz. 90: every correction by hand is marked and explained).
 *
 * A correction is one that counts: about transactions that are there, and none that says what the file says anyway, that
 * the calculation does not apply (a time or an amount that is none, a type that does not fit), or that is about a transaction an entry of the user's
 * own replaced. A new kind in `UserOverrides` is asked for by the compiler in {@link FACTS}, a new kind here by every
 * `switch` that words them.
 */
export type Correction =
  /** Euros set for the whole transaction. */
  | { kind: 'value'; tx: Transaction; valueEur: DecimalString; reason: CorrectionReason | undefined }
  /** Money out at one place and coins in at another are one trade. */
  | { kind: 'trade-link'; outgoing: Transaction; incoming: Transaction }
  | { kind: 'transfer-link'; withdrawal: Transaction; deposit: Transaction }
  /** The automatic matching must not link the two. */
  | { kind: 'transfer-rejected'; withdrawal: Transaction; deposit: Transaction }
  | { kind: 'ignored'; tx: Transaction; reason: CorrectionReason | undefined }
  /** Left out: an entry of the user's own stands in its place (`entry` is missing only in damaged data). */
  | { kind: 'replaced'; tx: Transaction; entryId: string; entry: Transaction | undefined; reason: CorrectionReason | undefined }
  /** Another fee than recorded (`tx.fee`); null: none was paid. */
  | { kind: 'fee'; tx: Transaction; to: AssetAmount | null; reason: CorrectionReason | undefined }
  /** A payment and the deliveries it bought, in the order the user named them. */
  | { kind: 'token-sale'; sale: TokenSale; payment: Transaction; deliveries: Transaction[] }
  /** Calculated at another moment than recorded (`tx.timestamp`). */
  | { kind: 'time'; tx: Transaction; at: number; reason: CorrectionReason | undefined }
  /** Two exchanges disagreed about the price of `asset`: the first kept ("primary") or the second taken ("check"). */
  | { kind: 'price-choice'; tx: Transaction; asset: AssetSymbol; choice: PriceChoice }
  /** The source a coin's prices are asked from first, for all years: about the coin, not about single transactions. */
  | { kind: 'price-source'; asset: AssetSymbol; source: string }
  /** A price for every transaction of the coin in the hour that begins at `hour` (UTC ms). */
  | { kind: 'price-by-hand'; asset: AssetSymbol; hour: number; price: ManualPrice; txs: Transaction[] }
  /** When and for how much the giver bought a gift. */
  | { kind: 'gift-origin'; tx: Transaction; parts: GiftOrigin[] }
  /** What the user did for an airdrop. */
  | { kind: 'airdrop-answer'; tx: Transaction; answer: AirdropAnswer }
  /** An assumption of the calculation the user says is right. */
  | { kind: 'confirmed'; tx: Transaction; what: ConfirmedAssumption }
  /** The protocol the coins went into or came from. */
  | { kind: 'protocol'; tx: Transaction; name: string }
  /** Another type than the file's (`tx.label`). */
  | { kind: 'label'; tx: Transaction; to: TxLabel }
  /** A coin called spam: what moves only spam is left out. */
  | { kind: 'spam'; asset: AssetSymbol; txs: Transaction[] };

/** A correction that names transactions: any but the rule for a coin's prices. */
export type TransactionCorrection = Exclude<Correction, { kind: 'price-source' }>;

/* What can be applied ----------------------------------------------------------------- */

/** A moment a transaction can be corrected to: from 1970 to 2999. */
export const isPossibleTime = (at: number): boolean => Number.isFinite(at) && at > 0 && at < Date.UTC(3000, 0, 1);

/** The moment a transaction is calculated at: the user's where they corrected it, else the recorded one. */
export function timeOf(tx: Transaction, { timestamps }: Pick<UserOverrides, 'timestamps'>): number {
  const to = entryOf(timestamps, tx.id);
  return to !== undefined && isPossibleTime(to) ? to : tx.timestamp;
}

/** A value or a price in euros the user may set: a number, not below zero. Anything else (a damaged file) is not applied. */
export const isPossibleValue = (eur: string): boolean => isNumber(eur) && !new Decimal(eur).isNegative();

export function isNumber(value: string): boolean {
  try {
    return new Decimal(value).isFinite();
  } catch {
    return false;
  }
}

/**
 * The corrections as the calculation may use them: without values, prices and balances that are none, and without what
 * every object has by itself (a transaction called "constructor" has no correction).
 */
export function usableOverrides(overrides: UserOverrides): UserOverrides {
  const { transactionValuesEur: values, manualPrices: prices, statedBalances: balances } = overrides;
  const possible: UserOverrides = {
    ...overrides,
    ...(values ? { transactionValuesEur: only(values, isPossibleValue) } : {}),
    ...(prices ? { manualPrices: only(prices, (p) => isPossibleValue(p.eur)) } : {}),
    ...(balances ? { statedBalances: balances.filter((b) => isPossibleTime(b.at) && isNumber(b.amount)) } : {}),
  };
  const own = (v: unknown) => (v && typeof v === 'object' && !Array.isArray(v) ? Object.assign(Object.create(null), v) : v);
  return Object.fromEntries(Object.entries(possible).map(([key, value]) => [key, own(value)])) as UserOverrides;
}

const only = <V>(entries: Record<string, V>, possible: (value: V) => boolean): Record<string, V> => Object.fromEntries(Object.entries(entries).filter(([, v]) => possible(v)));

/** A fee the user may set: a positive amount of a coin, or none where something else moved. Anything else is not applied. */
export function isPossibleFee(tx: Transaction, fee: AssetAmount | null): boolean {
  if (fee === null) return tx.incoming !== undefined || tx.outgoing !== undefined;
  return fee.asset !== '' && isNumber(fee.amount) && new Decimal(fee.amount).greaterThan(0);
}

/**
 * One trade made of two rows: something only given in the one, something only received in the other. A row with both sides
 * is a trade already; joined with another, its other side would be gone.
 */
export function isPossibleTradeLink(outgoing: Transaction | undefined, incoming: Transaction | undefined): boolean {
  return outgoing?.outgoing !== undefined && !outgoing.incoming && incoming?.incoming !== undefined && !incoming.outgoing;
}

/** One movement made of two rows, by the same rule, of one coin (or one money). */
export function isPossibleTransferLink(withdrawal: Transaction | undefined, deposit: Transaction | undefined): boolean {
  return isPossibleTradeLink(withdrawal, deposit) && withdrawal!.outgoing!.asset === deposit!.incoming!.asset;
}

/** What was paid for coins delivered later: a row that only gives. One that receives something, too, is a whole trade. */
export function isPossiblePayment(tx: Transaction | undefined): tx is Transaction & { outgoing: AssetAmount } {
  return tx?.outgoing !== undefined && !tx.incoming;
}

/** Coins delivered for such a payment: a row that only receives. */
export const isPossibleDelivery = (tx: Transaction): tx is Transaction & { incoming: AssetAmount } => tx.incoming !== undefined && !tx.outgoing;

/** The giver's purchases fit the gift: each a positive amount at a cost of at least 0 €, none after it arrived, together all of it. */
export function validGiftOrigins(parts: readonly GiftOrigin[], amount: string, arrived: LocalDate): boolean {
  if (parts.length === 0) return false;
  const ok = (p: GiftOrigin) => {
    try {
      return isLocalDate(p.acquiredDate) && p.acquiredDate <= arrived && new Decimal(p.amount).gt(0) && isPossibleValue(p.costEur);
    } catch {
      return false;
    }
  };
  return parts.every(ok) && parts.reduce((s, p) => s.plus(p.amount), new Decimal(0)).eq(amount);
}

/** Moves coins of `assets` and nothing else (its fee aside): what is left out when they are spam. */
export function movesOnly(tx: Transaction, assets: ReadonlySet<AssetSymbol>): boolean {
  const sides = [tx.incoming, tx.outgoing].filter((s) => s !== undefined);
  return sides.length > 0 && sides.every((s) => assets.has(s.asset));
}

/* The list ---------------------------------------------------------------------------- */

interface Data {
  overrides: UserOverrides;
  /** Every transaction by id, also those an own entry replaced. */
  all: ReadonlyMap<string, Transaction>;
  /** Those that can carry a correction: there, and not replaced (what was said about them before counts no more). */
  counted: ReadonlyMap<string, Transaction>;
}

/** One fact per entry about a transaction that counts. */
const perTx = <V>(entries: Record<string, V>, { counted }: Data, fact: (tx: Transaction, value: V) => Correction | undefined): Correction[] =>
  Object.entries(entries).flatMap(([id, value]) => {
    const tx = counted.get(id);
    return (tx && fact(tx, value)) ?? [];
  });

/** One fact per pair of transactions that both count. */
const perPair = <L>(links: readonly L[], { counted }: Data, ids: (link: L) => [string, string], fact: (first: Transaction, second: Transaction) => Correction | undefined): Correction[] =>
  links.flatMap((link) => {
    const [first, second] = ids(link).map((id) => counted.get(id));
    return (first && second && fact(first, second)) ?? [];
  });

/** The type a transaction is calculated with: the user's where it fits what moved, else the recorded one. */
const labelOf = (tx: Transaction, { overrides }: Data): TxLabel => {
  const to = entryOf(overrides.labels, tx.id);
  return to && compatibleLabels(tx).includes(to) ? to : tx.label;
};

const reasonOf = ({ overrides }: Data, txId: string, what: ReasonedCorrection): CorrectionReason | undefined => overrides.reasons?.[reasonKey(txId, what)];

/** Every kind of `UserOverrides` as facts — the compiler asks for a new one here. The order is the report's. */
const FACTS: { [K in keyof Required<UserOverrides>]: (value: NonNullable<UserOverrides[K]>, data: Data) => Correction[] } = {
  transactionValuesEur: (values, data) =>
    perTx(values, data, (tx, valueEur) => (isPossibleValue(valueEur) ? { kind: 'value', tx, valueEur, reason: reasonOf(data, tx.id, 'value') } : undefined)),
  manualTradeLinks: (links, data) =>
    perPair(links, data, (l) => [l.outgoingId, l.incomingId], (outgoing, incoming) => (isPossibleTradeLink(outgoing, incoming) ? { kind: 'trade-link', outgoing, incoming } : undefined)),
  manualTransferLinks: (links, data) => perPair(links, data, (l) => [l.withdrawalId, l.depositId], (withdrawal, deposit) => (isPossibleTransferLink(withdrawal, deposit) ? { kind: 'transfer-link', withdrawal, deposit } : undefined)),
  rejectedTransferLinks: (links, data) => perPair(links, data, (l) => [l.withdrawalId, l.depositId], (withdrawal, deposit) => ({ kind: 'transfer-rejected', withdrawal, deposit })),
  ignoredTransactionIds: (ids, data) =>
    [...new Set(ids)].flatMap((id) => {
      const tx = data.counted.get(id);
      return tx ? [{ kind: 'ignored', tx, reason: reasonOf(data, id, 'left-out') }] : [];
    }),
  replacements: (replacements, data) =>
    Object.entries(replacements).flatMap(([id, entryId]) => {
      const tx = data.all.get(id);
      return tx ? [{ kind: 'replaced', tx, entryId, entry: data.all.get(entryId), reason: reasonOf(data, entryId, 'replacement') }] : [];
    }),
  fees: (fees, data) =>
    perTx(fees, data, (tx, to) => {
      const asRecorded = to?.asset === tx.fee?.asset && to?.amount === tx.fee?.amount;
      return asRecorded || !isPossibleFee(tx, to) ? undefined : { kind: 'fee', tx, to, reason: reasonOf(data, tx.id, 'fee') };
    }),
  tokenSales: (sales, { counted }) =>
    sales.flatMap((sale) => {
      const payment = counted.get(sale.paymentId);
      const deliveries = sale.deliveryIds.flatMap((id) => counted.get(id) ?? []).filter(isPossibleDelivery);
      return isPossiblePayment(payment) && deliveries.length > 0 ? [{ kind: 'token-sale', sale, payment, deliveries }] : [];
    }),
  timestamps: (times, data) => perTx(times, data, (tx, at) => (at === tx.timestamp || !isPossibleTime(at) ? undefined : { kind: 'time', tx, at, reason: reasonOf(data, tx.id, 'time') })),
  priceChoices: (choices, { counted }) =>
    Object.entries(choices).flatMap(([key, choice]) => {
      const { txId, asset } = parsePriceChoiceKey(key);
      const tx = counted.get(txId);
      return tx ? [{ kind: 'price-choice', tx, asset, choice }] : [];
    }),
  priceSources: (sources) => Object.entries(sources).map(([asset, source]) => ({ kind: 'price-source', asset, source })),
  manualPrices: (prices, data) => {
    const possible = Object.entries(prices).filter(([key, price]) => Number.isFinite(parseManualPriceKey(key).hour) && isPossibleValue(price.eur));
    const moved = new Map(possible.map(([key]) => [key, [] as Transaction[]]));
    if (moved.size === 0) return [];
    for (const tx of data.counted.values())
      for (const asset of new Set([tx.outgoing, tx.incoming, tx.fee].flatMap((side) => side?.asset ?? []))) moved.get(manualPriceKey(asset, timeOf(tx, data.overrides)))?.push(tx);
    return possible.map(([key, price]) => ({ kind: 'price-by-hand', ...parseManualPriceKey(key), price, txs: moved.get(key)! }));
  },
  giftOrigins: (origins, data) =>
    perTx(origins, data, (tx, parts) =>
      labelOf(tx, data) === 'gift-in' && tx.incoming && tx.incoming.asset !== BASE_CURRENCY && validGiftOrigins(parts, tx.incoming.amount, berlinDateOf(timeOf(tx, data.overrides))) ? { kind: 'gift-origin', tx, parts } : undefined,
    ),
  airdropAnswers: (answers, data) => perTx(answers, data, (tx, answer) => (labelOf(tx, data) === 'airdrop' ? { kind: 'airdrop-answer', tx, answer } : undefined)),
  confirmed: (confirmed, { counted }) =>
    Object.keys(confirmed).flatMap((key) => {
      const { txId, what } = parseConfirmKey(key);
      const tx = counted.get(txId);
      return tx ? [{ kind: 'confirmed', tx, what }] : [];
    }),
  protocols: (protocols, data) => perTx(protocols, data, (tx, name) => ({ kind: 'protocol', tx, name })),
  labels: (labels, data) => perTx(labels, data, (tx, to) => (labelOf(tx, data) === tx.label ? undefined : { kind: 'label', tx, to })),
  spamAssets: (assets, { counted }) => {
    const spam = new Set(assets);
    const left = [...counted.values()].filter((tx) => movesOnly(tx, spam));
    return [...spam].flatMap((asset) => {
      const txs = left.filter((tx) => tx.incoming?.asset === asset || tx.outgoing?.asset === asset);
      return txs.length > 0 ? [{ kind: 'spam', asset, txs }] : [];
    });
  },
  // compared with the calculation, they change nothing in it: the holdings list them
  statedBalances: () => [],
  // each is part of what it is the reason for
  reasons: () => [],
  // nothing is calculated differently: the question itself says that it was left as it is
  accepted: () => [],
};

/** The user's corrections that count for these transactions (as imported), kind by kind. */
export function correctionsOf(transactions: Iterable<Transaction>, overrides: UserOverrides): Correction[] {
  const said = (Object.keys(FACTS) as (keyof UserOverrides)[]).filter((name) => Object.keys(overrides[name] ?? {}).length > 0);
  if (said.length === 0) return [];
  const all = new Map([...transactions].map((tx) => [tx.id, tx]));
  const counted = new Map(all);
  for (const id of Object.keys(overrides.replacements ?? {})) counted.delete(id);
  const data: Data = { overrides, all, counted };
  const facts = <K extends keyof UserOverrides>(name: K): Correction[] => FACTS[name](overrides[name] as NonNullable<UserOverrides[K]>, data);
  return said.flatMap((name) => facts(name));
}

/** The transactions a correction is about. */
export function correctedTransactions(c: TransactionCorrection): Transaction[] {
  switch (c.kind) {
    case 'trade-link':
      return [c.outgoing, c.incoming];
    case 'transfer-link':
    case 'transfer-rejected':
      return [c.withdrawal, c.deposit];
    case 'replaced':
      return c.entry ? [c.tx, c.entry] : [c.tx];
    case 'token-sale':
      return [c.payment, ...c.deliveries];
    case 'price-by-hand':
    case 'spam':
      return c.txs;
    default:
      return [c.tx];
  }
}

/** The corrections of each transaction, by its id. */
export function correctionsByTransaction(corrections: readonly Correction[]): Map<string, TransactionCorrection[]> {
  const by = new Map<string, TransactionCorrection[]>();
  for (const c of corrections) {
    if (c.kind === 'price-source') continue;
    for (const id of new Set(correctedTransactions(c).map((tx) => tx.id))) pushTo(by, id, c);
  }
  return by;
}

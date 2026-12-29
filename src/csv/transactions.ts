import { BASE_CURRENCY, berlinMoments, compatibleLabels, isLocalDate, normalizeAsset, parseDecimal, TX_LABELS, type AssetAmount, type DecimalString, type Transaction, type TxLabel } from '../model/index.js';
import { entryOf } from '../model/records.js';
import { formatRow, parseTable, type TableProblem } from './table.js';

/**
 * Transactions as a plain table (docs/csv-format.md): one row per event, one column per field, nothing guessed. It is
 * what the command line, the playground and the cases in `cases/` read. A file of an exchange has to be brought into this
 * form first; that work is an application's, not the engine's.
 */

export const CSV_COLUMNS = ['time', 'wallet', 'type', 'in_amount', 'in_asset', 'out_amount', 'out_asset', 'fee_amount', 'fee_asset', 'value_eur', 'tx_hash', 'protocol', 'note', 'id'] as const;
export type CsvColumn = (typeof CSV_COLUMNS)[number];

/** Columns a table must have; the others may be missing. */
export const REQUIRED_COLUMNS = ['time', 'wallet', 'type', 'in_amount', 'in_asset', 'out_amount', 'out_asset'] as const satisfies readonly CsvColumn[];

/** Words for a trade that say its direction; the amounts say it as well. */
const TRADE_WORDS = new Set(['trade', 'buy', 'sell', 'swap']);
const isTradeWord = (type: string): boolean => TRADE_WORDS.has(type.toLowerCase());

export const CSV_IMPORTER = 'csv';

export type CsvProblem = TableProblem;

export interface CsvTransactions {
  transactions: Transaction[];
  /** Euro values written in the table, by transaction id: `UserOverrides.transactionValuesEur`. */
  valuesEur: Record<string, DecimalString>;
  /** Rows that could not be read. They are left out, so a calculation with problems is incomplete. */
  problems: CsvProblem[];
}

class RowError extends Error {}

const TIME = /^(\d{4}-\d{2}-\d{2})(?:[ T](\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?))?(Z|[+-]\d{2}:\d{2})?$/;

/**
 * "2024-01-15 10:30" is what a German clock showed; with "Z" or an offset it is that moment; a day alone is its noon. Both
 * keep the milliseconds: they are the order of what happened in one second.
 */
function timeOf(raw: string): number | undefined {
  const [, date, time, zone] = TIME.exec(raw) ?? [];
  if (!date || !isLocalDate(date)) return undefined;
  if (time && !/^([01]\d|2[0-3]):[0-5]\d(:[0-5]\d(\.\d+)?)?$/.test(time)) return undefined;
  if (!zone) {
    // the first of the hour that comes twice
    const [at] = berlinMoments(date, time);
    if (at === undefined) throw new RowError(`"${raw}" was on no clock in Germany: summer time began and the hour from 2 to 3 was left out. With an offset (…+01:00) or in UTC (…Z) it is a moment`);
    return at;
  }
  const at = Date.parse(`${date}T${time ?? '12:00'}${zone}`);
  return Number.isNaN(at) ? undefined : at;
}

/** A 0 is an empty side, but for the euros of a trade (`trade`): coins sold for nothing are sold, not gone. */
function amountOf(side: string, amount: string, asset: string, trade = false): AssetAmount | undefined {
  if (amount === '' && asset === '') return undefined;
  if (amount === '') throw new RowError(`${side}: ${asset} without an amount`);
  if (asset === '') throw new RowError(`${side}: the amount ${amount} without a coin`);
  const value = parseDecimal(amount);
  if (!value) throw new RowError(`${side}: "${amount}" is no number (decimal point, no thousands separators: 1234.56)`);
  if (value.isNegative()) throw new RowError(`${side}: "${amount}" is below zero; the column says the direction`);
  const coin = normalizeAsset(asset);
  return value.isZero() && !(trade && coin === BASE_CURRENCY) ? undefined : { asset: coin, amount: value.toString() };
}

function labelOf(raw: string, sides: { incoming?: unknown; outgoing?: unknown; fee?: unknown }): TxLabel {
  const label = isTradeWord(raw) ? 'trade' : raw.toLowerCase();
  if (!Object.hasOwn(TX_LABELS, label)) throw new RowError(raw === '' ? 'no type' : `"${raw}" is no type (docs/csv-format.md lists them)`);
  const fitting = compatibleLabels(sides);
  if (label === 'transfer') throw new RowError('a transfer is two rows: a withdrawal from one wallet, a deposit into the other');
  if (!fitting.includes(label as TxLabel)) throw new RowError(`the type "${raw}" does not fit the amounts: ${fitting.length === 0 ? 'there are none' : `it needs ${{ in: 'only something received', out: 'only something given', both: 'both sides' }[TX_LABELS[label as TxLabel].direction]}`}`);
  return label as TxLabel;
}

/** Reads a table of transactions. A row without an `id` gets one from its place: `row-1`, `row-2` … */
export function readTransactions(text: string, fileName = 'transactions.csv'): CsvTransactions {
  const { header: names, rows, problems: damaged } = parseTable(text);
  const missing = REQUIRED_COLUMNS.filter((c) => !names.includes(c));
  const unknown = names.filter((n) => !(CSV_COLUMNS as readonly string[]).includes(n));
  const result: CsvTransactions = { transactions: [], valuesEur: {}, problems: [...damaged] };
  if (missing.length > 0) result.problems.push({ line: 1, message: `the header lacks ${missing.join(', ')}` });
  if (unknown.length > 0) result.problems.push({ line: 1, message: `unknown column ${unknown.map((n) => `"${n}"`).join(', ')}` });
  if (missing.length + unknown.length > 0) return result;

  const ids = new Set<string>();
  const values = new Map<string, DecimalString>();
  for (const { line, cells, place } of rows) {
    const get = (column: CsvColumn) => cells[names.indexOf(column)] ?? '';
    try {
      const timestamp = timeOf(get('time'));
      if (timestamp === undefined) throw new RowError(`"${get('time')}" is no time (2024-01-15 10:30 as clocks in Germany show it, or 2024-01-15T09:30:00Z)`);
      const wallet = get('wallet');
      if (wallet === '') throw new RowError('no wallet');
      const trade = isTradeWord(get('type'));
      const incoming = amountOf('in', get('in_amount'), get('in_asset'), trade);
      const outgoing = amountOf('out', get('out_amount'), get('out_asset'), trade);
      const fee = amountOf('fee', get('fee_amount'), get('fee_asset'));
      const label = labelOf(get('type'), { incoming, outgoing, fee });
      const id = get('id') || `row-${place}`;
      if (ids.has(id)) throw new RowError(`the id "${id}" is there twice`);
      const value = get('value_eur');
      const eur = value === '' ? undefined : parseDecimal(value);
      if (value !== '' && (!eur || eur.isNegative())) throw new RowError(`value_eur: "${value}" is no amount of euros`);
      ids.add(id);
      if (eur) values.set(id, eur.toString());
      result.transactions.push({
        id,
        timestamp,
        wallet,
        label,
        ...(outgoing ? { outgoing } : {}),
        ...(incoming ? { incoming } : {}),
        ...(fee ? { fee } : {}),
        ...(get('tx_hash') ? { externalId: get('tx_hash') } : {}),
        ...(get('protocol') ? { protocol: get('protocol') } : {}),
        ...(get('note') ? { comment: get('note') } : {}),
        source: { importer: CSV_IMPORTER, fileName, line, rawLabel: get('type') },
      });
    } catch (e) {
      if (!(e instanceof RowError)) throw e;
      result.problems.push({ line, message: e.message });
    }
  }
  result.valuesEur = Object.fromEntries(values);
  result.problems.sort((a, b) => a.line - b.line);
  return result;
}

/** Writes transactions as the same table, times as UTC. What the table has no column for is left out. */
export function writeTransactions(transactions: readonly Transaction[], valuesEur: Readonly<Record<string, DecimalString>> = {}): string {
  const rows = transactions.map((t): Record<CsvColumn, string> => ({
    time: new Date(t.timestamp).toISOString().replace('.000Z', 'Z'),
    wallet: t.wallet,
    type: t.label,
    in_amount: t.incoming?.amount ?? '',
    in_asset: t.incoming?.asset ?? '',
    out_amount: t.outgoing?.amount ?? '',
    out_asset: t.outgoing?.asset ?? '',
    fee_amount: t.fee?.amount ?? '',
    fee_asset: t.fee?.asset ?? '',
    value_eur: entryOf(valuesEur, t.id) ?? '',
    tx_hash: t.externalId ?? '',
    protocol: t.protocol ?? '',
    note: t.comment ?? '',
    id: t.id,
  }));
  const columns = CSV_COLUMNS.filter((c) => (REQUIRED_COLUMNS as readonly string[]).includes(c) || rows.some((r) => r[c] !== ''));
  return [columns.join(','), ...rows.map((r) => formatRow(columns.map((c) => r[c])))].join('\n') + '\n';
}

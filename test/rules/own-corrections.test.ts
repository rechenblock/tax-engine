import { describe, expect, it } from 'vitest';
import { MANUAL_ENTRY, type Transaction } from '../../src/model/index.js';
import { calculate } from '../../src/engine.js';
import { createFormatter, LANGUAGES, renderExplanation } from '../../src/explain/render.js';
import { findTransferCandidates } from '../../src/prepare/transfer-candidates.js';
import { EMPTY_PRICE_BOOK } from '../../src/valuation/price-book.js';
import { prices, tx } from '../helpers.js';
import { DEFAULT_SETTINGS, isLeftOut, leftOutIds, parseReasonKey, reasonKey, reasonText, type UserOverrides } from '../../src/types.js';

const fmt = createFormatter('de-DE');
const text = (e: Parameters<typeof renderExplanation>[0], lang: (typeof LANGUAGES)[number] = 'en') => renderExplanation(e, fmt, lang).join('\n');
const why = (id: string, what: Parameters<typeof reasonKey>[1], reason: string, evidence?: string): UserOverrides['reasons'] => ({ [reasonKey(id, what)]: { reason, ...(evidence ? { evidence } : {}) } });
const byHand = (t: Transaction): Transaction => ({ ...t, id: `manual:${t.id}`, source: { importer: MANUAL_ENTRY, fileName: '', line: 0, rawLabel: '' } });

const buy = tx('2024-01-10T10:00:00Z', 'Ex', 'trade', { out: '20000 EUR', in: '1 BTC' });

describe('a fee corrected by the user', () => {
  const sale = tx('2024-06-01T10:00:00Z', 'Ex', 'trade', { out: '0.5 BTC', in: '15000 EUR', fee: '30 EUR' });
  const gain = (overrides: UserOverrides) => calculate({ transactions: [buy, sale], prices: EMPTY_PRICE_BOOK, overrides }).disposals[0]!;

  it('counts in place of the recorded one, which is named with the reason', () => {
    expect(gain({}).gainEur).toBe('4970');
    const d = gain({ fees: { [sale.id]: { asset: 'EUR', amount: '50' } }, reasons: why(sale.id, 'fee', 'Abrechnung nennt 50 €', 'Abrechnung vom 01.06.2024') });
    expect(d.gainEur).toBe('4950');
    expect(text(d.explanation)).toContain('Fee corrected by you: 30,00 EUR recorded, calculated with 50,00 EUR; reason: “Abrechnung nennt 50 €; Abrechnung vom 01.06.2024”.');
  });

  it('none was paid; one that was missing', () => {
    const none = gain({ fees: { [sale.id]: null } });
    expect(none.gainEur).toBe('5000');
    expect(text(none.explanation)).toContain('calculated without a fee');
    const missing = calculate({ transactions: [buy, { ...sale, fee: undefined }], prices: EMPTY_PRICE_BOOK, overrides: { fees: { [sale.id]: { asset: 'EUR', amount: '10' } } } }).disposals[0]!;
    expect(missing.gainEur).toBe('4990');
    expect(text(missing.explanation)).toContain('none recorded');
  });

  it('a missing network fee in coins lowers the balance and is a small sale', () => {
    const out = tx('2024-03-01T10:00:00Z', 'Ex', 'withdrawal', { out: '0.4 BTC' });
    const arrived = tx('2024-03-01T10:20:00Z', 'Ledger', 'deposit', { in: '0.4 BTC' });
    const r = calculate({
      transactions: [buy, out, arrived],
      prices: prices([{ asset: 'BTC', date: '2024-03-01T10:00:00Z', eur: '50000' }]),
      overrides: { fees: { [out.id]: { asset: 'BTC', amount: '0.001' } }, reasons: why(out.id, 'fee', 'Block-Explorer') },
    });
    expect(r.transfers).toHaveLength(1);
    expect(r.disposals).toMatchObject([{ kind: 'fee', amount: '0.001', proceedsEur: '50', gainEur: '30' }]);
    expect(r.ledger.filter((e) => e.wallet === 'Ex').at(-1)).toMatchObject({ asset: 'BTC', balance: '0.599' });
  });

  it('is not applied where it cannot be: no amount, or nothing but the fee', () => {
    const fee = tx('2024-02-01T10:00:00Z', 'Ex', 'fee', { fee: '0.01 BTC' });
    const book = prices([{ asset: 'BTC', date: '2024-02-01T10:00:00Z', eur: '40000' }]);
    const run = (value: UserOverrides['fees']) => calculate({ transactions: [buy, fee], prices: book, overrides: { fees: value } }).disposals.map((d) => d.amount);
    expect(run({ [fee.id]: null })).toEqual(['0.01']);
    expect(run({ [fee.id]: { asset: 'BTC', amount: '-1' } })).toEqual(['0.01']);
    expect(run({ [fee.id]: { asset: 'BTC', amount: 'viel' } })).toEqual(['0.01']);
    expect(run({ [fee.id]: { asset: 'BTC', amount: '0.02' } })).toEqual(['0.02']);
  });
});

describe('a time and a value typed freely', () => {
  it('moves a sale across the end of the holding period, with the reason instead of the clocks', () => {
    const sale = tx('2025-01-11T10:00:00Z', 'Ex', 'trade', { out: '1 BTC', in: '30000 EUR' });
    const at = Date.parse('2025-01-08T09:00:00Z');
    const run = (overrides: UserOverrides) => calculate({ transactions: [buy, sale], prices: EMPTY_PRICE_BOOK, overrides }).disposals[0]!;
    expect(run({}).taxableGainEur).toBe('0');
    const d = run({ timestamps: { [sale.id]: at }, reasons: why(sale.id, 'time', 'Tag der Ausführung laut Abrechnung') });
    expect([d.date, d.taxableGainEur]).toEqual(['2025-01-08', '10000']);
    expect(text(d.explanation)).toContain('3 days earlier; reason: “Tag der Ausführung laut Abrechnung”.');
    expect(text(d.explanation)).not.toContain('clocks');
  });

  it('a value says why it was entered', () => {
    const swap = tx('2024-06-01T10:00:00Z', 'Ex', 'trade', { out: '1 BTC', in: '1000 XYZ' });
    const d = calculate({ transactions: [buy, swap], prices: EMPTY_PRICE_BOOK, overrides: { transactionValuesEur: { [swap.id]: '26000' }, reasons: why(swap.id, 'value', 'Kurs der Börse') } }).disposals[0]!;
    expect(d.gainEur).toBe('6000');
    expect(text(d.explanation)).toContain('was entered manually; reason: “Kurs der Börse”.');
    for (const lang of LANGUAGES) expect(text(d.explanation, lang)).toContain('Kurs der Börse');
  });
});

describe('an imported transaction replaced with an own entry', () => {
  const wrong = tx('2024-06-01T10:00:00Z', 'Ex', 'trade', { out: '0.5 BTC', in: '1500 EUR' });
  const entry = byHand({ ...wrong, incoming: { asset: 'EUR', amount: '15000' } });
  const overrides: UserOverrides = { replacements: { [wrong.id]: entry.id }, reasons: why(entry.id, 'replacement', 'Komma im Export verrutscht') };

  it('only the entry counts, and its result names what it replaces', () => {
    const r = calculate({ transactions: [buy, wrong, entry], prices: EMPTY_PRICE_BOOK, overrides });
    expect(r.disposals.map((d) => [d.txId, d.gainEur])).toEqual([[entry.id, '5000']]);
    for (const lang of LANGUAGES) {
      const said = text(r.disposals[0]!.explanation, lang);
      expect(said).toContain('Komma im Export verrutscht');
      expect(said).toMatch(/1\.500,00/);
    }
    expect(r.ledger.some((e) => e.txId === wrong.id)).toBe(false);
  });

  it('an entry that is not in the data: neither counts, and that is said', () => {
    const history = [buy, wrong];
    const asked = (o: UserOverrides, rows = history) => calculate({ transactions: rows, prices: EMPTY_PRICE_BOOK, overrides: o }).issues.filter((i) => i.code === 'replacement-missing');
    const [issue] = asked(overrides);
    expect(issue).toMatchObject({ severity: 'error', txIds: [wrong.id], wallet: 'Ex', impact: { level: 'unknown', amountEur: '1500' } });
    for (const lang of LANGUAGES) expect(text(issue!.explanation, lang)).toMatch(/“Ex”|„Ex“|«Ex»/);
    // replaced because of an amount none can have
    expect(asked(overrides, [buy, { ...wrong, incoming: { asset: 'EUR', amount: 'x' } }])[0]!.impact).toMatchObject({ level: 'unknown' });
    // nothing to say where the entry is, where the user left the transaction out as well, and where it is not there itself
    expect(asked(overrides, [...history, entry])).toEqual([]);
    expect(asked({ ...overrides, ignoredTransactionIds: [wrong.id] })).toEqual([]);
    expect(asked(overrides, [buy])).toEqual([]);
  });

  it('an entry that does not count either: the user left it out, or its own replacement leads back to it', () => {
    const second = byHand({ ...entry, id: `${entry.id}-2`, incoming: { asset: 'EUR', amount: '16000' } });
    const asked = (o: UserOverrides) => {
      const r = calculate({ transactions: [buy, wrong, entry, second], prices: EMPTY_PRICE_BOOK, overrides: o });
      return [r.disposals.map((d) => d.txId), r.issues.filter((i) => i.code === 'replacement-missing').flatMap((i) => i.txIds)];
    };
    // itself, each other, in a ring of three
    expect(asked({ replacements: { [wrong.id]: wrong.id } })).toEqual([[entry.id, second.id], [wrong.id]]);
    expect(asked({ replacements: { [wrong.id]: entry.id, [entry.id]: wrong.id } })).toEqual([[second.id], [wrong.id, entry.id]]);
    expect(asked({ replacements: { [wrong.id]: entry.id, [entry.id]: second.id, [second.id]: wrong.id } })).toEqual([[], [wrong.id, entry.id, second.id]]);
    // the entry left out by the user, alone and together with what it replaces
    expect(asked({ replacements: { [wrong.id]: entry.id }, ignoredTransactionIds: [entry.id] })).toEqual([[second.id], [wrong.id]]);
    expect(asked({ replacements: { [wrong.id]: entry.id }, ignoredTransactionIds: [entry.id, wrong.id] })).toEqual([[second.id], []]);
    // an entry replaced with a better one is no gap; where the last is left out, it is named once
    const chain = { [wrong.id]: entry.id, [entry.id]: second.id };
    expect(asked({ replacements: chain })).toEqual([[second.id], []]);
    expect(asked({ replacements: chain, ignoredTransactionIds: [second.id] })).toEqual([[], [entry.id]]);
  });

  it('corrections of the replaced one do not count, nor is it offered as a transfer', () => {
    const labelled = calculate({ transactions: [buy, wrong, entry], prices: EMPTY_PRICE_BOOK, overrides: { ...overrides, transactionValuesEur: { [wrong.id]: '1' }, fees: { [wrong.id]: { asset: 'EUR', amount: '9' } } } });
    expect(labelled.disposals[0]!.gainEur).toBe('5000');
    const out = tx('2024-03-01T10:00:00Z', 'Ex', 'withdrawal', { out: '0.4 BTC' });
    const arrived = tx('2024-03-01T10:20:00Z', 'Ledger', 'deposit', { in: '0.4 BTC' });
    const all = [buy, out, arrived];
    const found = (o: UserOverrides) => findTransferCandidates(all, [], out.id, { overrides: o, settings: DEFAULT_SETTINGS }).length;
    expect([found({}), found({ replacements: { [arrived.id]: 'manual:x' } })]).toEqual([1, 0]);
  });

  it('is left out like an excluded one', () => {
    expect([...leftOutIds({ ignoredTransactionIds: ['a'], replacements: { b: 'c' } })]).toEqual(['a', 'b']);
    expect(['a', 'b', 'c'].map((id) => isLeftOut({ ignoredTransactionIds: ['a'], replacements: { b: 'c' } }, id))).toEqual([true, true, false]);
  });
});

it('reasons have a key per transaction and correction, whatever the id contains', () => {
  expect(parseReasonKey(reasonKey('a|b', 'fee'))).toEqual({ txId: 'a|b', what: 'fee' });
  expect(reasonText({ reasons: why('a', 'fee', 'Beleg', 'Seite 2') }, 'a', 'fee')).toBe('Beleg; Seite 2');
  expect(reasonText({}, 'a', 'fee')).toBe('');
});

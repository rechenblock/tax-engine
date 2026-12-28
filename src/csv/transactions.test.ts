import { describe, expect, it } from 'vitest';
import { calculate } from '../engine.js';
import { TX_LABELS, type TxLabel } from '../model/index.js';
import { EMPTY_PRICE_BOOK } from '../valuation/price-book.js';
import { readTransactions, writeTransactions } from './index.js';

const HEADER = 'time,wallet,type,in_amount,in_asset,out_amount,out_asset,fee_amount,fee_asset,value_eur,tx_hash,protocol,note,id';
const read = (...rows: string[]) => readTransactions([HEADER, ...rows].join('\n'));
const problemOf = (row: string) => read(row).problems.map((p) => p.message).join();
const iso = (at: number) => new Date(at).toISOString();

describe('the table of transactions', () => {
  it('reads every column', () => {
    const { transactions, valuesEur, problems } = read('2024-01-15 10:30,Exchange,swap,2,eth,0.1,BTC,0.001,BNB,4100.50,0xabc,Alpha,"moved, then swapped",first');
    expect(problems).toEqual([]);
    expect(valuesEur).toEqual({ first: '4100.5' });
    expect(transactions).toEqual([
      {
        id: 'first',
        timestamp: Date.UTC(2024, 0, 15, 9, 30),
        wallet: 'Exchange',
        label: 'trade',
        incoming: { asset: 'ETH', amount: '2' },
        outgoing: { asset: 'BTC', amount: '0.1' },
        fee: { asset: 'BNB', amount: '0.001' },
        externalId: '0xabc',
        protocol: 'Alpha',
        comment: 'moved, then swapped',
        source: { importer: 'csv', fileName: 'transactions.csv', line: 2, rawLabel: 'swap' },
      },
    ]);
  });

  it('needs only seven columns, in any order, separated by commas, semicolons or tabs', () => {
    for (const mark of [',', ';', '\t']) {
      const text = `\uFEFF${['type', 'in_asset', 'in_amount', 'out_asset', 'out_amount', 'wallet', 'time'].join(mark)}\r\n${['buy', 'BTC', '1', 'EUR', '40000', 'A', '2024-01-15'].join(mark)}\r\n\r\n`;
      const { transactions, problems } = readTransactions(text);
      expect(problems).toEqual([]);
      expect(transactions.map((t) => [t.id, t.incoming?.amount, t.outgoing?.asset, t.source.line])).toEqual([['row-1', '1', 'EUR', 2]]);
    }
  });

  it('reads a time without a zone as a German clock, winter and summer, a day alone as its noon', () => {
    const at = (time: string) => iso(read(`${time},A,staking,1,ETH`).transactions[0]!.timestamp);
    expect(at('2024-01-15 10:30')).toBe('2024-01-15T09:30:00.000Z');
    expect(at('2024-07-15T10:30:05')).toBe('2024-07-15T08:30:05.000Z');
    expect(at('2024-07-15')).toBe('2024-07-15T10:00:00.000Z');
    expect(at('2024-07-15T10:30:00Z')).toBe('2024-07-15T10:30:00.000Z');
    expect(at('2024-07-15T10:30:00+05:30')).toBe('2024-07-15T05:00:00.000Z');
  });

  it('keeps milliseconds however the time is written, and cuts off what is finer', () => {
    const at = (time: string) => iso(read(`${time},A,staking,1,ETH`).transactions[0]!.timestamp);
    for (const time of ['2025-01-02 10:00:00.283', '2025-01-02T10:00:00.2839', '2025-01-02T10:00:00.283+01:00', '2025-01-02T09:00:00.2839Z']) expect(at(time), time).toBe('2025-01-02T09:00:00.283Z');
    expect(at('2025-01-02 10:00:00.9')).toBe('2025-01-02T09:00:00.900Z');
  });

  it('takes the first of the hour that comes twice, the second with its offset, and refuses the hour left out', () => {
    const at = (time: string) => iso(read(`${time},A,staking,1,ETH`).transactions[0]!.timestamp);
    expect(at('2025-10-26 02:30')).toBe('2025-10-26T00:30:00.000Z');
    expect(at('2025-10-26T02:30:00+01:00')).toBe('2025-10-26T01:30:00.000Z');
    expect(problemOf('2025-03-30 02:30,A,staking,1,ETH')).toContain('was on no clock in Germany');
    expect(at('2025-03-30T02:30:00Z')).toBe('2025-03-30T02:30:00.000Z');
  });

  it.each(['', '+01:00', 'Z'])('two purchases within one second are used up in their order, whatever that of the rows (%s)', (zone) => {
    const table = ['2025-01-02T10:00:00.900ZONE,W,buy,1,BTC,2000,EUR', '2025-01-02T10:00:00.100ZONE,W,buy,1,BTC,1000,EUR', '2025-01-05T10:00:00ZONE,W,sell,2500,EUR,1,BTC'];
    for (const rows of [table, [table[1]!, table[0]!, table[2]!]]) {
      const { transactions, problems } = read(...rows.map((r) => r.replace('ZONE', zone)));
      expect(problems).toEqual([]);
      const { privateSales } = calculate({ transactions, prices: EMPTY_PRICE_BOOK }).years[0]!;
      expect([privateSales.costEur, privateSales.losses.taxableEur]).toEqual(['1000', '1500']);
    }
  });

  it('gives a quoted cell with a line end its place and counts the lines after it', () => {
    const { transactions } = read('2024-01-15,A,staking,1,ETH,,,,,,,,"two\nlines ""quoted""",a', '2024-01-16,A,staking,1,ETH');
    expect(transactions.map((t) => [t.id, t.comment, t.source.line])).toEqual([['a', 'two\nlines "quoted"', 2], ['row-2', undefined, 4]]);
  });

  it.each([
    ['15.01.2024,A,buy,1,BTC,1,EUR', '"15.01.2024" is no time'],
    ['2024-02-30,A,buy,1,BTC,1,EUR', '"2024-02-30" is no time'],
    ['2024-01-15 25:00,A,buy,1,BTC,1,EUR', '"2024-01-15 25:00" is no time'],
    ['2024-01-15,,buy,1,BTC,1,EUR', 'no wallet'],
    ['2024-01-15,A,buy,"1,5",BTC,1,EUR', '"1,5" is no number'],
    ['2024-01-15,A,sell,1,EUR,-1,BTC', '"-1" is below zero'],
    ['2024-01-15,A,buy,1,,1,EUR', 'the amount 1 without a coin'],
    ['2024-01-15,A,buy,,BTC,1,EUR', 'BTC without an amount'],
    ['2024-01-15,A,purchase,1,BTC,1,EUR', '"purchase" is no type'],
    ['2024-01-15,A,,1,BTC,1,EUR', 'no type'],
    ['2024-01-15,A,buy,1,BTC', 'does not fit the amounts: it needs both sides'],
    ['2024-01-15,A,staking,,,1,ETH', 'it needs only something received'],
    ['2024-01-15,A,transfer,1,BTC,1,BTC', 'a transfer is two rows'],
    ['2024-01-15,A,buy,1,BTC,1,EUR,,,much', '"much" is no amount of euros'],
  ])('says what is wrong with %s', (row, message) => {
    expect(problemOf(row)).toContain(message);
    expect(read(row).transactions).toEqual([]);
  });

  it('names the line of each problem and still reads the other rows', () => {
    const { transactions, problems } = read('2024-01-15,A,staking,1,ETH', '2024-01-16,A,nonsense,1,ETH', '2024-01-17,A,staking,1,ETH,,,,,,,,,row-1');
    expect(problems.map((p) => p.line)).toEqual([3, 4]);
    expect(transactions).toHaveLength(1);
  });

  it('refuses a header it does not know instead of ignoring a column', () => {
    expect(readTransactions('time,wallet,type,amount\n').problems.map((p) => p.message)).toEqual(['the header lacks in_amount, in_asset, out_amount, out_asset', 'unknown column "amount"']);
    expect(readTransactions('').problems).toHaveLength(1);
  });

  it('a quote that is never closed is an error: all that follows would be read as one cell', () => {
    const rows = (note: string) => `time,wallet,type,in_amount,in_asset,out_amount,out_asset,note\n2025-03-10,W,staking,1,ETH,,,${note}\n2025-05-10,W,sell,5000,EUR,1,ETH,done\n`;
    expect(readTransactions(rows('"open'))).toMatchObject({ transactions: [], problems: [{ line: 2, message: 'a quote (") is opened here and never closed: nothing after it can be read' }] });
    // closed by the quote of the next note: the row between would be gone
    const swallowed = `${rows('"open').trimEnd().replace('done', '"done"')}\n2025-06-10,W,staking,1,ETH,,,\n`;
    expect(readTransactions(swallowed)).toMatchObject({ transactions: [{ id: 'row-2' }], problems: [{ line: 2, message: expect.stringContaining('text after the closing quote') as string }] });
    const good = readTransactions(rows('"two\nlines, and a ""quote"""'));
    expect([good.problems, good.transactions.length, good.transactions[0]!.comment]).toEqual([[], 2, 'two\nlines, and a "quote"']);
  });

  it('refuses a column that is there twice, and a cell beyond the last column; empty ones there are none', () => {
    const header = 'time,wallet,type,in_amount,in_asset,out_amount,out_asset';
    const row = '2025-03-10,W,staking,1,ETH,,';
    expect(readTransactions(`${header},value_eur,Value_EUR\n${row},100,5000`)).toMatchObject({ transactions: [], problems: [{ line: 1, message: 'the column "value_eur" is there twice' }] });
    for (const mark of [',', ';', '\t']) {
      const table = (cells: string) => `${header}\n${row}${cells}\n${row}`.replaceAll(',', mark);
      expect(readTransactions(table(',5000'))).toMatchObject({ transactions: [{ id: 'row-2' }], problems: [{ line: 2, message: '"5000" stands beyond the last column of the header' }] });
      expect(readTransactions(table(',,,')).problems).toEqual([]);
    }
  });

  it('writes what it reads, for every type a transaction can have', () => {
    const labels = (Object.keys(TX_LABELS) as TxLabel[]).filter((l) => l !== 'transfer');
    const rows = labels.map((label, i) => {
      const { direction } = TX_LABELS[label];
      const [inn, out] = [direction === 'out' ? ',' : '1.5,ETH', direction === 'in' ? ',' : '0.00000001,BTC'];
      return `2024-01-15T09:30:0${i % 10}Z,"Wallet, ${i}",${label},${inn},${out},0.1,EUR,${i},,,,id-${i}`;
    });
    const first = read(...rows);
    expect(first.problems).toEqual([]);
    const text = writeTransactions(first.transactions, first.valuesEur);
    const second = readTransactions(text);
    expect(second.problems).toEqual([]);
    expect(second).toEqual(first);
    expect(writeTransactions(second.transactions, second.valuesEur)).toBe(text);
  });

  it('keeps 0 € on one side of a trade: coins sold for nothing are sold, coins got for nothing are bought', () => {
    const header = 'time,wallet,type,in_amount,in_asset,out_amount,out_asset,id';
    const table = `${header}\n2025-01-10T11:00:00Z,W,trade,1,BTC,100,EUR,bought\n2025-03-10T11:00:00Z,W,trade,0,EUR,1,BTC,worthless\n2025-03-11T11:00:00Z,W,trade,5,XYZ,0,EUR,free\n`;
    const { transactions, problems } = readTransactions(table);
    expect(problems).toEqual([]);
    expect(transactions.slice(1).map((t) => [t.incoming, t.outgoing])).toEqual([[{ asset: 'EUR', amount: '0' }, { asset: 'BTC', amount: '1' }], [{ asset: 'XYZ', amount: '5' }, { asset: 'EUR', amount: '0' }]]);
    expect(writeTransactions(transactions)).toBe(table);
    // 0 € − 100 €
    expect(calculate({ transactions, prices: EMPTY_PRICE_BOOK }).disposals.map((d) => d.gainEur)).toEqual(['-100']);
    // a 0 beside a movement of one side is an empty cell, and coins cannot be 0
    expect(readTransactions(`${header}\n2025-01-10,W,deposit,1,BTC,0,EUR,a`).transactions[0]!.outgoing).toBeUndefined();
    expect(readTransactions(`${header}\n2025-01-10,W,swap,0,ETH,1,BTC,a`).problems[0]!.message).toContain('it needs both sides');
  });

  it('leaves out columns nobody uses', () => {
    expect(writeTransactions(read('2024-01-15T09:30:00Z,A,staking,1,ETH,,,,,,,,,x').transactions)).toBe('time,wallet,type,in_amount,in_asset,out_amount,out_asset,id\n2024-01-15T09:30:00Z,A,staking,1,ETH,,,x\n');
  });
});

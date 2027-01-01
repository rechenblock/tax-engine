import { describe, expect, it } from 'vitest';
import { listCases, readCase } from '../../scripts/case-files.js';
import { runCase, type TaxCase } from '../cases/index.js';
import { berlinDateOf } from '../model/index.js';
import type { TaxYearInput } from '../types.js';
import { disguise, readTransactions, writeTransactions } from './index.js';

const TABLE = `time,wallet,type,in_amount,in_asset,out_amount,out_asset,fee_amount,fee_asset,value_eur,tx_hash,protocol,note,id
2024-03-31 01:59:59,My own exchange,buy,2,ETH,6000,EUR,10,EUR,,,,the first one,e-771
2024-03-31 23:59:59,My own exchange,withdrawal,,,2,ETH,0.001,ETH,,order-9921,,,e-772
2024-04-01 00:03:00,Ledger of mine,deposit,2,ETH,,,,,,,,,e-773
2024-05-02 10:11:12,Ledger of mine,defi-deposit,,,1,ETH,,,,0x${'beef'.repeat(16)},Some protocol,,e-774
2024-06-03 10:11:12,Ledger of mine,sell,3600,EUR,1,ETH,,,3601.50,,,,e-775
`;
const { transactions, valuesEur } = readTransactions(TABLE);
const hash = (n: number) => `0x${String(n).padStart(64, '0')}`;
const PRICES = { ETH: { '2024-03-31T21:59:59Z': '3301', '2024-05-02': '2800', '2024-05-02T08:11:12Z': '2801' }, SOL: { '2024-05-02': '130' } };
const hidden = disguise({ transactions, valuesEur, prices: PRICES }, { factor: '0.37' });
const text = writeTransactions(hidden.transactions, hidden.valuesEur);

describe('disguising a table', () => {
  it('leaves nothing that names the person: wallets, protocols, hashes, notes, ids, times, amounts', () => {
    const said = JSON.stringify(hidden.transactions) + JSON.stringify(hidden.valuesEur) + JSON.stringify(hidden.prices) + text;
    for (const secret of ['My own', 'Ledger', 'Some protocol', '9921', 'beef', 'first one', 'e-77', '10:11', '08:11', '59:59', '"6000"', ',6000', '3600', '3601.5', 'SOL']) expect(said).not.toContain(secret);
  });

  it('keeps what the calculation rests on: order, days, coins, types, which transfer is one', () => {
    expect(hidden.transactions.map((t) => [t.id, t.wallet, t.label, t.externalId, t.protocol])).toEqual([
      ['row-1', 'Wallet A', 'trade', undefined, undefined],
      ['row-2', 'Wallet A', 'withdrawal', hash(1), undefined], // recognised by its times across midnight, now by a hash
      ['row-3', 'Wallet B', 'deposit', hash(1), undefined],
      ['row-4', 'Wallet B', 'defi-deposit', hash(2), 'Protocol A'],
      ['row-5', 'Wallet B', 'trade', undefined, undefined],
    ]);
    expect(hidden.transactions.map((t) => berlinDateOf(t.timestamp))).toEqual(transactions.map((t) => berlinDateOf(t.timestamp)));
    expect(hidden.transactions[0]).toMatchObject({ incoming: { amount: '0.74' }, outgoing: { amount: '2220' }, fee: { amount: '3.7' } });
    expect(hidden.valuesEur).toEqual({ 'row-5': '1332.555' });
    expect(hidden.prices).toEqual({ ETH: { '2024-03-31': '3301', '2024-05-02': '2800' } });
  });

  it('gives the figures of the original times the factor', () => {
    const gains = (csv: string) => runCase({ title: '', about: '', rules: [], expect: {} }, csv).runs[0]!.result.disposals.map((d) => Number(d.gainEur));
    const [before, after] = [gains(TABLE), gains(text)];
    expect(after).toHaveLength(before.length);
    after.forEach((gain, i) => expect(gain).toBeCloseTo(before[i]! * 0.37, 6));
  });

  it('covers corrections and other figures, and drops what is in the person’s own words', () => {
    const at = Date.parse('2024-06-30T15:00:00Z');
    const { overrides, taxInputs } = disguise(
      {
        transactions,
        overrides: {
          labels: { 'e-773': 'staking', gone: 'staking' },
          giftOrigins: { 'e-773': [{ amount: '2', acquiredDate: '2022-05-10', costEur: '2000' }] },
          manualTransferLinks: [{ withdrawalId: 'e-772', depositId: 'e-773', answer: { id: 'from-own-wallet', group: 'a1', about: 'e-773' } }, { withdrawalId: 'e-772', depositId: 'gone' }],
          fees: { 'e-775': null, 'e-771': { asset: 'EUR', amount: '20' } },
          statedBalances: [{ wallet: 'Ledger of mine', asset: 'ETH', at, amount: '1', source: 'entered' }],
          confirmed: { 'e-774|protocol-rest': true },
          protocols: { 'e-774': 'Some protocol' },
          reasons: { 'e-771|fee': { reason: 'my bank said so' } },
          manualPrices: { 'ETH|2024-06-03T08:00:00Z': { eur: '1', reason: 'mine' } },
          ignoredTransactionIds: ['gone'],
          tokenSales: [{ paymentId: 'e-771', deliveryIds: ['e-773'], total: '10' }],
          replacements: { 'e-771': 'e-775' },
          accepted: [
            { code: 'unmatched-withdrawal', txIds: ['e-772'], asset: 'ETH', amount: '2' },
            { code: 'balance-mismatch', txIds: [], wallet: 'Ledger of mine', asset: 'ETH', amount: '1' },
            { code: 'unmatched-withdrawal', txIds: ['e-772', 'gone'], asset: 'ETH', amount: '3' },
          ],
        },
        taxInputs: { years: { 2024: { servicesCostsEur: '100', waiveLossCarryBack: true } }, lossCarryForward: { 2023: '1000' } },
      },
      { factor: '0.5' },
    );
    expect(overrides).toEqual({
      labels: { 'row-3': 'staking' },
      giftOrigins: { 'row-3': [{ amount: '1', acquiredDate: '2022-05-10', costEur: '1000' }] },
      manualTransferLinks: [{ withdrawalId: 'row-2', depositId: 'row-3' }],
      fees: { 'row-5': null, 'row-1': { asset: 'EUR', amount: '10' } },
      statedBalances: [{ wallet: 'Wallet B', asset: 'ETH', at: Date.parse('2024-06-30T21:59:59.999Z'), amount: '0.5', source: 'entered' }],
      confirmed: { 'row-4|protocol-rest': true },
      protocols: { 'row-4': 'Protocol A' },
      tokenSales: [{ paymentId: 'row-1', deliveryIds: ['row-3'], total: '5' }],
      replacements: { 'row-1': 'row-5' },
      accepted: [
        { code: 'unmatched-withdrawal', txIds: ['row-2'], asset: 'ETH', amount: '1' },
        { code: 'balance-mismatch', txIds: [], wallet: 'Wallet B', asset: 'ETH', amount: '0.5' },
      ],
    });
    expect(taxInputs).toEqual({ years: { 2024: { servicesCostsEur: '50', waiveLossCarryBack: true } }, lossCarryForward: { 2023: '500' } });
  });

  it('hides an amount written as a number, too: the calculation takes it', () => {
    const figures = { servicesCostsEur: 1537, waiveLossCarryBack: true } as unknown as TaxYearInput;
    const { taxInputs } = disguise({ transactions, taxInputs: { years: { 2024: figures }, lossCarryForward: { 2023: 1000 as unknown as string } } }, { factor: '0.5' });
    expect(taxInputs).toEqual({ years: { 2024: { servicesCostsEur: '768.5', waiveLossCarryBack: true } }, lossCarryForward: { 2023: '500' } });
  });

  it('puts a row whose time was corrected in its place', () => {
    const later = disguise({ transactions, overrides: { timestamps: { 'e-771': Date.parse('2024-05-30T10:00:00Z') } } }, { factor: '1' });
    expect(later.transactions.map((t) => t.label)).toEqual(['withdrawal', 'deposit', 'defi-deposit', 'trade', 'trade']);
    expect(later.overrides).toEqual({});
  });

  it('every case can be disguised and gives the same figures, scaled', () => {
    const wrong: string[] = [];
    for (const { slug, taxCase, csv } of listCases().map(readCase)) {
      const table = readTransactions(csv);
      const covered = disguise({ ...table, ...taxCase }, { factor: '1' });
      const run = (c: TaxCase, text: string) => Object.values(runCase({ ...c, views: [] }, text).runs[0]!.figures.years);
      const again = run({ ...taxCase, prices: covered.prices, overrides: covered.overrides, taxInputs: covered.taxInputs }, writeTransactions(covered.transactions, covered.valuesEur));
      if (JSON.stringify(again) !== JSON.stringify(run(taxCase, csv))) wrong.push(slug);
    }
    expect(wrong).toEqual([]);
  });

  it('names more than 26 wallets, and sorts rows out of order', () => {
    const many = Array.from({ length: 30 }, (_, i) => `2024-01-${String(30 - i).padStart(2, '0')},W${i},staking,1,ETH,,`);
    const { transactions: list } = disguise(readTransactions(['time,wallet,type,in_amount,in_asset,out_amount,out_asset', ...many].join('\n')), { factor: '1' });
    expect([list[0]!.wallet, list[25]!.wallet, list[26]!.wallet, list[29]!.wallet]).toEqual(['Wallet A', 'Wallet Z', 'Wallet AA', 'Wallet AD']);
  });

  it('refuses a factor that hides nothing or everything', () => {
    for (const factor of ['0', '-1', 'NaN']) expect(() => disguise({ transactions: [] }, { factor })).toThrow('not above zero');
  });
});

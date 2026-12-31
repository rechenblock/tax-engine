import { describe, expect, it } from 'vitest';
import { calculate } from '../../src/engine.js';
import { TX_LABELS, type AssetAmount, type Transaction, type TxLabel } from '../../src/model/index.js';
import { describeResult } from '../../src/text/describe.js';
import type { EngineSettings, PriceBook } from '../../src/types.js';

/*
 * Every type of transaction with everything that can stand on a row: coins, dollars and euros on either side, also 0 of a
 * currency, a side too few or too many, a fee in any of them, under different views of the settings. Whatever the row says,
 * the calculation comes to an end with numbers, and no coins come or go without a word: the purchases that are left add up to
 * the balance, or a question names the row.
 */

const amount = (n: string, asset: string): AssetAmount => ({ amount: n, asset });
const SIDES = [undefined, amount('2', 'BTC'), amount('3', 'BTC'), amount('2', 'ETH'), amount('5', 'USD'), amount('0', 'USD'), amount('5', 'EUR'), amount('0', 'EUR')];
const FEES = [undefined, amount('0.01', 'BTC'), amount('0.01', 'ETH'), amount('0.01', 'USD'), amount('0.01', 'EUR')];
const VIEWS: Partial<EngineSettings>[] = [
  {},
  { cryptoLoans: 'market-value', receiptTokens: 'swap', liquidityPools: 'swap', forcedLiquidation: 'neutral', lostCoins: 'loss', cryptoFeeTreatment: 'neutral', predictionMarkets: 'derivative' },
  { cryptoReform2027: 'draft', trackForeignFiat: false, costBasisScope: 'universal' },
];
const EUR: Record<string, string> = { BTC: '50000', ETH: '2000', USD: '0.9' };
const prices: PriceBook = {
  get: (asset, timestamp) => (EUR[asset] ? { asset, timestamp, eur: EUR[asset], source: { provider: 'test', pair: `${asset}/EUR`, method: 'fixed', at: 'any' } } : undefined),
};
const row = (id: string, timestamp: number, label: TxLabel, sides: Pick<Transaction, 'incoming' | 'outgoing' | 'fee'>): Transaction => ({ id, timestamp, wallet: 'W', label, ...sides, source: { importer: 'test', fileName: 'test', line: 1, rawLabel: label } });
/** A position bought on margin in the same wallet: charges are costs of it then. */
const POSITION: Transaction = row('position', Date.UTC(2025, 1, 5), 'margin-trade', { outgoing: amount('2000', 'EUR'), incoming: amount('1', 'ETH') });
const HELD = ['BTC', 'ETH', 'USD'].map((asset) => row(`had-${asset}`, Date.UTC(2025, 0, 5), 'non-taxable-in', { incoming: amount('1000', asset) }));

describe.each(Object.keys(TX_LABELS) as TxLabel[])('%s, whatever stands on the row', (label) => {
  it('comes to an end with numbers, and no coins come or go without a word', () => {
    const wrong: string[] = [];
    for (const incoming of SIDES) for (const outgoing of SIDES) for (const fee of FEES) for (const settings of VIEWS) for (const before of label === 'margin-fee' ? [HELD, [...HELD, POSITION]] : [HELD]) {
      if (!incoming && !outgoing && !fee) continue;
      const x = row('x', Date.UTC(2025, 2, 10, 12), label, { ...(incoming ? { incoming } : {}), ...(outgoing ? { outgoing } : {}), ...(fee ? { fee } : {}) });
      const name = `in ${incoming?.amount ?? ''} ${incoming?.asset ?? '–'}, out ${outgoing?.amount ?? ''} ${outgoing?.asset ?? '–'}, fee ${fee?.asset ?? '–'}, view ${VIEWS.indexOf(settings)}${before === HELD ? '' : ', a position open'}`;
      const r = calculate({ transactions: [...before, x], prices, settings });
      if (/NaN|Infinity/.test(JSON.stringify(r) + describeResult(r))) wrong.push(`${name}: not a number`);
      // a transfer within one wallet changes nothing, whatever it names
      if (label === 'transfer' || r.issues.some((i) => i.txIds.includes('x'))) continue;
      for (const asset of ['BTC', 'ETH', ...(settings.trackForeignFiat === false ? [] : ['USD'])]) {
        // coins in a protocol are the user's, in a place of their own that is a wallet, too
        const purchases = r.openLots.filter((l) => l.asset === asset).reduce((sum, l) => sum + Number(l.remainingAmount), 0);
        const balances = new Map(r.ledger.filter((e) => e.asset === asset).map((e) => [e.wallet, Number(e.balance)]));
        const balance = [...balances.values()].reduce((sum, b) => sum + b, 0);
        if (Math.abs(purchases - balance) > 1e-9) wrong.push(`${name}: ${purchases} ${asset} of purchases, a balance of ${balance}`);
      }
    }
    expect(wrong).toEqual([]);
  });
});

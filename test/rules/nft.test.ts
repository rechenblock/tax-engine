import { describe, expect, it } from 'vitest';
import { calculate } from '../../src/engine.js';
import { collectPriceRequests } from '../../src/price-requests.js';
import { funded, prices, textOf, tx } from '../helpers.js';

const at = (asset: string, date: string, eur: string) => ({ asset, date, eur });

describe('NFTs', () => {
  const p = prices([at('ETH', '2024-02-01', '2100'), at('ETH', '2024-03-01', '3000'), at('ETH', '2024-04-01', '3300')]);
  const transactions = [
    ...funded('MM'),
    tx('2024-01-11', 'MM', 'trade', { out: '6000 EUR', in: '3 ETH' }),
    tx('2024-02-01', 'MM', 'trade', { out: '1 ETH', in: '1 PUNK #42', fee: '0.01 ETH' }),
    tx('2024-03-01', 'MM', 'trade', { out: '0.5 ETH', in: '1 PUNK #7' }),
    tx('2024-04-01', 'MM', 'trade', { out: '1 PUNK #42', in: '1.5 ETH' }),
  ];
  const r = calculate({ transactions, prices: p });

  it('buying with coins sells the coins; the NFT costs their value, the gas is a cost of the sale', () => {
    expect(r.disposals[0]).toMatchObject({ asset: 'ETH', counterAsset: 'PUNK #42', proceedsEur: '2121', costEur: '2020', feesEur: '21', kind: 'swap' });
    expect(textOf(r.disposals[0]!.explanation)).toContain('There is no market price for PUNK #42');
    expect(r.openLots.find((l) => l.asset === 'PUNK #7')).toMatchObject({ remainingCostEur: '1500' });
  });

  it('every NFT has its own cost and date', () => {
    const sale = r.disposals.find((d) => d.asset === 'PUNK #42')!;
    expect(sale).toMatchObject({ proceedsEur: '4950', costEur: '2100', gainEur: '2850', taxableGainEur: '2850' });
    expect(sale.explanation.map((s) => s.message.key)).toContain('disposal.nft');
    expect(sale.explanation.map((s) => s.message.key)).not.toContain('disposal.fifo');
    expect(r.issues).toEqual([]);
  });

  it('no price source is asked for an NFT', () => {
    expect(collectPriceRequests({ transactions }).map((q) => q.asset)).toEqual(['ETH', 'ETH', 'ETH']);
  });

  it('NFT for NFT: the value has to be entered', () => {
    const swap = tx('2024-05-01', 'MM', 'trade', { out: '1 PUNK #7', in: '1 APE #9' });
    const open = calculate({ transactions: [...transactions, swap], prices: p });
    expect(open.issues.map((i) => i.code)).toEqual(['missing-price']);
    const entered = calculate({ transactions: [...transactions, swap], prices: p, overrides: { transactionValuesEur: { [swap.id]: '1800' } } });
    expect(entered.issues).toEqual([]);
    expect(entered.disposals.at(-1)).toMatchObject({ proceedsEur: '1800', gainEur: '300' });
  });

  it('minted for the gas alone (read as an airdrop): the gas is its cost, no question, no missing price', () => {
    const mint = tx('2024-03-01', 'MM', 'airdrop', { in: '1 ART #1', fee: '0.002 ETH' });
    const r2 = calculate({ transactions: [...transactions, mint], prices: p });
    expect(r2.openLots.find((l) => l.asset === 'ART #1')).toMatchObject({ remainingCostEur: '6', origin: 'airdrop', acquiredDate: '2024-03-01' });
    expect(r2.issues).toEqual([]);
  });

  it('paid in two coins (a row per coin, the NFT in halves): the NFT costs what both were worth and sells as one', () => {
    const halves = [
      tx('2024-03-01', 'MM', 'trade', { out: '0.2 ETH', in: '0.5 ART #2' }),
      tx('2024-03-01', 'MM', 'trade', { out: '0.3 ETH', in: '0.5 ART #2' }),
      tx('2024-04-01', 'MM', 'trade', { out: '1 ART #2', in: '1 ETH' }),
    ];
    const r2 = calculate({ transactions: [...transactions, ...halves], prices: p });
    const sale = r2.disposals.find((d) => d.asset === 'ART #2')!;
    expect(sale).toMatchObject({ proceedsEur: '3300', costEur: '1500', gainEur: '1800' });
    expect(sale.matches.map((m) => m.amount)).toEqual(['0.5', '0.5']);
    expect(r2.issues).toEqual([]);
  });
});

import { describe, expect, it } from 'vitest';
import type { EngineSettings } from '../../src/types.js';
import { calculate } from '../../src/engine.js';
import { funded, holdings, prices, textOf, tx } from '../helpers.js';

/**
 * Fees of trades that take more than one step to book. Law: the costs of buying are part of the purchase price (§ 255
 * Abs. 1 HGB), a fee paid in coins is itself a sale of them (BMF 06.03.2025 Rz. 54, 59, 60).
 */
const at = (asset: string, date: string, eur: string) => ({ asset, date, eur });

describe('a trade linked by hand from two rows, each with a fee', () => {
  const linked = (paid: ReturnType<typeof tx>, got: ReturnType<typeof tx>, settings: Partial<EngineSettings> = {}) =>
    calculate({
      transactions: [...funded('Broker'), tx('2023-05-01', 'Broker', 'trade', { out: '1500 EUR', in: '1.2 ETH' }), paid, got],
      prices: prices([at('BTC', '2024-01-10', '50000'), at('ETH', '2024-01-10', '1000')]),
      overrides: { manualTradeLinks: [{ outgoingId: paid.id, incomingId: got.id }] },
      settings,
    });
  const deposit = tx('2024-01-10', 'Wallet', 'deposit', { in: '0.02 BTC', fee: '0.001 BTC' });

  it('keeps both of a purchase: 0.019 BTC for 1,005 €', () => {
    const r = linked(tx('2024-01-10', 'Broker', 'withdrawal', { out: '1000 EUR', fee: '5 EUR' }), deposit);
    expect(holdings(r, 'Wallet', 'BTC')).toMatchObject({ lots: 0.019, ledger: 0.019, cost: 1005 });
  });

  // 1 ETH + 0.01 ETH of fee given; 0.02 BTC at 50,000 € = 1,000 €, of which 0.001 BTC = 50 € of fee
  const swap = tx('2024-01-10', 'Broker', 'withdrawal', { out: '1 ETH', fee: '0.01 ETH' });

  it('of a swap, as selling costs of the coin given: 1,010 € − 60 € − cost', () => {
    const r = linked(swap, deposit);
    const sale = r.disposals.find((x) => x.asset === 'ETH')!;
    expect([sale.amount, sale.proceedsEur, sale.feesEur].map(Number)).toEqual([1.01, 1010, 60]);
    expect(holdings(r, 'Wallet', 'BTC')).toMatchObject({ lots: 0.019, ledger: 0.019, cost: 950 });
    expect(holdings(r, 'Broker', 'ETH')).toMatchObject({ lots: 0.19, ledger: 0.19 });
    expect(textOf(sale.explanation).match(/fee/gi)!.length).toBeGreaterThan(2);
  });

  it('of a swap, as cost of the coin received (setting): the fee in ETH joins the cost, the one in BTC leaves fewer units', () => {
    const r = linked(swap, deposit, { swapFees: 'acquisition-cost' });
    const sale = r.disposals.find((x) => x.asset === 'ETH')!;
    expect([sale.proceedsEur, sale.feesEur].map(Number)).toEqual([1010, 0]);
    expect(holdings(r, 'Wallet', 'BTC')).toMatchObject({ lots: 0.019, cost: 1010 });
  });

  it('a fee in the coin received, paid by the other wallet, leaves that wallet', () => {
    const paid = tx('2024-01-10', 'Broker', 'withdrawal', { out: '1000 EUR', fee: '0.001 BTC' });
    const r = linked(paid, tx('2024-01-10', 'Wallet', 'deposit', { in: '0.02 BTC' }));
    expect(holdings(r, 'Wallet', 'BTC')).toMatchObject({ lots: 0.02, ledger: 0.02, cost: 1050 });
  });
});

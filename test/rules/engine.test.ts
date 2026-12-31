import { describe, expect, it } from 'vitest';
import { MANUAL_ENTRY } from '../../src/model/index.js';
import { calculate } from '../../src/engine.js';
import { collectPriceRequests } from '../../src/price-requests.js';
import { createFormatter, renderExplanation } from '../../src/explain/render.js';
import { EMPTY_PRICE_BOOK } from '../../src/valuation/price-book.js';
import { funded, prices, tx } from '../helpers.js';
import type { TaxInputs } from '../../src/types.js';
import { DE_RULES, deRuleText } from '../../src/jurisdictions/de/index.js';
import { LANGUAGES } from '../../src/explain/render.js';

const fmt = createFormatter('de-DE');
const text = (e: Parameters<typeof renderExplanation>[0]) => renderExplanation(e, fmt).join('\n');

describe('holding period (§ 23 Abs. 1 Nr. 2 EStG)', () => {
  const buy = tx('2024-03-15', 'Ex', 'trade', { out: '10000 EUR', in: '1 BTC' });

  it('sale on the anniversary is still taxable', () => {
    const r = calculate({
      transactions: [buy, tx('2025-03-15', 'Ex', 'trade', { out: '1 BTC', in: '15000 EUR' })],
      prices: EMPTY_PRICE_BOOK,
    });
    const [d] = r.disposals;
    expect(d!.taxableGainEur).toBe('5000');
    expect(d!.matches[0]!.taxable).toBe(true);
    expect(d!.matches[0]!.taxFreeFrom).toBe('2025-03-16');
  });

  it('sale one day later is tax-free', () => {
    const r = calculate({
      transactions: [buy, tx('2025-03-16', 'Ex', 'trade', { out: '1 BTC', in: '15000 EUR' })],
      prices: EMPTY_PRICE_BOOK,
    });
    expect(r.disposals[0]!.taxableGainEur).toBe('0');
    expect(r.disposals[0]!.taxFreeGainEur).toBe('5000');
    expect(r.years[0]!.privateSales.netEur).toBe('0');
  });

  it('uses the German calendar day, not UTC', () => {
    // 2025-03-15 23:30 UTC is already 16 March in Berlin → tax-free
    const r = calculate({
      transactions: [buy, tx('2025-03-15T23:30:00Z', 'Ex', 'trade', { out: '1 BTC', in: '15000 EUR' })],
      prices: EMPTY_PRICE_BOOK,
    });
    expect(r.disposals[0]!.date).toBe('2025-03-16');
    expect(r.disposals[0]!.matches[0]!.taxable).toBe(false);
  });

  it('29 February: tax-free from 1 March next year', () => {
    const r = calculate({
      transactions: [
        tx('2024-02-29', 'Ex', 'trade', { out: '100 EUR', in: '1 ETH' }),
        tx('2025-02-28', 'Ex', 'trade', { out: '0.5 ETH', in: '100 EUR' }),
        tx('2025-03-01', 'Ex', 'trade', { out: '0.5 ETH', in: '100 EUR' }),
      ],
      prices: EMPTY_PRICE_BOOK,
    });
    expect(r.disposals.map((d) => d.matches[0]!.taxable)).toEqual([true, false]);
  });
});

describe('FIFO per wallet', () => {
  it('sells the oldest units of the same wallet first and splits lots', () => {
    const r = calculate({
      transactions: [
        tx('2023-01-10', 'A', 'trade', { out: '1000 EUR', in: '1 BTC' }),
        tx('2024-01-10', 'B', 'trade', { out: '3000 EUR', in: '1 BTC' }),
        tx('2024-02-10', 'A', 'trade', { out: '2000 EUR', in: '1 BTC' }),
        tx('2024-06-01', 'A', 'trade', { out: '1.5 BTC', in: '6000 EUR' }),
      ],
      prices: EMPTY_PRICE_BOOK,
    });
    const d = r.disposals[0]!;
    expect(d.matches.map((m) => [m.acquiredDate, m.amount, m.costEur])).toEqual([
      ['2023-01-10', '1', '1000'],
      ['2024-02-10', '0.5', '1000'],
    ]);
    // 1 BTC held > 1 year (tax-free), 0.5 BTC held < 1 year (taxable)
    expect(d.taxFreeGainEur).toBe('3000'); // 4000 − 1000
    expect(d.taxableGainEur).toBe('1000'); // 2000 − 1000
  });

  it('universal pooling ignores wallets', () => {
    const r = calculate({
      transactions: [
        tx('2023-01-10', 'A', 'trade', { out: '1000 EUR', in: '1 BTC' }),
        tx('2024-01-10', 'B', 'trade', { out: '3000 EUR', in: '1 BTC' }),
        tx('2024-06-01', 'B', 'trade', { out: '1 BTC', in: '5000 EUR' }),
      ],
      prices: EMPTY_PRICE_BOOK,
      settings: { costBasisScope: 'universal' },
    });
    expect(r.disposals[0]!.matches[0]!.acquiredDate).toBe('2023-01-10');
  });
});

describe('transfers', () => {
  it('keep purchase date and cost; network fee is a small disposal', () => {
    const r = calculate({
      transactions: [
        tx('2023-01-10', 'Exchange', 'trade', { out: '20000 EUR', in: '1 BTC' }),
        tx('2024-05-01T10:00:00Z', 'Exchange', 'withdrawal', { out: '0.5 BTC', fee: '0.001 BTC' }),
        tx('2024-05-01T10:30:00Z', 'Ledger', 'deposit', { in: '0.5 BTC' }),
        tx('2024-06-01', 'Ledger', 'trade', { out: '0.5 BTC', in: '30000 EUR' }),
      ],
      prices: prices([{ asset: 'BTC', date: '2024-05-01T10:00:00Z', eur: '60000' }]),
    });
    expect(r.transfers).toHaveLength(1);
    const sale = r.disposals.find((d) => d.kind === 'sale')!;
    expect(sale.wallet).toBe('Ledger');
    expect(sale.matches[0]!.acquiredDate).toBe('2023-01-10');
    expect(sale.matches[0]!.costEur).toBe('10000');
    expect(sale.matches[0]!.taxable).toBe(false);
    const fee = r.disposals.find((d) => d.kind === 'fee')!;
    expect(fee.amount).toBe('0.001');
    expect(fee.proceedsEur).toBe('60');
    expect(r.issues.filter((i) => i.code.startsWith('unmatched'))).toHaveLength(0);
  });

  it('a little more arriving than left by rounding: the coins move with their date and cost, nothing is missing', () => {
    // the exchange shows eight decimals, the chain eighteen: 0.000000009012345678 ETH more arrived
    const run = (costBasisScope: 'per-wallet' | 'universal') =>
      calculate({
        transactions: [
          ...funded('Exchange'),
          tx('2023-01-10', 'Exchange', 'trade', { out: '246.91356 EUR', in: '0.12345678 ETH' }),
          tx('2024-05-01T10:00:00Z', 'Exchange', 'withdrawal', { out: '0.12345678 ETH' }),
          tx('2024-05-01T10:05:00Z', 'Ledger', 'deposit', { in: '0.123456789012345678 ETH' }),
          tx('2024-06-01', 'Ledger', 'trade', { out: '0.123456789012345678 ETH', in: '400 EUR' }),
        ],
        prices: prices([{ asset: 'ETH', date: '2024-05-01T10:00:00Z', eur: '3000' }]),
        settings: { costBasisScope },
      });
    for (const scope of ['per-wallet', 'universal'] as const) {
      const r = run(scope);
      expect(r.transfers).toHaveLength(1);
      expect(r.issues.map((i) => i.code)).toEqual([]);
      const sale = r.disposals.find((d) => d.kind === 'sale')!;
      // per wallet the excess joins the lot that moved; in a pool it is a lot of its own with the same date
      expect(sale.matches.map((m) => [m.acquiredDate, m.amount, m.costEur, m.taxable])).toEqual(
        scope === 'per-wallet'
          ? [['2023-01-10', '0.123456789012345678', '246.91356', false]]
          : [['2023-01-10', '0.12345678', '246.91356', false], ['2023-01-10', '0.000000009012345678', '0', false]],
      );
      expect(r.openLots.filter((l) => l.asset === 'ETH')).toEqual([]);
      const moved = r.neutralEvents.find((e) => e.kind === 'transfer')!;
      expect(text(moved.explanation)).toContain('0,000000009012345678 ETH more');
    }
  });

  it('unmatched deposit is a purchase at market value and is flagged', () => {
    const r = calculate({
      transactions: [tx('2024-01-01', 'Ledger', 'deposit', { in: '1 ETH' })],
      prices: prices([{ asset: 'ETH', date: '2024-01-01', eur: '2000' }]),
    });
    expect(r.openLots[0]!.remainingCostEur).toBe('2000');
    expect(r.issues.map((i) => i.code)).toContain('unmatched-deposit');
  });
});

describe('lot history (path of coins)', () => {
  it('records arrival, moves and pieces that left, so a sale can be traced back to the purchase', () => {
    const buy = tx('2023-01-10', 'Exchange', 'trade', { out: '20000 EUR', in: '1 BTC' });
    const out = tx('2024-05-01T10:00:00Z', 'Exchange', 'withdrawal', { out: '0.5 BTC', fee: '0.001 BTC' });
    const arrive = tx('2024-05-01T10:30:00Z', 'Ledger', 'deposit', { in: '0.5 BTC' });
    const sell = tx('2024-06-01', 'Ledger', 'trade', { out: '0.2 BTC', in: '12000 EUR' });
    const r = calculate({
      transactions: [buy, out, arrive, sell],
      prices: prices([{ asset: 'BTC', date: '2024-05-01T10:00:00Z', eur: '60000' }]),
    });
    const btc = r.lotHistory.filter((l) => l.asset === 'BTC');
    expect(btc).toHaveLength(2);
    const [root, moved] = btc as [(typeof btc)[0], (typeof btc)[0]];
    expect(root).toMatchObject({ wallet: 'Exchange', amount: '1', costEur: '20000', since: buy.timestamp, sinceTxId: buy.id, remainingAmount: '0.499' });
    expect(root.movedFrom).toBeUndefined();
    // the move (to the new lot) and the network fee (left the holdings), both with the withdrawal
    expect(root.outflows).toEqual([
      { timestamp: out.timestamp, txId: out.id, amount: '0.5', movedTo: moved.id },
      { timestamp: out.timestamp, txId: out.id, amount: '0.001' },
    ]);
    expect(moved).toMatchObject({ wallet: 'Ledger', acquiredIn: 'Exchange', acquiredDate: '2023-01-10', amount: '0.5', since: arrive.timestamp, sinceTxId: arrive.id, movedFrom: root.id, remainingAmount: '0.3' });
    expect(moved.outflows).toEqual([{ timestamp: sell.timestamp, txId: sell.id, amount: '0.2' }]);
    expect(moved.taxFreeFrom).toBe('2024-01-11');
    // the sale's lot is the moved one
    expect(r.disposals.find((d) => d.kind === 'sale')!.matches[0]!.lotId).toBe(moved.id);
  });

  it('keeps lots in the acquiring wallet with a pooled cost basis', () => {
    const r = calculate({
      transactions: [
        tx('2023-01-10', 'Exchange', 'trade', { out: '20000 EUR', in: '1 BTC' }),
        tx('2024-05-01T10:00:00Z', 'Exchange', 'withdrawal', { out: '0.5 BTC' }),
        tx('2024-05-01T10:30:00Z', 'Ledger', 'deposit', { in: '0.5 BTC' }),
      ],
      prices: EMPTY_PRICE_BOOK,
      settings: { costBasisScope: 'universal' },
    });
    expect(r.lotHistory.filter((l) => l.asset === 'BTC').map((l) => [l.wallet, l.remainingAmount, l.outflows.length])).toEqual([['Exchange', '1', 0]]);
  });
});

describe('fees on trades', () => {
  it('EUR fee on a purchase increases the acquisition cost', () => {
    const r = calculate({
      transactions: [tx('2024-01-01', 'Ex', 'trade', { out: '1000 EUR', in: '1 ETH', fee: '10 EUR' })],
      prices: EMPTY_PRICE_BOOK,
    });
    expect(r.openLots[0]!.remainingCostEur).toBe('1010');
  });

  it('EUR fee on a sale is a selling cost (Werbungskosten)', () => {
    const r = calculate({
      transactions: [
        tx('2024-01-01', 'Ex', 'trade', { out: '1000 EUR', in: '1 ETH' }),
        tx('2024-02-01', 'Ex', 'trade', { out: '1 ETH', in: '1500 EUR', fee: '15 EUR' }),
      ],
      prices: EMPTY_PRICE_BOOK,
    });
    expect(r.disposals[0]!.gainEur).toBe('485');
    expect(r.years[0]!.privateSales.feesEur).toBe('15');
  });

  it('fee in the received coin reduces the units received but not the price paid', () => {
    const r = calculate({
      transactions: [tx('2024-01-01', 'Ex', 'trade', { out: '1000 EUR', in: '1 ETH', fee: '0.01 ETH' })],
      prices: EMPTY_PRICE_BOOK,
    });
    expect(r.openLots[0]!.remainingAmount).toBe('0.99');
    expect(r.openLots[0]!.remainingCostEur).toBe('1000');
  });
});

describe('swaps (BMF Rz. 58/59)', () => {
  it('values the sale at the market value of what was received and starts a new holding period', () => {
    const r = calculate({
      transactions: [
        tx('2024-01-01', 'Ex', 'trade', { out: '1000 EUR', in: '10 LTC' }),
        tx('2024-03-01', 'Ex', 'trade', { out: '10 LTC', in: '0.02 BTC' }),
      ],
      prices: prices([
        { asset: 'BTC', date: '2024-03-01', eur: '60000' },
        { asset: 'LTC', date: '2024-03-01', eur: '119' },
      ]),
    });
    const d = r.disposals[0]!;
    expect(d.kind).toBe('swap');
    expect(d.proceedsEur).toBe('1200'); // 0.02 × 60,000
    expect(d.gainEur).toBe('200');
    const btcLot = r.openLots.find((l) => l.asset === 'BTC')!;
    expect(btcLot.remainingCostEur).toBe('1190'); // 10 × 119 (value of what was given)
    expect(btcLot.acquiredDate).toBe('2024-03-01');
  });

  it('collectPriceRequests asks for exactly the prices a swap needs', () => {
    const transactions = [
      tx('2024-01-01', 'Ex', 'trade', { out: '1000 EUR', in: '10 LTC' }),
      tx('2024-03-01', 'Ex', 'trade', { out: '10 LTC', in: '0.02 BTC' }),
    ];
    const req = collectPriceRequests({ transactions });
    expect(req.map((r) => r.asset).sort()).toEqual(['BTC', 'LTC']);
  });
});

describe('foreign currency (USD)', () => {
  it('values USD trades with the FX rate and tracks USD as an asset', () => {
    const r = calculate({
      transactions: [
        tx('2024-01-01', 'Ex', 'non-taxable-in', { in: '1000 USD' }),
        tx('2024-02-01', 'Ex', 'trade', { out: '1000 USD', in: '0.05 BTC' }),
      ],
      prices: prices([
        { asset: 'USD', date: '2024-01-01', eur: '0.90' },
        { asset: 'USD', date: '2024-02-01', eur: '0.92' },
      ]),
    });
    const btc = r.openLots.find((l) => l.asset === 'BTC')!;
    expect(btc.remainingCostEur).toBe('920');
    const usd = r.disposals.find((d) => d.asset === 'USD')!;
    expect(usd.gainEur).toBe('20'); // currency gain 1000 × (0.92 − 0.90)
  });
});

describe('income (§ 22 Nr. 3) and Freigrenzen', () => {
  it('staking is income at market value, below 256 € tax-free', () => {
    const r = calculate({
      transactions: [tx('2024-05-01', 'Ex', 'staking', { in: '0.1 ETH' })],
      prices: prices([{ asset: 'ETH', date: '2024-05-01', eur: '2550' }]),
    });
    const y = r.years[0]!;
    expect(y.otherIncome.totalEur).toBe('255');
    expect(y.otherIncome.freigrenze.belowLimit).toBe(true);
    expect(y.otherIncome.freigrenze.taxableEur).toBe('0');
    expect(r.openLots[0]!.taxFreeFrom).toBe('2025-05-02');
  });

  it('§ 23 Freigrenze: 999 € tax-free, 1,000 € fully taxable (from 2024); 600 € before', () => {
    const run = (year: number, gain: number) =>
      calculate({
        transactions: [
          tx(`${year}-01-01`, 'Ex', 'trade', { out: '1000 EUR', in: '1 BTC' }),
          tx(`${year}-02-01`, 'Ex', 'trade', { out: '1 BTC', in: `${1000 + gain} EUR` }),
        ],
        prices: EMPTY_PRICE_BOOK,
      }).years[0]!.privateSales.freigrenze;
    expect(run(2024, 999).taxableEur).toBe('0');
    expect(run(2024, 1000).taxableEur).toBe('1000');
    expect(run(2023, 599).taxableEur).toBe('0');
    expect(run(2023, 600).taxableEur).toBe('600');
  });
});

describe('losses across years (§ 23 Abs. 3 Sätze 7–8, § 10d EStG)', () => {
  /** Buy 1 BTC for 1,000 € on 1 January and sell it on 1 February of `year` with the given gain. */
  const trade = (year: number, gain: number) => [
    tx(`${year}-01-01`, 'Ex', 'trade', { out: '1000 EUR', in: '1 BTC' }),
    tx(`${year}-02-01`, 'Ex', 'trade', { out: '1 BTC', in: `${1000 + gain} EUR` }),
  ];
  const run = (trades: [number, number][], taxInputs?: TaxInputs) => {
    const r = calculate({ transactions: trades.flatMap(([y, g]) => trade(y, g)), prices: EMPTY_PRICE_BOOK, taxInputs });
    return (year: number) => r.years.find((y) => y.year === year)!.privateSales;
  };

  it('carries a loss back one year; the gain stays taxable even if the rest is below the limit (BFH IX R 27/04)', () => {
    const year = run([[2023, 1200], [2024, -500]]);
    expect(year(2023).losses).toMatchObject({ carriedBackInEur: '500', taxableEur: '700' });
    expect(year(2024).losses).toMatchObject({ carriedBackOutEur: '500', remainingEur: '0', taxableEur: '0' });
    expect(text(year(2023).explanation)).toContain('of the 2024 loss is carried back into this year');
  });

  it('a gain below the limit is tax-free and does not use up the loss carry-forward', () => {
    const year = run([[2022, -800], [2023, 500], [2024, 1500]]);
    expect(year(2022).losses.remainingEur).toBe('800');
    expect(year(2023).losses).toMatchObject({ usedEur: '0', remainingEur: '800', taxableEur: '0' });
    expect(year(2024).losses).toMatchObject({ broughtForwardEur: '800', usedEur: '800', taxableEur: '700', remainingEur: '0' });
    const kinds = year(2022).losses.explanation.map((s) => `${s.kind}:${s.message.key}`);
    expect(kinds).toContain('assumption:losses.noCarryBackNoData'); // no data for 2021
  });

  it('carries losses forward across years without data', () => {
    const year = run([[2021, -300], [2024, 1200]]);
    expect(year(2024).losses).toMatchObject({ usedEur: '300', taxableEur: '900' });
  });

  it('carry-back can be waived (completely); the form gets the waiver line', () => {
    const year = run([[2023, 1200], [2024, -500]], { years: { 2024: { waiveLossCarryBack: true } } });
    expect(year(2023).losses.taxableEur).toBe('1200');
    expect(year(2024).losses).toMatchObject({ carriedBackOutEur: '0', remainingEur: '500' });
  });

  it('other private sales (gold, …) count for the Freigrenze and the loss offset', () => {
    const above = run([[2024, 700]], { years: { 2024: { otherPrivateSalesEur: '400' } } })(2024);
    expect(above).toMatchObject({ netEur: '700', otherNetEur: '400', totalNetEur: '1100' });
    expect(above.losses.taxableEur).toBe('1100');
    const below = run([[2024, 1200]], { years: { 2024: { otherPrivateSalesEur: '-300' } } })(2024);
    expect(below.freigrenze.belowLimit).toBe(true);
    expect(below.losses.taxableEur).toBe('0');
  });

  it('a year with only other private sales is part of the chain', () => {
    const year = run([[2024, 1500]], { years: { 2023: { otherPrivateSalesEur: '-400' } } });
    expect(year(2023).losses.remainingEur).toBe('400');
    expect(year(2024).losses.taxableEur).toBe('1100');
  });

  it("the tax office's loss carry-forward replaces the computed one", () => {
    const year = run([[2022, -100], [2024, 1500]], { lossCarryForward: { 2023: '2000' } });
    expect(year(2024).losses).toMatchObject({ broughtForwardEur: '2000', usedEur: '1500', taxableEur: '0', remainingEur: '500' });
    expect(text(year(2024).explanation)).toContain('loss carry-forward at 31.12.2023 from your tax office notice: 2.000,00');
  });
});

describe('Anlage SO: loss carry-back waiver line', () => {
  it('points to line 62 (2024) when a loss is carried back, and states the waiver when chosen', () => {
    const transactions = [
      tx('2023-01-01', 'Ex', 'trade', { out: '1000 EUR', in: '1 BTC' }),
      tx('2023-02-01', 'Ex', 'trade', { out: '1 BTC', in: '2200 EUR' }),
      tx('2024-01-01', 'Ex', 'trade', { out: '1000 EUR', in: '1 BTC' }),
      tx('2024-02-01', 'Ex', 'trade', { out: '1 BTC', in: '500 EUR' }),
    ];
    const keys = (taxInputs?: TaxInputs) =>
      calculate({ transactions, prices: EMPTY_PRICE_BOOK, taxInputs })
        .years.find((y) => y.year === 2024)!
        .formLines.flatMap((l) => l.explanation.map((s) => s.message.key));
    expect(keys()).toContain('form.lossCarryBackOption');
    expect(keys({ years: { 2024: { waiveLossCarryBack: true } } })).toContain('form.lossCarryBackWaived');
  });
});

describe('missing history and explanations', () => {
  it('selling more than held assumes 0 € cost today and raises an error issue', () => {
    const r = calculate({
      transactions: [
        tx('2024-01-01', 'Ex', 'trade', { out: '100 EUR', in: '1 SOL' }),
        tx('2024-02-01', 'Ex', 'trade', { out: '2 SOL', in: '300 EUR' }),
      ],
      prices: EMPTY_PRICE_BOOK,
    });
    const d = r.disposals[0]!;
    expect(d.hasMissingHistory).toBe(true);
    expect(d.costEur).toBe('100');
    expect(r.issues.find((i) => i.code === 'missing-history')!.severity).toBe('error');
  });

  it('names coins that arrive in the wallet soon after: the clocks of two records may differ', () => {
    const issueText = (later: string) => {
      const r = calculate({
        transactions: [
          ...funded('Kraken'),
          tx('2024-03-01T10:00:00Z', 'Kraken', 'trade', { out: '0.5 ETH', in: '1000 EUR' }),
          tx(later, 'Kraken', 'trade', { out: '1000 EUR', in: '0.5 ETH' }),
        ],
        prices: EMPTY_PRICE_BOOK,
      });
      return text(r.issues.find((i) => i.code === 'missing-history')!.explanation);
    };
    expect(issueText('2024-03-01T10:00:04Z')).toContain('0,5 ETH arrived in “Kraken” 4 seconds later');
    expect(issueText('2024-03-01T11:05:00Z')).toContain('1 h 5 min later');
    // the history stays as it is: the sale still counts the coins as bought for 0 €
    expect(issueText('2024-03-01T10:00:04Z')).toContain('for 0 €');
    // a purchase more than two hours later is no clock difference
    expect(issueText('2024-03-01T12:00:01Z')).not.toContain('arrived in');
  });

  it('a time correction: the sale calculated a second after the coins arrived, its recorded time named', () => {
    const sale = tx('2024-03-01T10:00:00Z', 'Kraken', 'trade', { out: '0.5 ETH', in: '1000 EUR' });
    const first = tx('2024-03-01T10:00:04Z', 'Kraken', 'trade', { out: '300 EUR', in: '0.2 ETH' });
    const second = tx('2024-03-01T10:00:09Z', 'Kraken', 'trade', { out: '450 EUR', in: '0.3 ETH' });
    const transactions = [...funded('Kraken'), sale, first, second];
    const before = calculate({ transactions, prices: EMPTY_PRICE_BOOK });
    // both purchases are needed: the moment after the second
    const issue = before.issues.find((i) => i.code === 'missing-history')!;
    expect(issue.laterArrival).toEqual({ txIds: [first.id, second.id], at: Date.parse('2024-03-01T10:00:10Z') });
    const after = calculate({ transactions, prices: EMPTY_PRICE_BOOK, overrides: { timestamps: { [sale.id]: issue.laterArrival!.at } } });
    expect(after.issues).toEqual([]);
    expect(after.disposals[0]).toMatchObject({ txId: sale.id, costEur: '750', gainEur: '250', timestamp: Date.parse('2024-03-01T10:00:10Z') });
    expect(text(after.disposals[0]!.explanation)).toContain('Time corrected by you: recorded 01.03.2024 11:00:00, calculated at 11:00:10, 10 seconds later');
    // one purchase that covers only part of it: named, but no moment offered
    const partly = calculate({ transactions: [...funded('Kraken'), sale, first], prices: EMPTY_PRICE_BOOK });
    expect(partly.issues.find((i) => i.code === 'missing-history')!.laterArrival).toBeUndefined();
  });

  describe('a token sale delivered in parts', () => {
    const buy = tx('2024-01-02T10:00:00Z', 'Wallet', 'trade', { out: '2000 EUR', in: '1 ETH' });
    const payment = tx('2024-03-01T10:00:00Z', 'Wallet', 'withdrawal', { out: '1 ETH', fee: '0.01 ETH' });
    const first = tx('2024-06-01T10:00:00Z', 'Wallet', 'airdrop', { in: '1000 XYZ' });
    const second = tx('2024-09-01T10:00:00Z', 'Wallet', 'airdrop', { in: '1000 XYZ', fee: '0.001 ETH' });
    const sale = tx('2025-04-01T10:00:00Z', 'Wallet', 'trade', { out: '1000 XYZ', in: '900 EUR' });
    const book = prices([
      { asset: 'ETH', date: '2024-03-01T10:00:00Z', eur: '3000' },
      { asset: 'ETH', date: '2024-09-01T10:00:00Z', eur: '2000' },
      { asset: 'XYZ', date: '2024-06-01T10:00:00Z', eur: '0.5' },
      { asset: 'XYZ', date: '2024-09-01T10:00:00Z', eur: '0.5' },
    ]);
    const transactions = [buy, payment, first, second, sale];
    const linked = { paymentId: payment.id, deliveryIds: [second.id, first.id], total: '4000' };

    it('without the link: a withdrawal to an unknown wallet and two airdrops at 0 €', () => {
      const r = calculate({ transactions, prices: book });
      expect(r.issues.map((i) => i.code)).toContain('unmatched-withdrawal');
      expect(r.disposals.find((d) => d.txId === sale.id)).toMatchObject({ costEur: '0' });
    });

    it('the payment sells the ETH; each delivery costs its share of the price and counts from its arrival', () => {
      const r = calculate({ transactions, prices: book, overrides: { tokenSales: [linked] } });
      expect(r.issues.map((i) => i.code)).not.toContain('unmatched-withdrawal');
      expect(r.issues.map((i) => i.code)).not.toContain('airdrop-question');
      const paid = r.disposals.find((d) => d.txId === payment.id && d.asset === 'ETH' && d.kind === 'swap')!;
      expect(paid).toMatchObject({ amount: '1', proceedsEur: '3000', costEur: '2000', gainEur: '1000', counterAmount: '4000', counterAsset: 'XYZ' });
      // the payment's fee (0.01 ETH = 30 €) is part of the price: (3000 + 30) × 1000 ÷ 4000
      const lots = r.lotHistory.filter((l) => l.asset === 'XYZ');
      expect(lots.map((l) => [l.originTxId, l.acquiredDate])).toEqual([[first.id, '2024-06-01'], [second.id, '2024-09-01']]);
      const firstSale = r.disposals.find((d) => d.txId === sale.id)!;
      // the first delivery sold, held 10 months: taxable
      expect(firstSale.matches).toMatchObject([{ originTxId: first.id, costEur: '757.5', taxable: true }]);
      expect(firstSale.gainEur).toBe('142.5');
      const delivery = r.neutralEvents.find((e) => e.txIds.includes(second.id) && e.kind === 'token-sale-delivery')!;
      // the claim's network fee (0.001 ETH = 2 €) is added to its cost
      expect(text(delivery.explanation)).toContain('Linked by you as delivery 2 of 2 of a token sale paid on 01.03.2024 with 1 ETH: 1.000 XYZ arrived in “Wallet” (2.000 XYZ still to come).');
      expect(text(delivery.explanation).replace(/\s/g, ' ')).toContain("(3.000,00 € + the payment’s fee 30,00 €) × 1.000 XYZ ÷ 4.000 XYZ = 757,50 €");
      expect(r.openLots.find((l) => l.originTxId === second.id)).toMatchObject({ remainingCostEur: '759.5' });
    });

    it('from the contract day when documents show it: the first delivery is tax-free after a year from the payment', () => {
      const r = calculate({ transactions, prices: book, overrides: { tokenSales: [{ ...linked, contractDate: true }] } });
      const lots = r.lotHistory.filter((l) => l.asset === 'XYZ');
      expect(lots.map((l) => l.acquiredDate)).toEqual(['2024-03-01', '2024-03-01']);
      const sold = r.disposals.find((d) => d.txId === sale.id)!;
      expect(sold.matches[0]).toMatchObject({ taxable: false, taxFreeFrom: '2025-03-02' });
      const delivery = r.neutralEvents.find((e) => e.txIds.includes(first.id))!;
      expect(text(delivery.explanation)).toContain('the holding period starts with the payment on 01.03.2024, selling them is tax-free from 02.03.2025');
    });

    it('without a total the deliveries are all that was bought; a payment in euros sells nothing', () => {
      const euro = tx('2024-03-01T10:00:00Z', 'Launchpad', 'non-taxable-out', { out: '500 EUR' });
      const r = calculate({ transactions: [euro, first, second], prices: book, overrides: { tokenSales: [{ paymentId: euro.id, deliveryIds: [first.id, second.id] }] } });
      expect(r.disposals.filter((d) => d.asset === 'EUR')).toEqual([]);
      expect(r.neutralEvents.find((e) => e.kind === 'token-sale-paid')).toMatchObject({ txIds: [euro.id], valueEur: '500' });
      expect(r.openLots.filter((l) => l.asset === 'XYZ').map((l) => l.remainingCostEur)).toEqual(['250', '252']);
    });
  });

  it('produces a readable explanation for a disposal', () => {
    const r = calculate({
      transactions: [
        tx('2023-01-10', 'Bitstamp', 'trade', { out: '1000 EUR', in: '1 BTC' }),
        tx('2024-06-01', 'Bitstamp', 'trade', { out: '1 BTC', in: '60000 EUR', fee: '60 EUR' }),
      ],
      prices: EMPTY_PRICE_BOOK,
    });
    const out = text(r.disposals[0]!.explanation);
    expect(out).toContain('Sold 1 BTC on 01.06.2024 in “Bitstamp” for 60.000,00 EUR.');
    expect(out).toContain('first in, first out');
    expect(out).toContain('All units were held longer than one year → tax-free.');
    expect(text([r.disposals[0]!.matches[0]!.holding])).toContain('tax-free since 11.01.2024');
  });
});

describe('Anlage SO form lines', () => {
  it('fills the 2025 lines from the taxable part only', () => {
    const r = calculate({
      transactions: [
        tx('2025-01-01', 'Ex', 'trade', { out: '1000 EUR', in: '1 BTC' }),
        tx('2025-02-01', 'Ex', 'trade', { out: '1 BTC', in: '3000 EUR', fee: '10 EUR' }),
      ],
      prices: EMPTY_PRICE_BOOK,
    });
    const lines = Object.fromEntries(r.years[0]!.formLines.map((l) => [l.line, l.valueEur]));
    expect(lines).toEqual({
      'Zeile 48': '3000',
      'Zeile 49': '1000',
      'Zeile 50': '10',
      'Zeile 51': '1990',
      'Zeile 58': '1990',
    });
  });
});

describe('explanations and rules in all languages', () => {
  const r = calculate({
    transactions: [
      tx('2024-01-10', 'Ex', 'trade', { out: '10000 EUR', in: '1 BTC' }),
      tx('2024-06-10', 'Ex', 'trade', { out: '1 BTC', in: '15000 EUR' }),
    ],
    prices: EMPTY_PRICE_BOOK,
  });
  const steps = [...r.disposals[0]!.explanation, ...r.years[0]!.privateSales.explanation];

  it('renders every step in every language', () => {
    const [en, de, ru, tr] = LANGUAGES.map((lang) => renderExplanation(steps, fmt, lang));
    expect(en!.every((line) => line.length > 0)).toBe(true);
    expect(de).not.toEqual(en);
    expect(ru!.join(' ')).toMatch(/[а-яё]/i);
    expect(tr!.join(' ')).toMatch(/[ğışİ]/);
    expect(tr).not.toEqual(en);
  });

  it('has a title and summary for every rule in every language', () => {
    for (const id of Object.keys(DE_RULES)) {
      for (const lang of LANGUAGES) {
        const rule = deRuleText(id, lang)!;
        expect(rule.title && rule.summary).toBeTruthy();
        expect(rule.refs).toEqual(DE_RULES[id as keyof typeof DE_RULES].refs);
      }
    }
  });
});

describe('transactions entered manually', () => {
  it('are calculated like imported ones and every result says they were entered by hand', () => {
    const buy = { ...tx('2023-03-01', 'Cash', 'trade', { out: '1000 EUR', in: '0.05 BTC' }), comment: 'P2P, receipt in folder 2023' };
    buy.source = { ...buy.source, importer: MANUAL_ENTRY, fileName: '', line: 0, rawLabel: '' };
    const sell = tx('2023-09-01', 'Cash', 'trade', { out: '0.05 BTC', in: '1200 EUR' });
    const r = calculate({ transactions: [buy, sell], prices: EMPTY_PRICE_BOOK });
    expect(r.disposals[0]!.gainEur).toBe('200');
    // the sale itself was imported: no manual step
    expect(r.disposals[0]!.explanation[0]!.message.key).not.toBe('source.manualEntry');
    const fromSale = calculate({ transactions: [buy, { ...sell, source: buy.source }], prices: EMPTY_PRICE_BOOK });
    expect(fromSale.disposals[0]!.explanation[0]!.message.key).toBe('source.manualEntry');
    expect(text(fromSale.disposals[0]!.explanation)).toContain('Entered by you manually (Cash), not from an imported file.');
    const reward = { ...tx('2023-05-01', 'Ledger', 'staking', { in: '0.1 ETH' }), comment: 'validator payout', source: buy.source };
    const income = calculate({ transactions: [reward], prices: prices([{ asset: 'ETH', date: '2023-05-01', eur: '1700' }]) }).incomes[0]!;
    expect(text(income.explanation)).toContain('Entered by you manually (Ledger), not from an imported file; note: “validator payout”.');
  });

  it('a purchase entered by hand says what the coins had cost, not that its account paid: no negative fiat balance', () => {
    const manual = (t: ReturnType<typeof tx>) => ({ ...t, source: { ...t.source, importer: MANUAL_ENTRY, fileName: '', line: 0, rawLabel: '' } });
    const cashBuy = manual(tx('2023-03-01', 'Cash', 'trade', { out: '1000 EUR', in: '0.05 BTC' }));
    expect(calculate({ transactions: [cashBuy], prices: EMPTY_PRICE_BOOK }).issues).toEqual([]);
    const krakenBuy = manual(tx('2023-03-01', 'Kraken', 'trade', { out: '1000 EUR', in: '0.05 BTC' }));
    const deposit = tx('2023-04-01', 'Kraken', 'deposit', { in: '100 EUR' });
    const asked = (...transactions: ReturnType<typeof tx>[]) => calculate({ transactions, prices: EMPTY_PRICE_BOOK }).issues.filter((i) => i.code === 'negative-fiat-balance').map((i) => i.explanation[0]!.message.params);
    expect(asked(krakenBuy, deposit)).toEqual([]);
    // what the file itself spent still needs its deposit, and only that is missing
    const bought = tx('2023-05-01', 'Kraken', 'trade', { out: '400 EUR', in: '0.02 BTC' });
    expect(asked(krakenBuy, deposit, bought)).toEqual([{ asset: 'EUR', wallet: 'Kraken', date: '2023-05-01', balance: '-300' }]);
    // a sale entered by hand brought the money
    const sold = manual(tx('2023-04-15', 'Kraken', 'trade', { out: '0.01 BTC', in: '300 EUR' }));
    expect(asked(krakenBuy, deposit, sold, bought)).toEqual([]);
  });

  it('do not report euros paid by bank transfer outside a marketplace as a negative balance', () => {
    const buy = { ...tx('2024-01-10', 'Bitcoin.de', 'trade', { out: '4179 EUR', in: '0.104 BTC' }), paidOutside: true as const };
    const deposit = tx('2024-01-15', 'Bitcoin.de', 'deposit', { in: '0.1 BTC' });
    expect(calculate({ transactions: [buy, deposit], prices: EMPTY_PRICE_BOOK }).issues.map((i) => i.code)).not.toContain('negative-fiat-balance');
    const { paidOutside: _, ...plain } = buy;
    expect(calculate({ transactions: [plain, deposit], prices: EMPTY_PRICE_BOOK }).issues.map((i) => i.code)).toContain('negative-fiat-balance');
  });

  it('report the missing quantity when more was sold than held', () => {
    const r = calculate({ transactions: [tx('2024-01-10', 'Kraken', 'trade', { out: '0.3 BTC', in: '9000 EUR' })], prices: EMPTY_PRICE_BOOK });
    expect(r.issues.find((i) => i.code === 'missing-history')).toMatchObject({ wallet: 'Kraken', asset: 'BTC', amount: '0.3' });
  });
});

describe('type corrections by the user (UserOverrides.labels)', () => {
  it('a deposit corrected to a staking reward becomes income, and the explanation says so', () => {
    const reward = tx('2024-02-16', 'Trade Republic', 'deposit', { in: '0.01 ETH' });
    const r = calculate({
      transactions: [reward],
      prices: prices([{ asset: 'ETH', date: '2024-02-16', eur: '2500' }]),
      overrides: { labels: { [reward.id]: 'staking' } },
    });
    expect(r.incomes).toHaveLength(1);
    expect(r.incomes[0]!.valueEur).toBe('25');
    expect(r.issues.map((i) => i.code)).not.toContain('unmatched-deposit');
    expect(r.incomes[0]!.explanation[0]!.message.key).toBe('correction.label');
    expect(text(r.incomes[0]!.explanation)).toContain('imported as “Deposit from another wallet” (file: “deposit”), calculated as “Staking reward”');
  });

  it('applies before transfer matching: a withdrawal corrected to a gift is not paired with a deposit', () => {
    const out = tx('2024-05-01T10:00:00Z', 'Exchange', 'withdrawal', { out: '0.5 BTC' });
    const transactions = [
      tx('2023-01-10', 'Exchange', 'trade', { out: '20000 EUR', in: '1 BTC' }),
      out,
      tx('2024-05-01T10:30:00Z', 'Ledger', 'deposit', { in: '0.5 BTC' }),
    ];
    const plain = calculate({ transactions, prices: prices([{ asset: 'BTC', date: '2024-05-01T10:30:00Z', eur: '60000' }]) });
    expect(plain.transfers).toHaveLength(1);
    const corrected = calculate({
      transactions,
      prices: prices([{ asset: 'BTC', date: '2024-05-01T10:30:00Z', eur: '60000' }]),
      overrides: { labels: { [out.id]: 'gift-out' } },
    });
    expect(corrected.transfers).toHaveLength(0);
    const gift = corrected.neutralEvents.find((n) => n.kind === 'gift-out')!;
    expect(gift.explanation[0]!.message.key).toBe('correction.label');
  });

  it('does not apply a type that needs sides the transaction lacks, and says so', () => {
    const deposit = tx('2024-01-01', 'Ledger', 'deposit', { in: '1 ETH' });
    const r = calculate({
      transactions: [deposit],
      prices: prices([{ asset: 'ETH', date: '2024-01-01', eur: '2000' }]),
      overrides: { labels: { [deposit.id]: 'trade' } },
    });
    expect(r.issues.map((i) => i.code)).toEqual(expect.arrayContaining(['label-correction-ignored', 'unmatched-deposit']));
    expect(r.openLots[0]!.remainingCostEur).toBe('2000');
  });
});

describe('transfer links by the user (manualTransferLinks / rejectedTransferLinks)', () => {
  // Bitstamp sends 1 BTC; the export also has a hand-entered "mirror" deposit in Ledger
  // (same second) while the coins really arrived at Binance 30 minutes later.
  const buy = tx('2023-01-10', 'Bitstamp', 'trade', { out: '20000 EUR', in: '1 BTC' });
  const out = tx('2024-02-01T10:00:00Z', 'Bitstamp', 'withdrawal', { out: '1 BTC' });
  const mirror = tx('2024-02-01T10:00:00Z', 'Ledger', 'deposit', { in: '1 BTC' });
  const real = tx('2024-02-01T10:30:00Z', 'Binance', 'deposit', { in: '0.9995 BTC' });
  const transactions = [buy, out, mirror, real];
  const btc = prices([
    { asset: 'BTC', date: '2024-02-01T10:00:00Z', eur: '40000' },
    { asset: 'BTC', date: '2024-02-01T10:30:00Z', eur: '40000' },
  ]);

  it('flag an automatic link when another unmatched deposit fits as well', () => {
    const r = calculate({ transactions, prices: btc });
    expect(r.transfers.map((m) => [m.depositId, m.how])).toEqual([[mirror.id, 'auto']]);
    const hint = r.issues.find((i) => i.code === 'ambiguous-transfer')!;
    expect(hint.txIds).toEqual([out.id, mirror.id, real.id]);
    expect(text(hint.explanation)).toContain('fits just as well');
    expect(r.issues.filter((i) => i.code === 'unmatched-deposit').map((i) => i.txIds[0])).toEqual([real.id]);
  });

  it('a rejected automatic link makes the matcher take the next candidate, and both sides say so', () => {
    const r = calculate({ transactions, prices: btc, overrides: { rejectedTransferLinks: [{ withdrawalId: out.id, depositId: mirror.id }] } });
    expect(r.transfers.map((m) => [m.depositId, m.how])).toEqual([[real.id, 'auto']]);
    expect(r.issues.some((i) => i.code === 'ambiguous-transfer')).toBe(false);
    const transfer = r.neutralEvents.find((n) => n.kind === 'transfer')!;
    expect(transfer.explanation[0]!.message.key).toBe('correction.transferRejected');
    expect(text(transfer.explanation)).toContain('You rejected the automatic link with 1 BTC in “Ledger” on 01.02.2024');
    const orphan = r.issues.find((i) => i.code === 'unmatched-deposit')!;
    expect(orphan.txIds).toEqual([mirror.id]);
    expect(text(orphan.explanation)).toContain('You rejected the automatic link with 1 BTC in “Bitstamp”');
  });

  it('a rejected link without another candidate leaves both sides unmatched', () => {
    const r = calculate({ transactions: [buy, out, mirror], prices: btc, overrides: { rejectedTransferLinks: [{ withdrawalId: out.id, depositId: mirror.id }] } });
    expect(r.transfers).toHaveLength(0);
    expect(r.issues.map((i) => i.code)).toEqual(expect.arrayContaining(['unmatched-withdrawal', 'unmatched-deposit']));
  });

  it('a manual link wins over the automatic one: lots move with their purchase date, the explanation says who linked', () => {
    const r = calculate({ transactions, prices: btc, overrides: { manualTransferLinks: [{ withdrawalId: out.id, depositId: real.id }] } });
    expect(r.transfers.map((m) => [m.depositId, m.how])).toEqual([[real.id, 'manual']]);
    expect(r.issues.some((i) => i.code === 'ambiguous-transfer')).toBe(false);
    const transfer = r.neutralEvents.find((n) => n.kind === 'transfer')!;
    expect(transfer.toWallet).toBe('Binance');
    expect(transfer.lots![0]!.acquiredDate).toBe('2023-01-10');
    expect(text(transfer.explanation)).toContain('Linked by you as one transfer between your own wallets.');
    // the mirror is now a deposit from an unknown source — the user can ignore it
    expect(r.issues.filter((i) => i.code === 'unmatched-deposit').map((i) => i.txIds[0])).toEqual([mirror.id]);
  });

  it('when both ends name the same blockchain transaction, the real deposit wins without a question, and the explanation says why', () => {
    const hash = 'ef'.repeat(32);
    const r = calculate({ transactions: [buy, { ...out, externalId: hash }, mirror, { ...real, externalId: `0x${hash}` }], prices: btc });
    expect(r.transfers.map((m) => [m.depositId, m.how, m.byHash])).toEqual([[real.id, 'auto', true]]);
    expect(r.issues.some((i) => i.code === 'ambiguous-transfer')).toBe(false);
    const transfer = r.neutralEvents.find((n) => n.kind === 'transfer')!;
    expect(text(transfer.explanation)).toContain(`Both records name the same blockchain transaction (${hash})`);
    expect(r.issues.filter((i) => i.code === 'unmatched-deposit').map((i) => i.txIds[0])).toEqual([mirror.id]);
  });

  it('two addresses of one wallet: the same transaction at both ends keeps the coins in it, only the fee leaves', () => {
    const hash = 'cd'.repeat(32);
    const own = tx('2023-01-10', 'Wallet', 'trade', { out: '20000 EUR', in: '1 BTC' });
    const away = { ...tx('2024-02-01T10:00:00Z', 'Wallet', 'withdrawal', { out: '0.5 BTC', fee: '0.0001 BTC' }), externalId: hash };
    const back = { ...tx('2024-02-01T10:00:00Z', 'Wallet', 'deposit', { in: '0.5 BTC' }), externalId: hash };
    const r = calculate({ transactions: [own, away, back], prices: btc });
    expect(r.issues.filter((i) => i.code.startsWith('unmatched'))).toEqual([]);
    const transfer = r.neutralEvents.find((n) => n.kind === 'transfer')!;
    expect(text(transfer.explanation)).toContain('went from one address of “Wallet” to another');
    // the moved part is a lot of its own, with the same purchase date
    expect(r.openLots.map((l) => [l.wallet, l.acquiredDate, l.remainingAmount])).toEqual([
      ['Wallet', '2023-01-10', '0.4999'],
      ['Wallet', '2023-01-10', '0.5'],
    ]);
  });

  it('a bridge inside one wallet (ETH from Ethereum to Base): the same coin, it keeps its purchase date', () => {
    const eth = prices([{ asset: 'ETH', date: '2024-02-01', eur: '2000' }]);
    const read = <T extends { source: { importer: string } }>(t: T, importer: string, externalId: string): T => ({ ...t, source: { ...t.source, importer }, externalId });
    const own = read(tx('2023-01-10', 'MetaMask', 'deposit', { in: '1 ETH' }), 'ethereum-address', 'aa'.repeat(32));
    const bought = tx('2023-01-10', 'Kraken', 'trade', { out: '1200 EUR', in: '1 ETH' });
    const sent = tx('2023-01-10T01:00:00Z', 'Kraken', 'withdrawal', { out: '1 ETH' });
    const away = read(tx('2024-02-01T10:00:00Z', 'MetaMask', 'withdrawal', { out: '0.5 ETH' }), 'ethereum-address', 'bb'.repeat(32));
    const there = read(tx('2024-02-01T10:15:00Z', 'MetaMask', 'deposit', { in: '0.5 ETH' }), 'base-address', 'cc'.repeat(32));
    const r = calculate({ transactions: [bought, sent, { ...own, timestamp: sent.timestamp + 60_000 }, away, there], prices: eth });
    expect(r.issues.filter((i) => i.code.startsWith('unmatched'))).toEqual([]);
    const bridge = r.neutralEvents.filter((n) => n.kind === 'transfer').find((n) => n.txIds.includes(away.id))!;
    expect(text(bridge.explanation)).toContain('went from Ethereum to Base inside “MetaMask” (a bridge)');
    expect(r.openLots.every((l) => l.acquiredDate === '2023-01-10')).toBe(true);
  });

  it('a manual link can connect movements further apart than automatic matching allows', () => {
    const later = tx('2024-02-04T09:00:00Z', 'Ledger', 'deposit', { in: '1 BTC' });
    const plain = calculate({ transactions: [buy, out, later], prices: btc });
    expect(plain.transfers).toHaveLength(0);
    const overrides = { manualTransferLinks: [{ withdrawalId: out.id, depositId: later.id }] };
    const linked = calculate({ transactions: [buy, out, later], prices: btc, overrides });
    expect(linked.transfers).toHaveLength(1);
    expect(linked.issues.filter((i) => i.code.startsWith('unmatched'))).toHaveLength(0);
  });
});

describe('lending income cites its own, disputed rule', () => {
  it('interest for lent coins names DE.22.3.LENDING, staking rewards the general income rule', () => {
    const r = calculate({
      transactions: [tx('2024-03-01', 'Nexo', 'interest', { in: '0.001 BTC' }), tx('2024-03-01', 'Kraken', 'staking', { in: '1 DOT' })],
      prices: prices([{ asset: 'BTC', date: '2024-03-01', eur: '57000' }, { asset: 'DOT', date: '2024-03-01', eur: '9' }]),
    });
    const ruleOf = (wallet: string) => r.incomes.find((i) => i.wallet === wallet)!.explanation.find((s) => s.message.key === 'income.rule')!.rule;
    expect(ruleOf('Nexo')).toBe('DE.22.3.LENDING');
    expect(ruleOf('Kraken')).toBe('DE.22.3.INCOME');
    expect(DE_RULES['DE.22.3.LENDING'].disputed).toBe(true);
  });
});

import { describe, expect, it } from 'vitest';
import { calculate, collectPriceRequests, type EngineSettings } from '../../src/index.js';
import { hasReferenceRate, isFiat, type Transaction } from '../../src/model/index.js';
import { prices, textOf, tx } from '../helpers.js';

/*
 * Money is no crypto asset: interest on it is capital income (§ 20 Abs. 1 Nr. 7 EStG), and what is gained by its rate a private sale of
 * "Fremdwährung" (H 23 EStH), in lines of its own. That holds for every currency, also for one the ECB publishes no rate of.
 */

const BTC = { asset: 'BTC', date: '2024-04-10', eur: '60000' };
const run = (transactions: Transaction[], book: Parameters<typeof prices>[0], settings: Partial<EngineSettings> = {}) => {
  const r = calculate({ transactions, prices: prices(book), settings });
  return {
    r,
    gains: r.disposals.map((d) => `${d.asset} ${Number(d.taxableGainEur)}`),
    issues: r.issues.map((i) => `${i.code} ${i.asset ?? ''}`.trim()),
  };
};
/** 6,000,000 RUB from the bank, a bitcoin bought with them, sold two months later for 65,000 €. */
const deposit = tx('2024-04-08', 'X', 'deposit', { in: '6000000 RUB' });
const buy = tx('2024-04-10', 'X', 'trade', { out: '6000000 RUB', in: '1 BTC' });
const sell = tx('2024-06-10', 'X', 'trade', { out: '1 BTC', in: '65000 EUR' });

describe('which assets are money', () => {
  it('every currency the ECB publishes or published a rate of, and those exchanges and cards also pay in', () => {
    // https://www.ecb.europa.eu/stats/policy_and_exchange_rates/euro_reference_exchange_rates/
    const ecb = 'USD JPY BGN CZK DKK GBP HUF PLN RON SEK CHF ISK NOK TRY AUD BRL CAD CNY HKD IDR ILS INR KRW MXN MYR NZD PHP SGD THB ZAR HRK RUB';
    const others = 'AED ARS CLP CNH COP GHS KES KWD KZT NGN QAR RSD SAR TWD UAH UGX UYU VND XOF';
    expect(`${ecb} ${others}`.split(' ').filter((c) => !isFiat(c))).toEqual([]);
  });

  it('a rate is published no more once the country has the euro, or where the ECB stopped', () => {
    expect('USD CNY RON BGN HRK RUB UAH'.split(' ').filter(hasReferenceRate)).toEqual(['USD', 'CNY', 'RON']);
  });

  it('a code that is the ticker of a coin or of a share in token form stays one', () => {
    expect('MNT SCR SBD ERN SOS TOP GEL BOB PEN AMD EURC USDT'.split(' ').filter(isFiat)).toEqual([]);
  });
});

describe('a currency with a rate', () => {
  it('has the gain of its own rate, and the coin the rest', () => {
    // 6,000,000 × 0.0101 = 60,600 € of roubles pay for a bitcoin of 60,000 €; 65,000 − 60,000
    const { r, ...figures } = run([deposit, buy, sell], [BTC, { asset: 'RUB', date: '2024-04-08', eur: '0.0101' }, { asset: 'RUB', date: '2024-04-10', eur: '0.01' }]);
    expect(figures).toEqual({ gains: ['RUB -600', 'BTC 5000'], issues: [] });
    expect(r.years[0]!.privateSales.foreignMoney).toMatchObject({ count: 1, netEur: '-600' });
  });

  it('interest on it is no income of § 22: it is asked about as interest on euros is', () => {
    const { r, issues } = run([tx('2025-02-01', 'X', 'interest', { in: '10000 CNY' })], [{ asset: 'CNY', date: '2025-02-01', eur: '0.13' }]);
    expect([r.incomes, issues]).toEqual([[], ['money-interest CNY']]);
  });
});

describe('a currency nobody publishes a rate of', () => {
  it('the trade counts at the market price of the coin, and the money without a gain', () => {
    const { r, ...figures } = run([deposit, buy, sell], [BTC]);
    expect(figures).toEqual({ gains: ['RUB 0', 'BTC 5000'], issues: ['missing-price RUB'] });
    const [money, coin] = r.disposals;
    expect(money!.explanation.find((s) => s.message.key === 'disposal.noRate')?.kind).toBe('assumption');
    expect(textOf(money!.explanation)).toContain('No rate is known for 6,000,000.00 RUB on the day they came. Assumption: no currency gain on this part.');
    expect(coin!.matches[0]).toMatchObject({ costEur: '60000', origin: 'purchase' });
    expect(textOf(money!.explanation)).toContain('There is no rate of RUB for this day: the trade counts at the market price of the coin.');
  });

  it('the same when the money itself is not in the data', () => {
    expect(run([buy, sell], [BTC])).toMatchObject({ gains: ['RUB 0', 'BTC 5000'], issues: ['missing-history RUB', 'negative-fiat-balance RUB'] });
  });

  it('a coin sold for it brings what the coin was worth, and the money costs as much', () => {
    // 60,000 − 50,000; ETH for the same roubles, worth 59,000 € a day later: 1,000 € less than they cost
    const rows = [tx('2024-01-10', 'X', 'trade', { out: '50000 EUR', in: '1 BTC' }), tx('2024-04-10', 'X', 'trade', { out: '1 BTC', in: '6000000 RUB' }), tx('2024-04-11', 'X', 'trade', { out: '6000000 RUB', in: '20 ETH' })];
    expect(run(rows, [BTC, { asset: 'ETH', date: '2024-04-11', eur: '2950' }])).toMatchObject({ gains: ['BTC 10000', 'RUB -1000'], issues: ['negative-fiat-balance EUR'] });
  });

  it('changed into money with a rate it is worth that', () => {
    const rows = [deposit, tx('2024-04-10', 'X', 'trade', { out: '6000000 RUB', in: '65000 USD' })];
    const { r, issues } = run(rows, [{ asset: 'USD', date: '2024-04-10', eur: '0.92' }]);
    expect([r.openLots.map((l) => [l.asset, l.remainingCostEur]), issues]).toEqual([[['USD', '59800']], ['missing-price RUB']]);
  });

  it('neither the rate nor the price of the coin: one question, about the coin', () => {
    expect(run([buy], []).issues).toEqual(['missing-price BTC', 'missing-history RUB', 'negative-fiat-balance RUB']);
  });

  it('money not followed: the coin costs the same', () => {
    expect(run([deposit, buy, sell], [BTC], { trackForeignFiat: false })).toMatchObject({ gains: ['BTC 5000'], issues: [] });
  });

  it('the price of the coin is asked for with it, but not beside a currency that has a rate', () => {
    const asked = (money: string) => collectPriceRequests({ transactions: [tx('2024-04-10', 'X', 'trade', { out: `1000 ${money}`, in: '1 BTC' })] }).map((p) => p.asset);
    expect([asked('RUB'), asked('USD')]).toEqual([['BTC', 'RUB'], ['USD']]);
  });
});

import { describe, expect, it } from 'vitest';
import { type Decimal, ZERO, chainSplitOf, type Transaction } from '../model/index.js';
import { calculate } from '../engine.js';
import { collectPriceRequests } from '../price-requests.js';
import { lotPositionsAt } from '../lots/positions.js';
import { holdings, ts, tx } from '../../test/helpers.js';
import { SCOPES, SEEDS, history, run } from '../../test/properties/random-history.js';
import type { Explanation } from '../explain/explanation.js';
import type { EngineInput, PriceBook } from '../types.js';

const FORK = '2017-08-01T13:16:14Z';

/** One price per coin and day, whatever the hour. */
const book = (eur: Record<string, string>): PriceBook => ({
  get: (asset, timestamp) => {
    const at = new Date(timestamp).toISOString().slice(0, 10);
    const price = eur[`${asset} ${at}`];
    return price ? { asset, timestamp, eur: price, source: { provider: 'test', pair: `${asset}/EUR`, method: 'fixed', at } } : undefined;
  },
});
/** At the fork 1 BCH is worth a ninth of 1 BTC: a tenth of the cost goes to it. */
const PRICES = book({ 'BTC 2017-08-01': '2250', 'BCH 2017-08-01': '250' });
const calc = (transactions: Transaction[], more: Partial<EngineInput> = {}) => calculate({ transactions, prices: PRICES, ...more });
const buy = (date: string, eur: string, coins = '1 BTC', wallet = 'W') => tx(date, wallet, 'trade', { out: `${eur} EUR`, in: coins });
const sell = (date: string, coins: string, eur: string, wallet = 'W') => tx(date, wallet, 'trade', { out: coins, in: `${eur} EUR` });
const fork = (date: string, coins: string, wallet = 'W') => tx(date, wallet, 'hard-fork', { in: coins });
const sales = (r: ReturnType<typeof calculate>) => r.disposals.map((d) => [d.asset, d.matches.map((m) => m.acquiredDate).join(' '), d.costEur, d.taxableGainEur, d.taxFreeGainEur]);
const stepKeys = (steps: Explanation) => steps.map((s) => s.message.key);
const forkEvent = (r: ReturnType<typeof calculate>) => r.neutralEvents.find((n) => n.kind === 'hard-fork')!;

describe('hard forks', () => {
  it('the cost is divided by the market prices at the fork, the purchase dates are the same', () => {
    const r = calc([buy('2017-01-10', '900'), buy('2017-06-10', '2000'), fork('2017-08-01T18:00:00Z', '2 BCH'), sell('2017-09-01', '2 BTC', '8000'), sell('2018-02-01', '2 BCH', '2000')]);
    expect(sales(r)).toEqual([
      ['BTC', '2017-01-10 2017-06-10', '2610', '5390', '0'],
      ['BCH', '2017-01-10 2017-06-10', '290', '800', '910'],
    ]);
    expect(stepKeys(forkEvent(r).explanation)).toEqual(['neutral.hardFork', 'valuation.market', 'valuation.market', 'neutral.hardForkCost']);
    // the sale says why the coins cost less than when they were bought
    expect(stepKeys(r.disposals[0]!.explanation)).toContain('disposal.forkedCost');
    expect(r.issues.map((i) => i.code)).not.toContain('missing-price');
  });

  it('credited months later: what counts is what the wallet held at the fork, not what it sold and bought since', () => {
    const r = calc([buy('2016-03-01', '400'), sell('2017-08-10', '1 BTC', '2900'), buy('2017-09-01', '4000'), fork('2017-11-15', '1 BCH'), sell('2017-11-20', '1 BCH', '1000')]);
    expect(sales(r)).toEqual([
      ['BTC', '2016-03-01', '360', '0', '2540'],
      ['BCH', '2016-03-01', '40', '0', '960'],
    ]);
    expect(holdings(r, 'W', 'BTC').cost).toBe(4000);
    expect(stepKeys(forkEvent(r).explanation)).toContain('neutral.hardForkLater');
    expect(r.issues.map((i) => i.code)).not.toContain('hard-fork-simplified');
  });

  it('coins bought between the last common block and midnight have no part in it', () => {
    const r = calc([buy('2017-06-01', '1000'), buy('2017-08-01T20:00:00Z', '2200'), fork('2017-08-03', '1 BCH')]);
    expect(r.lotHistory.filter((l) => l.asset === 'BCH').map((l) => [l.acquiredDate, l.costEur])).toEqual([['2017-06-01', '100']]);
    expect(holdings(r, 'W', 'BTC').cost).toBe(900 + 2200);
  });

  it('without a price for the new coin the whole cost stays with the original coins, and an issue asks for it', () => {
    const rows = [buy('2017-06-01', '1000'), fork('2017-08-01T18:00:00Z', '1 BCH')];
    const r = calculate({ transactions: rows, prices: book({ 'BTC 2017-08-01': '2250' }) });
    expect([holdings(r, 'W', 'BTC').cost, holdings(r, 'W', 'BCH').cost]).toEqual([1000, 0]);
    expect(r.issues.filter((i) => i.code === 'missing-price').map((i) => [i.asset, i.timestamp, i.txIds])).toEqual([['BCH', ts(FORK), [rows[1]!.id]]]);
    expect(stepKeys(forkEvent(r).explanation)).toContain('neutral.hardForkNoPrice');
    // the value entered there is that of the coins credited
    const entered = calculate({ transactions: rows, prices: book({ 'BTC 2017-08-01': '2250' }), overrides: { transactionValuesEur: { [rows[1]!.id]: '750' } } });
    expect([holdings(entered, 'W', 'BTC').cost, holdings(entered, 'W', 'BCH').cost]).toEqual([750, 250]);
  });

  it('both prices are among those to fetch, also when the cost itself still waits for a price', () => {
    const requests = collectPriceRequests({ transactions: [tx('2017-06-01', 'W', 'trade', { out: '10 ETH', in: '1 BTC' }), fork('2017-08-01T18:00:00Z', '1 BCH')] });
    expect(requests.filter((r) => r.timestamp === ts(FORK)).map((r) => r.asset).sort()).toEqual(['BCH', 'BTC']);
    // coins that cost nothing have nothing to divide: no price is missed
    const free = calculate({ transactions: [tx('2017-06-01', 'W', 'airdrop', { in: '1 BTC' }), fork('2017-08-01T18:00:00Z', '1 BCH')], prices: book({}) });
    expect(free.issues.map((i) => i.code)).not.toContain('missing-price');
  });

  it('credited in several rows: each takes its share of the dates and the cost, together all of it', () => {
    const r = calc([buy('2017-01-10', '900'), buy('2017-06-10', '2000'), fork('2017-08-02', '0.5 BCH'), fork('2017-08-20', '1.5 BCH')]);
    const lots = r.lotHistory.filter((l) => l.asset === 'BCH').map((l) => [l.acquiredDate, l.amount, l.costEur]);
    expect(lots).toEqual([['2017-01-10', '0.25', '22.5'], ['2017-06-10', '0.25', '50'], ['2017-01-10', '0.75', '67.5'], ['2017-06-10', '0.75', '150']]);
    expect(holdings(r, 'W', 'BTC').cost).toBe(2610);
    expect(r.neutralEvents.filter((n) => n.kind === 'hard-fork').every((n) => stepKeys(n.explanation).includes('neutral.hardForkPart'))).toBe(true);
  });

  it('the lower cost and its reason go along to another wallet', () => {
    const r = calc([
      buy('2017-06-01', '1000'), fork('2017-08-01T18:00:00Z', '1 BCH'),
      tx('2017-08-05T10:00:00Z', 'W', 'withdrawal', { out: '1 BTC' }), tx('2017-08-05T10:20:00Z', 'Cold', 'deposit', { in: '1 BTC' }),
      sell('2017-10-01', '1 BTC', '3500', 'Cold'),
    ]);
    expect(sales(r)).toEqual([['BTC', '2017-06-01', '900', '2600', '0']]);
    expect(stepKeys(r.disposals[0]!.explanation)).toContain('disposal.forkedCost');
  });

  it('borrowed coins keep what they are owed at: only own coins give a part of their cost', () => {
    const r = calc([buy('2017-06-01', '1000'), tx('2017-07-01', 'W', 'loan-received', { in: '1 BTC' }), fork('2017-08-01T18:00:00Z', '2 BCH')]);
    expect(r.lotHistory.filter((l) => l.asset === 'BCH').map((l) => [l.acquiredDate, l.amount, l.costEur])).toEqual([['2017-06-01', '1', '100'], ['2017-07-01', '1', '0']]);
  });

  it('no original coins at the fork, or a fork nobody knows: bought on arrival for 0 €, named by an issue', () => {
    for (const row of [fork('2017-08-03', '1 BCH'), fork('2017-11-24', '10 BCD')]) {
      const r = calc([buy('2017-08-02', '2000', '1 ETH'), row]);
      expect(r.lotHistory.at(-1)).toMatchObject({ asset: row.incoming!.asset, acquiredAt: row.timestamp, costEur: '0' });
      expect(r.issues.map((i) => i.code)).toContain('hard-fork-simplified');
    }
  });

  it('a holding on a day before and after the fork costs what it did then', () => {
    const r = calc([buy('2017-06-01', '1000'), fork('2017-09-01', '1 BCH')]);
    const [before, after, credited] = lotPositionsAt(r.lotHistory, [ts(FORK) - 1, ts(FORK), ts('2017-09-02')]);
    const costs = (p: typeof before) => Object.fromEntries(p!.map((x) => [x.asset, x.costEur.toNumber()]));
    // between the fork and the credit the new coins are not in the wallet yet
    expect([costs(before), costs(after), costs(credited)]).toEqual([{ BTC: 1000 }, { BTC: 900 }, { BTC: 900, BCH: 100 }]);
  });

  it('on random histories no cent of the cost is lost or made: what ETH costs less, ETHW costs', () => {
    const at = chainSplitOf('ETHW')!.at;
    let divided = 0;
    for (const seed of SEEDS) {
      for (const scope of SCOPES) {
        const plain = history(seed, { wide: true });
        const last = Math.max(...plain.map((t) => t.timestamp));
        if (last < at) continue;
        const credit: Transaction = { ...fork('2022-09-19', '3 ETHW', plain.find((t) => t.incoming?.asset === 'ETH')!.wallet), id: `fork-${seed}` };
        const cost = (r: ReturnType<typeof run>, coin: string) =>
          [
            ...r.disposals.filter((d) => d.asset === coin).map((d) => d.costEur),
            ...r.neutralEvents.filter((n) => n.asset === coin && (n.kind === 'gift-out' || n.kind === 'redeemed')).flatMap((n) => n.lots ?? []).map((l) => l.costEur),
            ...r.openLots.filter((l) => l.asset === coin).map((l) => l.remainingCostEur),
          ].reduce<Decimal>((s, c) => s.plus(c), ZERO);
        const [a, b] = [run(plain, scope), run([...plain, credit], scope)];
        const moved = cost(b, 'ETHW');
        if (moved.greaterThan(0)) divided++;
        expect(cost(b, 'ETH').plus(moved).minus(cost(a, 'ETH')).abs().toNumber(), `seed ${seed} ${scope}`).toBeLessThan(1e-12);
        const replayed = lotPositionsAt(b.lotHistory, [Math.max(last, credit.timestamp) + 1])[0]!.reduce((s, p) => s.plus(p.costEur), ZERO);
        expect(replayed.minus(b.openLots.reduce((s, l) => s.plus(l.remainingCostEur), ZERO)).abs().toNumber(), `seed ${seed} ${scope}`).toBeLessThan(1e-12);
      }
    }
    expect(divided).toBeGreaterThan(10);
  });
});

import { Decimal, ZERO, type Transaction, type TxLabel } from '../../src/model/index.js';
import { DAY, priceOf, random } from './random-history.js';

/*
 * Test-only: random histories of what is more than buying and selling: coins borrowed, sold and paid back with
 * interest, collateral that a lender sells, margin positions long and short, derivatives settled in coins, receipt and
 * wrapped tokens, liquidity pools, coins locked in protocols, dollars, losses. Each kind has a wallet where it happens
 * among ordinary purchases, sales and fees, so that its coins share a queue with others. Seeded: a failure repeats.
 */

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const START = Date.parse('2020-03-02T09:00:00Z');

type Side = [Decimal | string, string];
interface Sides {
  out?: Side;
  in?: Side;
  fee?: Side;
  protocol?: string;
}

/** What is there: the last thing a wallet's owner knows before the next step. */
class Balances {
  private readonly held = new Map<string, Decimal>();
  of(wallet: string, coin: string): Decimal {
    return this.held.get(`${wallet}|${coin}`) ?? ZERO;
  }
  change(wallet: string, coin: string, by: Decimal): void {
    this.held.set(`${wallet}|${coin}`, this.of(wallet, coin).plus(by));
  }
}

export function positions(seed: number): Transaction[] {
  const rnd = random(seed);
  const pick = <T,>(xs: readonly T[]): T => xs[Math.floor(rnd() * xs.length)]!;
  const between = (a: number, b: number) => a + rnd() * (b - a);
  const down = (x: Decimal, places = 8) => x.toDecimalPlaces(places, Decimal.ROUND_DOWN);
  const share = (x: Decimal) => (rnd() < 0.3 ? x : down(x.times(between(0.1, 0.9))));
  const balances = new Balances();
  const txs: Transaction[] = [];
  let at = START + (seed % 3) * 200 * DAY;

  const add = (wallet: string, label: TxLabel, sides: Sides, when = at) => {
    const n = txs.length + 1;
    const side = ([amount, asset]: Side) => ({ amount: new Decimal(amount).toFixed(), asset });
    txs.push({
      id: `p${seed}-${n}`,
      timestamp: when,
      wallet,
      label,
      source: { importer: 'test', fileName: 'positions.csv', line: n, rawLabel: label },
      ...(sides.out ? { outgoing: side(sides.out) } : {}),
      ...(sides.in ? { incoming: side(sides.in) } : {}),
      ...(sides.fee ? { fee: side(sides.fee) } : {}),
      ...(sides.protocol ? { protocol: sides.protocol } : {}),
    });
    const sign = label === 'fee' ? [] : ([[sides.out, -1], [sides.in, 1]] as const);
    for (const [s, x] of [...sign, [sides.fee, -1] as const]) if (s) balances.change(wallet, s[1], new Decimal(s[0]).times(x));
  };
  /** Price of a trade: near the market. */
  const market = (coin: string) => priceOf(coin, at).times(between(0.99, 1.01));
  const amountFor = (eur: number | Decimal, coin: string) => down(new Decimal(eur).dividedBy(market(coin)));
  const has = (wallet: string, coin: string) => balances.of(wallet, coin).greaterThan('0.001');

  const buy = (wallet: string, coin: string, eur = between(200, 5000)) => {
    const money = rnd() < 0.8 ? 'EUR' : 'USD';
    const paid = new Decimal(eur).dividedBy(priceOf(money === 'EUR' ? 'EUR' : 'USD', at)).toDecimalPlaces(2);
    if (money === 'USD') add(wallet, 'trade', { out: [paid.times('1.05').times(priceOf('USD', at)).toDecimalPlaces(2), 'EUR'], in: [paid.times('1.04').toDecimalPlaces(2), 'USD'] }, at - 30 * MINUTE);
    const amount = amountFor(eur, coin);
    const fee: Side | undefined = rnd() < 0.3 ? [paid.times('0.002').toDecimalPlaces(2), money] : rnd() < 0.2 ? [down(amount.times('0.001')), coin] : undefined;
    add(wallet, 'trade', { out: [paid, money], in: [amount, coin], ...(fee ? { fee } : {}) });
  };
  const sellSome = (wallet: string, coin: string) => {
    if (!has(wallet, coin)) return;
    const amount = share(balances.of(wallet, coin).times('0.99'));
    const money = rnd() < 0.8 ? 'EUR' : 'USD';
    const got = amount.times(market(coin)).dividedBy(priceOf(money, at)).toDecimalPlaces(2);
    const fee: Side | undefined = rnd() < 0.4 ? [got.times('0.002').toDecimalPlaces(2), money] : rnd() < 0.3 ? [down(amount.times('0.001')), coin] : undefined;
    add(wallet, 'trade', { out: [amount, coin], in: [got, money], ...(fee ? { fee } : {}) });
  };
  const swapSome = (wallet: string, coin: string, other: string) => {
    if (!has(wallet, coin)) return;
    const amount = share(balances.of(wallet, coin).times('0.99'));
    const got = down(amount.times(market(coin)).dividedBy(priceOf(other, at)));
    const fee: Side | undefined = rnd() < 0.3 ? [down(amount.times('0.001')), coin] : rnd() < 0.3 ? [down(got.times('0.001')), other] : undefined;
    add(wallet, 'trade', { out: [amount, coin], in: [got, other], ...(fee ? { fee } : {}) });
  };
  /** What happens in any wallet, whatever else it is used for. */
  const ordinary = (wallet: string, coins: readonly string[]) => {
    const coin = pick(coins);
    const op = rnd();
    if (op < 0.4) buy(wallet, coin);
    else if (op < 0.65) sellSome(wallet, coin);
    else if (op < 0.8) swapSome(wallet, coin, pick(coins.filter((c) => c !== coin)));
    else if (op < 0.85 && has(wallet, coin)) add(wallet, 'fee', { fee: [balances.of(wallet, coin).times('0.001').toDecimalPlaces(8), coin] });
    else if (op < 0.9 && has(wallet, coin)) add(wallet, pick(['payment', 'gift-out', 'redeemed', 'lost'] as const), { out: [down(balances.of(wallet, coin).times('0.05')), coin] });
    else add(wallet, pick(['cashback', 'staking', 'airdrop', 'salary', 'bounty'] as const), { in: [amountFor(between(5, 400), coin), coin] });
  };

  /* A lender: coins borrowed, used, paid back; collateral that may be sold */

  const LENDER = 'Lender';
  const owed = new Map<string, Decimal>();
  const lender = () => {
    const op = rnd();
    const coin = pick(['ETH', 'USDT']);
    const debt = owed.get(coin) ?? ZERO;
    if (op < 0.2) {
      const amount = amountFor(between(300, 3000), coin);
      add(LENDER, 'loan-received', { in: [amount, coin] });
      owed.set(coin, debt.plus(amount));
    } else if (op < 0.45 && debt.greaterThan(0)) {
      const all = rnd() < 0.6;
      const amount = all ? down(debt.times(1 + between(0, 0.05))) : down(debt.times(between(0.2, 0.9)));
      const there = balances.of(LENDER, coin);
      if (there.lessThan(amount)) {
        add(LENDER, 'trade', { out: [amount.minus(there).times(market(coin)).toDecimalPlaces(2), 'EUR'], in: [amount.minus(there), coin] }, at - HOUR / 2);
      }
      add(LENDER, 'loan-repaid', { out: [amount, coin] });
      owed.set(coin, Decimal.max(0, debt.minus(amount)));
    } else if (op < 0.55 && has(LENDER, 'BTC')) {
      add(LENDER, 'defi-deposit', { out: [share(balances.of(LENDER, 'BTC')), 'BTC'], protocol: 'Collateral' });
      pledged = pledged.plus(txs.at(-1)!.outgoing!.amount);
    } else if (op < 0.62 && pledged.greaterThan('0.001')) {
      const back = share(pledged);
      add(LENDER, 'defi-withdrawal', { in: [back, 'BTC'], protocol: 'Collateral' });
      pledged = pledged.minus(back);
    } else if (op < 0.7 && pledged.greaterThan('0.001')) {
      // sold for a little less than the market; the fee is kept from the collateral
      const sold = down(pledged.times(between(0.2, 0.7)));
      const fee: Side | undefined = rnd() < 0.5 ? [down(sold.times('0.01')), 'BTC'] : undefined;
      const got = down(sold.times(priceOf('BTC', at)).times(between(0.93, 0.99)).dividedBy(priceOf('USDT', at)));
      add(LENDER, 'liquidation', { out: [sold, 'BTC'], in: [got, 'USDT'], ...(fee ? { fee } : {}) });
      balances.change(LENDER, 'BTC', sold.plus(fee?.[0] ?? 0));
      pledged = pledged.minus(sold).minus(fee?.[0] ?? 0);
      const usdt = owed.get('USDT') ?? ZERO;
      if (usdt.greaterThan(0)) {
        const paid = Decimal.min(usdt, got);
        add(LENDER, 'loan-repaid', { out: [paid, 'USDT'] }, at + 1000);
        owed.set('USDT', usdt.minus(paid));
      }
    } else ordinary(LENDER, ['BTC', 'ETH', 'USDT']);
  };
  let pledged = ZERO;

  /* Margin: one position at a time, paid in euros or in borrowed USDT */

  const MARGIN = 'Margin';
  let open: { coin: string; short: boolean; amount: Decimal; quote: string } | undefined;
  const margin = () => {
    const op = rnd();
    const quoteFor = (amount: Decimal, coin: string, quote: string) => amount.times(market(coin)).dividedBy(priceOf(quote, at)).toDecimalPlaces(quote === 'EUR' ? 2 : 8);
    if (!open) {
      if (op < 0.4) return ordinary(MARGIN, ['BTC', 'ETH']);
      if (op < 0.5 && txs.some((t) => t.label === 'margin-trade')) return add(MARGIN, 'margin-fee', { out: [new Decimal(between(0.5, 9)).toDecimalPlaces(2), 'EUR'] });
      const [coin, short, quote] = [pick(['BTC', 'ETH']), rnd() < 0.5, pick(['EUR', 'USDT'])];
      // a short position sells what is there first: here it begins with nothing of the coin
      if (short && has(MARGIN, coin)) return ordinary(MARGIN, ['BTC', 'ETH']);
      const amount = amountFor(between(500, 4000), coin);
      const money = quoteFor(amount, coin, quote);
      add(MARGIN, 'margin-trade', short ? { out: [amount, coin], in: [money, quote] } : { out: [money, quote], in: [amount, coin] });
      open = { coin, short, amount, quote };
    } else if (op < 0.35) {
      const usdt = open.quote === 'USDT';
      // some charges have a fee beside them, in euros or in coins of the wallet
      const held = ['ETH', 'BTC'].find((coin) => coin !== open!.coin && has(MARGIN, coin));
      const beside: Side[] = txs.length % 3 !== 0 ? [] : held && txs.length % 2 === 0 ? [[amountFor(5, held), held]] : [['1.23', 'EUR']];
      add(MARGIN, 'margin-fee', { out: [new Decimal(between(0.5, 9)).toDecimalPlaces(2), usdt ? 'USDT' : 'EUR'], ...(beside[0] ? { fee: beside[0] } : {}) });
    } else if (op < 0.5 && !open.short) ordinary(MARGIN, ['BTC', 'ETH']);
    else {
      const { coin, short, quote } = open;
      const amount = share(open.amount);
      const money = quoteFor(amount, coin, quote);
      add(MARGIN, 'margin-trade', short ? { out: [money, quote], in: [amount, coin] } : { out: [amount, coin], in: [money, quote] });
      open.amount = open.amount.minus(amount);
      if (!open.amount.greaterThan(0)) open = undefined;
    }
  };

  /* Derivatives, settled in USDT or in coins */

  const FUTURES = 'Futures';
  const futures = () => {
    const coin = pick(['USDT', 'BTC']);
    const op = rnd();
    if (op < 0.35) return ordinary(FUTURES, ['USDT', 'BTC']);
    const amount = amountFor(between(10, 900), coin);
    const fee: Side | undefined = rnd() < 0.4 ? [down(amount.times('0.02')), coin] : rnd() < 0.2 ? [amountFor(2, 'BNB'), 'BNB'] : undefined;
    if (op < 0.6) add(FUTURES, 'derivative-profit', { in: [amount, coin], ...(fee ? { fee } : {}) });
    else if (op < 0.85) add(FUTURES, 'derivative-loss', { out: [amount, coin], ...(fee ? { fee } : {}) });
    else add(FUTURES, 'derivative-fee', { out: [down(amount.times('0.01')), coin] });
  };

  /* Tokens for coins: one wrapped 1 : 1, one that grows in number, one that grows in worth; a pool; two protocols */

  const CHAIN = 'Wallet';
  /** What one token gives back now, in coins. */
  const rates = new Map([['WETH', 1], ['AETH', 1], ['CUSDT', 0.02]]);
  const given = new Map<string, string>([['WETH', 'ETH'], ['AETH', 'ETH'], ['CUSDT', 'USDT']]);
  const pool = { eth: ZERO, usdt: ZERO, lp: ZERO };
  const locked = new Map<string, Decimal>();
  const chain = () => {
    const op = rnd();
    if (op < 0.26) return ordinary(CHAIN, ['ETH', 'USDT', 'BTC']);
    if (op < 0.3) return buy(CHAIN, pick([...rates.keys()])); // a token bought, not received for coins
    if (op < 0.6) {
      const token = pick([...rates.keys()]);
      const coin = given.get(token)!;
      const rate = rates.get(token)! * (token === 'CUSDT' ? between(1, 1.03) : 1);
      rates.set(token, rate);
      if (has(CHAIN, token) && rnd() < 0.5) {
        const tokens = share(balances.of(CHAIN, token));
        // now and then a protocol lost something
        const back = down(tokens.times(rate).times(token !== 'WETH' && rnd() < 0.1 ? 0.9 : 1));
        add(CHAIN, 'receipt-token', { out: [tokens, token], in: [back, coin] });
      } else if (token === 'AETH' && has(CHAIN, token) && rnd() < 0.4) {
        add(CHAIN, 'interest', { in: [down(balances.of(CHAIN, token).times('0.01')), token] });
      } else if (has(CHAIN, coin)) {
        const coins = share(balances.of(CHAIN, coin));
        add(CHAIN, 'receipt-token', { out: [coins, coin], in: [down(coins.dividedBy(rate)), token] });
      }
      return;
    }
    if (op < 0.8) {
      const [eth, usdt] = [priceOf('ETH', at), priceOf('USDT', at)];
      if (pool.lp.greaterThan(1) && rnd() < 0.2) {
        const reward = down(pool.lp.times('0.01'));
        add(CHAIN, 'staking', { in: [reward, 'LP'] });
        pool.lp = pool.lp.plus(reward);
      } else if (pool.lp.greaterThan(0) && rnd() < 0.5) {
        // what is in the pool now has the market's ratio and a little more or less than went in
        const worth = pool.eth.times(eth).plus(pool.usdt.times(usdt)).times(between(0.97, 1.05));
        const x = rnd() < 0.5 ? new Decimal(1) : new Decimal(between(0.2, 0.8)).toDecimalPlaces(4);
        const half = down(pool.lp.times(x).dividedBy(2));
        if (!half.greaterThan(0)) return;
        add(CHAIN, 'liquidity-pool', { out: [half, 'LP'], in: [down(worth.times(x).dividedBy(2).dividedBy(eth)), 'ETH'] });
        add(CHAIN, 'liquidity-pool', { out: [half, 'LP'], in: [down(worth.times(x).dividedBy(2).dividedBy(usdt)), 'USDT'] });
        const rest = new Decimal(1).minus(half.times(2).dividedBy(pool.lp));
        Object.assign(pool, { eth: pool.eth.times(rest), usdt: pool.usdt.times(rest), lp: pool.lp.minus(half.times(2)) });
      } else if (has(CHAIN, 'ETH') && has(CHAIN, 'USDT')) {
        const value = Decimal.min(balances.of(CHAIN, 'ETH').times(eth), balances.of(CHAIN, 'USDT').times(usdt)).times(between(0.2, 0.95));
        const [a, b, lp] = [down(value.dividedBy(eth)), down(value.dividedBy(usdt)), down(value.dividedBy(100))];
        add(CHAIN, 'liquidity-pool', { out: [a, 'ETH'], in: [lp, 'LP'] });
        add(CHAIN, 'liquidity-pool', { out: [b, 'USDT'], in: [lp, 'LP'] });
        Object.assign(pool, { eth: pool.eth.plus(a), usdt: pool.usdt.plus(b), lp: pool.lp.plus(lp.times(2)) });
      }
      return;
    }
    const [eth, usdt] = [locked.get('Vault|ETH') ?? ZERO, locked.get('Vault|USDT') ?? ZERO];
    if (eth.greaterThan(0) && usdt.greaterThan(0) && rnd() < 0.25) {
      // everything back at one moment: in another mix (it was a pool), or some more of both
      const mix = pick([[0.7, 1.4], [1.3, 0.75], [1.02, 1.03]] as const);
      add(CHAIN, 'defi-withdrawal', { in: [down(eth.times(mix[0])), 'ETH'], protocol: 'Vault' });
      add(CHAIN, 'defi-withdrawal', { in: [down(usdt.times(mix[1])), 'USDT'], protocol: 'Vault' });
      locked.set('Vault|ETH', ZERO);
      locked.set('Vault|USDT', ZERO);
      return;
    }
    const [protocol, coin] = pick([['Vault', 'ETH'], ['Vault', 'USDT'], ['Farm', 'ETH']] as const);
    const key = `${protocol}|${coin}`;
    const there = locked.get(key) ?? ZERO;
    if (there.greaterThan(0) && rnd() < 0.6) {
      const back = rnd() < 0.5 ? down(there.times(between(1.001, 1.08))) : share(there);
      add(CHAIN, 'defi-withdrawal', { in: [back, coin], protocol });
      locked.set(key, Decimal.max(0, there.minus(back)));
    } else if (has(CHAIN, coin)) {
      const amount = share(balances.of(CHAIN, coin));
      add(CHAIN, 'defi-deposit', { out: [amount, coin], protocol });
      locked.set(key, there.plus(amount));
    }
  };

  /* Coins that move between the wallets */

  const transfer = () => {
    const from = pick([LENDER, CHAIN, FUTURES]);
    const to = pick([LENDER, CHAIN, FUTURES].filter((w) => w !== from));
    const coin = pick(['BTC', 'USDT']);
    if (!has(from, coin)) return;
    const amount = share(balances.of(from, coin));
    add(from, 'withdrawal', { out: [amount, coin] });
    add(to, 'deposit', { in: [amount.times('0.9995').toDecimalPlaces(8), coin] }, at + 5 * MINUTE);
  };

  for (const wallet of [LENDER, MARGIN, FUTURES, CHAIN]) add(wallet, 'non-taxable-in', { in: ['10000000', 'EUR'] }, at - DAY);
  for (const coin of ['ETH', 'USDT']) {
    at += HOUR;
    add(CHAIN, 'trade', { out: ['3000', 'EUR'], in: [amountFor(3000, coin), coin] });
  }
  for (let i = 0; i < 260; i++) {
    at += 3 * HOUR + Math.floor(rnd() * 10 * DAY);
    const op = rnd();
    if (op < 0.27) lender();
    else if (op < 0.47) margin();
    else if (op < 0.62) futures();
    else if (op < 0.95) chain();
    else transfer();
  }
  return txs;
}

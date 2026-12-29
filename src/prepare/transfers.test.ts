import { describe, expect, it } from 'vitest';
import { calculate } from '../engine.js';
import { byText } from '../model/order.js';
import { DEFAULT_SETTINGS } from '../types.js';
import { funded, prices, textOf, tx } from '../../test/helpers.js';
import { findTransferCandidates, suggestTransferLinks } from './transfer-candidates.js';
import { carriesFees, findAmbiguousTransfers, matchTransfers } from './transfers.js';

const W = tx('2024-02-01T10:00:00Z', 'Exchange', 'withdrawal', { out: '1 BTC' });
const mirror = tx('2024-02-01T10:00:00Z', 'Ledger', 'deposit', { in: '1 BTC' });
const real = tx('2024-02-01T10:30:00Z', 'Binance', 'deposit', { in: '0.999 BTC' });
const half = tx('2024-02-01T11:00:00Z', 'Kraken', 'deposit', { in: '0.5 BTC' });
const late = tx('2024-02-12T10:00:00Z', 'Ledger', 'deposit', { in: '1 BTC' });
const sameWallet = tx('2024-02-01T12:00:00Z', 'Exchange', 'deposit', { in: '1 BTC' });
const otherCoin = tx('2024-02-01T10:10:00Z', 'Ledger', 'deposit', { in: '1 ETH' });
const all = [W, mirror, real, half, late, sameWallet, otherCoin];

describe('matchTransfers', () => {
  it('pairs the nearest fitting deposit; a rejected pair is skipped for the next candidate', () => {
    expect(matchTransfers(all, DEFAULT_SETTINGS).map((m) => [m.withdrawalId, m.depositId, m.how])).toEqual([[W.id, mirror.id, 'auto']]);
    const rejected = matchTransfers(all, DEFAULT_SETTINGS, [], [{ withdrawalId: W.id, depositId: mirror.id }]);
    expect(rejected.map((m) => m.depositId)).toEqual([real.id]);
  });

  it('an arrival up to a minute early counts if its file has no seconds', () => {
    const sent = tx('2024-02-01T10:05:40Z', 'Exchange', 'withdrawal', { out: '1 BTC' });
    const at = (time: string) => matchTransfers([sent, tx(time, 'Ledger', 'deposit', { in: '1 BTC' })], DEFAULT_SETTINGS).length;
    expect([at('2024-02-01T10:05:00Z'), at('2024-02-01T10:05:39Z'), at('2024-02-01T10:04:00Z')]).toEqual([1, 0, 0]);
  });

  it('more arriving than left is the same transfer only by rounding: less than the eighth decimal place', () => {
    const sent = tx('2024-02-01T10:00:00Z', 'Exchange', 'withdrawal', { out: '0.12345678 ETH' });
    const pairs = (received: string) => {
      const d = tx('2024-02-01T10:05:00Z', 'Ledger', 'deposit', { in: received });
      return [matchTransfers([sent, d], DEFAULT_SETTINGS).length, findTransferCandidates([sent, d], [], sent.id, { settings: DEFAULT_SETTINGS }).filter((c) => c.fit === 'near').length];
    };
    // eight decimals at the exchange, eighteen on the chain; a cut or a rounding up
    expect(pairs('0.123456789012345678 ETH')).toEqual([1, 1]);
    expect(pairs('0.123456775 ETH')).toEqual([1, 1]);
    // one unit in the eighth decimal place more is no rounding any more
    expect(pairs('0.12345679 ETH')).toEqual([0, 0]);
    expect(pairs('0.2 ETH')).toEqual([0, 0]);
  });

  it('manual links win and may leave the automatic window', () => {
    const m = matchTransfers(all, DEFAULT_SETTINGS, [{ withdrawalId: W.id, depositId: late.id }]);
    expect(m).toEqual([expect.objectContaining({ withdrawalId: W.id, depositId: late.id, how: 'manual' })]);
  });
});

describe('matchTransfers by blockchain transaction hash', () => {
  const H = 'ab'.repeat(32);
  const withHash = <T extends { externalId?: string }>(t: T, id: string): T => ({ ...t, externalId: id });

  it('the same hash links whatever the clocks say (exchange booked hours before or after the block), and says so', () => {
    const sent = withHash(tx('2024-02-01T10:00:00Z', 'Exchange', 'withdrawal', { out: '1 BTC' }), H);
    const later = withHash(tx('2024-02-01T19:00:00Z', 'Ledger', 'deposit', { in: '0.9995 BTC' }), `0x${H.toUpperCase()}`);
    const earlier = withHash(tx('2024-02-01T07:00:00Z', 'Ledger', 'deposit', { in: '0.9995 BTC' }), H);
    expect(matchTransfers([sent, later], DEFAULT_SETTINGS)).toEqual([expect.objectContaining({ depositId: later.id, how: 'auto', byHash: true })]);
    expect(matchTransfers([sent, earlier], DEFAULT_SETTINGS)).toEqual([expect.objectContaining({ depositId: earlier.id, byHash: true })]);
    // without the hash, nine hours are a late arrival
    expect(matchTransfers([{ ...sent, externalId: undefined }, later], DEFAULT_SETTINGS)).toEqual([expect.objectContaining({ depositId: later.id, late: true })]);
  });

  it('wins over a nearer deposit without hash; the amounts must still fit, a rejected pair stays rejected', () => {
    const sent = withHash(tx('2024-02-01T10:00:00Z', 'Exchange', 'withdrawal', { out: '1 BTC' }), H);
    const near = tx('2024-02-01T10:05:00Z', 'Kraken', 'deposit', { in: '1 BTC' });
    const chain = withHash(tx('2024-02-01T11:30:00Z', 'Ledger', 'deposit', { in: '1 BTC' }), H);
    expect(matchTransfers([sent, near, chain], DEFAULT_SETTINGS).map((m) => m.depositId)).toEqual([chain.id]);
    // the user said no: the next candidate by time takes over
    expect(matchTransfers([sent, near, chain], DEFAULT_SETTINGS, [], [{ withdrawalId: sent.id, depositId: chain.id }]).map((m) => m.depositId)).toEqual([near.id]);
    const tooMuch = withHash(tx('2024-02-01T11:30:00Z', 'Ledger', 'deposit', { in: '2 BTC' }), H);
    expect(matchTransfers([sent, tooMuch], DEFAULT_SETTINGS)).toEqual([]);
  });

  it('within one wallet by the same hash: two of its addresses, read one by one', () => {
    const sent = withHash(tx('2024-02-01T10:00:00Z', 'MetaMask', 'withdrawal', { out: '1 ETH' }), H);
    const arrived = withHash(tx('2024-02-01T10:00:00Z', 'MetaMask', 'deposit', { in: '1 ETH' }), H);
    expect(matchTransfers([sent, arrived], DEFAULT_SETTINGS)).toEqual([expect.objectContaining({ depositId: arrived.id, byHash: true })]);
    // without a common hash the coins left it and came back
    expect(matchTransfers([sent, { ...arrived, externalId: undefined }], DEFAULT_SETTINGS)).toEqual([expect.objectContaining({ depositId: arrived.id, cameBack: true })]);
  });

  it('a bridge: read from two blockchains, two hashes — paired by time and amount, also within one wallet', () => {
    const read = <T extends { source: { importer: string } }>(t: T, importer: string, id: string): T => ({ ...t, source: { ...t.source, importer }, externalId: id });
    const sent = read(tx('2024-02-01T10:00:00Z', 'MetaMask', 'withdrawal', { out: '1 ETH' }), 'ethereum-address', H);
    const arrived = read(tx('2024-02-01T10:12:00Z', 'MetaMask', 'deposit', { in: '0.998 ETH' }), 'base-address', 'cd'.repeat(32));
    expect(matchTransfers([sent, arrived], DEFAULT_SETTINGS)).toEqual([expect.objectContaining({ depositId: arrived.id, how: 'auto' })]);
    const otherWallet = { ...arrived, wallet: 'Rabby' };
    expect(matchTransfers([sent, otherWallet], DEFAULT_SETTINGS)).toEqual([expect.objectContaining({ depositId: otherWallet.id })]);
    // on one blockchain two hashes stay two transactions, in one wallet or two
    const sameChain = read(arrived, 'ethereum-address', 'cd'.repeat(32));
    expect(matchTransfers([sent, sameChain], DEFAULT_SETTINGS)).toEqual([]);
    expect(matchTransfers([sent, { ...sameChain, wallet: 'Rabby' }], DEFAULT_SETTINGS)).toEqual([]);
  });

  it('two different hashes never pair; an exchange id that is not a hash does not count', () => {
    const sent = withHash(tx('2024-02-01T10:00:00Z', 'Exchange', 'withdrawal', { out: '1 BTC' }), H);
    const other = withHash(tx('2024-02-01T10:05:00Z', 'Ledger', 'deposit', { in: '1 BTC' }), 'cd'.repeat(32));
    const refId = withHash(tx('2024-02-01T10:05:00Z', 'Kraken', 'deposit', { in: '1 BTC' }), 'QABCDE-FGHIJ-KLMNOP');
    expect(matchTransfers([sent, other], DEFAULT_SETTINGS)).toEqual([]);
    expect(matchTransfers([sent, refId], DEFAULT_SETTINGS)).toEqual([expect.objectContaining({ depositId: refId.id })]);
    expect(matchTransfers([sent, refId], DEFAULT_SETTINGS)[0]).not.toHaveProperty('byHash');
  });

  it('a pair linked by hash is never ambiguous; candidates put the same hash first and mark another one', () => {
    const sent = withHash(tx('2024-02-01T10:00:00Z', 'Exchange', 'withdrawal', { out: '1 BTC' }), H);
    const chain = withHash(tx('2024-02-01T11:00:00Z', 'Ledger', 'deposit', { in: '1 BTC' }), H);
    const mirrorRow = tx('2024-02-01T10:00:00Z', 'Mirror', 'deposit', { in: '1 BTC' });
    const other = withHash(tx('2024-02-01T10:01:00Z', 'Trezor', 'deposit', { in: '1 BTC' }), 'cd'.repeat(32));
    const rows = [sent, chain, mirrorRow, other];
    const transfers = matchTransfers(rows, DEFAULT_SETTINGS);
    expect(transfers.map((m) => m.depositId)).toEqual([chain.id]);
    expect(findAmbiguousTransfers(rows, transfers, DEFAULT_SETTINGS)).toEqual([]);
    const candidates = findTransferCandidates(rows, [], sent.id, { settings: DEFAULT_SETTINGS });
    expect(candidates.map((c) => [c.txId, c.sameHash ?? false, c.otherHash ?? false])).toEqual([
      [chain.id, true, false],
      [mirrorRow.id, false, false],
      [other.id, false, true],
    ]);
  });
});

describe('one blockchain transaction with several ends on one side', () => {
  const H = 'ef'.repeat(32);
  const withHash = <T extends { externalId?: string }>(t: T): T => ({ ...t, externalId: H });
  const sent = withHash(tx('2024-03-01T10:00:00Z', 'Exchange', 'withdrawal', { out: '1 BTC', fee: '0.0001 BTC' }));
  const big = withHash(tx('2024-03-01T10:20:00Z', 'Ledger', 'deposit', { in: '0.6 BTC' }));
  const small = withHash(tx('2024-03-01T10:20:00Z', 'Trezor', 'deposit', { in: '0.3995 BTC' }));
  const pairs = (rows: Parameters<typeof matchTransfers>[0], rejected: Parameters<typeof matchTransfers>[3] = []) =>
    matchTransfers(rows, DEFAULT_SETTINGS, [], rejected).map((m) => [m.withdrawalId, m.depositId, m.sent, m.received, m.split && `${m.split.shared} ${m.split.part}/${m.split.of} of ${m.split.total}`]);

  it('a withdrawal that paid two own wallets is linked to both: each part what arrived, the largest also the network fee', () => {
    expect(pairs([sent, big, small])).toEqual([
      [sent.id, small.id, '0.3995', '0.3995', 'withdrawal 1/2 of 1'],
      [sent.id, big.id, '0.6005', '0.6', 'withdrawal 2/2 of 1'],
    ]);
    // the withdrawal's own fee goes with the last part only
    expect(matchTransfers([sent, big, small], DEFAULT_SETTINGS).map((m) => carriesFees(m))).toEqual([
      { withdrawal: false, deposit: true },
      { withdrawal: true, deposit: true },
    ]);
  });

  it('also when one of them alone would fit: no part is left over as a purchase', () => {
    const most = withHash(tx('2024-03-01T10:20:00Z', 'Ledger', 'deposit', { in: '0.95 BTC' }));
    const rest = withHash(tx('2024-03-01T10:20:00Z', 'Trezor', 'deposit', { in: '0.0499 BTC' }));
    expect(pairs([sent, most, rest]).map((p) => p[2])).toEqual(['0.0499', '0.9501']);
  });

  it('several own withdrawals that paid one deposit together', () => {
    const a = withHash(tx('2024-03-01T10:00:00Z', 'Ledger', 'withdrawal', { out: '0.3 BTC' }));
    const b = withHash(tx('2024-03-01T10:00:00Z', 'Trezor', 'withdrawal', { out: '0.7 BTC' }));
    const arrived = withHash(tx('2024-03-01T10:30:00Z', 'Exchange', 'deposit', { in: '0.9998 BTC' }));
    expect(pairs([arrived, b, a])).toEqual([
      [a.id, arrived.id, '0.3', '0.3', 'deposit 1/2 of 0.9998'],
      [b.id, arrived.id, '0.7', '0.6998', 'deposit 2/2 of 0.9998'],
    ]);
  });

  it('nothing is split when the parts together do not fit, when both sides have several ends, or after the user rejected a part', () => {
    const tooMuch = withHash(tx('2024-03-01T10:20:00Z', 'Trezor', 'deposit', { in: '0.6 BTC' }));
    // 1.2 arrived of 1, and neither alone fits
    expect(pairs([sent, big, tooMuch])).toEqual([]);
    const second = withHash(tx('2024-03-01T10:00:00Z', 'Exchange', 'withdrawal', { out: '0.4 BTC' }));
    expect(pairs([sent, second, big, small]).every((p) => p[4] === undefined)).toBe(true);
    expect(pairs([sent, big, small], [{ withdrawalId: sent.id, depositId: small.id }])).toEqual([]);
  });

  it('the pairs are listed by the time of the withdrawal, whatever the order of the input', () => {
    const early = tx('2024-02-01T10:00:00Z', 'Exchange', 'withdrawal', { out: '2 ETH' });
    const earlyIn = tx('2024-02-01T10:10:00Z', 'Ledger', 'deposit', { in: '2 ETH' });
    const rows = [sent, big, small, early, earlyIn];
    const ids = (r: typeof rows) => matchTransfers(r, DEFAULT_SETTINGS).map((m) => m.depositId);
    expect(ids(rows)).toEqual([earlyIn.id, small.id, big.id]);
    expect(ids([...rows].reverse())).toEqual(ids(rows));
  });

  it('calculated: each wallet gets its part of the lots with their dates, the fees are paid once, nothing is a purchase', () => {
    const p = prices([{ asset: 'BTC', date: '2024-03-01T10:00:00Z', eur: '50000' }]);
    const bought = tx('2023-05-01', 'Exchange', 'trade', { out: '25000 EUR', in: '1.0001 BTC' });
    const r = calculate({ transactions: [...funded('Exchange'), bought, sent, big, small], prices: p });
    expect(r.issues).toEqual([]);
    const held = (wallet: string) => r.openLots.filter((l) => l.wallet === wallet).map((l) => [l.remainingAmount, l.acquiredDate]);
    expect([held('Ledger'), held('Trezor'), held('Exchange')]).toEqual([[['0.6', '2023-05-01']], [['0.3995', '2023-05-01']], []]);
    // the network fee (0.0005 BTC) and the withdrawal fee (0.0001 BTC), each once
    expect(r.disposals.filter((d) => d.kind === 'fee').map((d) => d.amount)).toEqual(['0.0005', '0.0001']);
    const moved = r.neutralEvents.filter((n) => n.kind === 'transfer');
    expect(moved.map((n) => [n.toWallet, n.amount])).toEqual([['Trezor', '0.3995'], ['Ledger', '0.6']]);
    expect(textOf(moved[1]!.explanation)).toContain('1 BTC left “Exchange” and arrived in 2 parts; 0.6 BTC of it came to “Ledger”.');
  });
});

describe('many transfers', () => {
  /** Crowded on purpose: several deposits fit most withdrawals, times to the minute and to the second, equal amounts. */
  const crowd = (seed: number, count: number) => {
    let state = seed;
    const below = (n: number) => Math.floor(((state = (state * 48271) % 2147483647) / 2147483647) * n);
    const pick = <T,>(list: readonly T[]) => list[below(list.length)]!;
    return Array.from({ length: count }, () => {
      const at = new Date(Date.UTC(2024, 1, 1) + below(6 * 24 * 60) * 60_000 + pick([0, 0, below(60) * 1000])).toISOString();
      const coins = `${pick(['1', '1', '0.9995', '0.99', '0.5'])} ${pick(['BTC', 'ETH'])}`;
      const wallet = pick(['Exchange', 'Ledger', 'Kraken']);
      return below(2) ? tx(at, wallet, 'withdrawal', { out: coins }) : tx(at, wallet, 'deposit', { in: coins });
    });
  };
  /** The same rules in their plainest form: every withdrawal against every deposit, the nearest pair first. */
  const plainly = (rows: ReturnType<typeof crowd>) => {
    const pairs = rows.flatMap((w) => rows.flatMap((d) => {
      if (!w.outgoing || !d.incoming || w.wallet === d.wallet || w.outgoing.asset !== d.incoming.asset) return [];
      const [sent, received, ms] = [Number(w.outgoing.amount), Number(d.incoming.amount), d.timestamp - w.timestamp];
      const gap = ms < 0 && ms > -60_000 && d.timestamp % 60_000 === 0 ? 0 : ms;
      const fits = gap >= 0 && gap <= DEFAULT_SETTINGS.transferMatchWindowMs && received <= sent && received >= sent * DEFAULT_SETTINGS.transferMinReceivedRatio;
      return fits ? [{ w: w.id, d: d.id, gap, diff: sent - received }] : [];
    }));
    const nearest = (a: { w: string; d: string; gap: number; diff: number }, b: typeof a) => a.gap - b.gap || a.diff - b.diff || byText(a.w, b.w) || byText(a.d, b.d);
    const used = new Set<string>();
    const near = pairs.sort(nearest).filter((p) => !used.has(p.w) && !used.has(p.d) && used.add(p.w).add(p.d));
    // two days, almost all of it, and no movement left over that fits one of the two as well, in another wallet or back in the same
    const later = rows.flatMap((w) => rows.flatMap((d) => {
      if (!w.outgoing || !d.incoming || w.outgoing.asset !== d.incoming.asset || used.has(w.id) || used.has(d.id)) return [];
      const [sent, received, gap] = [Number(w.outgoing.amount), Number(d.incoming.amount), d.timestamp - w.timestamp];
      const back = w.wallet === d.wallet;
      return gap > -60_000 && gap <= (back ? 7 : 2) * 24 * 3600_000 && received <= sent && received >= sent * (back ? 0.9 : 0.99) ? [{ w: w.id, d: d.id, gap, diff: sent - received, back }] : [];
    })).sort(nearest);
    const taken = new Set<string>();
    const late = later.filter((p) => !p.back && !taken.has(p.w) && !taken.has(p.d) && taken.add(p.w).add(p.d));
    const alone = late.filter((p) => !later.some((o) => (o.w === p.w && !taken.has(o.d)) || (o.d === p.d && !taken.has(o.w))));
    return [...near, ...alone].map((p) => `${p.w}→${p.d}`);
  };

  it('are paired as if every withdrawal were compared with every deposit', () => {
    for (let seed = 1; seed <= 20; seed++) {
      const rows = crowd(seed * 7919, 160);
      const expected = plainly(rows);
      expect(expected.length).toBeGreaterThan(5);
      expect(matchTransfers(rows, DEFAULT_SETTINGS).filter((m) => !m.cameBack).map((m) => `${m.withdrawalId}→${m.depositId}`).sort(), `seed ${seed}`).toEqual(expected.sort());
    }
  });
});

describe('a deposit in another wallet later than two hours', () => {
  const sent = tx('2024-02-01T10:00:00Z', 'Exchange', 'withdrawal', { out: '1 BTC' });
  const arrived = (at: string, amount = '0.9995', wallet = 'Ledger') => tx(at, wallet, 'deposit', { in: `${amount} BTC` });
  const pairs = (rows: Parameters<typeof matchTransfers>[0], rejected: Parameters<typeof matchTransfers>[3] = []) => matchTransfers(rows, DEFAULT_SETTINGS, [], rejected).map((m) => [m.withdrawalId, m.depositId, m.late]);

  it('up to 48 hours and with at least 99 % of the coins it is the same coins', () => {
    for (const d of [arrived('2024-02-01T12:00:01Z'), arrived('2024-02-02T16:00:00Z'), arrived('2024-02-03T10:00:00Z', '0.99')]) expect(pairs([sent, d])).toEqual([[sent.id, d.id, true]]);
    for (const d of [arrived('2024-02-03T10:00:01Z'), arrived('2024-02-02T16:00:00Z', '0.9899'), arrived('2024-02-02T16:00:00Z', '1.001'), arrived('2024-01-31T10:00:00Z')]) expect(pairs([sent, d])).toEqual([]);
    // within two hours it is no late one
    const near = arrived('2024-02-01T12:00:00Z');
    expect(pairs([sent, near])).toEqual([[sent.id, near.id, undefined]]);
  });

  it('not if a movement left over fits as well: a second deposit, a second withdrawal, the same wallet', () => {
    const d = arrived('2024-02-02T10:00:00Z');
    expect(pairs([sent, d, arrived('2024-02-03T08:00:00Z', '1', 'Kraken')])).toEqual([]);
    expect(pairs([sent, d, tx('2024-02-01T20:00:00Z', 'Kraken', 'withdrawal', { out: '1 BTC' })])).toEqual([]);
    expect(pairs([sent, d, arrived('2024-02-06T10:00:00Z', '1', 'Exchange')])).toEqual([]);
    // the user said that one of them is not it
    const other = arrived('2024-02-03T08:00:00Z', '1', 'Kraken');
    expect(pairs([sent, d, other], [{ withdrawalId: sent.id, depositId: other.id }])).toEqual([[sent.id, d.id, true]]);
  });

  it('the same amount every day: each deposit belongs to the withdrawal before it', () => {
    const days = ['01', '02', '03'].map((day) => [tx(`2024-02-${day}T10:00:00Z`, 'Exchange', 'withdrawal', { out: '1 BTC' }), arrived(`2024-02-${day}T15:00:00Z`)] as const);
    expect(pairs(days.flat())).toEqual(days.map(([w, d]) => [w.id, d.id, true]));
  });

  it('not if both name another blockchain transaction', () => {
    expect(pairs([{ ...sent, externalId: 'ab'.repeat(32) }, { ...arrived('2024-02-02T10:00:00Z'), externalId: 'cd'.repeat(32) }])).toEqual([]);
  });
});

describe('coins that left a wallet and came back to it', () => {
  const sent = tx('2024-02-01T10:00:00Z', 'Exchange', 'withdrawal', { out: '1 BTC' });
  const back = (at: string, amount = '1', wallet = 'Exchange') => tx(at, wallet, 'deposit', { in: `${amount} BTC` });
  const pairs = (rows: Parameters<typeof matchTransfers>[0], rejected: Parameters<typeof matchTransfers>[3] = []) => matchTransfers(rows, DEFAULT_SETTINGS, [], rejected).map((m) => [m.withdrawalId, m.depositId, m.cameBack]);

  it('are linked within a week, at 90 to 100 % of the amount, the nearest first', () => {
    const [near, later] = [back('2024-02-03T10:00:00Z', '0.9995'), back('2024-02-06T10:00:00Z')];
    expect(pairs([sent, later, near])).toEqual([[sent.id, near.id, true]]);
    expect(pairs([sent, near, later], [{ withdrawalId: sent.id, depositId: near.id }])).toEqual([[sent.id, later.id, true]]);
    for (const other of [back('2024-02-08T10:00:01Z'), back('2024-02-03T10:00:00Z', '0.89'), back('2024-02-03T10:00:00Z', '1.001'), back('2024-01-31T10:00:00Z')]) expect(pairs([sent, other])).toEqual([]);
  });

  it('are not if another own wallet has a movement that fits as well, or if both name another blockchain transaction', () => {
    const near = back('2024-02-03T10:00:00Z');
    expect(pairs([sent, near, back('2024-02-05T10:00:00Z', '0.999', 'Ledger')])).toEqual([]);
    expect(pairs([sent, near, tx('2024-02-02T10:00:00Z', 'Ledger', 'withdrawal', { out: '1 BTC' })])).toEqual([]);
    // one that has its own counterpart is none
    const [other, arrived] = [tx('2024-02-02T10:00:00Z', 'Ledger', 'withdrawal', { out: '1 BTC' }), back('2024-02-02T10:20:00Z', '1', 'Kraken')];
    expect(pairs([sent, near, other, arrived])).toEqual([[sent.id, near.id, true], [other.id, arrived.id, undefined]]);
    expect(pairs([{ ...sent, externalId: 'ab'.repeat(32) }, { ...near, externalId: 'cd'.repeat(32) }])).toEqual([]);
  });
});

describe('several links by hand that share one end', () => {
  const sent = tx('2024-02-01T10:00:00Z', 'Exchange', 'withdrawal', { out: '1 BTC' });
  const [a, b] = [tx('2024-02-02T10:00:00Z', 'Ledger', 'deposit', { in: '0.3 BTC' }), tx('2024-02-03T10:00:00Z', 'Ledger', 'deposit', { in: '0.6995 BTC' })];
  const link = (w: { id: string }, d: { id: string }) => ({ withdrawalId: w.id, depositId: d.id });
  const parts = (rows: Parameters<typeof matchTransfers>[0], links: Parameters<typeof matchTransfers>[2]) => matchTransfers(rows, DEFAULT_SETTINGS, links).filter((m) => m.how === 'manual').map((m) => [m.withdrawalId, m.depositId, m.sent, m.received, m.restOutside]);

  it('one withdrawal arrived in parts: in order of time, the last also carries what is missing', () => {
    expect(parts([sent, b, a], [link(sent, b), link(sent, a)])).toEqual([[sent.id, a.id, '0.3', '0.3', undefined], [sent.id, b.id, '0.7', '0.6995', undefined]]);
  });

  it('far less arrived than left: the rest is still outside', () => {
    expect(parts([sent, a], [link(sent, a)])).toEqual([[sent.id, a.id, '1', '0.3', true]]);
  });

  it('several withdrawals arrived as one deposit', () => {
    const second = tx('2024-02-01T11:00:00Z', 'Kraken', 'withdrawal', { out: '0.5 BTC' });
    const all = tx('2024-02-01T12:00:00Z', 'Ledger', 'deposit', { in: '1.499 BTC' });
    expect(parts([second, sent, all], [link(second, all), link(sent, all)])).toEqual([[sent.id, all.id, '1', '1', undefined], [second.id, all.id, '0.5', '0.499', undefined]]);
  });

  it('a link that would join two such sets is none', () => {
    const second = tx('2024-02-01T11:00:00Z', 'Kraken', 'withdrawal', { out: '0.5 BTC' });
    expect(parts([sent, second, a, b], [link(sent, a), link(sent, b), link(second, b)]).map((p) => p.slice(0, 2))).toEqual([[sent.id, a.id], [sent.id, b.id]]);
  });
});

describe('suggestTransferLinks', () => {
  const at = (date: string, wallet: string, amount: string) => (amount.startsWith('-') ? tx(date, wallet, 'withdrawal', { out: `${amount.slice(1)} SOL` }) : tx(date, wallet, 'deposit', { in: `${amount} SOL` }));
  const suggest = (rows: ReturnType<typeof at>[], rejected: Parameters<typeof suggestTransferLinks>[2] = []) => suggestTransferLinks(rows, DEFAULT_SETTINGS, rejected).map((set) => set.map((l) => [l.withdrawalId, l.depositId]));

  it('back months later; the nearest pair first, each movement once', () => {
    const [out, second, back, again] = [at('2024-01-10', 'Exchange', '-10'), at('2024-02-10', 'Exchange', '-10'), at('2024-05-10', 'Exchange', '10'), at('2024-07-10', 'Exchange', '9.9')];
    expect(suggest([again, back, second, out])).toEqual([[[second.id, back.id]], [[out.id, again.id]]]);
    expect(suggest([out, back], [{ withdrawalId: out.id, depositId: back.id }])).toEqual([]);
    expect(suggest([out, at('2025-02-10', 'Exchange', '10'), at('2024-01-01', 'Exchange', '10')])).toEqual([]);
  });

  it('in parts within a week: those that together are the amount, not the ones that only fit by chance', () => {
    const [out, a, b, other] = [at('2024-01-10', 'Exchange', '-10'), at('2024-01-11', 'Ledger', '4'), at('2024-01-12', 'Ledger', '5.99'), at('2024-01-13', 'Ledger', '5.2')];
    expect(suggest([out, a, other, b])).toEqual([[[out.id, a.id], [out.id, b.id]]]);
    const [x, y, all] = [at('2024-01-10', 'Exchange', '-3'), at('2024-01-11', 'Kraken', '-7'), at('2024-01-12', 'Ledger', '9.98')];
    expect(suggest([x, y, all])).toEqual([[[x.id, all.id], [y.id, all.id]]]);
  });

  it('a part or more only back in the same wallet, and only where nothing fits better', () => {
    const [out, part, later] = [at('2024-01-10', 'Exchange', '-10'), at('2024-02-10', 'Exchange', '6'), at('2024-06-10', 'Exchange', '10')];
    expect(suggest([out, part])).toEqual([[[out.id, part.id]]]);
    expect(suggest([out, part, later])).toEqual([[[out.id, later.id]]]);
    // among several that might be it none is proposed
    expect(suggest([out, part, at('2024-03-10', 'Exchange', '7')])).toEqual([]);
    expect(suggest([out, at('2024-02-10', 'Ledger', '6'), at('2024-02-10', 'Ledger', '12')])).toEqual([]);
  });

  it('never two different transactions of one blockchain', () => {
    const [out, back] = [at('2024-01-10', 'Exchange', '-10'), at('2024-02-10', 'Exchange', '10')];
    expect(suggest([{ ...out, externalId: 'ab'.repeat(32) }, { ...back, externalId: 'cd'.repeat(32) }])).toEqual([]);
  });
});

describe('findAmbiguousTransfers', () => {
  it('finds an unmatched deposit with (almost) the same amount in another wallet', () => {
    const transfers = matchTransfers(all, DEFAULT_SETTINGS);
    expect(findAmbiguousTransfers(all, transfers, DEFAULT_SETTINGS)).toEqual([{ match: transfers[0], otherDepositId: real.id }]);
  });

  it('ignores manual links and pairs the user rejected', () => {
    const manual = matchTransfers(all, DEFAULT_SETTINGS, [{ withdrawalId: W.id, depositId: mirror.id }]);
    expect(findAmbiguousTransfers(all, manual, DEFAULT_SETTINGS)).toEqual([]);
    const auto = matchTransfers(all, DEFAULT_SETTINGS);
    expect(findAmbiguousTransfers(all, auto, DEFAULT_SETTINGS, [{ withdrawalId: W.id, depositId: real.id }])).toEqual([]);
  });
});

describe('findTransferCandidates', () => {
  const transfers = matchTransfers(all, DEFAULT_SETTINGS);

  it('offers withdrawals of the same coin from other wallets within 7 days, with gap, ratio and current partner', () => {
    const c = findTransferCandidates(all, transfers, real.id, { settings: DEFAULT_SETTINGS });
    expect(c).toEqual([
      {
        txId: W.id,
        withdrawalId: W.id,
        depositId: real.id,
        wallet: 'Exchange',
        timestamp: W.timestamp,
        amount: { asset: 'BTC', amount: '1' },
        gapMs: 30 * 60 * 1000,
        receivedRatio: '0.999',
        fit: 'near',
        linkedTo: mirror.id,
      },
    ]);
  });

  it('for a withdrawal: the nearest first, back in the same wallet too, then what came later, a part last; not its current partner, not other coins', () => {
    const c = findTransferCandidates(all, transfers, W.id, { settings: DEFAULT_SETTINGS });
    expect(c.map((x) => [x.txId, x.fit])).toEqual([[real.id, 'near'], [sameWallet.id, 'near'], [late.id, 'late'], [half.id, 'part']]);
  });

  it('later than a week, or with another amount: only what has no counterpart, another amount only back in the same wallet', () => {
    const settings = DEFAULT_SETTINGS;
    const sent = tx('2024-01-10T10:00:00Z', 'Exchange', 'withdrawal', { out: '10 SOL' });
    const at = (date: string, wallet: string, amount: string) => tx(date, wallet, 'deposit', { in: `${amount} SOL` });
    const [part, more, less, tooMuch, tooLate, before] = [
      at('2024-03-01', 'Exchange', '6'), at('2024-04-01', 'Exchange', '12'), at('2024-03-01', 'Exchange', '4.9'), at('2024-03-01', 'Exchange', '15.1'), at('2025-02-01', 'Exchange', '10'), at('2023-12-20', 'Exchange', '10'),
    ];
    const rows = [sent, part, more, less, tooMuch, tooLate, before, at('2024-03-01', 'Ledger', '6'), at('2024-03-01', 'Ledger', '12')];
    const fits = (r: typeof rows, links: Parameters<typeof findTransferCandidates>[1] = []) => findTransferCandidates(r, links, sent.id, { settings }).map((c) => [c.txId, c.fit]);
    expect(fits(rows)).toEqual([[part.id, 'part'], [more.id, 'more']]);
    const other = tx('2024-02-29', 'Ledger', 'withdrawal', { out: '6 SOL' });
    expect(fits([...rows, other], [{ withdrawalId: other.id, depositId: part.id, asset: 'SOL', sent: '6', received: '6', how: 'auto' }])).toEqual([[more.id, 'more']]);
  });

  it('a movement linked by hand takes another part as long as there is room for it', () => {
    const settings = DEFAULT_SETTINGS;
    const sent = tx('2024-01-10T10:00:00Z', 'Exchange', 'withdrawal', { out: '10 SOL' });
    const [a, b, c] = ['4', '6', '7'].map((x, i) => tx(`2024-01-1${i + 1}T10:00:00Z`, 'Ledger', 'deposit', { in: `${x} SOL` })) as [typeof sent, typeof sent, typeof sent];
    const overrides = { manualTransferLinks: [{ withdrawalId: sent.id, depositId: a.id }] };
    const linked = matchTransfers([sent, a, b, c], settings, overrides.manualTransferLinks);
    expect(findTransferCandidates([sent, a, b, c], linked, b.id, { settings, overrides })).toEqual([expect.objectContaining({ txId: sent.id, besides: [a.id], fit: 'near' })]);
    expect(findTransferCandidates([sent, a, b, c], linked, c.id, { settings, overrides })).toEqual([]);
    // the first part of such a set: in another wallet within a week
    expect(findTransferCandidates([sent, a, b, c], [], a.id, { settings })).toEqual([expect.objectContaining({ txId: sent.id, fit: 'part', receivedRatio: '0.4' })]);
  });

  it('accepts a deposit recorded before the withdrawal (time-zone shift), nearest first', () => {
    const early = tx('2024-02-01T08:00:00Z', 'Bitvavo', 'deposit', { in: '1 BTC' });
    const c = findTransferCandidates([...all, early], transfers, W.id, { settings: DEFAULT_SETTINGS });
    expect(c.map((x) => [x.txId, x.gapMs / 3_600_000])).toEqual([
      [real.id, 0.5],
      [sameWallet.id, 2],
      [early.id, -2],
      [late.id, 264],
      [half.id, 1],
    ]);
  });

  it('applies the user’s corrections: manual links, type changes and ignored transactions', () => {
    const settings = DEFAULT_SETTINGS;
    expect(findTransferCandidates(all, transfers, real.id, { settings, overrides: { manualTransferLinks: [{ withdrawalId: W.id, depositId: late.id }] } })).toEqual([]);
    const others = (overrides: Parameters<typeof findTransferCandidates>[3]['overrides']) => findTransferCandidates(all, transfers, W.id, { settings, overrides }).map((c) => c.txId);
    expect(others({ labels: { [real.id]: 'staking' } })).toEqual([sameWallet.id, late.id, half.id]);
    expect(others({ ignoredTransactionIds: [real.id] })).toEqual([sameWallet.id, late.id, half.id]);
    expect(findTransferCandidates(all, transfers, half.id, { settings, overrides: { labels: { [half.id]: 'staking' } } })).toEqual([]);
  });
});

it('which of two pairs that fit equally well is a transfer does not depend on the language of the computer', () => {
  // two withdrawals and two deposits of one moment; "ä" stands before "z" in German, after it in Swedish
  const out = (id: string) => ({ ...tx('2025-01-05', 'A', 'withdrawal', { out: '1 ETH' }), id });
  const into = (id: string, wallet: string) => ({ ...tx('2025-01-05', wallet, 'deposit', { in: '1 ETH' }), id });
  const [rows, order] = [[out('a'), out('b'), into('ä', 'B'), into('z', 'C')], String.prototype.localeCompare];
  const matched = () => matchTransfers(rows, DEFAULT_SETTINGS).map((m) => [m.withdrawalId, m.depositId]);
  try {
    for (const language of ['de-DE', 'sv-SE']) {
      String.prototype.localeCompare = function (this: string, other: string) {
        return new Intl.Collator(language).compare(this, other);
      };
      expect(matched(), language).toEqual([['a', 'z'], ['b', 'ä']]);
    }
  } finally {
    String.prototype.localeCompare = order;
  }
});

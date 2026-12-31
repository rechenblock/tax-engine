import { describe, expect, it } from 'vitest';
import { Decimal, ZERO, type Transaction } from '../../src/model/index.js';
import { Replay, type OtherAnswer } from '../../src/impact/replay.js';
import { jurisdictionFor } from '../../src/jurisdictions/registry.js';
import type { CostBasisScope, Disposal, EngineResult, UserOverrides } from '../../src/types.js';
import { SCOPES, SEEDS, history, run } from './random-history.js';

/*
 * What a question could change is worked out in a short run of one coin (impact/replay.ts). It has to say the same as the whole
 * calculation says once the question is answered: every sale, on random histories.
 */

const LONG_AGO = { acquiredAt: Date.UTC(2009, 0, 3), acquiredDate: '2009-01-03', origin: 'purchase' } as const;

/** A billionth of a coin that arrives beyond what left (a rounding of the exchange) takes its date from the lot in front of it. */
const CENT = '0.01';

/** By transaction and kind: the ids count on, and another answer may bring one sale more. */
const key = (d: Disposal) => `${d.txId}|${d.asset}|${d.kind}`;
const taxedGains = (r: EngineResult) => new Map(r.disposals.map((d) => [key(d), d.matches.reduce((s, m) => (m.taxable ? s.plus(m.gainEur) : s), ZERO)]));

const replayOf = (r: EngineResult, scope: CostBasisScope) =>
  new Replay(r.lotHistory, r.disposals, scope, ({ acquiredDate, origin }, sale) =>
    jurisdictionFor(r.settings).assessHolding({ acquiredDate, origin, asset: sale.asset }, sale.date, r.settings).taxable ? 'private-sales' : undefined,
  );

/** Every sale of the coin that the short run changes, and by how much; the same from two whole calculations. */
function compare(before: EngineResult, after: EngineResult, scope: CostBasisScope, asset: string, answer: OtherAnswer, where: string, leftOut: ReadonlySet<string> = new Set()): number {
  const said = new Map(replayOf(before, scope).changed(asset, answer).map(({ sale, now, then }) => [key(sale), (then.pots.get('private-sales') ?? ZERO).minus(now.pots.get('private-sales') ?? ZERO)]));
  const [then, now] = [taxedGains(after), taxedGains(before)];
  let moved = 0;
  for (const d of before.disposals) {
    if (d.asset !== asset || d.matches.some((m) => m.short) || leftOut.has(d.txId)) continue;
    const id = key(d);
    const really = (then.get(id) ?? ZERO).minus(now.get(id)!);
    if (really.abs().greaterThan(CENT)) moved++;
    expect((said.get(id) ?? ZERO).minus(really).abs().lessThan(CENT), `${where}, sale ${id}: ${said.get(id)?.toString() ?? 'nothing'}, really ${really.toString()}`).toBe(true);
  }
  return moved;
}

describe('the short run of one coin says what the whole calculation says', () => {
  it('a gift the giver had bought long before', () => {
    let moved = 0;
    for (const seed of SEEDS) {
      const rows = history(seed);
      const income = rows.filter((t) => t.label === 'staking' && t.incoming);
      const given = income[Math.floor(income.length / 3)];
      if (!given) continue;
      const transactions = rows.map((t): Transaction => (t === given ? { ...t, label: 'gift-in' } : t));
      const { asset, amount } = given.incoming!;
      const overrides: UserOverrides = { giftOrigins: { [given.id]: [{ amount, acquiredDate: LONG_AGO.acquiredDate, costEur: '0' }] } };
      for (const scope of SCOPES) {
        const answer: OtherAnswer = { coins: [{ ...LONG_AGO, amount: new Decimal(amount), costEur: ZERO, wallet: given.wallet, since: given.timestamp, instead: given.id }] };
        moved += compare(run(transactions, scope), run(transactions, scope, {}, overrides), scope, asset, answer, `seed ${seed} ${scope}`);
      }
    }
    expect(moved).toBeGreaterThan(40);
  });

  it('coins that left and came back were two transactions: what left is sold, what arrived is bought that day', () => {
    let [moved, pairs] = [0, 0];
    for (const seed of SEEDS) {
      const transactions = history(seed, { returns: true });
      for (const scope of SCOPES) {
        const before = run(transactions, scope);
        const pair = before.transfers.find((t) => t.cameBack);
        if (!pair) continue;
        pairs++;
        const byId = new Map(transactions.map((t) => [t.id, t]));
        const [left, back] = [byId.get(pair.withdrawalId)!, byId.get(pair.depositId)!];
        const { asset, amount } = back.incoming!;
        const after = run(transactions, scope, {}, { rejectedTransferLinks: [{ withdrawalId: left.id, depositId: back.id }], labels: { [left.id]: 'gift-out' } });
        const lot = after.lotHistory.find((l) => l.originTxId === back.id)!;
        const answer: OtherAnswer = {
          coins: [{ amount: new Decimal(amount), costEur: new Decimal(lot.costEur), acquiredAt: lot.acquiredAt, acquiredDate: lot.acquiredDate, origin: lot.origin, wallet: back.wallet, since: back.timestamp }],
          apart: { withdrawalId: left.id, depositId: back.id, wallet: left.wallet, at: left.timestamp, amount: new Decimal(amount) },
        };
        moved += compare(before, after, scope, asset, answer, `seed ${seed} ${scope}`, new Set([left.id]));
      }
    }
    expect(pairs).toBeGreaterThan(20);
    expect(moved).toBeGreaterThan(20);
  });

  it('the coins a wallet lacked had been bought long before', () => {
    let [moved, asked] = [0, 0];
    for (const seed of SEEDS) {
      const transactions = history(seed);
      const first = transactions[0]!.timestamp - 1000;
      for (const scope of SCOPES) {
        const before = run(transactions, scope);
        const question = before.issues.find((i) => i.code === 'missing-history');
        if (!question) continue;
        asked++;
        const { asset, amount, wallet, txIds } = question;
        const [txId, depositId] = txIds as [string, string?];
        const arrived = transactions.find((t) => t.id === depositId);
        const bought: Transaction = { id: 'bought', timestamp: first, wallet: wallet!, label: 'gift-in', incoming: { asset: asset!, amount: amount! }, source: { importer: 'test', fileName: 'random.csv', line: 0, rawLabel: '' } };
        const after = run([bought, ...transactions], scope, {}, { giftOrigins: { bought: [{ amount: amount!, acquiredDate: LONG_AGO.acquiredDate, costEur: '0' }] } });
        const units = new Decimal(amount!);
        const answer: OtherAnswer = {
          coins: [{ ...LONG_AGO, amount: units, costEur: ZERO, wallet: wallet!, since: LONG_AGO.acquiredAt }],
          more: { txId, wallet: wallet!, at: question.timestamp, amount: units, ...(arrived ? { to: { wallet: arrived.wallet, since: arrived.timestamp, txId: arrived.id } } : {}) },
        };
        moved += compare(before, after, scope, asset!, answer, `seed ${seed} ${scope}`);
      }
    }
    expect(asked).toBeGreaterThan(5);
    expect(moved).toBeGreaterThan(5);
  });

  it('a payment was no sale but gave back a loan: the coins stay for the later sales', () => {
    let moved = 0;
    for (const seed of SEEDS) {
      const transactions = history(seed, { wide: true });
      for (const scope of SCOPES) {
        const before = run(transactions, scope);
        // where other coins are missing, too, those that stay would fill the gap: another question's answer
        const lacking = new Set(before.issues.flatMap((i) => (i.code === 'missing-history' ? [i.asset] : [])));
        const paid = before.disposals.find((d) => d.kind === 'payment' && !lacking.has(d.asset) && !d.hasMissingHistory && transactions.find((t) => t.id === d.txId)!.label === 'payment');
        if (!paid) continue;
        const without = transactions.filter((t) => t.id !== paid.txId);
        moved += compare(before, run(without, scope), scope, paid.asset, { coins: [], stays: paid.txId }, `seed ${seed} ${scope}`, new Set([paid.txId]));
      }
    }
    expect(moved).toBeGreaterThan(10);
  });
});

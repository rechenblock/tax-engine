import { describe, expect, it } from 'vitest';
import { DE_RULES } from './rules.js';

/** What the rules cite goes into a document for the tax office: private assets, and no decision that has been set aside. */
describe('legal references', () => {
  /** "BMF 06.03.2025, Rz. 48a, 64–66" → ['48a', '64', '65', '66'] */
  const paragraphs = (label: string): string[] =>
    /^BMF 06\.03\.2025, Rz\. (.+)$/.exec(label)?.[1]!.split(', ').flatMap((part) => {
      const [from, to] = part.split('–');
      return to ? Array.from({ length: Number(to) - Number(from) + 1 }, (_, i) => String(Number(from) + i)) : [part];
    }) ?? [];
  const cited = Object.values(DE_RULES).flatMap((r) => r.refs.map((ref) => ({ rule: r.id, label: ref.label })));

  it('no paragraph of the BMF letter that is about business assets only', () => {
    // under the headings "im Betriebsvermögen": passive staking, sales, lending, hard forks, airdrops
    const business = new Set(['49', '51', '64', '66', '69']);
    expect(cited.filter((c) => paragraphs(c.label).some((p) => business.has(p)))).toEqual([]);
  });

  it('income from a protocol rests on the paragraphs about staking and lending of private assets', () => {
    expect(DE_RULES['DE.22.3.PROTOCOL'].refs.flatMap((r) => paragraphs(r.label))).toEqual(['48', '65']);
  });

  it('a token sale rests on what the letter says about the buyer, not about the issuer (Rz. 76)', () => {
    expect(DE_RULES['DE.23.TOKEN_SALE'].refs.flatMap((r) => paragraphs(r.label))).toEqual(['54', '55']);
  });

  it('what rests on an analogy only is marked as disputed', () => {
    for (const id of ['DE.PROTOCOL', 'DE.22.3.PROTOCOL', 'DE.LIQUIDITY_POOL', 'DE.RECEIPT_TOKEN'] as const) expect(DE_RULES[id].disputed).toBe(true);
  });

  it('a rule that waits for a pending case is marked as disputed', () => {
    const waiting = Object.values(DE_RULES).filter((r) => r.refs.some((ref) => ref.label.includes('(anhängig)')));
    expect(waiting.map((r) => r.id)).toEqual(expect.arrayContaining(['DE.23.FIFO_PER_WALLET', 'DE.22.3.LENDING']));
    expect(waiting.filter((r) => !('disputed' in r && r.disputed)).map((r) => r.id)).toEqual([]);
  });

  it('no void judgment (FG Baden-Württemberg 10 K 1091/23, by BFH VIII R 11/24)', () => {
    expect(cited.filter((c) => c.label.includes('1091/23'))).toEqual([]);
  });
});

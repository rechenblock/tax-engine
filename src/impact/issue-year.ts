import { berlinDateOf, yearOf } from '../model/index.js';
import type { Disposal, Issue } from '../types.js';

/**
 * The year a question belongs to: that of its day. A question about a sale that counts in a later year, because its proceeds
 * were received only then (`Disposal.receivedOn`), belongs where the sale counts.
 */
export function issueYears(disposals: readonly Pick<Disposal, 'txId' | 'taxYear' | 'receivedOn'>[]): (issue: Pick<Issue, 'timestamp' | 'txIds'>) => number {
  const later = new Map(disposals.filter((d) => d.receivedOn !== undefined).map((d) => [d.txId, d.taxYear]));
  return (issue) => later.get(issue.txIds[0] ?? '') ?? yearOf(berlinDateOf(issue.timestamp));
}

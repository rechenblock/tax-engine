/**
 * Where prices come from: the engine never looks one up. It says what it needs, the application answers from whatever source
 * it has, and every answer names that source, because the explanation shows it.
 */
import { calculate, collectPriceRequests, createPriceBook, type EngineInput, type PricePoint, type PriceRequest } from '@rechenblock/tax-engine';
import { readTransactions } from '@rechenblock/tax-engine/csv';
import { isPriceable } from '@rechenblock/tax-engine/model';

/** Yours: a database, a price API, a file. Here: one invented price for everything. */
async function lookUp({ asset, timestamp }: PriceRequest): Promise<PricePoint> {
  const day = new Date(timestamp).toISOString().slice(0, 10);
  return Promise.resolve({ asset, timestamp, eur: '3000', source: { provider: 'invented', pair: `${asset}/EUR`, method: 'daily-close', at: day } });
}

const { transactions } = readTransactions(`time,wallet,type,in_amount,in_asset,out_amount,out_asset,id
2024-03-01 12:00,Exchange,staking,0.1,ETH,,,reward`);

const input: Omit<EngineInput, 'prices'> = { transactions };
// a name no source can know (a sentence, an address) is not asked for
const requests = collectPriceRequests(input).filter((r) => isPriceable(r.asset));
const prices = createPriceBook(await Promise.all(requests.map(lookUp)));

const { incomes, issues } = calculate({ ...input, prices });
console.log(incomes[0]?.valueEur, issues.length); // 300 0

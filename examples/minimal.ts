import { calculate, createPriceTable, renderMessage } from '@rechenblock/tax-engine';
import { readTransactions } from '@rechenblock/tax-engine/csv';

const { transactions } = readTransactions(`time,wallet,type,in_amount,in_asset,out_amount,out_asset,id
2023-03-15,Exchange,buy,1,ETH,1500,EUR,first
2024-02-01,Exchange,buy,1,ETH,2100,EUR,second
2024-04-20,Exchange,sell,4500,EUR,1.5,ETH,sale`);

const result = calculate({ transactions, prices: createPriceTable({}) });

const [sale] = result.disposals;
console.log(sale?.taxFreeGainEur, sale?.taxableGainEur); // 1500 450
for (const step of sale?.explanation ?? []) console.log(`[${step.kind}] ${renderMessage(step.message)}`);

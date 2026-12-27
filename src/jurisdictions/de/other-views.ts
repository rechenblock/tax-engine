import { BASE_CURRENCY, isFiat, type Transaction } from '../../model/index.js';
import type { EngineSettings } from '../../types.js';
import type { OtherView } from '../types.js';
import type { DeRuleId } from './rules.js';

/** The disputed treatments that are asked about when the other view would change the tax. Whoever chose it already is not asked. */
export function germanOtherViews(settings: EngineSettings): OtherView[] {
  const views: (OtherView | false)[] = [
    settings.cryptoLoans === 'loan' && {
      code: 'loan-view',
      view: 'loan',
      change: { cryptoLoans: 'market-value' },
      rule: 'DE.LOAN' satisfies DeRuleId,
      concerns: (tx) => (tx.label === 'loan-received' || tx.label === 'loan-repaid') && countsWithLots(tx, settings),
    },
    settings.liquidityPools === 'neutral' && {
      code: 'pool-view',
      view: 'pool',
      change: { liquidityPools: 'swap' },
      rule: 'DE.LIQUIDITY_POOL' satisfies DeRuleId,
      concerns: (tx) => tx.label === 'liquidity-pool',
    },
  ];
  return views.filter((v) => v !== false);
}

/** A loan in euros is the same in both views, one in other money only where that is tracked. */
function countsWithLots(tx: Transaction, settings: EngineSettings): boolean {
  const asset = (tx.incoming ?? tx.outgoing)?.asset;
  return asset !== undefined && asset !== BASE_CURRENCY && (!isFiat(asset) || settings.trackForeignFiat);
}

import { isFiat, type AssetSymbol } from '../../model/index.js';
import type { EngineSettings } from '../../types.js';
import type { ExchangeSide, TradeFeeSide } from '../types.js';
import type { DeRuleId } from './rules.js';

/**
 * Who bears the fee of a trade (BMF 06.03.2025 Rz. 57, 59, 103). What the trade is decides, never the coin the fee is paid in:
 * buying with money → cost of the coin, selling for money → selling cost, a swap of two coins → selling cost of
 * the coin given (Rz. 59 sentence 2) or, as a setting, cost of the coin received (the other view).
 */
export function germanTradeFee(trade: { given: AssetSymbol; received: AssetSymbol }, settings: EngineSettings): TradeFeeSide<DeRuleId> {
  if (isFiat(trade.received)) return { side: 'sale', rule: 'DE.23.FEES' };
  if (isFiat(trade.given)) return { side: 'purchase', rule: 'DE.23.FEES' };
  return { side: settings.swapFees === 'selling-cost' ? 'sale' : 'purchase', rule: 'DE.23.SWAP_FEES' };
}

/**
 * Paying a fee in coins is a disposal of them (Rz. 54, 60 by analogy), or neutral in the other view (rule DE.NETWORK_FEE, a
 * setting). Foreign money paid for anything but a trade only reduces the balance.
 */
export function germanFeeIsSale(fee: { asset: AssetSymbol; paidFor: 'trade' | 'network' | 'receipt' }, settings: EngineSettings): boolean {
  return settings.cryptoFeeTreatment === 'disposal' && (!isFiat(fee.asset) || fee.paidFor === 'trade');
}

/**
 * What an exchange of two coins is worth (Rz. 58, 59): the coins given were sold for the market value of what was received,
 * and what was received cost the market value of what was given. A forced liquidation counts with the platform's price, in
 * the coin it settles in, on both sides: at the market value of the other one, a price below the market would be a loss twice,
 * on the coins taken and later on what they brought (rule DE.23.LIQUIDATION).
 */
export function germanExchangeValues({ settledIn }: { settledIn?: ExchangeSide }): { proceeds: ExchangeSide; cost: ExchangeSide } {
  return settledIn ? { proceeds: settledIn, cost: settledIn } : { proceeds: 'received', cost: 'given' };
}

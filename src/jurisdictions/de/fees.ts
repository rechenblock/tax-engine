import { isFiat, type AssetSymbol } from '../../model/index.js';
import type { EngineSettings } from '../../types.js';
import type { TradeFeeSide } from '../types.js';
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

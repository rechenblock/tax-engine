import { BASE_CURRENCY, berlinDateOf, isFiat, type Transaction, type TxLabel } from '../../model/index.js';
import type { EngineSettings, IncomeCategory } from '../../types.js';
import type { Treatment } from '../types.js';
import { isAfterReformCutoff } from './reform.js';

/**
 * 2027 reform draft: income from lending, staking and transaction processing
 * (§ 20 Abs. 1 Nr. 12 EStG-E) — mining and masternodes count as transaction processing.
 */
const NR_12: ReadonlySet<IncomeCategory> = new Set(['staking', 'interest', 'mining', 'masternode', 'defi']);

/**
 * What a transaction of each type is, before the settings and the kind of asset have their say
 * ({@link germanTreatment}). docs/rules-de.md mirrors both for humans.
 */
const BY_LABEL: Record<TxLabel, Treatment> = {
  trade: { kind: 'trade' },
  // A single-row "transfer" inside one wallet changes nothing.
  transfer: { kind: 'ignore' },
  'token-migration': { kind: 'migration' },
  'margin-trade': { kind: 'trade', margin: true },
  // Which of the two views, and whether what it brought is known: see `liquidation` below.
  liquidation: { kind: 'trade', forced: 'disposal' },
  // Neutral or swaps, depending on the settings (see below).
  'receipt-token': { kind: 'receipt', pool: false },
  'liquidity-pool': { kind: 'receipt', pool: true },

  deposit: { kind: 'acquire-at-market', origin: 'deposit-unknown' },
  'non-taxable-in': { kind: 'acquire-at-market', origin: 'non-taxable-in' },
  // Crypto cashback is treated as a purchase rebate: not income, acquired at market value.
  cashback: { kind: 'acquire-at-market', origin: 'non-taxable-in' },
  airdrop: { kind: 'free-acquisition', origin: 'airdrop' },
  'gift-in': { kind: 'free-acquisition', origin: 'gift' },
  'hard-fork': { kind: 'hard-fork' },
  staking: { kind: 'income', category: 'staking' },
  interest: { kind: 'income', category: 'interest' },
  mining: { kind: 'income', category: 'mining' },
  masternode: { kind: 'income', category: 'masternode' },
  bounty: { kind: 'income', category: 'bounty' },
  'income-other': { kind: 'income', category: 'other' },
  // Pay for work: wages (§ 19) or business income (§ 15 / § 18), declared elsewhere; the coins count as bought.
  salary: { kind: 'acquire-at-market', origin: 'pay', pay: 'wage' },
  'business-income': { kind: 'acquire-at-market', origin: 'pay', pay: 'business' },

  withdrawal: { kind: 'neutral-outflow', neutralKind: 'unmatched-withdrawal' },
  'non-taxable-out': { kind: 'neutral-outflow', neutralKind: 'non-taxable-out' },
  payment: { kind: 'disposal', disposalKind: 'payment' },
  fee: { kind: 'disposal', disposalKind: 'fee' },
  'gift-out': { kind: 'neutral-outflow', neutralKind: 'gift-out' },
  // BMF Rz. 79; spent as a means of exchange, a utility token is sold (Rz. 80): that is a payment.
  redeemed: { kind: 'neutral-outflow', neutralKind: 'redeemed' },
  lost: { kind: 'neutral-outflow', neutralKind: 'lost' },

  // Termingeschäfte (§ 20 Abs. 2 S. 1 Nr. 3 EStG); `lossSettlement` is filled in from the settings below.
  'derivative-profit': { kind: 'derivative', result: 'profit', lossSettlement: 'disposal' },
  'derivative-loss': { kind: 'derivative', result: 'loss', lossSettlement: 'disposal' },
  'derivative-fee': { kind: 'derivative', result: 'fee', lossSettlement: 'disposal' },
  'margin-fee': { kind: 'margin-fee', lossSettlement: 'disposal' },
  // the view (and how coins paid out of the stake leave) is filled in from the settings below
  'prediction-profit': { kind: 'prediction', result: 'profit', view: 'private-sale', lossSettlement: 'disposal' },
  'prediction-loss': { kind: 'prediction', result: 'loss', view: 'private-sale', lossSettlement: 'disposal' },

  'loan-received': { kind: 'loan', direction: 'received' },
  'loan-repaid': { kind: 'loan', direction: 'repaid' },
  'defi-deposit': { kind: 'protocol', direction: 'in' },
  'defi-withdrawal': { kind: 'protocol', direction: 'out' },

  unsupported: { kind: 'unsupported' },
};

/** The single asset a one-sided transaction moves. */
function singleAsset(tx: Transaction): string | undefined {
  return (tx.incoming ?? tx.outgoing ?? tx.fee)?.asset;
}

/** Lost or stolen coins under the other view (`lostCoins: 'loss'`): a disposal for nothing, a loss within the holding period. */
const LOST_AS_LOSS: Treatment = { kind: 'disposal', disposalKind: 'lost' };

/** Collateral sold by the platform: a sale by default; where the file does not say what it brought, at market value. */
function liquidation(tx: Transaction, view: EngineSettings['forcedLiquidation']): Treatment {
  if (tx.incoming || !tx.outgoing) return { kind: 'trade', forced: view };
  return view === 'disposal' ? { kind: 'disposal', disposalKind: 'liquidation' } : { kind: 'neutral-outflow', neutralKind: 'liquidation' };
}

export function germanTreatment(tx: Transaction, settings: EngineSettings): Treatment {
  const base =
    tx.label === 'liquidation' ? liquidation(tx, settings.forcedLiquidation) : tx.label === 'lost' && settings.lostCoins === 'loss' ? LOST_AS_LOSS : BY_LABEL[tx.label];
  // Derivative results are capital income whatever asset they are settled in (EUR, USD, USDT, BTC, …).
  if (base.kind === 'derivative' || base.kind === 'margin-fee') return { ...base, lossSettlement: settings.derivativeLossSettlement };
  // A prediction market's result counts in the view the user chose, whatever asset it is settled in.
  if (base.kind === 'prediction') return { ...base, view: settings.predictionMarkets, lossSettlement: settings.derivativeLossSettlement };
  if (base.kind === 'receipt') {
    const how = base.pool ? settings.liquidityPools : settings.receiptTokens;
    return how === 'swap' ? { kind: 'trade' } : withReform(base, tx, settings);
  }
  if (base.kind === 'trade' || base.kind === 'migration' || base.kind === 'unsupported' || base.kind === 'ignore') {
    return base;
  }
  if (base.kind === 'loan' && settings.cryptoLoans === 'loan') return base; // also in euros: what is owed
  // One-sided movements of fiat: EUR is the measuring currency and never taxed;
  // other fiat is tracked only if enabled.
  const asset = singleAsset(tx);
  // A reward stays a reward when it is paid in money; interest on money itself is § 20 Abs. 1 Nr. 7.
  if (base.kind === 'income' && asset && isFiat(asset)) return base.category === 'interest' ? { kind: 'money-interest' } : withReform(base, tx, settings);
  if (asset === BASE_CURRENCY) return { kind: 'ignore' };
  if (asset && isFiat(asset)) {
    if (!settings.trackForeignFiat) return { kind: 'ignore' };
    // § 23 Abs. 1 S. 3 EStG knows no difference between assets: the giver's purchase of money goes on as that of coins does
    if (base.kind === 'free-acquisition' && base.origin === 'gift') return base;
    if (tx.incoming) return { kind: 'acquire-at-market', origin: 'non-taxable-in' };
    if (base.kind === 'disposal' || (base.kind === 'neutral-outflow' && base.neutralKind === 'gift-out')) return base;
    return { kind: 'neutral-outflow', neutralKind: 'non-taxable-out' };
  }
  if (base.kind === 'loan') return loanAtMarketValue(base.direction);
  return withReform(base, tx, settings);
}

/** The other view as a setting: borrowed coins are bought at market value and sold when they are paid back. */
function loanAtMarketValue(direction: 'received' | 'repaid'): Treatment {
  return direction === 'received' ? { kind: 'acquire-at-market', origin: 'non-taxable-in' } : { kind: 'disposal', disposalKind: 'payment' };
}

function withReform(base: Treatment, tx: Transaction, settings: EngineSettings): Treatment {
  return settings.cryptoReform2027 === 'draft' && isAfterReformCutoff(berlinDateOf(tx.timestamp)) ? reformTreatment(base) : base;
}

/**
 * Crypto received from 01.01.2027 under the reform draft: Nr. 12 income becomes capital
 * income; bounties (services not covered by Nr. 12) are received at 0 € and taxed on sale
 * (§ 20 Abs. 4b EStG-E). Other income (cashback, "other income") is left as today.
 */
function reformTreatment(base: Treatment): Treatment {
  // The yield of lending, staking and pools is the same Nr. 12 income, also when it only shows on the way out.
  if (base.kind === 'receipt' || base.kind === 'protocol') return { ...base, incomeRegime: 'capital' };
  if (base.kind !== 'income') return base;
  if (NR_12.has(base.category)) return { ...base, regime: 'capital' };
  if (base.category === 'bounty') return { kind: 'free-acquisition', origin: 'airdrop', newHoldingReceipt: true };
  return base;
}

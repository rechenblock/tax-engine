import { berlinDateOf, isFiat, isManualEntry, isNft, type AssetAmount, type Transaction } from '../model/index.js';
import { usableOverrides } from '../corrections.js';
import { step } from '../explain/explanation.js';
import type { Checking } from '../mechanics/run.js';
import { unusualGap } from '../mechanics/swap-prices.js';
import { PreparedInput } from '../prepare/input.js';
import { confirmKey, type EngineInput, type PricePoint, type UserOverrides } from '../types.js';
import { createPriceBook } from '../valuation/price-book.js';
import { isPriced, valueAmount } from '../valuation/valuate.js';

/*
 * Coins bought or sold for money, held against the market. The money is the price, whatever the market says, so no market
 * price is needed for the calculation and none is asked for. But a slip in a table (a decimal point, the price of one coin in
 * the place of the total) is a purchase for a hundredth of its cost, and nothing else in the data shows it.
 */

/** A trade of coins for money, at the time it is calculated with. */
export interface MoneyTrade {
  txId: string;
  timestamp: number;
  coin: AssetAmount;
  money: AssetAmount;
}

/**
 * The trades of coins for money that can be held against the market, corrections applied: whoever has market prices at hand
 * looks the coins up and gives the calculation the prices it found (`EngineInput.marketPrices`), of all trades or of those that
 * seem odd. Without NFTs, which have no market price, trades whose numbers the user confirmed, and entries by hand, which are
 * asked about without that (`flagUnusualManualPrices`).
 */
export function moneyTrades({ transactions, overrides = {} }: Pick<EngineInput, 'transactions' | 'overrides'>): MoneyTrade[] {
  const usable = usableOverrides(overrides);
  return tradesIn(new PreparedInput(transactions, usable).transactions, usable).map(({ tx, coin, money }) => ({ txId: tx.id, timestamp: tx.timestamp, coin, money }));
}

/** Trades for an amount far from the market price the caller knows. */
export function flagUnusualMoneyPrices(run: Checking, transactions: readonly Transaction[], overrides: UserOverrides, marketPrices: PricePoint[] | undefined): void {
  if (!marketPrices?.length) return;
  const market = createPriceBook(marketPrices);
  for (const { tx, coin, money } of tradesIn(transactions, overrides)) {
    const worth = valueAmount(coin, tx.timestamp, market);
    const paid = run.market(money, tx.timestamp, tx.id);
    if (!isPriced(worth) || !isPriced(paid)) continue;
    const gap = unusualGap(worth.eur, paid.eur);
    if (!gap) continue;
    const [givenEur, receivedEur] = tx.outgoing === money ? [paid.eur, worth.eur] : [worth.eur, paid.eur];
    run.issue('unusual-trade-price', 'warning', [tx.id], tx.timestamp, [
      step('warning', 'issue.unusualMoneyPrice', {
        bought: tx.outgoing === money,
        coin,
        money,
        moneyEur: paid.eur.toString(),
        marketEur: worth.eur.toString(),
        source: `${worth.price!.source.provider} ${worth.price!.source.pair}`,
        wallet: tx.wallet,
        date: berlinDateOf(tx.timestamp),
        times: gap.times,
      }, run.m.valuation),
      step('advice', 'advice.unusualMoneyPrice', {}),
    ], { wallet: tx.wallet, asset: coin.asset, amount: gap.eur.toString(), sides: { givenEur: givenEur.toString(), receivedEur: receivedEur.toString() } });
  }
}

function tradesIn(transactions: readonly Transaction[], overrides: UserOverrides): { tx: Transaction; coin: AssetAmount; money: AssetAmount }[] {
  return transactions.flatMap((tx) => {
    const { outgoing: out, incoming: inn } = tx;
    if (tx.label !== 'trade' || isManualEntry(tx) || !out || !inn || isFiat(out.asset) === isFiat(inn.asset)) return [];
    if (overrides.transactionValuesEur?.[tx.id] !== undefined || overrides.confirmed?.[confirmKey(tx.id, 'unusual-trade-price')]) return [];
    const [coin, money] = isFiat(out.asset) ? [inn, out] : [out, inn];
    return isNft(coin.asset) ? [] : [{ tx, coin, money }];
  });
}

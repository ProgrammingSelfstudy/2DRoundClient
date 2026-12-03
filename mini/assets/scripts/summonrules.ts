export type DrawCount = 1 | 10;
export const ADVANCED_SUMMON = 300;
export const POINT_SUMMON = 400;
export type Price = [number, number];
export interface SummonPrices {
  item_once: Price[]; item_five: Price[];
  ext_item_once: Price[]; ext_item_five: Price[];
  exchange_once: Price[]; exchange_five: Price[];
  exchange_once_gain: Price[]; exchange_five_gain: Price[];
}

export interface DrawOffer { kind: 1 | 3 | 4 | 5; itemId: number; amount: number }

// The original checks each size independently. Its special ticket takes precedence over regular tickets.
export function drawOffer(prices: SummonPrices, times: DrawCount, free: number, balance: (id: number) => number): DrawOffer {
  if (times === 1 && free > 0) return { kind: 1, itemId: 0, amount: 0 };
  const single = times === 1;
  const special = (single ? prices.ext_item_once : prices.ext_item_five)[0];
  const ticket = (single ? prices.item_once : prices.item_five)[0];
  const diamonds = (single ? prices.exchange_once : prices.exchange_five)[0];
  if (special && balance(special[0]) >= special[1]) return { kind: 5, itemId: special[0], amount: special[1] };
  if (ticket && balance(ticket[0]) >= ticket[1]) return { kind: 4, itemId: ticket[0], amount: ticket[1] };
  return { kind: 3, itemId: diamonds[0], amount: diamonds[1] };
}

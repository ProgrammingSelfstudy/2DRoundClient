import { test } from "node:test";
import assert from "node:assert/strict";
import { drawOffer, type SummonPrices } from "../../mini/assets/scripts/summonrules.ts";

const prices: SummonPrices = {
  item_once: [[10403, 1]], item_five: [[10403, 10]], ext_item_once: [[10409, 1]], ext_item_five: [[10409, 10]],
  exchange_once: [[3, 220]], exchange_five: [[3, 2000]], exchange_once_gain: [[22, 5000]], exchange_five_gain: [[22, 50000]],
};

test("single and ten draws select one affordable ticket type, with a free single independent of the ten", () => {
  const stock = new Map([[10409, 2], [10403, 10]]);
  const get = (id: number) => stock.get(id) ?? 0;
  assert.equal(drawOffer(prices, 1, 1, get).kind, 1);
  assert.deepEqual(drawOffer(prices, 1, 0, get), { kind: 5, itemId: 10409, amount: 1 });
  assert.deepEqual(drawOffer(prices, 10, 1, get), { kind: 4, itemId: 10403, amount: 10 });
  stock.set(10403, 8);
  assert.deepEqual(drawOffer(prices, 10, 0, get), { kind: 3, itemId: 3, amount: 2000 });
});

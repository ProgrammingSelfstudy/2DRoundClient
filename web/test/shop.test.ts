import assert from "node:assert/strict";
import { test } from "node:test";
import type { GameSocket } from "../src/net.ts";
import { decode, encode, type Msg } from "../src/proto/codec.ts";
import { recv, send } from "../src/proto/schema.ts";
import { Session } from "../src/session.ts";
import {
  buyShop, createShopOrder, readShopCatalog, shopMaxCount, SHOP_BUY, SHOP_CATALOG, type ShopOrder,
} from "../src/shop.ts";

const catalog = {
  code: 1, msg: "", sections: [{
    name: "贝里市场", currency_id: 1, currency_name: "贝里", balance: 45_000n,
    offers: [{ offer_id: -10152, item_id: 10152, name: "秘宝钥匙", bundle: 1, price: 20_000, period: 2, remaining: 1 }],
  }],
};

test("shop quantity uses server balance, quota and the per-order cap", () => {
  const [section] = readShopCatalog(decode(recv[SHOP_CATALOG], encode(recv[SHOP_CATALOG], catalog)));
  const [offer] = section.offers;
  assert.equal(offer.id, -10152);
  assert.equal(shopMaxCount(offer, section), 1);
  assert.equal(shopMaxCount({ ...offer, remaining: 0 }, section), 0);
  assert.equal(shopMaxCount({ ...offer, period: 0 }, section), 2);
  assert.equal(shopMaxCount({ ...offer, period: 0 }, { ...section, balance: 9_007_199_254_740_993n }), 1000);
  assert.equal(shopMaxCount(offer, { ...section, balance: 19_999n }), 0);
  for (const count of [0, 1.5, 2]) assert.equal(createShopOrder(section, offer, count), undefined);
  assert.match(createShopOrder(section, offer, 1)!.requestID, /^[a-f0-9]{32}$/);
  assert.throws(() => readShopCatalog({ code: 0, msg: "请先登录 H5 角色" }), /请先登录/);
});

function transport() {
  const listeners = new Set<(state: string) => void>();
  const sent: Msg[] = [];
  const socket = {
    onFrame(_cmd: number, _msg: Msg) {},
    watchState(listener: (state: string) => void) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    send(cmd: number, msg: Msg) {
      if (cmd === 1197) return;
      assert.equal(cmd, SHOP_BUY);
      sent.push(decode(send[cmd], encode(send[cmd], msg)));
    },
  };
  return {
    session: new Session(socket as unknown as GameSocket),
    reply(msg: Msg) {
      socket.onFrame(SHOP_BUY, decode(recv[SHOP_BUY], encode(recv[SHOP_BUY], msg)));
    },
    disconnect: () => listeners.forEach(listener => listener("closed (1006)")),
    sent,
  };
}

const [section] = readShopCatalog(catalog);
const order: ShopOrder = { ...createShopOrder(section, section.offers[0], 1)!, requestID: "00000000000000000000000000000001" };
const receipt = { request_id: order.requestID, code: 1, offer_id: -10152, item_id: 10152, amount: 1, currency_id: 1, cost: 20_000n };

test("retry sends the same confirmed quote and ignores replies for a different request", async () => {
  const { session, sent, reply } = transport();
  await assert.rejects(buyShop(session, order, 10), /no answer/);
  const retry = buyShop(session, order);
  assert.deepEqual(sent[0], {
    request_id: order.requestID, offer_id: -10152, item_id: 10152, currency_id: 1, bundle: 1, price: 20_000, count: 1,
  });
  assert.deepEqual(sent[1], sent[0]);
  reply({ ...receipt, request_id: "00000000000000000000000000000002" });
  reply(receipt);
  assert.deepEqual(await retry, { ok: true, amount: 1, cost: 20_000n });
});

test("purchase only displays success for a receipt that matches the cost and delivery", async () => {
  const { session, reply } = transport();
  for (const changes of [{ cost: 1n }, { amount: 2 }, { currency_id: 3 }]) {
    const pending = buyShop(session, order);
    reply({ ...receipt, ...changes });
    await assert.rejects(pending, /商城回执与订单不符/);
  }
  const denied = buyShop(session, order);
  reply({ request_id: order.requestID, code: 0, msg: "已达购买上限" });
  assert.deepEqual(await denied, { ok: false, message: "已达购买上限" });
});

test("a lost connection rejects an outstanding order without waiting for its receipt timeout", async () => {
  const { session, disconnect, sent } = transport();
  const pending = buyShop(session, order);
  disconnect();
  await assert.rejects(pending, /connection closed before reply/);
  assert.equal(sent.length, 1);
});

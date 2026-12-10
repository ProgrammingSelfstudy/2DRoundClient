import assert from "node:assert/strict";
import { test } from "node:test";
import { createManualOrder, dayChargeRewards, firstChargeAction, firstChargeEntries, firstTierTitle, payEntryForIcon, payOrderUrl, reopenManualOrder,
  stoneRemaining, UnconfirmedOrderError, yuan, type FirstReward, type PayWire } from "../../mini/assets/scripts/paydata.ts";
import type { Msg } from "../src/proto/codec.ts";

const ORIGIN = "https://play.example.test/?module=10";

test("payment icon routes distinguish same-name windows and first-charge protocols", () => {
  assert.deepEqual([10, 803, 501, 502, 512, 522, 523, 524, 507, 506, 530, 531, 804, 809, 9001].map(payEntryForIcon),
    ["recharge", "specialVip", "dayCharge", "firstCharge", "firstChargeNew", "firstCharge1", "firstCharge2", "firstCharge3",
      "fund", "limitedGift", "dimeGift", "yuanGift", "dealGift", "personalGift", "stoneShop"]);
  assert.equal(payEntryForIcon(802), undefined);
  assert.deepEqual(Object.values(firstChargeEntries).map(({ read, claim }) => [read, claim]),
    [[21000, 21001], [21012, 21013], [21000, 21001], [21030, 21031], [21032, 21033]]);
  assert.deepEqual([10, 100, 3800, 64800].map(yuan), ["0.1元", "1元", "38元", "648元"]);
  assert.equal(firstTierTitle(2, 50000), "累充5000元");
});

test("charge rewards and exchanges gate on server state, not a locally inferred payment", () => {
  const gifts: FirstReward[] = [{ id: 1, fid: 1, day: 1, need_exp: 60, items: [[3, 30]] }];
  const unready = { first_gift: [{ id: 1, status: 0 }] };
  assert.equal(firstChargeAction(gifts, undefined, 10000).claim, 0);
  assert.equal(firstChargeAction(gifts, unready, 0).recharge, true);
  assert.equal(firstChargeAction(gifts, unready, 10000).claim, 0);
  assert.equal(firstChargeAction(gifts, { first_gift: [{ id: 1, status: 1 }] }, 0).claim, 1);
  assert.equal(firstChargeAction(gifts, { first_gift: [{ id: 1, status: 2 }] }, 10000).label, "领取完毕");
  const daily = { goal: 180, rewards: [{ min: 1, max: 7, items: gifts[0].items }, { min: 8, max: 99, items: [] }] };
  assert.deepEqual(dayChargeRewards(daily, 0), []);
  assert.deepEqual(dayChargeRewards(daily, 2), gifts[0].items);
  assert.deepEqual(dayChargeRewards(daily, 102), []);
  const stone = { id: 5, day: 3, all: 0, expend: [], award: [] };
  assert.equal(stoneRemaining(stone, undefined), 0);
  assert.equal(stoneRemaining(stone, { buy_info: [{ id: 5, day_num: 2 }] }), 1);
});

test("manual checkout preflights the exact product and never replays an uncertain order", async () => {
  const commands: [number, Msg][] = [];
  let allowed = true, fail = false, current = true;
  const client = {
    async requestAny(command, payload, replies, matches) {
      commands.push([command, payload]);
      assert.deepEqual(replies, [21016]);
      assert.equal(matches!(21016, { charge_id: 301 }), false);
      const msg = { charge_id: 30001, status: Number(allowed) };
      assert.equal(matches!(21016, msg), true);
      return { cmd: 21016, msg };
    },
    async request(command, payload, reply) {
      commands.push([command, payload]);
      assert.equal(reply, 10947);
      if (fail) throw new Error("disconnect");
      return { code: 1, url: "/loginapi/pay/order/P123" };
    },
  } satisfies PayWire;
  const order = () => createManualOrder(client, 30001, ORIGIN, () => current);
  assert.equal(await order(), "https://play.example.test/loginapi/pay/order/P123");
  assert.deepEqual(commands.splice(0), [[21016, { charge_id: 30001 }], [10947, { charge_id: 30001, notify_url: "h5-proof-v1" }]]);
  allowed = false;
  await assert.rejects(order, /暂不能/);
  assert.deepEqual(commands.splice(0).map(([cmd]) => cmd), [21016]);
  allowed = fail = true;
  await assert.rejects(order, UnconfirmedOrderError);
  assert.deepEqual(commands.splice(0).map(([cmd]) => cmd), [21016, 10947]);
  const cancelled = createManualOrder(client, 30001, ORIGIN, () => current);
  current = false;
  assert.equal(await cancelled, undefined);
  assert.deepEqual(commands.map(([cmd]) => cmd), [21016]);
});

test("payment links must be genuine-shaped HTTP(S) order pages, not an arbitrary navigation", () => {
  for (const url of ["javascript:alert(1)", "//other.example/pay/order/P1", "http://other.example/pay/order/P1", "/pay/start",
    "https://me:password@other.example/pay/order/P1", "/pay/order/../status/P1", "/pay/order/P1?q=2", "/pay/order/P1#x",
    "/pay/order/%2F", "https://login.example.test\\@attacker.example.test/pay/order/P1"]) {
    assert.equal(payOrderUrl(url, ORIGIN), undefined, url);
  }
  const privatePath = "/pay/order/P1#ABCDEFGHIJKLMNOPQRSTUVWXYZ";
  assert.equal(payOrderUrl(privatePath, ORIGIN), "https://play.example.test" + privatePath);
  assert.equal(payOrderUrl(privatePath + "A", ORIGIN), undefined);
  assert.equal(payOrderUrl(privatePath.toLowerCase(), ORIGIN), undefined);
  const upstreamProof = "a".repeat(43);
  assert.equal(payOrderUrl("/pay/order/P1#proof=" + upstreamProof, ORIGIN), "https://play.example.test/pay/order/P1#proof=" + upstreamProof);
  assert.equal(payOrderUrl("/pay/order/P1#proof=invalid", ORIGIN), undefined);
  assert.equal(payOrderUrl("/pay/order/P1", ORIGIN), "https://play.example.test/pay/order/P1");
  assert.equal(payOrderUrl("https://login.example.test/pay/order/P1", ORIGIN), "https://play.example.test/loginapi/pay/order/P1");
});

test("reopening a known order sends the player session only to the fixed login proxy", async t => {
  const path = "/pay/order/P123#ABCDEFGHIJKLMNOPQRSTUVWXYZ";
  let next = path;
  t.mock.method(globalThis, "fetch", async (url: string, init: RequestInit) => {
    assert.equal(url, "/loginapi/pay/reopen");
    assert.equal(init.redirect, "error");
    assert.equal((init.headers as Record<string,string>).Authorization, "Bearer fixture-session");
    assert.equal(String(init.body), "order_no=P123");
    return Response.json({ url: next });
  });
  assert.equal(await reopenManualOrder("P123", "fixture-session", ORIGIN), "https://play.example.test" + path);
  for (const invalid of ["https://other.example" + path, path.replace("P123", "P124"), "/pay/order/P123"]) {
    next = invalid;
    await assert.rejects(reopenManualOrder("P123", "fixture-session", ORIGIN), /订单地址/);
  }
});

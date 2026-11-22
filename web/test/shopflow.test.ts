import assert from "node:assert/strict";
import { test } from "node:test";
import { cocosFixture, findActive } from "./fixtures/cocos.mjs";
import { decode, encode, type Msg } from "../src/proto/codec.ts";
import type { S60720 } from "../src/proto/messages.ts";
import { recv, send } from "../src/proto/schema.ts";
import { SHOP_BUY, SHOP_CATALOG } from "../src/shop.ts";

const options = {
  engineDir: process.env.COCOS_JS_DIR,
  typescriptPath: process.env.COCOS_TYPESCRIPT,
  releaseDir: process.env.SHOP_RELEASE,
};

type Section = S60720["sections"][number];
type Offer = Section["offers"][number];
const offer = (offer_id: number, item_id: number, name: string, bundle: number, price: number, period = 0, remaining = 0): Offer =>
  ({ offer_id, item_id, name, bundle, price, period, remaining });

function shopSocket() {
  // Current server offers and payment IDs from h5ShopSections. Only the fixture balances are seeded.
  const sections: Section[] = [
    { name: "贝里市场", currency_id: 1, currency_name: "贝里", balance: 45_000n, offers: [
      offer(-10152, 10152, "秘宝钥匙", 1, 20_000, 2, 2),
      offer(-10430, 10430, "魔灵重铸石", 1, 18_000),
      offer(-10431, 10431, "神耀重铸石", 1, 30_000),
      offer(-14000, 14000, "神将之灵", 1, 21_000),
      offer(-10500, 10500, "祝福值", 1, 6000),
      offer(-10040, 10040, "训练果实", 1, 200),
      offer(-10041, 10041, "圣露", 1, 1000),
    ] },
    { name: "竞技兑换", currency_id: 8, currency_name: "竞技声望", balance: 9_000n, offers: [
      offer(6003, 29105, "5星海贼碎片", 10, 3500),
      offer(6004, 29205, "5星草帽碎片", 10, 3500),
      offer(6005, 29305, "5星强者碎片", 10, 3500),
    ] },
    { name: "声望兑换", currency_id: 24, currency_name: "强者声望", balance: 70n, offers: [
      offer(31001, 24900, "幽冥公主碎片", 50, 20),
      offer(31002, 24902, "德雷克碎片", 50, 20),
      offer(31010, 25900, "弗兰奇碎片", 50, 20),
    ] },
    { name: "荣誉兑换", currency_id: 27, currency_name: "荣誉徽章", balance: 50_000n, offers: [
      offer(17001, 25908, "山治碎片", 50, 40_000, 3, 1),
      offer(17002, 26901, "暴君熊碎片", 50, 37_500, 3, 1),
    ] },
  ];
  const bag = new Map([[10152, 1]]);
  const receipts = new Map<string, Msg>();
  const requests: { cmd: number; payload: Msg }[] = [];
  const socket = {
    requests,
    sections,
    loseReceipt: false,
    watchState() { return () => {}; },
    onFrame(_cmd: number, _payload: Msg | null) {},
    push(cmd: number, payload: Msg) { this.onFrame(cmd, decode(recv[cmd], encode(recv[cmd], payload))); },
    pushLedgers() {
      this.push(10302, { lev: 1, coin: String(sections[0].balance), gold: "0", hero_exp: "0",
        arena_cent: String(sections[1].balance), recruithigh_hero: String(sections[2].balance), elite_coin: String(sections[3].balance) });
      this.push(10500, { item_list: Array.from(bag, ([base_id, quantity], i) =>
        ({ id: base_id, base_id, bind: 0, quantity, pos: i + 1, main_attr: [] })) });
      this.push(10501, { item_list: [] });
    },
    send(cmd: number, input: Msg) {
      if (cmd === 1197) return;
      const payload = decode(send[cmd], encode(send[cmd], input));
      requests.push({ cmd, payload });
      queueMicrotask(() => {
        if (cmd === SHOP_CATALOG) {
          this.push(cmd, { code: 1, msg: "", sections });
          return;
        }
        assert.equal(cmd, SHOP_BUY);
        const request_id = String(payload.request_id);
        assert.match(request_id, /^[0-9a-f]{32}$/);
        let receipt = receipts.get(request_id);
        if (!receipt) {
          const section = sections.find(s => s.currency_id === payload.currency_id)!;
          const row = section.offers.find(g => g.offer_id === payload.offer_id)!;
          const count = Number(payload.count);
          assert.equal(payload.item_id, row.item_id);
          assert.equal(payload.price, row.price);
          assert.equal(payload.bundle, row.bundle);
          if (row.period) assert.ok(count <= row.remaining);
          const cost = BigInt(row.price) * BigInt(count);
          if (section.balance < cost) {
            this.push(cmd, { request_id, code: 0, msg: "余额不足" });
            return;
          }
          section.balance -= cost;
          if (row.period) row.remaining -= count;
          const amount = row.bundle * count;
          bag.set(row.item_id, (bag.get(row.item_id) ?? 0) + amount);
          receipt = { request_id, code: 1, msg: "", offer_id: row.offer_id, item_id: row.item_id,
            amount, currency_id: section.currency_id, cost };
          receipts.set(request_id, receipt);
        }
        this.pushLedgers();
        if (this.loseReceipt) this.loseReceipt = false;
        else this.push(cmd, receipt);
      });
    },
  };
  return socket;
}

test("the recovered city shop opens its original tabs, scrolls, buys, retries and updates the ledgers", {
  skip: !options.releaseDir && "requires the Cocos 3.8.8 bundle, TypeScript, and dev54 shop release",
}, async t => {
  assert.ok(options.engineDir && options.typescriptPath, "Set COCOS_JS_DIR and COCOS_TYPESCRIPT");
  const { cc, canvas, load, tap, tapCenter, swipe, wheel, settle, bounds } = await cocosFixture({ ...options, designOrigin: true });
  // City features start timers even when their windows were never opened.
  const realInterval = setInterval;
  const cityTimers: ReturnType<typeof setInterval>[] = [];
  t.mock.method(globalThis, "setInterval", (...args: Parameters<typeof setInterval>) => {
    const timer = realInterval(...args);
    cityTimers.push(timer);
    return timer;
  });
  t.after(() => cityTimers.forEach(timer => clearInterval(timer)));
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const socket = shopSocket();
  const session = new (load("shared/session").Session)(socket);
  const store = new (load("store").Store)(session);
  const windows = new (load("windows").Windows)(canvas);
  socket.push(10301, { rid: 77, srv_id: "fixture", name: "测试船长", lev: 1, face_id: 1001 });
  socket.push(11025, { num: 50, partners: [{ partner_id: 77, bid: 70501, lev: 1, star: 5, power: 555 }] });
  socket.pushLedgers();
  const tip = windows.layer("tip"), popup = windows.layer("popup");
  const notices: string[] = [];
  const app = {
    session, store, windows, query: new URLSearchParams(), log: { record() {} }, ensureConnected: async () => {},
    toast(text: string) { notices.push(text); load("toast").toast(tip, text); },
  };
  await load("game").enterCity(app);
  await settle();
  assert.deepEqual(store.heroes.map(h => [h.bid, h.star]), [[70501, 5]]);

  function active(root, name: string) {
    const node = findActive(root, name);
    assert.ok(node, `Expected visible node ${name}`);
    return node;
  }
  const text = (root, name: string) => active(root, name).getComponent(cc.Label).string;
  const caption = (button) => text(button, "text");
  const requests = (cmd: number) => socket.requests.filter(r => r.cmd === cmd).map(r => r.payload);
  const building = active(canvas, "build_1");
  tapCenter(building);
  await settle();
  const page = active(popup, "shop_page");
  const market = active(page, "market_panel");
  const marketGoods = active(market, "market_goods");
  const dialog = () => active(page, "confirm_order");
  assert.equal(text(page, "win_title"), "商城");
  assert.equal(text(page, "count"), "45,000");
  assert.deepEqual(requests(SHOP_CATALOG), [{}]);

  function checkCells(view, ids: number[], expected: number[][]) {
    const clip = active(view, "scroll_clip");
    const mask = clip.getComponent(cc.Mask);
    const outer = bounds(view);
    assert.deepEqual(bounds(clip), outer);
    ids.forEach((id, i) => {
      const cell = bounds(active(view, `offer_${id}`));
      assert.deepEqual([cell.left, cell.bottom, cell.right, cell.top], expected[i], `CSB cell ${id}`);
      assert.ok(cell.left >= outer.left && cell.right <= outer.right);
      assert.ok(cell.bottom >= outer.bottom && cell.top <= outer.top);
      assert.ok(mask.isHit(new cc.Vec2(cell.left + 1, cell.bottom + 1)));
    });
  }
  checkCells(marketGoods, [-10152, -10430], [[49, 805, 671, 928], [49, 687, 671, 810]]);
  const atlas = load("cdn");
  const key = () => active(marketGoods, "offer_-10152");
  assert.equal(active(key(), "icon").getComponent(cc.Sprite).spriteFrame, await atlas.spriteFrame("icons/item/10152.webp"));
  assert.equal(text(key(), "quota"), "本周剩余 2");
  swipe(active(key(), "buy_btn"), 0, 110);
  await settle();
  assert.equal(findActive(page, "confirm_order"), undefined);
  wheel(marketGoods, -1000);
  await settle();
  const last = active(marketGoods, "offer_-10041");
  assert.equal(bounds(last).bottom, bounds(marketGoods).bottom);
  wheel(marketGoods, 1000);
  await settle();

  tapCenter(active(key(), "buy_btn"));
  assert.equal(text(dialog(), "name"), "秘宝钥匙");
  assert.equal(text(dialog(), "total_price"), "20,000");
  tapCenter(active(dialog(), "plus_btn"));
  assert.equal(text(dialog(), "buy_count"), "2");
  tapCenter(active(dialog(), "min_btn"));
  assert.equal(text(dialog(), "buy_count"), "1");
  tap(active(dialog(), "quantity_range"), 70);
  assert.equal(text(dialog(), "buy_count"), "2");
  tapCenter(active(dialog(), "cancel_btn"));
  assert.equal(findActive(page, "confirm_order"), undefined);
  assert.deepEqual(requests(SHOP_BUY), []);

  socket.loseReceipt = true;
  tapCenter(active(key(), "buy_btn"));
  tapCenter(active(dialog(), "max_btn"));
  assert.equal(text(dialog(), "total_price"), "40,000");
  tap(active(dialog(), "ok_btn"), 0, 60);
  await settle();
  const [order] = requests(SHOP_BUY);
  assert.deepEqual(order, { request_id: order.request_id, offer_id: -10152, item_id: 10152,
    currency_id: 1, bundle: 1, price: 20_000, count: 2 });
  assert.equal(store.assets.coin, 5000);
  assert.equal(store.items.find(i => i.base_id === 10152)?.quantity, 3);
  t.mock.timers.tick(8000);
  await settle();
  const refresh = active(page, "btn");
  assert.equal(caption(refresh), "重试本次");
  assert.match(notices.at(-1)!, /待确认.*秘宝钥匙/);
  tapCenter(refresh);
  await settle();
  assert.deepEqual(requests(SHOP_BUY), [order, order]);
  assert.equal(requests(SHOP_CATALOG).length, 2);
  assert.equal(text(page, "count"), "5,000");
  assert.match(notices.at(-1)!, /已到账 秘宝钥匙 × 2/);
  assert.equal(text(key(), "quota"), "本周剩余 0");
  assert.equal(caption(active(key(), "buy_btn")), "已购完");
  assert.equal(store.items.find(i => i.base_id === 10152)?.quantity, 3);

  tapCenter(active(active(marketGoods, "offer_-10430"), "buy_btn"));
  assert.equal(text(tip, "toast"), "贝里余额不足");
  assert.equal(findActive(page, "confirm_order"), undefined);
  assert.equal(requests(SHOP_BUY).length, 2);

  const tab = (id: number) => active(active(page, `shop_tab_${id}`), "unselect_bg");
  tapCenter(tab(8));
  await settle();
  const points = active(page, "points_panel");
  const pointsGoods = active(points, "points_goods");
  assert.equal(text(points, "count"), "9,000");
  checkCells(pointsGoods, [6003, 6004], [[52.5, 804, 358.5, 947], [360.5, 804, 666.5, 947]]);
  const arenaShard = active(pointsGoods, "offer_6003");
  assert.equal(text(arenaShard, "name"), "5星海贼碎片");
  assert.equal(text(arenaShard, "num"), "10");
  tapCenter(active(points, "tab_btn_2"));
  await settle();
  assert.equal(text(points, "count"), "50,000");
  checkCells(pointsGoods, [17001, 17002], [[52.5, 804, 358.5, 947], [360.5, 804, 666.5, 947]]);
  assert.equal(text(active(pointsGoods, "offer_17001"), "quota"), "本月剩余 1");

  tapCenter(active(points, "tab_btn_1"));
  await settle();
  // The gateway can reject a quote if the account spends the currency elsewhere while the dialog is open.
  tapCenter(active(pointsGoods, "offer_6003"));
  assert.equal(text(dialog(), "title_label"), "兑换");
  assert.equal(text(dialog(), "num"), "10");
  socket.sections[1].balance = 100n;
  tapCenter(active(dialog(), "ok_btn"));
  await settle();
  assert.equal(text(tip, "toast"), "余额不足");
  assert.equal(text(points, "count"), "100");
  assert.equal(requests(SHOP_BUY).at(-1)?.offer_id, 6003);
  assert.equal(store.items.find(i => i.base_id === 29105), undefined);

  tapCenter(tab(24));
  await settle();
  const prestige = active(page, "prestige_shop");
  const prestigeGoods = active(prestige, "list_panel");
  assert.equal(text(prestige, "win_title"), "声望商城");
  assert.equal(text(prestige, "res_label"), "70");
  checkCells(prestigeGoods, [31001, 31002], [[53, 769, 359, 912], [361, 769, 667, 912]]);
  tapCenter(active(prestige, "camp_btn_3"));
  await settle();
  assert.equal(findActive(prestigeGoods, "offer_31001"), undefined);
  checkCells(prestigeGoods, [31010], [[53, 769, 359, 912]]);
  tapCenter(active(prestigeGoods, "offer_31010"));
  tapCenter(active(dialog(), "ok_btn"));
  await settle();
  assert.equal(text(prestige, "res_label"), "50");
  assert.equal(store.items.find(i => i.base_id === 25900)?.quantity, 50);

  tapCenter(active(prestige, "close_btn"));
  assert.equal(findActive(page, "prestige_shop"), undefined);
  tapCenter(active(page, "close_btn"));
  assert.equal(findActive(popup, "shop_page"), undefined);
});

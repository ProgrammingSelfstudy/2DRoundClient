import assert from "node:assert/strict";
import { test } from "node:test";
import { cocosFixture, findActive } from "./fixtures/cocos.mjs";
import { decode, encode, type Msg } from "../src/proto/codec.ts";
import { recv, send } from "../src/proto/schema.ts";

const options = {
  engineDir: process.env.COCOS_JS_DIR,
  typescriptPath: process.env.COCOS_TYPESCRIPT,
  releaseDir: process.env.PAY_RELEASE,
};

function paySocket() {
  const requests: { command: number; payload: Msg }[] = [];
  let dayClaimed = false, stoneBought = 0, stoneOpen = true;
  let firstPaid = 10, firstClaimed = false, fundClaimed = false;
  let limitedEnd = Math.floor(Date.now() / 1000) + 3600;
  return {
    requests,
    rejectOrder: false,
    watchState() { return () => {}; },
    onFrame(_command: number, _payload: Msg | null) {},
    push(command: number, payload: Msg) { this.onFrame(command, decode(recv[command], encode(recv[command], payload))); },
    bag(stones: number) {
      this.push(10500, { item_list: stones ? [{ id: 7, base_id: 99899, quantity: stones, pos: 1, main_attr: [], attr: [] }] : [] });
    },
    deliverFirstCharge() { firstPaid = 60; this.push(21002, { count: 1 }); },
    expireLimited() { limitedEnd = 0; this.push(21211, { id: 1 }); },
    closeStoneShop() { stoneOpen = false; },
    send(command: number, input: Msg) {
      if (command === 1197) return;
      const payload = decode(send[command], encode(send[command], input));
      requests.push({ command, payload });
      queueMicrotask(() => {
        switch (command) {
          case 16700:
            this.push(command, { list: [{ id: 3, name: "钻石档位", need_rmb: 600, get_gold: 60, add_gold: 60, is_first: 1, pic: 1 }] });
            break;
          case 16710: this.push(command, { list: [{ lev: 0 }] }); break;
          case 16712: this.push(command, { charge_sum: firstPaid, list: [] }); break;
          case 24502: this.push(command, { list: [{ id: 101, status: 0, expire_time: 0 }] }); break;
          case 21016: this.push(command, { charge_id: payload.charge_id, status: 1 }); break;
          case 10947:
            assert.equal(payload.notify_url, "h5-proof-v1");
            this.push(command, this.rejectOrder ? { code: 0, url: "" } : { code: 1, url: "/pay/order/P0001#ABCDEFGHIJKLMNOPQRSTUVWXYZ" });
            break;
          case 10906: this.push(command, { open_day: 2 }); break;
          case 21010: this.push(command, { status: dayClaimed ? 2 : 1, num: 180 }); break;
          case 21011:
            assert.equal(dayClaimed, false);
            dayClaimed = true;
            this.push(command, { code: 1, msg: "领取成功" });
            break;
          case 21000: case 21012: case 21030: case 21032:
            this.push(command, { first_gift: [{ id: 1, status: firstClaimed ? 2 : firstPaid >= 60 ? 1 : 0 }], choosen_status: 0, has_choosen_id: 0 });
            break;
          case 21001:
            assert.deepEqual(payload, { id: 1 });
            assert.ok(firstPaid >= 60 && !firstClaimed);
            firstClaimed = true;
            this.push(command, { code: 1, msg: "已领取首充奖励" });
            break;
          case 21006: this.push(command, { first_gift: [{ id: 202, count: 1 }] }); break;
          case 16651: this.push(command, { period: 1, is_buy: 0, end_time: 0, list: [] }); break;
          case 24700: this.push(command, { ids: [{ id: 101, status: fundClaimed ? 2 : 1, show: 1 }, { id: 102, status: 0, show: 1 }] }); break;
          case 24701: this.push(command, { id: payload.id, current_day: 1, group_id: Number(payload.id) === 101 ? 1 : 3,
            endtime: Math.floor(Date.now() / 1000) + 86400, status: Number(payload.id) === 101 ? fundClaimed ? 2 : 1 : 0 }); break;
          case 24702:
            assert.deepEqual(payload, { id: 101 });
            assert.equal(fundClaimed, false);
            fundClaimed = true;
            this.push(command, { code: 1, msg: "已领取基金奖励" });
            break;
          case 21210: this.push(command, { gifts: limitedEnd ? [{ id: 1, num: 1, end_time: limitedEnd }] : [] }); break;
          case 28000: this.push(command, { gifts: [] }); break;
          case 28900: this.push(command, { gift_list: [] }); break;
          case 16601: this.push(command, { holiday_list: stoneOpen ? [{ bid: 993028, title: "海楼石商城", ico: "78", remain_sec: 2000 }] : [] }); break;
          case 16688: this.push(command, { buy_info: [{ id: 1, day_num: stoneBought, all_num: stoneBought }] }); break;
          case 16689:
            assert.deepEqual(payload, { id: 1, num: 1 });
            stoneBought++;
            this.push(command, { ...payload, code: 1, msg: "兑换成功" });
            this.bag(20);
            break;
          default: assert.fail(`Unexpected pay wire command ${command}`);
        }
      });
    },
  };
}

test("original pay screens align their card columns, create pending QR orders, and perform server-gated claims/exchange", {
  skip: !options.releaseDir && "Set PAY_RELEASE to the base release with the pay UI overlay",
}, async () => {
  assert.ok(options.engineDir && options.typescriptPath, "Set COCOS_JS_DIR and COCOS_TYPESCRIPT");
  const { canvas, cc, load, tapCenter, settle, bounds, assertInside } = await cocosFixture({ ...options, designOrigin: true });
  await load("cdn").loadRelease();
  const { Session } = load("shared/session"), { Store } = load("store"), { Windows } = load("windows");
  const socket = paySocket(), wire = new Session(socket as never);
  const session = wire.gameplay(() => true), store = new Store(session), windows = new Windows(canvas);
  const toasts: string[] = [], opened: string[] = [];
  const recovered: string[] = [];
  const app = { session, store, windows, reopenOrder: async (no: string) => {
    recovered.push(no); return "https://h5.example.test/pay/order/" + no + "#ABCDEFGHIJKLMNOPQRSTUVWXYZ";
  }, toast: (text: string) => toasts.push(text), log: { record() {} }, ensureConnected: async () => {} };
  const originalPrompt = window.prompt;
  const originalOpen = window.open, originalLocation = globalThis.location;
  globalThis.location = new URL("https://h5.example.test/game/") as unknown as Location;
  window.open = (url, target, features) => { assert.equal(target, "_blank"); assert.equal(features, "noopener,noreferrer"); opened.push(String(url)); return null; };
  socket.push(10301, { lev: 7, vip_lev: 1, vip_exp: 60 });
  socket.push(10302, { lev: 7, coin: "4", gold: "171", hero_exp: "99" });
  socket.push(10303, { klb: 100 });
  socket.bag(120);
  const pay = load("pay").payFeature(app, async () => {});
  const active = (name: string) => {
    const node = findActive(canvas, name);
    assert.ok(node, `missing active ${name}; toasts: ${toasts.join(", ")}`);
    return node;
  };
  const orderCount = () => socket.requests.filter(record => record.command === 10947).length;
  const text = (name: string) => active(name).getComponent(cc.Label).string;
  const buttonText = (name: string) => findActive(active(name), "label").getComponent(cc.Label).string;
  const click = async (name: string) => { tapCenter(active(name)); await settle(); };
  const checkCardColumn = (panelName: string, cardName: string) => {
    const panel = active(panelName), card = active(cardName);
    assert.equal(bounds(panel).left, bounds(panel.parent).left, `${panelName} must start at the left of container_1`);
    const clip = card.parent.parent;
    assertInside(card, clip);
    const { left, right } = bounds(card), viewport = bounds(clip);
    assert.ok(left - viewport.left <= 6 && viewport.right - right <= 6, `${cardName} must fill the scroll viewport`);
    assert.ok(right <= 720, `${cardName} is clipped at the right of the 720px design`);
  };
  try {
    await pay.open("recharge");
    checkCardColumn("charge_panel", "charge_item");
    assert.equal(text("price"), "60");
    assert.match(text("tier_note"), /后台确认/);
    await click("charge_btn");
    assert.match(text("message"), /钻石档位 · 6元[\s\S]*上传付款凭证/);
    assert.equal(orderCount(), 0);
    await click("ok_btn");
    assert.deepEqual(socket.requests.slice(-2), [{ command: 21016, payload: { charge_id: 3 } },
      { command: 10947, payload: { charge_id: 3, notify_url: "h5-proof-v1" } }]);
    assert.equal(text("title_label"), "待付款");
    assert.equal(orderCount(), 1);
    await click("cancel_btn");
    await pay.open("klb");
    checkCardColumn("klb_panel", "klb_item");
    assert.match(text("klb_balance"), /快乐币：100/);
    await click("charge_btn");
    assert.match(text("message"), /上传付款凭证/);
    assert.equal(orderCount(), 1);
    await click("ok_btn");
    assert.deepEqual(socket.requests.slice(-2), [{ command: 21016, payload: { charge_id: 30001 } },
      { command: 10947, payload: { charge_id: 30001, notify_url: "h5-proof-v1" } }]);
    assert.equal(text("title_label"), "待付款");
    assert.equal(store.assets.klb, 100);
    assert.equal(opened.length, 0);
    await click("ok_btn");
    assert.match(opened[0], /\/pay\/order\/P0001#ABCDEFGHIJKLMNOPQRSTUVWXYZ$/);
    assert.equal(orderCount(), 2);
    await click("cancel_btn");
    socket.rejectOrder = true;
    await click("charge_btn");
    await click("ok_btn");
    assert.match(text("message"), /未创建订单/);
    assert.equal(opened.length, 1);
    assert.equal(store.assets.klb, 100);
    socket.push(10303, { klb: 102 });
    socket.push(10302, { lev: 7, coin: "4", gold: "171" });
    await settle();
    assert.match(text("klb_balance"), /快乐币：102/);
    assert.equal(store.role.vipExp, 60);
    assert.equal(store.assets.gold, 171);

    await pay.open("vip");
    assert.equal(findActive(active("vip_panel"), "title").getComponent(cc.Label).string, "VIP1特权");
    await pay.open("privilege");
    active("privilege_item");
    await pay.open("dayCharge");
    await click("btn_get");
    assert.ok(toasts.includes("领取成功"));
    assert.equal(text("status"), "今日已领取");

    for (const [entry, layout] of [["specialVip", "action_special_vip_window"], ["firstCharge", "action_first_charge_window"],
      ["firstChargeNew", "newfirstcharge_window"], ["firstCharge1", "newfirstcharge_window1"], ["firstCharge2", "newfirstcharge_window2"],
      ["firstCharge3", "newfirstcharge_window3"], ["fund", "action_fund_panel"], ["limitedGift", "action_limit_gift_main_panel"],
      ["dailyGift", "daily_gift_panel"], ["yuanGift", "action_one_cent_gift_item"], ["dimeGift", "action_one_cent_gift_window"],
      ["dealGift", "limit_time_gift_window"], ["personalGift", "rfm_personal_gift_window"]]) {
      await pay.open(entry);
      active(layout);
      if (entry === "dimeGift") assert.match(text("unavailable"), /尚未开放/);
    }
    await pay.open("firstCharge");
    assert.match(text("remain_charge"), /已累计1元/);
    assert.equal(buttonText("btn"), "前往充值");
    assert.equal(socket.requests.filter(record => record.command === 21001).length, 0);
    socket.deliverFirstCharge();
    await settle();
    assert.match(text("remain_charge"), /已累计6元/);
    assert.equal(buttonText("btn"), "领取奖励");
    await click("btn");
    assert.ok(toasts.includes("已领取首充奖励"));
    assert.equal(buttonText("btn"), "明日再来");

    await pay.open("fund");
    await click("get_btn");
    assert.ok(toasts.includes("已领取基金奖励"));
    assert.equal(buttonText("get_btn"), "今日已领");
    await click("btn_award");
    assert.match(text("win_title"), /奖励预览/);
    active("action_fund_item");

    await pay.open("limitedGift");
    await click("comfirm_btn");
    assert.match(text("message"), /6星级养成.*68元/);
    await click("cancel_btn");
    socket.expireLimited();
    await settle();
    assert.match(text("empty"), /暂无可购买/);

    await pay.open("yuanGift");
    await click("btn_buy");
    assert.match(text("message"), /1元礼包.*1元/);
    await click("cancel_btn");
    await pay.open("dimeGift");
    await click("btn_buy");
    assert.equal(orderCount(), 3);
    assert.equal(findActive(canvas, "message"), undefined);

    await pay.open("stoneShop");
    active("action_mysterious_store_item");
    await click("btn_exchange");
    assert.match(text("message"), /× 100/);
    await click("ok_btn");
    assert.ok(toasts.includes("兑换成功"));
    assert.equal(text("stone_balance"), "持有：20");
    assert.equal(text("txt_exchange"), "海楼石不足");
    pay.close();
    socket.closeStoneShop();
    await pay.open("stoneShop");
    assert.match(text("empty"), /未开放/);
    assert.equal(findActive(canvas, "action_mysterious_store_item"), undefined);
    assert.equal(orderCount(), 3);
    pay.close();
    await pay.open("recharge");
    window.prompt = () => "P0001";
    await click("reopen_order");
    assert.equal(text("title_label"), "已找回订单");
    await click("ok_btn");
    assert.deepEqual(recovered, ["P0001"]);
    assert.equal(opened.at(-1), "https://h5.example.test/pay/order/P0001#ABCDEFGHIJKLMNOPQRSTUVWXYZ");
    assert.equal(orderCount(), 3);
  } finally {
    window.prompt = originalPrompt;
    window.open = originalOpen;
    globalThis.location = originalLocation;
    windows.destroy();
    await settle();
  }
});

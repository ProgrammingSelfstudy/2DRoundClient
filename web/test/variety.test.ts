import assert from "node:assert/strict";
import { test } from "node:test";
import { decode, encode, type Msg } from "../src/proto/codec.ts";
import { recv, send } from "../src/proto/schema.ts";
import { cocosFixture, findActive } from "./fixtures/cocos.mjs";

const releaseDir = process.env.VARIETY_RELEASE;

test("酒吧柜台 lists the tavern goods in three columns, buys one after asking, marks it sold and refreshes", {
  skip: !releaseDir && "Set VARIETY_RELEASE to a release with the tavern overlay",
}, async context => {
  const { canvas, load, tapCenter, settle, assertInside } = await cocosFixture({
    engineDir: process.env.COCOS_JS_DIR, typescriptPath: process.env.COCOS_TYPESCRIPT, releaseDir, designOrigin: true,
  });
  const windows = new (load("windows").Windows)(canvas);
  context.after(async () => { windows.destroy(); await settle(); });
  const epoch = 1795400000;
  const requests: { cmd: number; body: Msg }[] = [], notices: string[] = [];
  const good = (order: number, item: number, price: number, payType: number, discount = 0, discountType = 0, hasBuy = 0) => ({
    item_id: item, item_num: 100, order, price, type: 4, pay_type: payType, has_buy: hasBuy, limit_count: 0, limit_day: 0, limit_week: 0,
    limit_month: 0, discount_type: discountType, discount, main_attr: [], pay_type2: 0, price2: 0, score: 0, item_desc: "",
  });
  let list = [good(1, 10001, 1000, 3, 500, 5), good(2, 10001, 300, 3), good(3, 10001, 100, 1), good(4, 10001, 100, 3, 0, 0, 1),
    good(5, 10001, 100, 3), good(6, 10001, 100, 3)];
  let free = 5;
  const shop = (cmd: number) => ({ type: 4, code: 1, msg: "", count: 0, free_count: free, num: 0, refresh_time: epoch + 3600, item_list: list });
  const sock = {
    onFrame(_cmd: number, _msg: Msg) {},
    watchState() { return () => {}; },
    push(cmd: number, msg: Msg) { this.onFrame(cmd, decode(recv[cmd], encode(recv[cmd], msg))); },
    send(cmd: number, data: Msg) {
      if (cmd === 1197) return;
      const body = decode(send[cmd], encode(send[cmd], data));
      requests.push({ cmd, body });
      queueMicrotask(() => {
        switch (cmd) {
          case 13403: this.push(cmd, shop(cmd)); return;
          case 13405: free--; list = list.map(g => ({ ...g, item_num: 200, has_buy: 0 })); this.push(cmd, shop(cmd)); return;
          case 13407: list = list.map(g => g.order === Number(body.order) ? { ...g, has_buy: 1 } : g);
            this.push(cmd, { code: 1, msg: "", order: body.order, num: 1, type: 4 }); return;
          default: assert.fail(`Unexpected protocol ${cmd}`);
        }
      });
    },
  };
  const session = new (load("shared/session").Session)(sock);
  const store = new (load("store").Store)(session);
  sock.push(1169, { time: epoch });
  sock.push(10301, { lev: 30, rid: 28, srv_id: "s1" });
  sock.push(10302, { coin: "50", gold: "2000", lev: 30 });
  store.drama = { max_dun_id: 10020 };
  const feature = load("varietystore").varietyFeature({ session, store, windows, ensureConnected: async () => {},
    toast: (message: string) => notices.push(message), log: { record() {} } });
  const node = (name: string, root = canvas) => {
    const found = findActive(root, name);
    assert.ok(found, `${name} not visible: ${notices.join(" / ")} (${requests.map(r => r.cmd).join(", ")})`);
    return found;
  };
  const wait = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));
  const shown = async () => { await settle(); await wait(50); await settle(); };

  feature.open();
  await shown();
  const page = node("variety_store_window");
  assert.deepEqual(requests[0], { cmd: 13403, body: { type: 4 } });
  const list1 = node("item_list", page);
  for (let i = 1; i <= 6; i++) assertInside(node(`variety_good_${i}`, list1), list1, 2);
  const at = (i: number) => node(`variety_good_${i}`, list1).worldPosition;
  assert.ok(at(1).x < at(2).x && at(2).x < at(3).x && Math.abs(at(1).y - at(3).y) < 1 && at(4).y < at(1).y);
  assert.equal(node("zhe_label", node("variety_good_1", list1)).getComponent("cc.Label").string, "5折");
  assert.equal(findActive(node("variety_good_2", list1), "image_zhe"), undefined);
  node("image_buy", node("variety_good_4", list1)); // bought already
  assert.equal(node("refresh_label", page).getComponent("cc.Label").string, "刷新次数:0/100");

  // the coin good costs more coins than the role has: no question, a notice
  tapCenter(node("buy_btn_3", list1));
  await shown();
  assert.ok(notices.some(n => n.endsWith("不足")), notices.join(" / "));
  assert.equal(requests.filter(r => r.cmd === 13407).length, 0);

  // the discounted diamond good: 是否购买…(拥有:0)？, then 13407 and the list again with it sold
  tapCenter(node("buy_btn_1", list1));
  await shown();
  assert.match(node("dungeon_confirm_text").getComponent("cc.Label").string, /^是否购买.+\(拥有:0\)？$/);
  tapCenter(node("ok_btn"));
  await shown();
  await shown();
  assert.deepEqual(requests.find(r => r.cmd === 13407)?.body, { order: 1, type: 4, buy_type: 1, num: 1 });
  node("image_buy", node("variety_good_1", node("item_list", page)));

  // a free refresh deals a new list
  tapCenter(node("refresh_btn", page));
  await shown();
  await shown();
  assert.ok(requests.some(r => r.cmd === 13405));
  assert.equal(findActive(node("variety_good_1", node("item_list", page)), "image_buy"), undefined);

  tapCenter(node("close_btn", page));
  await settle();
  assert.equal(findActive(canvas, "variety_store_window"), undefined);
});

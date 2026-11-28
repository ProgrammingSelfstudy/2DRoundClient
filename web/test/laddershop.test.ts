import assert from "node:assert/strict";
import { test } from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { cocosFixture, findActive } from "./fixtures/cocos.mjs";
import { decode, encode, type Msg } from "../src/proto/codec.ts";
import { recv, send } from "../src/proto/schema.ts";

const options = { engineDir: process.env.COCOS_JS_DIR, typescriptPath: process.env.COCOS_TYPESCRIPT,
  releaseDir: process.env.LADDER_SHOP_RELEASE };

test("ladder lobby exchanges weekly skin fragments, including after a lost receipt and the weekly reset", {
  skip: !options.releaseDir && "requires the Cocos bundle and ladder shop release",
}, async context => {
  const { cc, canvas, load, tapCenter, wheel, settle } = await cocosFixture({ ...options, designOrigin: true });
  const { Windows } = load("windows"), { Session } = load("shared/session"), { Store } = load("store");
  const windows = new Windows(canvas);
  const calls: Msg[] = [], toasts: string[] = [], states = new Set<(s: string) => void>();
  let points = 3000, skin = 0, bought = 0, loseReceipt = false, failRead = false;
  const conn = {
    onFrame(_cmd: number, _msg: Msg) {},
    watchState(f: (s: string) => void) { states.add(f); return () => states.delete(f); },
    push(cmd: number, m: Msg) { this.onFrame(cmd, decode(recv[cmd], encode(recv[cmd], m))); },
    assets() { this.push(10302, { lev: 55, sky_coin: points, skin_debris: skin }); },
    send(cmd: number, m: Msg) {
      if (cmd === 1197) return;
      const body = decode(send[cmd], encode(send[cmd], m));
      queueMicrotask(() => {
        switch (cmd) {
          case 24312: this.push(cmd, { code: 0 }); break;
          case 24300: this.push(cmd, {}); break;
          case 13401:
            assert.equal(body.type, 30);
            this.push(cmd, { type: 30, code: Number(!failRead), item_list: bought ? [{ item_id: 30011, ext: [{ key: 1, val: bought }] }] : [] });
            break;
          case 13402: {
            calls.push(body);
            assert.equal(body.eid, 30011);
            const count = Number(body.num);
            assert.ok(count > 0 && bought + count <= 10 && points >= 250 * count);
            points -= 250 * count;
            skin += count;
            bought += count;
            if (loseReceipt) states.forEach(f => f("closed"));
            else this.push(cmd, { eid: body.eid, type: 30, code: 1, ext: [{ key: 1, val: bought }] });
            this.assets();
            break;
          }
          default: assert.fail(`unexpected command ${cmd}`);
        }
      });
    },
  };
  const session = new Session(conn), store = new Store(session);
  conn.push(10301, { rid: 41, lev: 55 });
  conn.assets();
  conn.push(1169, { time: Date.parse("2026-11-29T20:00:00+08:00") / 1000 });
  const app = { windows, session, store, toast: (s: string) => toasts.push(s), ensureConnected: async () => {}, log: { record() {} } };
  const ladder = load("ladder").ladderFeature(app, {}, {}, () => load("cdn").loadJson("tables/arena_plus_ui.json"));
  context.after(async () => { ladder.close(); windows.destroy(); await settle(); });
  await ladder.open();
  const node = (name: string, parent = canvas) => {
    const found = findActive(parent, name);
    assert.ok(found, `expected ${name} under ${parent.name}`);
    return found;
  };
  const label = (name: string, parent = canvas) => node(name, parent).getComponent(cc.Label).string;
  const click = async (name: string, parent = canvas) => { tapCenter(node(name, parent)); await settle(); };
  const lobby = node("ladder");
  failRead = true;
  await click("btn_shop", lobby);
  const shop = node("ladder_shop"), list = node("list_panel", shop);
  assert.equal(label("empty_text", shop), "读取失败，点击重试");
  failRead = false;
  await click("empty_goods", shop);
  assert.equal(label("res_label", shop), "3,000");
  assert.equal(node("offers", shop).children.length, 11);
  const prices = [50000, 50000, 37500, 37500, 37500, 29000, 29000, 29000, 29000, 1250, 250];
  prices.forEach((price, i) => assert.equal(label("price", node("offer_" + (30001 + i), shop)), price.toLocaleString("zh-CN")));
  await click("offer_30001", shop);
  assert.equal(toasts.at(-1), "天梯积分不足");
  wheel(list, -500);
  await settle();
  const fragment = () => node("offer_30011", shop);
  assert.equal(label("name", fragment()), "皮肤碎片");
  assert.equal(label("quota", fragment()), "本周剩余 10");
  await click("offer_30011", shop);
  await click("max_btn", node("confirm_order", shop));
  assert.equal(label("total_price", node("confirm_order", shop)), "2,500");
  await click("cancel_btn", node("confirm_order", shop));
  assert.equal(calls.length, 0);
  await click("offer_30011", shop);
  assert.equal(label("total_price", node("confirm_order", shop)), "250");
  await click("ok_btn", node("confirm_order", shop));
  assert.equal(label("res_label", shop), "2,750");
  assert.equal(label("quota", fragment()), "本周剩余 9");
  await click("offer_30011", shop);
  const confirm = node("confirm_order", shop);
  await click("max_btn", confirm);
  assert.equal(label("buy_count", confirm), "9");
  assert.equal(label("total_price", confirm), "2,250");
  loseReceipt = true;
  await click("ok_btn", confirm);
  assert.match(toasts.at(-1)!, /核对余额/);
  assert.equal(label("res_label", shop), "500");
  assert.equal(label("quota", fragment()), "本周剩余 0");
  await click("offer_30011", shop);
  assert.equal(toasts.at(-1), "本周已兑完");
  assert.deepEqual(calls, [{ eid: 30011, num: 1 }, { eid: 30011, num: 9 }]);
  assert.equal(session.last.get(10302).skin_debris, 10);
  await click("close_btn", shop);
  assert.equal(label("score_label", lobby), "500");
  await click("btn_shop", lobby);
  assert.ok(node("sold", fragment()));
  bought = 0;
  conn.push(1169, { time: Date.parse("2026-11-30T00:00:00+08:00") / 1000 });
  for (let i = 0; i < 25 && label("quota", fragment()) !== "本周剩余 10"; i++) await delay(100);
  await settle();
  assert.equal(label("quota", fragment()), "本周剩余 10");
  assert.equal(findActive(fragment(), "sold"), undefined);
});

import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { decode, encode, type Msg } from "../src/proto/codec.ts";
import { recv, send } from "../src/proto/schema.ts";
import { cocosFixture, findActive } from "./fixtures/cocos.mjs";

const releaseDir = process.env.ALTAR_RELEASE;
const options = { skip: !releaseDir && "Set ALTAR_RELEASE to the altar release" };
function hero(partner_id: number, bid: number, star = 5, lev = 1, locked = false) {
  return { partner_id, bid, star, lev, power: 100, is_lock: [{ lock_type: 1, is_lock: Number(locked) }] };
}
async function altar(t: TestContext, roster: ReturnType<typeof hero>[]) {
  const { canvas, load, settle, tapCenter } = await cocosFixture({
    engineDir: process.env.COCOS_JS_DIR, typescriptPath: process.env.COCOS_TYPESCRIPT, releaseDir, designOrigin: true,
    onSpineComplete() {},
  });
  const windows = new (load("windows").Windows)(canvas);
  t.after(async () => { feature.close(); windows.destroy(); await settle(); });
  const calls: { cmd: number; body: Msg }[] = [], notices: string[] = [];
  let coin = 10, quantity = 1, denied = false;
  const sock = {
    onFrame(_cmd: number, _body: Msg) {}, watchState() { return () => {}; },
    push(cmd: number, body: Msg) { this.onFrame(cmd, decode(recv[cmd], encode(recv[cmd], body))); },
    bag() { this.push(10500, { item_list: [{ id: 90, base_id: 10001, quantity }] }); },
    send(cmd: number, arg: Msg) {
      if (cmd === 1197) return;
      const body = decode(send[cmd], encode(send[cmd], arg));
      calls.push({ cmd, body });
      queueMicrotask(() => {
        if (cmd === 11025) this.push(cmd, { num: 200, partners: roster });
        else if (cmd === 10500) this.bag();
        else if (cmd === 11213) this.push(cmd, { info: [40, 41].map((id, type) => ({ type, formation_type: 1, pos_info: [{ pos: 1, id }] })) });
        else if (cmd === 23214) this.push(cmd, { partner_id: 42, new_partner_bid: 20502, partner_ids: [] });
        else if (cmd === 11075) this.push(cmd, denied ? { code: 0, msg: "英雄已锁定", list: [] } :
          { code: 1, list: [{ id: 1, num: 100 }, { id: 10001, num: 2 }] });
        else if (cmd === 11076) {
          const ids = new Set((body.list as Msg[]).map(row => Number(row.partner_id)));
          roster = roster.filter(h => !ids.has(h.partner_id));
          coin += 100; quantity += 2;
          this.push(10302, { coin: String(coin) }); this.bag();
          this.push(cmd, { code: 1, msg: "献祭成功", list: body.list });
        } else if (cmd === 11005) {
          const ids = new Set([...(body.expend1 as Msg[]), ...(body.expend2 as Msg[])].map(row => Number(row.partner_id)));
          roster = roster.filter(h => !ids.has(h.partner_id)).map(h => h.partner_id === body.partner_id ? { ...h, star: h.star + 1 } : h);
          this.push(cmd, { result: 1, msg: "融合成功" });
        } else assert.fail("Unexpected command " + cmd);
      });
    },
  };
  const session = new (load("shared/session").Session)(sock), store = new (load("store").Store)(session);
  const inspected: number[][] = [];
  const feature = load("altar").altarFeature({ session, store, windows, ensureConnected: async () => {},
    toast: (s: string) => notices.push(s), log: { record() {} } }, async (bid: number, star: number) => inspected.push([bid, star]), () => {});
  await feature.open();
  const get = (name: string, scope = canvas) => findActive(scope, name);
  const node = (name: string, scope = canvas) => { const n = get(name, scope); assert.ok(n, name + " missing: " + notices.join(", ")); return n; };
  const click = async (name: string, scope = canvas) => { tapCenter(node(name, scope)); await settle(); };
  const label = (name: string, scope = canvas) => node(name, scope).getComponent("cc.Label").string;
  const sent = (cmd: number) => calls.filter(row => row.cmd === cmd).map(row => row.body);
  async function until(check: () => unknown) {
    for (let i = 0; i < 160 && !check(); i++) { await delay(25); await settle(); }
    assert.ok(check(), "Timed out: " + notices.join(", "));
  }
  return { feature, store, inspected, node, get, click, label, sent, until, notices, deny: (on: boolean) => { denied = on; } };
}

test("altar fusion selects an owned main hero, separates material slots and updates the roster once", options, async t => {
  const { store, inspected, node, get, click, label, sent, until } = await altar(t, [
    hero(11, 10501, 5, 30), hero(12, 10501), ...[13, 14, 15, 16, 40].map(id => hero(id, 10502)),
  ]);
  assert.equal(label("title", node("tab_btn_1")), "融合");
  assert.equal(label("title", node("tab_btn_2")), "献祭");
  assert.ok(!get("hero_sacrifice_panel"));
  await click("altar_recipe_10501_6");
  assert.equal(label("attr_label1"), "4581");
  assert.equal(label("attr_label2"), "28867");
  assert.equal(label("count", node("altar_slot_0")), "1/1");
  await click("look_btn");
  assert.deepEqual(inspected, [[10501, 6]]);
  await click("altar_slot_1");
  await until(() => get("hero_growth_dialog"));
  await click("right_btn");
  await click("synthesis_btn");
  await until(() => store.heroes.some((h: Msg) => h.partner_id === 11 && h.star === 6));
  assert.deepEqual(sent(11005), [{ partner_id: 11, expend1: [{ partner_id: 12 }],
    expend2: [13, 14, 15, 16].map(partner_id => ({ partner_id })), item_expend: [] }]);
  assert.deepEqual(store.heroes.map((h: Msg) => h.partner_id), [11, 40]);
  await click("synthesis_btn");
  assert.equal(sent(11005).length, 1);
});

test("ten-star fusion shows its breakthrough card fee and checks the available balance", options, async t => {
  const { click, label, notices, sent } = await altar(t, [
    hero(7, 50515, 9), hero(8, 50515), hero(9, 50515), hero(10, 50501, 6), hero(11, 10501, 9),
  ]);
  await click("altar_recipe_50515_10");
  assert.equal(label("fusion_cost"), "突破卡 × 10000");
  await click("synthesis_btn");
  assert.equal(notices.at(-1), "突破卡不足");
  assert.equal(sent(11005).length, 0);
});

test("altar sacrifice caps quick selection, excludes protected heroes and resets selection on camp changes", options, async t => {
  const fodder = Array.from({ length: 102 }, (_, i) => hero(i + 100, 10301, 3));
  const { node, get, click, label, sent, until, notices } = await altar(t, [hero(11, 10501), hero(21, 20401, 4),
    hero(22, 20401, 4, 1, true), ...[40, 41, 42].map(id => hero(id, 20401, 4)), ...fodder]);
  await click("tab_btn_2");
  await click("putin_btn");
  assert.equal(label("lab_put_count"), "已放入英雄:100/100");
  await click("look_btn");
  await until(() => get("hero_reset_return_panel"));
  assert.equal((sent(11075)[0].list as Msg[]).length, 100);
  await click("confirm_btn", node("hero_reset_return_panel"));
  await click("camp_btn2");
  assert.equal(label("lab_put_count"), "已放入英雄:0/100");
  await click("putin_btn");
  assert.match(notices.at(-1)!, /1~3星/);
  await click("res_btn_4");
  await click("putin_btn");
  assert.equal(label("lab_put_count"), "已放入英雄:1/100");
  await click("altar_offer_22");
  assert.match(notices.at(-1)!, /已锁定/);
  for (const id of [40, 41, 42]) {
    await click("altar_offer_" + id);
    assert.match(notices.at(-1)!, /使用中/);
  }
  await click("cancel_btn");
  assert.equal(label("lab_put_count"), "已放入英雄:0/100");
  assert.equal(sent(11076).length, 0);
});

test("sacrifice requires an accepted server preview and explicit high-star confirmation, then reconciles balances and bag", options, async t => {
  const { store, node, get, click, label, sent, until, deny, notices } = await altar(t, [hero(18, 20501, 5, 30)]);
  await click("tab_btn_2");
  await click("altar_offer_18");
  deny(true);
  await click("disband_btn");
  assert.equal(notices.at(-1), "英雄已锁定");
  assert.ok(!get("hero_reset_offer_panel"));
  deny(false);
  await click("look_btn");
  await until(() => get("hero_reset_return_panel"));
  node("reward_10001"); node("reward_1");
  await click("close_btn", node("hero_reset_return_panel"));
  await click("disband_btn");
  await until(() => get("hero_reset_offer_panel"));
  await click("cancel_btn", node("hero_reset_offer_panel"));
  assert.equal(sent(11076).length, 0);
  await click("disband_btn");
  await until(() => get("hero_reset_offer_panel"));
  await click("confirm_btn", node("hero_reset_offer_panel"));
  await until(() => get("common_alert"));
  assert.match(label("dungeon_confirm_text"), /5星或以上/);
  await click("cancel_btn", node("common_alert"));
  assert.equal(sent(11076).length, 0);
  await click("disband_btn");
  await until(() => get("hero_reset_offer_panel"));
  await click("confirm_btn", node("hero_reset_offer_panel"));
  await until(() => get("common_alert"));
  await click("ok_btn", node("common_alert"));
  await click("disband_btn");
  await until(() => !get("altar_offer_18"));
  assert.deepEqual(sent(11076), [{ list: [{ partner_id: 18 }] }]);
  assert.deepEqual(sent(11075).at(-1), sent(11076)[0]);
  assert.equal(store.assets.coin, 110);
  assert.equal(store.items.find((i: Msg) => i.base_id === 10001).quantity, 3);
  assert.equal(label("lab_put_count"), "已放入英雄:0/100");
});

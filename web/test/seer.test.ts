import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { decode, encode, type Msg } from "../src/proto/codec.ts";
import { recv, send } from "../src/proto/schema.ts";
import { cocosFixture, findActive } from "./fixtures/cocos.mjs";

const releaseDir = process.env.SEER_RELEASE;
const options = { skip: !releaseDir && "Set SEER_RELEASE to the seer palace release" };

async function palace(t: TestContext) {
  let completeCast: (() => void) | undefined;
  const { canvas, load, tapCenter, tapAt, settle } = await cocosFixture({
    engineDir: process.env.COCOS_JS_DIR, typescriptPath: process.env.COCOS_TYPESCRIPT, releaseDir, designOrigin: true,
    onSpineComplete(node, listener) { if (node.name === "seer_cast") completeCast = listener; },
  });
  const windows = new (load("windows").Windows)(canvas);
  t.after(async () => { windows.destroy(); await settle(); });
  const requests: { cmd: number; body: Msg }[] = [], notices: string[] = [], shops: string[] = [];
  const hero = (partner_id: number, bid: number, star = 5) => ({ partner_id, bid, star, lev: 30, power: 2000 });
  let heroes = [hero(11, 10501), hero(12, 20501), hero(13, 30501), hero(14, 40501), hero(15, 10401, 4), hero(16, 10501, 6)];
  let pending = 0, cards = 0, crystals = 0, essence = 0, points = 7, level = 20;
  const sock = {
    onFrame(_cmd: number, _msg: Msg) {},
    watchState() { return () => {}; },
    push(cmd: number, msg: Msg) { this.onFrame(cmd, decode(recv[cmd], encode(recv[cmd], msg))); },
    balances() {
      this.push(10302, { lev: level, predict_point: cards, recruithigh_hero: points });
      this.push(10500, { item_list: [{ id: 1, base_id: 14001, quantity: crystals }, { id: 2, base_id: 14002, quantity: essence }] });
    },
    send(cmd: number, data: Msg) {
      if (cmd === 1197) return;
      const body = decode(send[cmd], encode(send[cmd], data));
      requests.push({ cmd, body });
      queueMicrotask(() => {
        switch (cmd) {
          case 23234:
            this.push(23235, { flag: 1 }); this.push(cmd, { flag: 1 }); break;
          case 23213: {
            const group = Number(body.group_id);
            if (group >= 10000) cards -= group >= 40000 ? 2000 : 1000;
            else { crystals--; essence += 30; points++; cards += 50; }
            this.push(cmd, { group_id: group, rewards: [{ base_id: 24900, num: 50 }] });
            this.balances();
            break;
          }
          case 11025: this.push(cmd, { num: 100, partners: heroes }); break;
          case 23214: this.info(); break;
          case 23215: {
            const id = Number(body.partner_id);
            if (body.action === 1) { pending = id; essence -= 100; this.balances(); }
            else {
              assert.equal(id, pending);
              if (body.action === 2) heroes = heroes.map(h => h.partner_id === id ? hero(21, 10502) : h);
              pending = 0;
            }
            this.info();
            this.push(cmd, { code: 1, msg: "" });
            break;
          }
          default: assert.fail(`Unexpected protocol ${cmd}`);
        }
      });
    },
    info() { this.push(23214, { partner_id: pending, new_partner_bid: pending ? 10502 : 0, partner_ids: [{ id: 12 }] }); },
  };
  const session = new (load("shared/session").Session)(sock);
  const store = new (load("store").Store)(session);
  const feature = load("seerpalace").seerFeature({ session, store, windows, ensureConnected: async () => {},
    toast: (message: string) => notices.push(message), log: { record() {} } },
    () => shops.push("prestige"), () => shops.push("privilege"));
  function role(lev: number, vip: number) { level = lev; sock.push(10301, { lev, vip_lev: vip, rid: 1, srv_id: "s1" }); }
  function funds(crystal: number, essences: number, score: number) {
    crystals = crystal; essence = essences; cards = score; sock.balances();
  }
  role(20, 0);
  funds(0, 0, 0);
  const lookup = (name: string, root = canvas) => findActive(root, name);
  const node = (name: string, root = canvas) => {
    const found = lookup(name, root);
    assert.ok(found, `${name} missing (${notices.join(" / ")})`);
    return found;
  };
  const waitFor = async (name: string) => {
    for (let i = 0; i < 100 && !lookup(name); ++i) { await delay(20); await settle(); }
    return node(name);
  };
  const click = async (name: string, root = canvas) => { tapCenter(node(name, root)); await settle(); };
  const label = (name: string, root = canvas) => node(name, root).getComponent("cc.Label").string;
  const sent = (cmd: number) => requests.filter(r => r.cmd === cmd).map(r => r.body);
  return { feature, role, funds, notices, shops, sent, lookup, node, label, click, waitFor, tapAt, settle, load,
    finishAnimation() { assert.ok(completeCast, "the cast must be playing"); completeCast(); completeCast = undefined; } };
}

test("伟大召唤处 gates entry, shows balances and book odds, then grants one reward after the summon animation", options, async t => {
  const { feature, role, funds, notices, shops, sent, lookup, node, label, click, waitFor, tapAt, settle, load, finishAnimation } = await palace(t);
  role(19, 0);
  feature.open();
  await settle();
  assert.equal(notices.at(-1), "20级开启伟大召唤处");
  assert.ok(!lookup("seerpalace_main_window"));
  role(20, 0);
  feature.open();
  const fourthBook = await waitFor("seer_book_4");
  assert.equal(sent(23234).length, 1);
  assert.equal(label("title", node("tab_btn_1")), "伟大召唤处");
  assert.equal(label("title", node("tab_btn_2")), "英雄转换");
  await click("btn_shop"); await click("btn_gift");
  assert.deepEqual(shops, ["prestige", "privilege"]);
  await click("btn_summon");
  assert.equal(notices.at(-1), "请先选择一种卡牌");
  const book = node("seer_book_2");
  await click("check_layer", book);
  const art = await load("cdn").loadJson("tables/seerpalace_ui.json");
  await waitFor(`prize_${art.awards["1000"][1].items.at(-1)[0]}`);
  assert.ok(node("pool_5").worldPosition.y > node("pool_4").worldPosition.y);
  for (const pool of art.awards["1000"]) {
    assert.equal(label(`pool_${pool.star}`), pool.desc);
    for (const [bid, , chance] of pool.items) assert.equal(label("odds", node(`prize_${bid}`)), `${chance}%`);
  }
  tapAt(10, 10);
  await settle();
  assert.ok(!lookup("seerpalace_preview_window"));
  await click("summon_layer", book);
  assert.equal(node("summon_layer", book).position.y, 30);
  assert.equal(node("summon_layer", fourthBook).position.y, 0);
  await click("btn_summon");
  assert.match(notices.at(-1)!, /不足$/);
  assert.deepEqual(sent(23213), []);
  funds(2, 8, 70);
  assert.deepEqual([1, 2, 3].map(i => label("score_label", node(`score_bg_${i}`))), ["2", "8", "7"]);
  assert.equal(label("label", node("btn_score_summons")), "70");
  await click("btn_summon");
  await click("btn_summon");
  assert.deepEqual(sent(23213), []);
  finishAnimation();
  await waitFor("item_exhibition_view");
  assert.deepEqual(sent(23213), [{ group_id: 1000 }]);
  node("reward_24900");
  assert.equal(label("score_label", node("score_bg_1")), "1");
  await click("confirm_btn");
  await click("btn_summon");
  await click("close_btn");
  await settle();
  assert.equal(sent(23213).length, 1);
  assert.ok(!lookup("seerpalace_main_window"));
});

test("星象占卜 enforces VIP5 and spends the selected card's 10302 balance", options, async t => {
  const { feature, role, funds, notices, sent, node, label, click, waitFor } = await palace(t);
  feature.open();
  await waitFor("seer_book_4");
  await click("btn_score_summons");
  await waitFor("seer_star_5");
  assert.deepEqual([1, 2, 3, 4, 5].map(i => label("label", node(`seer_star_${i}`))), ["1000", "1000", "1000", "2000", "2000"]);
  await click("container", node("seer_star_4"));
  assert.equal(notices.at(-1), "VIP5方可召唤");
  role(20, 5); funds(0, 0, 1999);
  await click("container", node("seer_star_4"));
  assert.match(notices.at(-1)!, /不足$/);
  assert.deepEqual(sent(23213), []);
  funds(0, 0, 2000);
  await click("container", node("seer_star_4"));
  node("select", node("seer_star_4"));
  await click("summon_btn");
  await waitFor("item_exhibition_view");
  assert.deepEqual(sent(23213), [{ group_id: 40000 }]);
  await click("confirm_btn");
  assert.equal(label("label", node("score_panel")), "0");
  await click("summon_btn");
  assert.equal(sent(23213).length, 1);
});

test("英雄转换 filters camps and exactly five stars, restores pending pairs, and cancels or saves with 23215", options, async t => {
  const { feature, funds, notices, sent, lookup, node, label, click, waitFor, tapAt, settle } = await palace(t);
  feature.open(2);
  await waitFor("seer_hero_11");
  for (const id of [11, 12, 13]) node(`seer_hero_${id}`);
  for (const id of [14, 15, 16]) assert.ok(!lookup(`seer_hero_${id}`), `unexpected hero ${id}`);
  await click("camp_btn_3");
  assert.ok(!lookup("seer_hero_11"));
  await click("seer_hero_12");
  assert.equal(notices.at(-1), "该英雄已锁定");
  await click("camp_btn_2");
  await click("seer_hero_11");
  await click("change_btn");
  assert.match(notices.at(-1)!, /不足$/);
  assert.deepEqual(sent(23215), []);
  funds(0, 200, 0);
  await click("change_btn");
  await waitFor("dungeon_confirm_text");
  tapAt(10, 10);
  await settle();
  assert.ok(!lookup("dungeon_confirm_text"));
  assert.deepEqual(sent(23215), []);
  for (const action of [0, 2]) {
    await click("change_btn");
    assert.match(label("dungeon_confirm_text"), /100/);
    assert.equal(sent(23215).length, action === 0 ? 0 : 2);
    await click("ok_btn");
    await waitFor("save_btn");
    feature.close();
    feature.open(2);
    await waitFor("save_btn");
    const name = (side: string) => label("label", node("seer_name", node(side)));
    assert.deepEqual([name("left_panel"), name("right_panel")], ["幽冥公主", "艾斯"]);
    node("seer_model", node("left_panel")); node("seer_model", node("right_panel"));
    await click(action === 0 ? "cancel_btn" : "save_btn");
    await waitFor(action === 0 ? "seer_hero_11" : "seer_hero_21");
    await settle();
    if (action === 0) await click("seer_hero_11");
  }
  assert.ok(sent(23214).length > 0);
  assert.deepEqual(sent(23215), [1, 0, 1, 2].map(action => ({ partner_id: 11, action })));
  assert.ok(!lookup("seer_hero_11"));
});

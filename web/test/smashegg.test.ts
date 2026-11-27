import assert from "node:assert/strict";
import { test } from "node:test";
import { decode, encode, type Msg } from "../src/proto/codec.ts";
import { recv, send } from "../src/proto/schema.ts";
import { cocosFixture, findActive } from "./fixtures/cocos.mjs";

const releaseDir = process.env.SMASHEGG_RELEASE;

test("砸金蛋 uses its own 历练 card and preserves purchases, reveals, and original viewport bounds", {
  skip: !releaseDir && "requires the egg overlay and Cocos fixture",
}, async context => {
  const { canvas, cc, load, tapCenter, settle, assertInside, wheel } = await cocosFixture({
    engineDir: process.env.COCOS_JS_DIR, typescriptPath: process.env.COCOS_TYPESCRIPT, releaseDir, designOrigin: true,
  });
  const windows = new (load("windows").Windows)(canvas);
  context.after(async () => { windows.destroy(); await settle(); });
  const requests: number[] = [], notices: string[] = [];
  const rewardIds = [99956, 22, 10410, 10001, 10003, 10412];
  const recorded = Array.from({ length: 30 }, (_, index) => ({ role_name: `船长${index + 1}`, bid: 29, num: 1 }));
  const epoch = 1795400000;
  let level = 9, free = 1, gold = 1000000, hammers = 5, lucky = 0, best = 1;
  const opened = new Set<number>();
  const sock = {
    onFrame(_cmd: number, _msg: Msg) {},
    watchState() { return () => {}; },
    push(cmd: number, msg: Msg) { this.onFrame(cmd, decode(recv[cmd], encode(recv[cmd], msg))); },
    wallet() {
      this.push(10302, { lev: level, gold: String(gold) });
      this.push(10500, { volume: 100, item_list: hammers ? [{ id: 1, base_id: 37004, pos: 1, quantity: hammers }] : [] });
    },
    info() {
      this.push(16680, { lucky, free_num: free, endtime: epoch + 7 * 86400, egg_status: rewardIds.map((item_id, index) => {
        const pos = index + 1, open = opened.has(pos);
        return { pos, type: pos === best ? 2 : 1, status: Number(open), show_reward: open ? [{ item_id, num: 1 }] : [] };
      }) });
    },
    send(cmd: number, data: Msg) {
      if (cmd === 1197) return;
      const body = decode(send[cmd], encode(send[cmd], data));
      requests.push(cmd);
      queueMicrotask(() => {
        switch (cmd) {
          case 16680: this.info(); return;
          case 16681:
            if (free) free--;
            else gold -= 500000;
            opened.clear(); this.wallet(); this.push(cmd, { code: 1 }); this.info(); return;
          case 16682:
          case 16683: {
            const targets = cmd === 16682 ? [Number(body.pos)] : rewardIds.map((_, index) => index + 1).filter(pos => !opened.has(pos));
            assert.ok(hammers >= targets.length);
            targets.forEach(pos => { assert.ok(!opened.has(pos)); opened.add(pos); });
            hammers -= targets.length;
            lucky += targets.length;
            this.wallet(); this.push(cmd, { code: 1 }); this.info();
            if (opened.size === 6) { opened.clear(); best = 0; this.info(); }
            return;
          }
          case 16684:
            assert.equal(body.num, 2);
            hammers += Number(body.num); gold -= Number(body.num) * 200;
            this.wallet(); this.push(cmd, { code: 1 }); return;
          case 16685:
            assert.ok(body.type === 1 || body.type === 2);
            this.push(cmd, { type: body.type, log_list: recorded }); return;
          default: assert.fail(`Unexpected protocol ${cmd}`);
        }
      });
    },
  };
  const session = new (load("shared/session").Session)(sock);
  const store = new (load("store").Store)(session);
  sock.push(1169, { time: epoch });
  sock.wallet();
  const feature = load("dailydungeons").dailyDungeonFeature({ session, store, windows, ensureConnected: async () => {},
    toast: (message: string) => notices.push(message), log: { record() {} } });
  const node = (name: string, root = canvas) => {
    const found = findActive(root, name);
    assert.ok(found, `${name} not visible: ${notices.join(" / ")} (${requests.join(", ")})`);
    return found;
  };
  const click = async (name: string, root = canvas) => { tapCenter(node(name, root)); await settle(); };
  const text = (name: string, root = canvas) => node(name, root).getComponent(cc.Label).string;
  const choose = (accept: boolean) => click(accept ? "ok_btn" : "cancel_btn", node("common_alert"));

  assert.equal(load("polishnav").entryId("砸金蛋"), "smashegg");
  await feature.open("smashegg");
  assert.deepEqual(requests, []);
  assert.equal(notices.at(-1), "10级开启砸金蛋");
  level = 20;
  sock.wallet();
  const menu = node("scoreView", node("esercise_window"));
  wheel(menu, -100000);
  assertInside(node("training_entry_smashegg", menu), menu);
  // with the sky island card (the release has its table) the list ends one card later
  const sky = findActive(menu, "adventure_entry");
  if (sky) assertInside(sky, menu);
  wheel(menu, sky ? 100 + 214 * 658 / 687 + 20 : 100);
  assertInside(node("training_entry_practisetower", menu), menu);
  wheel(menu, -100000);
  await click("training_entry_smashegg", menu);
  const board = node("action_smash_egg_panel"), body = node("main_container", board);
  for (const pos of [1, 2, 3, 4, 5, 6]) {
    const slot = node(`smashegg_slot_${pos}`, body);
    assertInside(slot, body);
    assertInside(node("egg_sprite", slot), slot);
  }
  const prizes = node("award_list", body);
  for (const bid of [99956, 39528, 39527, 641236]) assertInside(node(`reward_${bid}`, prizes), prizes);
  assertInside(node("refresh_time", body), body);
  assertInside(node("smashegg_close", board), windows.layer("popup"));
  assert.equal(text("item_num_txt", body), "5");
  assert.match(text("refresh_time", body), /^(?:6|7)天/);
  await click("reward_99956", prizes);
  const rewardTip = node("inventory_dialog");
  await click("close_btn", rewardTip);
  await click("btn_rule", body);
  assert.equal(node("rule_text").getComponent(cc.RichText).handleTouchEvent, false);
  await click("block", node("dungeon_rule_tip"));

  await click("refresh_btn", body);
  assert.match(text("dungeon_confirm_text"), /免费.*极品/s);
  await choose(true);
  assert.equal(gold, 1000000);
  assert.match(text("smashegg_refresh_cost", body), /500,000/);
  await click("refresh_btn", body);
  assert.match(text("dungeon_confirm_text"), /500,000钻石/);
  await choose(false);
  assert.equal(requests.filter(cmd => cmd === 16681).length, 1);
  await click("refresh_btn", body);
  await choose(true);
  assert.equal(store.assets.gold, 500000);

  await click("add_item_btn", body);
  const buy = node("smashegg_hammer_buy");
  const buyBody = node("main_container", buy);
  assertInside(node("plus_btn", buy), buyBody);
  assertInside(node("ok_btn", buy), buyBody);
  await click("plus_btn", buy);
  assert.equal(text("total_price", buy), "400");
  await click("ok_btn", buy);
  assert.match(text("dungeon_confirm_text"), /400钻石.*10,000/s);
  await choose(true);
  assert.equal(text("item_num_txt", body), "7");
  assert.equal(store.assets.gold, 499600);

  await click("smash_all_btn", body);
  assert.match(text("dungeon_confirm_text"), /×6/);
  await choose(true);
  const winnings = node("item_exhibition_view"), rewards = node("reward_viewport", winnings);
  assertInside(node("reward_99956", rewards), rewards);
  wheel(rewards, -100000);
  assertInside(node("reward_name", node("reward_10412", rewards)), rewards);
  assert.equal(text("item_num_txt", body), "1");
  await click("confirm_btn", winnings);
  assert.equal(text("smashegg_all_cost", body), "消耗小金锤 ×6");
  await click("smashegg_slot_1", body);
  await click("confirm_btn", node("item_exhibition_view"));
  assert.equal(text("smashegg_all_cost", body), "消耗小金锤 ×5");
  await click("smashegg_slot_2", body);
  assert.match(notices.at(-1) ?? "", /小金锤数量不足/);
  assert.equal(requests.filter(cmd => cmd === 16682).length, 1);

  const recent = node("record_list", body);
  assertInside(node("egg_record_1", recent), recent);
  wheel(recent, -100000);
  assertInside(node("egg_record_30", recent), recent);
  await click("record_more", body);
  const records = node("action_dial_record_window");
  for (const name of ["my_record_list", "all_record_list"]) {
    const list = node(name, records);
    assertInside(node("egg_record_text", node("egg_record_1", list)), list);
    wheel(list, -100000);
    assertInside(node("egg_record_text", node("egg_record_30", list)), list);
  }
  await click("close_btn", records);
  await click("smashegg_close", board);
  assert.equal(findActive(canvas, "action_smash_egg_panel"), undefined);
  assert.equal(requests.filter(cmd => cmd === 16683).length, 1);
});

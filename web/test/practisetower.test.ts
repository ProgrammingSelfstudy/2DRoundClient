import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { entryId } from "../../mini/assets/scripts/polishnav.ts";
import {
  PRACTISE_ART, practiseEnded, practiseFloorStatus, practisePurchaseBlock, readPractiseResult, readPractiseTower,
  type PractiseTowerArt,
} from "../../mini/assets/scripts/practisetowerrules.ts";
import { decode, encode, type Msg } from "../src/proto/codec.ts";
import { recv, send } from "../src/proto/schema.ts";
import { cocosFixture, findActive } from "./fixtures/cocos.mjs";

const options = {
  engineDir: process.env.COCOS_JS_DIR,
  typescriptPath: process.env.COCOS_TYPESCRIPT,
  releaseDir: process.env.PRACTISE_TOWER_RELEASE,
};
const wire = (cmd: number, body: Msg) => decode(recv[cmd], encode(recv[cmd], body));
const ends = Math.floor(Date.now() / 1000) + 604800;
const player = { rid: 80, srv_id: "symlf_1", name: "索隆", lev: 36, face_id: 70501 };

test("practise tower uses the original result, rank, count and floor fields", () => {
  assert.equal(entryId("修炼塔"), "practisetower");
  assert.equal(entryId("兔丼监狱"), "practisetower");
  assert.equal(entryId("海底监狱"), "tower");
  const state = readPractiseTower(wire(29100, { flag: 1, id: 15, time: 1, last_buy_time: 4,
    radio: 60, last_unixtime: ends, role_rank: 2, is_recombat: 1 }));
  assert.deepEqual(state, { cleared: 15, attempts: 1, buys: 4, hp: 60, ends, rank: 2, canRetry: true });
  assert.deepEqual([14, 15, 16, 17, 18].map(id => practiseFloorStatus(id, state.cleared)),
    ["cleared", "cleared", "current", "next", "locked"]);
  assert.equal(practiseEnded(state, ends), true);
  const prices = { maxAttempts: 8, buy: [3, 100] } as PractiseTowerArt;
  assert.equal(practisePurchaseBlock(state, prices, 100), "");
  assert.equal(practisePurchaseBlock(state, prices, 99), "钻石不足");
  assert.equal(practisePurchaseBlock({ ...state, buys: 0 }, prices, 1000), "购买次数已达上限");
  assert.equal(practisePurchaseBlock({ ...state, attempts: 8 }, prices, 1000), "购买次数已达上限");
  assert.equal(practisePurchaseBlock({ ...state, ends: 1 }, prices, 1000), "当前活动已结束");
  const result = { number: 16, all_dps: 1250, last_anew_times: 13 };
  assert.deepEqual(readPractiseResult(wire(29102, { ...result, flag: 2 })),
    { won: false, floor: 16, damage: 1250, retries: 13, rewards: [] });
  assert.deepEqual(readPractiseResult(wire(29102, { ...result, flag: 1, reward: [{ base_id: 3, num: 50 }] })),
    { won: true, floor: 16, damage: 1250, retries: 13, rewards: [[3, 50]] });
});

test("the original practise tower overlay matches the server's floor rewards and constants", {
  skip: !(options.releaseDir && process.env.CAPTURES) && "requires PRACTISE_TOWER_RELEASE and CAPTURES",
}, () => {
  const release = options.releaseDir!;
  const { files } = JSON.parse(readFileSync(join(release, "manifest.web.json"), "utf8"));
  const { hash, ext } = files[PRACTISE_ART];
  const art: PractiseTowerArt = JSON.parse(readFileSync(join(release, "f", hash.slice(0, 2), `${hash}.${ext}`), "utf8"));
  const server = JSON.parse(readFileSync(join(process.env.CAPTURES!, "../../internal/game/data/practise_tower.json"), "utf8"));
  assert.equal(art.floors.length, 40);
  assert.deepEqual(art.floors.map(({ id, power, rewards }) => ({ id, power, reward: rewards })), server.floors);
  assert.deepEqual(art.specialFloors, server.const.special_floor);
  assert.deepEqual([art.buy], server.const.holiday_practise_tower_buy_loss);
  assert.equal(art.free, server.const.holiday_practise_tower_free_time);
  assert.equal(art.maxAttempts, server.const.holiday_practise_tower_max_buy_time);
  assert.ok(art.floors.every(floor => files[`spine/hero/${floor.model}/show.json`]));
  assert.equal(art.rankRewards.length, 8);
  assert.equal(art.map, 11007);
});

test("Cocos clicks the holiday entry, buys a fight, rolls back a loss, then clears and opens rank rewards", {
  skip: !options.releaseDir && "requires the Cocos 3.8.8 bundle, TypeScript, and practise tower release",
}, async t => {
  assert.ok(options.engineDir && options.typescriptPath, "Set COCOS_JS_DIR and COCOS_TYPESCRIPT");
  const low = { partner_id: 160, bid: 10401, lev: 27, star: 4, power: 9000 };
  const hero = { partner_id: 161, bid: 70501, lev: 34, star: 6, power: 18000 };
  const heroes = [low, hero, { partner_id: 162, bid: 20504, lev: 19, star: 5, power: 6000 }];
  const enemy = { pos: 18, group: 2, object_type: 3, object_bid: 502306, object_name: "兔丼狱卒", hp: 350n, hp_max: 10000n };
  const actor = { pos: 6, group: 1, owner_id: player.rid, owner_srv_id: player.srv_id, object_type: 2,
    object_id: hero.partner_id, object_bid: hero.bid, object_name: "索隆(和之国)", star: hero.star, lev: hero.lev, hp: 2800n, hp_max: 2800n };
  const plays: { map: number; enemyHP: bigint }[] = [];
  const { cc, canvas, load, tapCenter, wheel, settle, bounds, assertInside, setVisibleHeight } = await cocosFixture({
    ...options, designOrigin: true,
    battleScene(engine, parent, mode, units) {
      assert.equal(mode, "battle");
      assert.equal(units[502306][0], "H_taotu");
      const root = new engine.Node("fixture_practise_battle");
      root.layer = parent.layer;
      root.active = false;
      parent.addChild(root);
      return {
        root, stop() {},
        show(on: boolean) { root.active = on; },
        async start(opening: Msg, map: number) {
          assert.equal(opening.combat_type, 43);
          assert.deepEqual(opening.extra_args, [{ param: 1 }]);
          const objects = opening.objects as Msg[];
          assert.equal(objects[0].object_id, hero.partner_id);
          assert.equal(objects[0].star, 6);
          assert.equal(objects[1].object_bid, 502306);
          plays.push({ map, enemyHP: objects[1].hp as bigint });
        },
        async play(rows: Msg[]) { assert.equal((rows[0].effect_play as Msg[])[0].hp_changed, -140); },
        round(round: number) { assert.equal(round, 1); },
      };
    },
  });
  const { enterCity } = load("game"), { Store } = load("store");
  const { Windows } = load("windows"), { Session } = load("shared/session");
  const windows = new Windows(canvas);
  t.after(async () => { windows.destroy(); await settle(); });
  const requests: { cmd: number; body: Msg }[] = [], toasts: string[] = [];
  const count = (cmd: number) => requests.filter(row => row.cmd === cmd).length;
  let cleared = 0, attempts = 0, buys = 4, hp = 100, gold = 200, retries = 15, combats = 0;
  let saved: Msg = { type: 39, formation_type: 1, hallows_id: 90, pos_info: [{ pos: 1, id: low.partner_id }, { pos: 3, id: hero.partner_id }] };
  const rank = () => ({ ...player, val: cleared, rank: 1, unixtime: ends - 604800, power: hero.power });
  const info = () => ({ flag: 1, id: cleared, time: attempts, last_buy_time: buys, radio: hp,
    last_unixtime: ends, practise_role_rank: cleared ? [rank()] : [], role_rank: cleared, is_recombat: Number(combats === 1 && hp === 60) });
  const socket = {
    onFrame(_cmd: number, _msg: Msg) {},
    watchState() { return () => {}; },
    push(cmd: number, body: Msg) { this.onFrame(cmd, wire(cmd, body)); },
    send(cmd: number, payload: Msg) {
      if (cmd === 1197) return;
      const body = decode(send[cmd], encode(send[cmd], payload));
      requests.push({ cmd, body });
      queueMicrotask(() => {
        const answer = (reply: Msg) => this.push(cmd, reply);
        switch (cmd) {
          case 11025: answer({ num: 50, partners: heroes }); return;
          case 11211: assert.deepEqual(body, { type: 39 }); answer(saved); return;
          case 11212:
            assert.deepEqual(body, { type: 39, formation_type: 1, hallows_id: 0, pos_info: [{ pos: 3, id: hero.partner_id }] });
            saved = body; answer({ code: 1 }); return;
          case 29100: answer(info()); return;
          case 29104:
            gold -= 100; buys--; attempts++;
            answer({ flag: 1, msg: "购买成功" });
            this.push(10302, { lev: player.lev, gold: String(gold) });
            this.push(29100, info()); return;
          case 29103:
            assert.equal(hp, 60);
            hp = 100; attempts++; retries--;
            answer({ flag: 1, msg: "重置成功" });
            this.push(29100, info()); return;
          case 29101:
            assert.deepEqual(body, { id: 1, formation_type: 1, hallows_id: 0, pos_info: saved.pos_info });
            assert.ok(attempts > 0);
            combats++;
            answer({ flag: 1 });
            this.push(20027, { combat_type: 43, formation: [{ group: 1, formation_type: 1 }, { group: 2, formation_type: 1 }],
              objects: [actor, enemy], current_wave: 1, total_wave: 1, a_object_num: 1, play_speed: 1, extra_args: [{ param: 1 }],
              target_role_name: enemy.object_name, actor_role_name: player.name }); return;
          case 20001:
            answer({ code: 1 });
            this.push(20002, { action_count: 1, pos: actor.pos, combat_type: 43, all_alive: [{ pos: actor.pos }, { pos: enemy.pos }] }); return;
          case 20019:
            this.push(20004, { skill_plays: [{ order: 1, actor: actor.pos, target: enemy.pos, skill_bid: 200001,
              effect_play: [{ order: 1, actor: actor.pos, target: enemy.pos, hp_changed: -140, hp: 210n, is_hit: 1 }] }] }); return;
          case 20005: {
            const won = combats > 1;
            const stats = [{ type: 1, partner_hurts: [{ rid: player.rid, srvid: player.srv_id, id: hero.partner_id,
              bid: hero.bid, star: hero.star, lev: hero.lev, dps: 140, be_hurt: 281 }] }];
            this.push(29102, { flag: won ? 1 : 2, number: 1, all_dps: 140, hurt_statistics: stats, last_anew_times: retries,
              target_role_name: enemy.object_name, reward: won ? [{ base_id: 10403, num: 1 }] : [] });
            attempts--;
            hp = won ? 100 : 60;
            if (won) {
              cleared = 1;
              this.push(10500, { item_list: [{ storage: 1, id: 102, base_id: 10403, quantity: 1, bind: 1, pos: 1 }] });
            }
            this.push(29100, info()); return;
          }
          case 29105:
            answer({ flag: 1, practise_role_rank: [rank()], role_rank: 1, role_val: 1, role_unixtime: ends - 604800 }); return;
          default: assert.fail(`Unexpected protocol ${cmd}`);
        }
      });
    },
  };
  const session = new Session(socket), store = new Store(session);
  socket.push(10301, player);
  socket.push(10302, { lev: player.lev, gold: String(gold) });
  await enterCity({ session, store, windows, query: new URLSearchParams(), ensureConnected: async () => {},
    toast: (msg: string) => toasts.push(msg), log: { record() {} } });
  await settle();

  function node(name: string, root = canvas) {
    const child = findActive(root, name);
    assert.ok(child, `Missing visible ${name} in ${root.name}; notices ${toasts.join(" / ")}; recent requests ${requests.slice(-6).map(row => row.cmd)}`);
    return child;
  }
  const label = (name: string, root = canvas) => node(name, root).getComponent(cc.Label).string;
  async function click(name: string, root = canvas) { tapCenter(node(name, root)); await settle(); }

  setVisibleHeight(1430);
  await click("mainui_tab_5");
  const training = node("esercise_window"), list = node("scoreView", training);
  node("training_entry_1", training);
  wheel(list, -4000);
  const egg = findActive(training, "training_entry_smashegg");
  if (egg) wheel(list, bounds(egg).top - bounds(egg).bottom + 18);
  await settle();
  const card = node("training_entry_practisetower", training);
  assertInside(node("fight_btn", card), list);
  await click("fight_btn", card);
  const tower = node("practise_tower_window"), first = node("practise_floor_1", tower);
  assert.equal(label("title_lab", tower), "兔丼监狱");
  assert.equal(label("label", node("buy_panel", tower)), "0/4");
  assert.equal(label("award_title", node("top_panel", tower)), "5层奖励");
  assert.equal(label("hp_value", first), "100%");
  assert.equal(label("tips_lab", node("practise_floor_2", tower)), "请先通过前一层");
  assert.equal(label("power_lab", node("practise_floor_3", tower)), "推荐战力：？？？");
  assertInside(node("comfirm_btn", first), node("container", tower));
  await click("reward_10403", first);
  await click("close_btn", node("inventory_dialog"));
  await click("comfirm_btn", first);
  assert.match(label("dungeon_confirm_text"), /100钻石/);
  await click("cancel_btn", node("common_alert"));
  assert.equal(count(29104), 0);
  await click("comfirm_btn", first);
  await click("ok_btn", node("common_alert"));
  assert.equal(store.assets.gold, 100);
  assert.equal(label("label", node("buy_panel", tower)), "1/4");
  assert.equal(count(29104), 1);

  async function challenge() {
    const form = node("formation_panel"), roster = node("lay_scrollview", form);
    assert.ok(findActive(roster, "hero_20504"));
    assert.ok(!findActive(roster, "hero_10401"));
    await click("fight_btn", form);
    assert.match(label("dungeon_confirm_text"), /18000\/30000/);
    await click("ok_btn", node("common_alert"));
  }
  await challenge();
  const loss = node("practise_tower_result");
  assert.equal(label("practise_result_damage", loss), "本次造成伤害：140");
  assert.equal(label("practise_result_retries", loss), "剩余：15次");
  assert.equal(label("hp_value", first), "60%");
  await click("harm_btn", loss);
  const stats = node("practise_tower_statistics");
  assert.equal(label("win_title", stats), "数据统计");
  await click("close_btn", stats);
  await click("practise_result_retry", loss);
  assert.equal(count(29103), 1);
  assert.equal(label("hp_value", first), "100%");
  await challenge();
  const win = node("practise_tower_result");
  assert.equal(label("num", node("reward_10403", node("practise_result_rewards", win))), "1");
  await click("reward_10403", win);
  await click("close_btn", node("inventory_dialog"));
  assert.ok(!findActive(win, "practise_result_retry"));
  assert.equal(store.items.find(item => item.base_id === 10403)?.quantity, 1);
  assert.equal(count(11212), 2);
  assert.equal(count(29101), 2);
  assert.deepEqual(plays, [{ map: 11007, enemyHP: 350n }, { map: 11007, enemyHP: 350n }]);

  await click("practise_result_confirm", win);
  const passed = node("practise_floor_1", tower);
  node("pass_icon", passed);
  node("reward_obtained", node("reward_10403", passed));
  node("comfirm_btn", node("practise_floor_2", tower));
  socket.push(29106, { role_rank: 2 });
  assert.equal(label("rank_desc_label", tower), "当前排名：2");
  await click("rank_btn", tower);
  const ranks = node("practise_tower_rank_window");
  assert.equal(label("role_name", node("practise_rank_1", ranks)), player.name);
  await click("tab_btn_2", ranks);
  const prize = node("practise_rank_reward_1", ranks);
  assert.equal(label("num", node("reward_3", prize)), "2,000"); // MoneyTool.GetMoneyString adds thousands separators
  const rewards = node("scroll_container", ranks);
  wheel(rewards, -1000);
  node("practise_rank_reward_101", ranks);
  await click("close_btn", ranks);
  assert.ok(!findActive(canvas, "practise_tower_rank_window"));
  assert.equal(count(29105), 1);
  assert.equal(count(20062), 0);
});

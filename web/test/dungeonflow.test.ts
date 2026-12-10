import assert from "node:assert/strict";
import { test } from "node:test";
import { decode, encode, type Msg } from "../src/proto/codec.ts";
import { recv, send } from "../src/proto/schema.ts";
import { cocosFixture, findActive } from "./fixtures/cocos.mjs";

const options = {
  engineDir: process.env.COCOS_JS_DIR,
  typescriptPath: process.env.COCOS_TYPESCRIPT,
  releaseDir: process.env.DUNGEON_RELEASE,
};

const SERVER = "symlf_1", RID = 80, FRIEND = 81, LEV = 36;
const ZORO = 70501, PROMOTED = 10401, BUGGY = 10508, SHARD = 29905;
const TYPES = [1, 4, 2, 3, 5];
const heroes = [ZORO, BUGGY, PROMOTED, 20504, 30504, 50504].map((bid, i) => ({
  partner_id: 160 + i, bid, lev: 34 - i, star: i === 0 ? 6 : 5, power: 640 - i * 59,
}));
const helper = { id: 901, bid: PROMOTED, star: 5, lev: 21, power: 590, rid: FRIEND, srv_id: SERVER, name: "娜美", ext_data: [] };
const POSITIONS = [9, 7, 6, 4, 5, 2];
const MONSTER_POSITIONS = [18, 16, 15, 13, 14];
const DISPATCH = heroes[0].partner_id;
const amounts = (rows: [number, number][]) => rows.map(([bid, num]) => ({ bid, num }));

test("Cocos clicks through training, dungeon battles and sweeps, then expedition support and its guard", {
  skip: !options.releaseDir && "requires the Cocos 3.8.8 bundle, TypeScript, and dev54 dungeon release",
}, async t => {
  assert.ok(options.engineDir && options.typescriptPath, "Set COCOS_JS_DIR and COCOS_TYPESCRIPT");
  const playback: { map: number; combat: number; heroes: number[] }[] = [];
  const { cc, canvas, load, tap, tapAt, tapCenter, wheel, settle, bounds, setVisibleHeight } = await cocosFixture({
    ...options, designOrigin: true, omitAssets: ["tables/planesafk_ui.json"],
    battleScene(engine, parent, mode, units) {
      assert.equal(mode, "battle");
      assert.deepEqual(Array.from(units[860011]), ["H30055", 1000]);
      const root = new engine.Node("fixture_dungeon_battle");
      root.layer = parent.layer;
      root.active = false;
      parent.addChild(root);
      return {
        root, stop() {},
        show(on: boolean) { root.active = on; },
        async start(opening: Msg, map: number) {
          const objects = opening.objects as Msg[];
          const actors = objects.filter(o => o.group === 1);
          const opponents = objects.filter(o => o.group === 2);
          assert.equal(opponents.length, 5);
          if (opening.combat_type === 21) opponents.forEach(actor => assert.ok(Number(actor.star) >= 5));
          playback.push({ map, combat: Number(opening.combat_type), heroes: actors.map(o => Number(o.object_bid)) });
          actors.forEach(actor => assert.ok(Number(actor.star) >= 5));
        },
        async play(rows: Msg[]) {
          assert.equal(rows.length, 1);
          assert.equal((rows[0].effect_play as Msg[])[0].hp_changed, -460);
        },
        round(round: number) { assert.equal(round, 1); },
      };
    },
  });
  const { enterCity } = load("game"), { Store } = load("store");
  const { Windows } = load("windows"), { Session } = load("shared/session");
  const windows = new Windows(canvas);
  t.after(async () => { windows.destroy(); await settle(); });
  const requests: { cmd: number; body: Msg }[] = [];
  const expectedReq = (cmd: number) => requests.findLast(row => row.cmd === cmd)?.body;
  const used = new Map<number, number>();
  const cleared = new Set<number>();
  const items = new Map([[10001, 20], [SHARD, 8]]);
  const itemSlot = (bid: number) => ({ storage: 1, id: 100 + (bid === SHARD ? 2 : 1), base_id: bid,
    quantity: items.get(bid), bind: 1, pos: bid === SHARD ? 2 : 1, expire_type: 0, expire_time: 0, main_attr: [] });
  let vip = 0, gold = 500, coin = 50000;
  let saved: Msg = { type: 0, formation_type: 1, hallows_id: 0, pos_info: [{ pos: 1, id: DISPATCH }] };
  let difficulty = 0, guardId = 1, dispatched = 0, hired = false, usedHelper = false, autoSweep = false, friendsReady = false;
  const claimed = new Set<number>();
  let expeditionRewards: [number, number][] = [];
  let fight: { type: number; id: number; gains: [number, number][]; target: string; own: Msg[]; opposing: Msg[] } | undefined;
  const totals = () => ({ list: TYPES.map(type => ({ type, day_num: used.get(type) ?? 0 })), pass_list: Array.from(cleared, id => ({ id })) });
  const expedition = () => ({ guard_id: guardId, difficulty, max_difficulty: 0, reward: Array.from(claimed, id => ({ reward_id: id })),
    rewards: amounts(expeditionRewards) });
  const rosterPower = heroes.reduce((power, hero) => power + hero.power, 0);
  const stoneLoot = (id: number): [number, number][] => id === 101 ? [[1, 100000], [10001, 10]] : [[SHARD, 12]];
  const expLoot: [number, number][] = [[1, 70500], [25, 101]];
  const socket = {
    onFrame(_cmd: number, _msg: Msg) {},
    watchState() { return () => {}; },
    push(cmd: number, msg: Msg) { this.onFrame(cmd, decode(recv[cmd], encode(recv[cmd], msg))); },
    identity() { this.push(10301, { rid: RID, srv_id: SERVER, name: "索隆", lev: LEV, face_id: ZORO, vip_lev: vip, power: rosterPower }); },
    balances() { this.push(10302, { lev: LEV, coin: String(coin), gold: String(gold), hero_exp: "100" }); },
    rewards(loot: [number, number][]) {
      for (const [bid, count] of loot) {
        if (bid === 1) coin += count;
        else if (bid !== 25) {
          items.set(bid, (items.get(bid) ?? 0) + count);
          this.push(10512, { item_list: [itemSlot(bid)] });
        }
      }
      this.balances();
    },
    send(cmd: number, payload: Msg) {
      if (cmd === 1197) return;
      const body = decode(send[cmd], encode(send[cmd], payload));
      requests.push({ cmd, body });
      queueMicrotask(() => {
        const answer = (reply: Msg) => this.push(cmd, reply);
        const success = (msg = "", others: Msg = {}) => answer({ code: 1, msg, ...others });
        const start = (type: number, id: number, positions: Msg[]) => {
          const own = positions.map(({ pos, id: heroId, owner_id }) => {
            const hero = owner_id === FRIEND ? helper : heroes.find(hero => hero.partner_id === heroId)!;
            return { pos: POSITIONS[Number(pos) - 1], group: 1, owner_id: owner_id || RID, owner_srv_id: SERVER,
              object_type: 2, object_id: heroId, object_bid: hero.bid, object_name: hero.bid === ZORO ? "索隆(和之国)" : "守卫",
              star: hero.star, lev: hero.lev, hp: 5210n, hp_max: 5210n, skills: [{ skill_bid: 200001, end_round: 0 }] };
          });
          const stone = type === 14;
          const target = stone ? (id === 101 ? "金币副本_简单" : "英雄副本_简单") : "远征守卫";
          const opposing = heroes.slice(0, 5).map((hero, i) => ({
            pos: stone ? MONSTER_POSITIONS[i] : 9 + POSITIONS[i], group: 2, object_type: stone ? 3 : 2,
            object_id: stone ? 0 : i + 1, owner_id: stone ? 0 : 1234, owner_srv_id: stone ? "" : SERVER,
            object_bid: stone ? (id === 101 ? 860011 : 860111) + i : hero.bid, object_name: target,
            star: stone ? 0 : hero.star, lev: stone ? 5 : Math.floor(hero.lev / 2), hp: 460n, hp_max: 460n,
          }));
          fight = { type, id, gains: stone ? stoneLoot(id) : expLoot, target, own, opposing };
          success();
          this.push(20000, { combat_map: 20001, combat_type: type });
          this.push(20027, { combat_type: type, formation: [{ group: 1, formation_type: 1, formation_lev: 1 }, { group: 2, formation_type: 1, formation_lev: 1 }],
            objects: [...own, ...opposing], current_wave: 1, total_wave: 1, a_object_num: own.length, play_speed: 1, extra_args: [{ param: id }],
            target_role_name: target, actor_role_name: "索隆" });
        };
        switch (cmd) {
          case 13300: answer({ friend_list: [] }); return;
          case 13311: answer({ friend_req_list: [] }); return;
          case 13330: answer({ black_list: [] }); return;
          case 11025: answer({ num: 50, partners: heroes }); return;
          case 11211: assert.equal(body.type, 0); answer(saved); return;
          case 11212:
            assert.equal(body.type, 0);
            assert.ok((body.pos_info as Msg[]).every(({ id }) => heroes.some(hero => hero.partner_id === id)));
            saved = body; success("保存成功", { type: 0 }); return;
          case 13030: answer(totals()); return;
          case 13031:
          case 13032: {
            const id = Number(body.id), kind = id === 101 ? 1 : 2;
            assert.ok(id === 101 || id === 301);
            const done = used.get(kind) ?? 0;
            assert.ok(done < 2 + vip);
            used.set(kind, done + 1);
            if (done >= 2) gold -= 50;
            if (cmd === 13031) { start(14, id, saved.pos_info as Msg[]); return; }
            assert.ok(cleared.has(id));
            const loot = stoneLoot(id);
            this.rewards(loot);
            this.push(12742, { asset_list: amounts(loot).map(({ bid, num }) => ({ bid, num: String(num), is_bind: 1, id: 0, move_to: 0 })), source: 0 });
            this.push(13030, totals());
            success("", { id }); return;
          }
          case 24400: answer(expedition()); return;
          case 24401: {
            const id = Number(body.id);
            assert.ok(difficulty > 0 && id >= 1);
            answer({ id, rid: RID, srv_id: SERVER, name: "索隆", face: ZORO, lev: LEV,
              power: heroes.slice(0, 5).reduce((sum, hero) => sum + hero.power, 0), status: id < guardId ? 2 : 0, is_holiday: 0,
              guards: id % 4 ? heroes.slice(0, 5).map(({ bid, star, lev }, i) => ({ pos: i + 1, bid, star, lev: Math.floor(lev / 2), hp_per: 100 })) : [],
              rewards: amounts(expLoot) });
            return;
          }
          case 24402:
            assert.ok(Number(body.id) < guardId);
            claimed.add(Number(body.id));
            this.rewards(expLoot);
            success("领取成功", { id: body.id }); return;
          case 24405: answer({ list: dispatched ? [{ ...heroes.find(hero => hero.partner_id === dispatched), id: dispatched }] : [] }); return;
          case 24406:
            answer({ list: friendsReady ? [{ ...helper, is_employ: Number(hired) }, { ...helper, id: 902, star: 4 }] : [] });
            return;
          case 24407:
            assert.deepEqual(body, { id: DISPATCH });
            dispatched = DISPATCH; success("派遣成功", { id: body.id }); return;
          case 24408:
            assert.deepEqual(body, { rid: FRIEND, srv_id: SERVER, id: helper.id });
            assert.equal(hired, false);
            hired = true; success("雇佣成功"); return;
          case 24409:
            answer({ list: hired ? [{ ...helper, is_used: Number(usedHelper), hp_per: 100 }] : [],
              p_list: [{ id: DISPATCH, hp_per: 75 }] }); return;
          case 24412:
            assert.equal(difficulty, 0);
            difficulty = Number(body.difficulty); success("选择成功");
            if (autoSweep) {
              guardId = 2;
              expeditionRewards = expLoot;
              this.rewards(expLoot);
              this.push(24414, { guard_id: 1, floor_id: 1, rewards: amounts(expLoot) });
            }
            this.push(24400, expedition()); return;
          case 24403: {
            const positions = body.pos_info as Msg[];
            assert.deepEqual(positions.filter(h => h.owner_id === FRIEND), [{ pos: 2, owner_id: FRIEND, owner_srv_id: SERVER, id: helper.id }]);
            assert.ok(positions.every(h => h.owner_srv_id === SERVER && (h.owner_id === RID || h.owner_id === FRIEND)));
            start(21, guardId, positions); return;
          }
          case 20001:
            assert.ok(fight);
            success();
            this.push(20002, { action_count: 1, pos: fight.own[0].pos, combat_type: fight.type,
              all_alive: fight.own.concat(fight.opposing).map(({ pos }) => ({ pos })), skill_plays: [] }); return;
          case 20019:
            assert.ok(fight);
            this.push(20004, { skill_plays: [{ order: 1, actor: fight.own[0].pos, target: fight.opposing[0].pos, skill_bid: 200001,
              effect_play: fight.opposing.map(({ pos: target }, i) => ({
                order: i + 1, actor: fight!.own[0].pos, target, hp_changed: -460, hp: 0n, is_hit: 1, is_dead: 1,
              })) }] });
            return;
          case 20005: {
            assert.ok(fight);
            const { type, id, gains, target, own } = fight;
            fight = undefined;
            this.rewards(gains);
            if (type === 14) {
              cleared.add(id);
              this.push(13030, totals());
            } else {
              guardId++;
              usedHelper = true;
              expeditionRewards = gains;
            }
            const stats = own.map(o => ({ rid: RID, srvid: SERVER, id: o.object_id, bid: o.object_bid, star: o.star, lev: o.lev,
              dps: 460, cure: 0, be_hurt: 0, ext_data: [] }));
            this.push(20006, { combat_type: type, result: 1, item_rewards: amounts(gains).map(reward => ({ ...reward, is_bind: 1, id: 0 })),
              show_panel_type: 1, target_role_name: target, hurt_statistics: type === 14 ? [{ type: 1, partner_hurts: stats }] : [] });
            if (type === 21) {
              this.push(24414, { guard_id: id, floor_id: id, rewards: amounts(gains) });
              this.push(24400, expedition());
            }
            return;
          }
          default: assert.fail("Unexpected dungeon fixture command " + cmd);
        }
      });
    },
  };

  const session = new Session(socket), store = new Store(session), toasts: string[] = [];
  socket.identity();
  socket.balances();
  socket.push(11025, { num: 50, partners: heroes });
  socket.push(10500, { item_list: Array.from(items.keys(), itemSlot) });
  await enterCity({ session, store, windows, query: new URLSearchParams(), ensureConnected: async () => {},
    toast: (msg: string) => toasts.push(msg), log: { record() {} } });
  await settle();

  function node(name: string, root = canvas) {
    const child = findActive(root, name);
    assert.ok(child, `Missing visible ${name} in ${root.name}; notices ${toasts.join(" / ")}; recent commands ${requests.slice(-7).map(row => row.cmd)}`);
    return child;
  }
  const label = (name: string, root = canvas) => node(name, root).getComponent(cc.Label).string;
  async function click(target: string | ReturnType<typeof node>, root = canvas) {
    tapCenter(typeof target === "string" ? node(target, root) : target);
    await settle();
  }
  function inside(cell: ReturnType<typeof node>, viewport: ReturnType<typeof node>) {
    const actual = bounds(cell), clip = bounds(viewport);
    assert.ok(actual.left >= clip.left - .1 && actual.right <= clip.right + .1 && actual.bottom >= clip.bottom - .1 && actual.top <= clip.top + .1,
      `${cell.name} ${JSON.stringify(actual)} is outside ${viewport.name} ${JSON.stringify(clip)}`);
  }
  const stack = (bid: number) => store.items.find(item => item.base_id === bid)?.quantity;
  const fitFormation = (form: ReturnType<typeof node>) => {
    const view = node("lay_scrollview", form);
    const row = ["hero_70501", "hero_10508", "hero_10401", "hero_20504", "hero_30504"].map(name => node(name, view));
    row.forEach(cell => inside(cell, view));
    const xs = row.map(cell => bounds(cell).left).sort((a, b) => a - b);
    assert.equal(xs.length, 5);
    assert.equal(xs[4] - xs[0], 4 * 128);
    assert.equal(new Set(row.map(cell => bounds(cell).top)).size, 1);
  };

  setVisibleHeight(1430);
  await click("mainui_tab_5");
  const training = node("esercise_window"), list = node("scoreView", training);
  assert.equal(label("Text_1", training), "海贼试炼");
  const material = node("training_entry_1", training);
  inside(node("itemBG", material), list);
  if (!load("endless").endlessAvailable()) {
    await click("itemBG", node("training_entry_2", training));
    assert.equal(toasts.at(-1), "无尽试炼资源暂未开放");
  }
  await click("itemBG", material);
  const daily = node("stone_dungeon_window"), viewport = node("stone_stage_viewport", daily);
  assert.equal(label("Text_12", daily), "日常副本");
  assert.equal(label("textCount", daily), "今日免费次数: 2");
  const first = node("stone_stage_101", daily);
  inside(first, viewport);
  const loot = node("item_scrollview", first);
  inside(node("reward_1", first), loot);
  inside(node("reward_10001", first), loot);
  assert.ok(bounds(node("reward_1", first)).right < bounds(node("reward_10001", first)).left);

  await click("stone_challenge_101", first);
  let formation = node("formation_panel");
  fitFormation(formation);
  await click("hero_10508", node("lay_scrollview", formation));
  await click("fight_btn", formation);
  let victory = node("battle_result_view");
  const winnings = node("dungeon_result_rewards", victory);
  assert.equal(label("dungeon_result_source", victory), "当前战斗：金币副本 · 简单");
  inside(node("reward_10001", victory), winnings);
  assert.equal(label("num", node("reward_10001", victory)), "10");
  assert.deepEqual(expectedReq(13031), { id: 101 });
  assert.deepEqual((expectedReq(11212)?.pos_info as Msg[]).map(row => row.id), [heroes[0].partner_id, heroes[1].partner_id]);
  assert.equal(stack(10001), 30);
  assert.equal(store.assets.coin, 150000);
  assert.equal(label("textCount", daily), "今日免费次数: 1");
  await click("harm_btn", victory);
  const report = node("dungeon_statistics");
  assert.equal(label("win_title", report), "数据统计");
  assert.ok(node("hero_70501", report));
  await click("close_btn", report);
  await click("dungeon_result_confirm", victory);
  await click("stone_sweep_101", first);
  let rewards = node("item_exhibition_view");
  assert.equal(label("num", node("reward_10001", rewards)), "10");
  assert.equal(label("textCount", daily), "今日剩余次数: 0");
  assert.equal(stack(10001), 40);
  await click("confirm_btn", rewards);
  const sweeps = requests.filter(row => row.cmd === 13032).length;
  await click("stone_sweep_101", first);
  assert.match(toasts.at(-1)!, /今日剩余次数不足/);
  assert.equal(requests.filter(row => row.cmd === 13032).length, sweeps);

  vip = 1;
  socket.identity();
  await settle();
  const paid = node("stone_sweep_101", first);
  assert.equal(node("action_text", paid).getComponent(cc.RichText).handleTouchEvent, false);
  tap(paid, 32, 46);
  await settle();
  await click("cancel_btn", node("common_alert"));
  assert.equal(store.assets.gold, 500);
  await click(paid);
  await click("ok_btn", node("common_alert"));
  await click("confirm_btn", node("item_exhibition_view"));
  assert.equal(store.assets.gold, 450);
  assert.equal(stack(10001), 50);
  vip = 3;
  socket.identity();
  await click(paid);
  used.set(1, 0); // The day rolls while the paid confirmation is open.
  await click("ok_btn", node("common_alert"));
  assert.equal(toasts.at(-1), "消耗已变化，请重新确认");
  assert.equal(label("textCount", daily), "今日免费次数: 2");
  assert.equal(store.assets.gold, 450);
  assert.equal(requests.filter(row => row.cmd === 13032).length, sweeps + 1);

  await click("stone_tab_2", daily);
  const heroStage = node("stone_stage_301", daily);
  assert.equal(label("num", node("reward_29905", heroStage)), "12");
  assert.equal(findActive(heroStage, "reward_29903"), undefined);
  assert.equal(findActive(heroStage, "reward_29904"), undefined);
  await click("stone_challenge_301", heroStage);
  formation = node("formation_panel");
  await click("fight_btn", formation);
  victory = node("battle_result_view");
  assert.equal(label("reward_name", node("reward_29905", victory)), "5星随机碎片");
  assert.equal(label("num", node("reward_29905", victory)), "12");
  assert.equal(stack(SHARD), 20);
  await click("dungeon_result_confirm", victory);
  await click("stone_sweep_301", heroStage);
  rewards = node("item_exhibition_view");
  assert.equal(label("num", node("reward_29905", rewards)), "12");
  assert.equal(stack(SHARD), 32);
  assert.deepEqual(expectedReq(13032), { id: 301 });
  await click("confirm_btn", rewards);
  await click("close_btn", daily);

  wheel(list, -350);
  await settle();
  const expCard = node("training_entry_3", training);
  inside(node("itemBG", expCard), list);
  await click("itemBG", expCard);
  const choices = node("mode_choose"), choicesList = node("item_cons", choices);
  [1, 2, 3].forEach(id => inside(node(`expedition_mode_${id}`, choices), choicesList));
  assert.equal(findActive(choices, "expedition_choose_2"), undefined);
  await click("expedition_choose_1", choices);
  const map = node("hero_expedit_window");
  assert.deepEqual(expectedReq(24412), { difficulty: 1 });
  await click("btn_employ", map);
  const support = node("empoly_panel"), supportViewport = node("good_cons", support);
  assert.match(label("empoly_empty_text", support), /暂无可雇佣英雄/);
  assert.equal(label("Text_2", support), "今日已雇佣： 0/3");
  friendsReady = true;
  await click("btn_1", support);
  inside(node("expedition_support_1", support), supportViewport);
  assert.equal(findActive(support, "expedition_support_2"), undefined);
  assert.equal(label("Text_2", support), "今日已雇佣： 0/3");
  assert.equal(label("text_name", support), "修罗");
  await click("expedition_support_choose_1", support);
  await click("ok_btn", node("common_alert"));
  assert.equal(label("Text_2", support), "今日已雇佣： 1/3");
  assert.equal(label("Text_1_0", support), "已雇佣");
  await click("btn_2", support);
  await click("expedition_support_choose_1", support);
  await click("ok_btn", node("common_alert"));
  assert.equal(label("Text_1_0", support), "已派遣");
  const supportFrame = bounds(node("main_container", support));
  tapAt(5, supportFrame.bottom - 5);
  await settle();

  await click("expedition_point_1", map);
  const details = node("level_message"), lineup = node("guard_lineup_viewport", details);
  assert.deepEqual(expectedReq(24401), { id: 1 });
  assert.equal(label("Text_7", details), "第1关");
  const guards = [ZORO, BUGGY, PROMOTED, 20504, 30504].map(id => node(`hero_${id}`, lineup));
  guards.forEach(card => inside(card, lineup));
  const xs = guards.map(card => bounds(card).left);
  assert.equal(xs[4] - xs[0], 4 * 119);
  assert.equal(new Set(guards.map(card => bounds(card).top)).size, 1);
  await click("btn_fight", details);
  formation = node("formation_panel");
  const formList = node("lay_scrollview", formation);
  const borrowed = node("expedition_hired", formList).parent;
  assert.equal(borrowed.name, "hero_10401");
  assert.equal(node("expedition_hp_fill", node("hero_70501", formList)).getComponent(cc.Sprite).fillRange, .75);
  await click(borrowed);
  await click("fight_btn", formation);
  victory = node("battle_result_view");
  assert.equal(label("dungeon_result_source", victory), "当前战斗：英雄远征 · 第1关");
  assert.equal(label("num", node("reward_25", victory)), "101");
  assert.equal(guardId, 2);
  assert.deepEqual(playback, [
    { map: 10007, combat: 14, heroes: [ZORO, BUGGY] }, { map: 10007, combat: 14, heroes: [ZORO, BUGGY] },
    { map: 10015, combat: 21, heroes: [ZORO, PROMOTED, BUGGY] },
  ]);
  await click("dungeon_result_confirm", victory);
  await click("expedition_point_2", map);
  assert.equal(label("Text_7", node("level_message")), "第2关");
  tapAt(5, 110);
  await settle();
  guardId = 5; // A fresh server read sees the first group cleared.
  await click("expedition_point_4", map);
  rewards = node("item_exhibition_view");
  assert.deepEqual(expectedReq(24402), { id: 4 });
  assert.equal(label("num", node("reward_25", rewards)), "101");
  await click("confirm_btn", rewards);
  await click("expedition_point_4", map);
  const preview = node("browse_reward_panel");
  inside(node("reward_25", preview), node("good_con", preview));
  assert.equal(requests.filter(row => row.cmd === 24402).length, 1);
  await click("btn_con", preview);
  await click("btn_return", map);
  difficulty = 0;
  guardId = 1;
  autoSweep = true;
  await click("itemBG", expCard);
  await click("expedition_choose_1", node("mode_choose"));
  victory = node("battle_result_view");
  assert.equal(label("dungeon_auto_close", victory), "根据昨日通关关卡数，已自动扫荡1关");
  assert.equal(label("num", node("reward_25", victory)), "101");
  assert.equal(guardId, 2);
  await click("dungeon_result_confirm", victory);
});

import assert from "node:assert/strict";
import { test } from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { cocosFixture, findActive } from "./fixtures/cocos.mjs";
import { decode, encode, type Msg } from "../src/proto/codec.ts";
import { recv, send } from "../src/proto/schema.ts";

const options = { engineDir: process.env.COCOS_JS_DIR, typescriptPath: process.env.COCOS_TYPESCRIPT, releaseDir: process.env.ARENA_PLUS_RELEASE };
const server = "symlf_1", myId = 87, foeId = 4_000_000_111;
const hero = { partner_id: 8701, bid: 70501, lev: 32, star: 5, power: 300 }, weak = { ...hero, partner_id: 8702, bid: 20402, star: 4 };
const opponents = [{ rid: foeId, srv_id: server, name: "对阵测试", idx: 1, lev: 41, face: 20402, rank: 12, power: 1350, formation_type: 1, look: 110501,
  p_list: [{ ...weak, pos: 1 }, { ...hero, pos: 2 }] }];
const foe = opponents[0];
const round = { step: 32, round: 1, group: 2, a_rid: myId, a_srv_id: server, a_name: "索隆", a_lev: 55, a_face: hero.bid,
  a_formation_type: 1, a_power: 3300, a_plist: foe.p_list, a_bet: 30, a_bet_ratio: 2000,
  b_rid: foeId, b_srv_id: server, b_name: foe.name, b_lev: 31, b_face: foe.face, b_power: foe.power, b_plist: foe.p_list, b_bet: 20, b_bet_ratio: 2500 };

test("original city icons reach recordings, ladder, local and weekly tournament windows", {
  skip: !options.releaseDir && "requires the Cocos bundle, TypeScript, and the arena-plus release overlay",
}, async context => {
  const maps: number[] = [], calls: { cmd: number; body: Msg }[] = [], toasts: string[] = [];
  const { cc, canvas, load, tapCenter, swipe, settle } = await cocosFixture({ ...options, designOrigin: true,
    battleScene(engine, parent) {
      const root = new engine.Node("arena_plus_fixture_fight");
      root.layer = parent.layer;
      root.addComponent(engine.UITransform).setAnchorPoint(0, 0);
      root.setPosition(-360, -640);
      root.active = false;
      parent.addChild(root);
      return { root, stop() {}, show(on: boolean) { root.active = on; }, async start(msg: Msg, map: number) {
        maps.push(map);
        assert.deepEqual((msg.objects as Msg[]).map(entry => [entry.pos, entry.star]), [[9, 5], [18, 4]]);
      }, round() {}, caption() {}, async play() {}, async playRoundStart() {} };
    },
  });
  const { enterCity } = load("game"), { Store } = load("store"), { Windows } = load("windows");
  const { Session } = load("shared/session");
  const windows = new Windows(canvas);
  context.after(async () => { windows.destroy(); await settle(); });

  const now = Math.floor(Date.now() / 1000), active = { start_time: now - 2000, end_time: now + 2000, step: 32, step_status: 1, round: 1, round_status_time: now + 90 };
  let local = { ...active, round_status: 2 }, weekly = { ...active, round_status: 1 };
  let likes = 0, collected = false, shares = 0, attempts = 2, bought = 0, openLadder = false;
  let bet = 0, combat = 2, modeEnd = 20006;
  const form = (kind: number) => ({ type: kind, formation_type: 1, hallows_id: 0, pos_info: [{ pos: 1, id: hero.partner_id }, { pos: 2, id: weak.partner_id }] });
  const rec = () => ({ ...round, id: 790, combat_type: 2, flag: Number(!!likes), like: likes, share: shares, is_collect: Number(collected), ret: 1, time: now });
  const conn = {
    onFrame(_cmd: number, _msg: Msg) {},
    watchState() { return () => {}; },
    push(cmd: number, payload: Msg) { this.onFrame(cmd, decode(recv[cmd], encode(recv[cmd], payload))); },
    send(cmd: number, payload: Msg) {
      if (cmd === 1197) return;
      const body = decode(send[cmd], encode(send[cmd], payload));
      calls.push({ cmd, body });
      queueMicrotask(() => {
        const answer = (message: Msg) => this.push(cmd, message);
        const ok = (extra: Msg = {}) => answer({ code: 1, ...extra });
        const fight = () => this.push(20027, { combat_type: combat, objects: [
          { object_type: 2, pos: 9, star: 5 }, { object_type: 2, pos: 18, star: 4 },
        ] });
        switch (cmd) {
          case 13300: answer({ friend_list: [] }); break;
          case 13311: answer({ friend_req_list: [] }); break;
          case 13330: answer({ black_list: [] }); break;
          case 11025: answer({ num: 50, partners: [hero, weak] }); break;
          case 11211: answer(form(Number(body.type))); break;
          case 11212: ok({ type: body.type }); break;
          case 19902: answer({ type: body.type, len: 1, start: body.start, replay_list: [rec()] }); break;
          case 19901: answer({ type: body.type, replay_list: body.type === 1 || collected ? [rec()] : [] }); break;
          case 19906: answer({ like: likes }); break;
          case 19903: likes++; ok({ msg: "已点赞" }); break;
          case 19904: collected = body.type === 1; ok({ msg: "收藏已更新" }); break;
          case 19905: shares++; ok({ msg: "已公开" }); break;
          case 24312: answer({ code: Number(openLadder) }); break;
          case 24300: answer({ rank: openLadder ? 25 : 0, best_rank: 18, can_combat_num: attempts, buy_combat_num: bought }); break;
          case 24301: answer({ f_list: opponents }); break;
          case 24302: answer(foe); break;
          case 24303: attempts--; combat = 18; modeEnd = 24307; ok(); fight(); break;
          case 24304: ok(); break;
          case 24305: attempts++; bought++; ok(); break;
          case 24306: attempts--; ok(); break;
          case 24308: answer({ rank_list: [foe] }); break;
          case 24309: answer({ rank: 25, best_rank: 18, rank_list: [foe] }); break;
          case 24310: answer({ replay_srv_id: server, log_list: [{ ...foe, ret: 1, type: 1, time: now, replay_id: 791 }] }); break;
          case 24311: answer({ replay_srv_id: server, log_list: [{ atk_name: "索隆", def_name: foe.name, time: now, replay_id: 791 }] }); break;
          case 20250: answer(local); break;
          case 26200: answer(weekly); break;
          case 20251: case 26201: answer({ rank: 12, best_rank: 3, can_bet: 110 - bet, group: 2 }); break;
          case 20280: case 26213: answer({ rank_list: [{ ...foe, rank: 1 }] }); break;
          case 20252: case 20253: case 26202: case 26203: {
            const isWeekly = cmd >= 26000;
            const replayId = (isWeekly ? weekly : local).round_status === 3 ? (isWeekly ? 793 : 792) : 0;
            answer({ ...round, bet_type: bet ? 1 : 0, bet_val: bet, replay_id: replayId }); break;
          }
          case 20254: case 26204:
            bet = Number(body.bet_val);
            ok({ can_bet: 110 - bet, bet_type: body.bet_type, bet_val: bet });
            this.push(cmd === 20254 ? 20257 : 26207, { a_bet: 30 + bet, b_bet: 20, a_bet_ratio: 1500, b_bet_ratio: 2750 });
            break;
          case 20255: case 26205: answer({ list: [{ ...round, target: 1, bet, get_bet: 200, ret: 1, replay_id: 792 }] }); break;
          case 20258: case 26208: answer({ list: [{ ...round, score: 2, ret: 1, replay_id: 792 }] }); break;
          case 20260: case 26209: answer({ list: [{ group: 2, pos_list: [{ pos: 1, ...foe }, { pos: 2, rid: myId, name: "索隆" }] }, { group: 3, pos_list: [] }] }); break;
          case 20261: case 26210: answer({ pos_list: [] }); break;
          case 20262: case 26211: answer({ group: 2, pos: 1 }); break;
          case 20263: case 26212: answer(round); break;
          case 20281: case 26214: answer({ rank: 12, rank_list: [{ ...foe, score: 12 }] }); break;
          case 20256: case 26206: answer({ rank: 12, cnum: 9, win: 5 }); break;
          case 20036: {
            assert.equal(body.replay_srv_id, server);
            const id = Number(body.replay_id);
            combat = id === 790 ? 2 : id === 791 ? 18 : 10;
            modeEnd = 20006;
            ok(); fight(); break;
          }
          case 20001: ok(); this.push(20002, { combat_type: combat, action_count: 1 }); break;
          case 20019: this.push(20004, { skill_plays: [] }); break;
          case 20005: case 20062:
            this.push(modeEnd, { result: 1, def_name: foe.name, atk_rank: 12, def_rank: 25, reward: [{ bid: 1, num: 100 }], replay_id: 791 });
            break;
          default: assert.fail(`Unexpected arena-plus command ${cmd}`);
        }
      });
    },
  };
  const session = new Session(conn), store = new Store(session);
  conn.push(10301, { rid: myId, srv_id: server, name: "索隆", lev: 55, face_id: hero.bid, power: 3300 });
  conn.push(10302, { lev: 55, gold: "500", coin: "10000", sky_coin: 19 });
  conn.push(1169, { time: now });
  await enterCity({ session, store, windows, query: new URLSearchParams(), log: { record() {} },
    toast: (message: string) => toasts.push(message), ensureConnected: async () => {} });
  await settle();

  function node(name: string, root = canvas) {
    const target = findActive(root, name);
    assert.ok(target, `Visible ${name} not found under ${root.name}: ${toasts.join(", ")}`);
    return target;
  }
  const label = (name: string, root = canvas) => node(name, root).getComponent(cc.Label).string;
  async function click(name: string, root = canvas) { tapCenter(node(name, root)); await settle(); }
  async function waitUntil(condition: () => boolean) {
    const deadline = Date.now() + 4500;
    while (!condition() && Date.now() < deadline) { await delay(50); await settle(); }
    assert.ok(condition(), `Expected state not reached: ${toasts.join(", ")}`);
  }
  const last = (cmd: number) => calls.filter(call => call.cmd === cmd).at(-1)?.body;
  const icon = (name: string) => click("button", node(name, node("icon_bar")));

  await icon("录像馆");
  const gallery = node("vedio_main_window");
  await click("like_btn", gallery);
  assert.equal(likes, 1);
  await click("collect_btn", node("scrollCon", gallery));
  assert.equal(collected, true);
  await click("share_btn", gallery);
  await click("ok_btn", node("common_alert"));
  assert.equal(shares, 1);
  await click("play_btn", gallery);
  assert.deepEqual(maps, [10005]);
  tapCenter(node("main_panel", gallery).getChildByName("collect_btn"));
  await settle();
  assert.deepEqual(last(19901), { type: 99 });
  await click("txt_cn_common_notice", node("vedio_collect_window"));
  await click("close_btn", gallery);

  await icon("天梯争霸");
  const ladder = node("ladder");
  assert.match(label("ladder_status", ladder), /尚未开启/);
  assert.equal(last(24301), undefined);
  openLadder = true;
  await click("refresh_btn", ladder);
  assert.equal(label("count_label", ladder), "2");
  assert.ok(findActive(node("role_pos_1", ladder), "original_model"));
  await click("add_btn", ladder);
  await click("ok_btn", node("common_alert"));
  assert.equal(label("count_label", ladder), "3");
  await click("challenge_btn", ladder);
  await click("ok_btn", node("common_alert"));
  assert.equal(label("count_label", ladder), "2");
  await click("attk_image", node("role_pos_1", ladder));
  await click("challenge_btn", node("ladder_role_info"));
  await click("fight_btn", node("formation_panel"));
  assert.deepEqual(last(11212)?.pos_info, [{ pos: 1, id: hero.partner_id }]);
  assert.deepEqual(last(24303), { rid: foeId, srv_id: server });
  await click("confirm_btn", node("ladder_battle_result_window"));
  assert.equal(label("count_label", ladder), "1");
  await click("btn_log", ladder);
  await click("btn_watch", node("ladder_log_window"));
  assert.deepEqual(maps, [10005, 10016, 10016]);
  await click("close_btn", node("ladder_log_window"));
  await click("close_btn", ladder);

  await icon("冠军赛");
  const localHome = node("champion");
  await click("guess_btn", localHome);
  await click("save_btn", node("formation_panel"));
  assert.equal(last(11212)?.type, 6);
  assert.deepEqual(last(11212)?.pos_info, [{ pos: 1, id: hero.partner_id }]);
  await click("close_btn", node("formation_panel"));
  await click("enter_btn", localHome);
  const localBoard = node("local_champion_match");
  await click("tab_btn_2", localBoard);
  assert.match(label("match_time_label", localBoard), /竞猜阶段/);
  await click("left_guess_btn", localBoard);
  const betting = node("arena_champion_guess_window");
  await click("set_max", betting);
  assert.equal(label("set_value", betting), "110");
  await click("confirm_btn", betting);
  assert.deepEqual(last(20254), { bet_type: 1, bet_val: 110 });
  assert.equal(findActive(localBoard, "left_guess_btn"), undefined);
  local = { ...active, round_status: 3 };
  conn.push(20250, { ...local, flag: 2 });
  await waitUntil(() => maps.at(-1) === 10010);
  assert.match(label("match_time_label", localBoard), /战斗阶段/);
  assert.equal(last(20036)?.replay_id, 792);
  assert.equal(maps.at(-1), 10010);
  await click("my_guess_btn", localBoard);
  assert.equal(label("win_title", node("arena_champion_my_guess_window")), "我的竞猜");
  await click("close_btn", node("arena_champion_my_guess_window"));
  await click("tab_btn_3", localBoard);
  const bracket = node("page_container", localBoard);
  assert.match(label("bracket_status", bracket), /第 2 组/);
  swipe(bracket, -145, 0);
  assert.match(label("bracket_status", bracket), /第 3 组/);
  swipe(bracket, 145, 0);
  await click("check_btn_1", localBoard);
  assert.deepEqual(last(20263), { group: 2, pos: 1 });
  await click("close_btn", node("local_champion_overview"));
  await click("close_btn", localBoard);
  await click("close_btn", localHome);

  bet = 0;
  await icon("周冠军赛");
  const weeklyHome = node("weekly_champion");
  await click("enter_btn", weeklyHome);
  const weeklyBoard = node("weekly_champion_match");
  assert.match(label("match_time_label", weeklyBoard), /准备阶段/);
  weekly = { ...active, round_status: 2 };
  conn.push(26200, weekly);
  await click("tab_btn_2", weeklyBoard);
  assert.match(label("match_time_label", weeklyBoard), /竞猜阶段/);
  assert.deepEqual(last(26203), {});
  await click("right_guess_btn", weeklyBoard);
  await click("set_max", node("arena_champion_guess_window"));
  await click("confirm_btn", node("arena_champion_guess_window"));
  assert.deepEqual(last(26204), { bet_type: 2, bet_val: 110 });
  weekly = { ...active, round_status: 3 };
  conn.push(26200, { ...weekly, flag: 2 });
  await waitUntil(() => maps.at(-1) === 10029);
  assert.equal(last(20036)?.replay_id, 793);
  await click("tab_btn_4", weeklyBoard);
  assert.deepEqual(last(26214), {});
  await click("awards_btn", weeklyBoard);
  assert.equal(label("win_title", node("arena_champion_rank_awards_window")), "排名奖励");
  await click("close_btn", node("arena_champion_rank_awards_window"));
  weekly = { ...active, step_status: 2, step: 4, round: 2, round_status_time: 0, round_status: 3 };
  conn.push(26200, { ...weekly, flag: 2 });
  await waitUntil(() => !!findActive(canvas, "arena_champion_best_info_window"));
  const recap = node("arena_champion_best_info_window");
  assert.equal(label("win_value", recap), "5");
  assert.deepEqual(last(26206), {});
  assert.deepEqual(maps, [10005, 10016, 10016, 10010, 10029]);
  assert.deepEqual(toasts.filter(message => message !== "已点赞" && message !== "收藏已更新" && message !== "已公开" && message !== "保存布阵成功" &&
    message !== "购买成功" && message !== "已完成快速挑战" && message !== "竞猜成功"), []);
});

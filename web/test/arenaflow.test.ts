import assert from "node:assert/strict";
import { test } from "node:test";
import { decode, encode, type Msg } from "../src/proto/codec.ts";
import { recv, send } from "../src/proto/schema.ts";
import { cocosFixture, findActive } from "./fixtures/cocos.mjs";

const options = {
  engineDir: process.env.COCOS_JS_DIR,
  typescriptPath: process.env.COCOS_TYPESCRIPT,
  releaseDir: process.env.ARENA_RELEASE,
};

const SERVER = "symlf_1", RID = 87, ZORO = 70501, BUGGY = 10508, LEV = 21;
const FRIEND = 91, FIRST_ROBOT = 4_000_000_871, SECOND_ROBOT = 4_000_000_872, TICKET = 10103;
const heroes = [ZORO, BUGGY, 20401, 20504, 30504, 50504, 40504].map((bid, i) => ({
  partner_id: 8701 + i, bid, lev: 20 + i, star: i === 1 ? 6 : 5, power: 305 + i * 17,
}));
const formationCells = [9, 7, 6, 4, 5, 2];
const slots = (h: typeof heroes) => h.map(({ partner_id }, i) => ({ pos: i + 1, id: partner_id }));
const power = heroes.reduce((sum, hero) => sum + hero.power, 0);
const loot = { bid: 1, num: 20000 };

test("Cocos opens ordinary arena from the city, saves five-star lineups, settles and plays the fight again", {
  skip: !options.releaseDir && "requires the Cocos 3.8.8 bundle, TypeScript, and dev54 arena release",
}, async t => {
  assert.ok(options.engineDir && options.typescriptPath, "Set COCOS_JS_DIR and COCOS_TYPESCRIPT");
  let openingCount = 0, roundCount = 0, attackCount = 0;
  const { cc, canvas, load, tapAt, tapCenter, swipe, settle, bounds, assertInside, setVisibleHeight } = await cocosFixture({
    ...options, designOrigin: true,
    battleScene(engine, parent, mode) {
      assert.equal(mode, "battle");
      const root = new engine.Node("arena_fixture_battle");
      root.layer = parent.layer;
      root.addComponent(engine.UITransform).setAnchorPoint(0, 0);
      root.setPosition(-360, -640);
      root.active = false;
      parent.addChild(root);
      return {
        root, stop() {},
        show(on: boolean) { root.active = on; },
        async start(msg: Msg, map: number) {
          assert.equal(map, 10005, "arena uses the map chosen by the original Lua client");
          assert.equal(msg.combat_type, 2);
          assert.equal(msg.actor_role_name, "索隆");
          assert.equal(msg.target_role_name, "娜美");
          const fighters = msg.objects as Msg[];
          const mine = fighters.filter(h => h.group === 1);
          assert.ok(mine.length > 0 && mine.some(h => h.object_bid === ZORO));
          assert.ok(mine.some(h => h.object_bid === 20401), "a promoted hero qualifies by current stars");
          assert.equal(fighters.length, mine.length + 6);
          fighters.forEach(h => assert.ok(Number(h.star) >= 5));
          openingCount++;
        },
        round(round: number) { assert.equal(round, 1); roundCount++; },
        caption(value: string) { assert.match(value, /录像回放/); roundCount++; },
        async playRoundStart(plays: Msg[]) { assert.deepEqual(plays, []); },
        async play(plays: Msg[]) {
          assert.equal(plays[0].skill_bid, 200001);
          assert.equal((plays[0].effect_play as Msg[])[0].hp_changed, -460);
          attackCount++;
        },
      };
    },
  });
  const { enterCity } = load("game"), { Store } = load("store"), { Windows } = load("windows");
  const { Session } = load("shared/session");
  const { atlasFrame, spriteFrame } = load("cdn");
  const windows = new Windows(canvas);
  t.after(async () => { windows.destroy(); await settle(); });
  const calls: { cmd: number; body: Msg }[] = [];
  const toasts: string[] = [];
  const now = Math.floor(Date.now() / 1000);
  let free = 1, score = 1000, fights = 9, refreshed = false, claimed = false, ticketCount = 0, gold = 150;
  let backendCoin = 27000, displayedCoin = backendCoin;
  const formations = new Map<number, Msg>([[0, { type: 0, formation_type: 1, hallows_id: 0, pos_info: [{ pos: 4, id: 8699 }] }],
    [1, { type: 1, formation_type: 1, hallows_id: 0, pos_info: [{ pos: 2, id: 8698 }] }]]);
  let battle: { replay: boolean; opening: Msg; result: Msg } | undefined;
  let savedReplay: { opening: Msg; result: Msg } | undefined;
  const logs: Msg[] = [{
    rid: SECOND_ROBOT, srv_id: SERVER, name: "海军少尉", lev: 20, sex: 1, face: BUGGY, avatar_id: 0, power: 1479,
    score: -15, type: 2, ret: 2, replay_id: 0, time: now - 1800, face_update_time: 0, face_file: "",
  }];
  const visiting = heroes.slice(0, 6).map(({ bid, lev, star }, i) => ({
    pos: i + 1, bid, lev: lev - 3, star, break_lev: 0, use_skin: 0, resonate_lev: 0,
  }));
  function opponents() {
    return [FRIEND, FIRST_ROBOT, SECOND_ROBOT].map((rid, i) => ({
      idx: i + 1, rid, srv_id: SERVER, name: ["娜美", refreshed ? "无名剑士" : "草帽路人", "海军少尉"][i], lev: 20, sex: 1,
      face: i === 0 ? 20402 : BUGGY, power: 1420 - 40 * i, score: i === 0 && free === 0 ? 1005 : 1020 - 40 * i,
      get_score: 20 - i, status: Number(i === 0 && free === 0), p_list: visiting,
      face_update_time: 0, face_file: "", gid: 0, gsrv_id: "", gname: "",
    }));
  }
  const conn = {
    onFrame(_cmd: number, _msg: Msg) {},
    watchState() { return () => {}; },
    push(cmd: number, payload: Msg) { this.onFrame(cmd, decode(recv[cmd], encode(recv[cmd], payload))); },
    identity(level: number) { this.push(10301, { rid: RID, srv_id: SERVER, name: "索隆", lev: level, face_id: ZORO, power }); },
    wallet() { this.push(10302, { lev: LEV, coin: String(displayedCoin), gold: String(gold), hero_exp: "500" }); },
    bag() {
      const rows = [[TICKET, ticketCount], [10002, claimed ? 5 : 0]];
      this.push(10500, { volume: 100, item_list: rows.filter(([, count]) => count).map(([base_id, quantity], i) => ({
        id: i + 1, base_id, quantity, bind: 1, pos: i + 1, expire_type: 0, expire_time: 0, main_attr: [],
      })) });
    },
    send(cmd: number, payload: Msg) {
      if (cmd === 1197) return;
      const body = decode(send[cmd], encode(send[cmd], payload));
      calls.push({ cmd, body });
      queueMicrotask(() => {
        const answer = (reply: Msg) => this.push(cmd, reply);
        const ok = (extra: Msg = {}) => answer({ code: 1, msg: "", ...extra });
        switch (cmd) {
          case 13300: answer({ friend_list: [] }); break;
          case 13311: answer({ friend_req_list: [] }); break;
          case 13330: answer({ black_list: [] }); break;
          case 11025: answer({ num: 50, partners: heroes }); break;
          case 11211: answer(formations.get(Number(body.type))!); break;
          case 11212:
            assert.ok((body.pos_info as Msg[]).every(({ id }) => heroes.some(hero => hero.partner_id === id)));
            formations.set(Number(body.type), body);
            ok({ type: body.type, msg: "保存成功" }); break;
          case 20200:
            answer({ rank: score === 1000 ? 3 : 2, score, can_combat_num: free, buy_combat_num: 0,
              ref_time: refreshed ? now + 3 : 0, start_time: now - 3600, end_time: now + 7200, cont_win: Number(!free) });
            break;
          case 20201: answer({ type: 0, f_list: opponents() }); break;
          case 20202: {
            assert.deepEqual(body, { rid: FRIEND, srv_id: SERVER });
            answer({ ...opponents()[0], formation_type: 1, formation_lev: 1, p_list: visiting.map(hero => ({ ...hero, quality: 5 })) });
            break;
          }
          case 20206:
            refreshed = true; ok(); this.push(20201, { type: 0, f_list: opponents() }); break;
          case 20207:
            assert.deepEqual(body, { num: 2 });
            ticketCount += 2; gold -= 40; this.wallet(); this.bag(); ok({ msg: "购买成功" }); break;
          case 20208: answer({ had_combat_num: fights, num_list: claimed ? [{ num: 10 }] : [] }); break;
          case 20209:
            assert.deepEqual(body, { num: 10 });
            assert.equal(fights, 10); claimed = true; ok({ msg: "领取成功" }); break;
          case 10500: this.bag(); break;
          case 20203: {
            assert.deepEqual(body, { rid: FRIEND, srv_id: SERVER, is_auto: 0 });
            assert.equal(free, 1);
            const own = (formations.get(0)!.pos_info as Msg[]).map(({ id, pos }) => {
              const h = heroes.find(hero => hero.partner_id === id)!;
              return { group: 1, pos: formationCells[Number(pos) - 1], object_id: id, object_type: 2, object_bid: h.bid,
                object_name: h.bid === ZORO ? "索隆(和之国)" : "伙伴", owner_id: RID, owner_srv_id: SERVER,
                lev: h.lev, star: h.star, hp: 5210n, hp_max: 5210n };
            });
            const foes = visiting.map(h => ({
              group: 2, pos: 10 + formationCells[h.pos - 1], object_id: 9100 + h.pos, object_type: 2,
              object_bid: h.bid, object_name: "对手伙伴", owner_id: FRIEND, owner_srv_id: SERVER, lev: h.lev, star: h.star, hp: 460n, hp_max: 460n,
            }));
            // The H5 server commits the attempt, rewards, score, log and replay before acknowledging the fight.
            free--; fights++; score += 20; backendCoin += loot.num;
            const report = { ...logs[0], rid: FRIEND, name: "娜美", face: 20402, type: 1, score: 20, ret: 1, replay_id: 91, time: now };
            logs.unshift(report);
            savedReplay = {
              opening: { combat_type: 2, objects: own.concat(foes), a_object_num: own.length, current_wave: 1, total_wave: 1, play_speed: 1,
                actor_role_name: "索隆", target_role_name: "娜美", formation: [1, 2].map(group => ({ group, formation_type: 1, formation_lev: 1 })) },
              result: { result: 1, score, get_score: 20, tar_name: "娜美", tar_lev: 20, tar_face: 20402, target_role_name: "娜美",
                tar_score: 1005, lose_score: -15, items: [loot], replay_id: 91, hurt_statistics: [{ type: 1, partner_hurts: [
                  { rid: RID, srvid: SERVER, id: heroes[0].partner_id, bid: ZORO, star: 5, lev: 20, camp_type: 7, dps: 2760, cure: 0, be_hurt: 780, ext_data: [] },
                ] }] },
            };
            battle = { ...savedReplay, replay: false };
            this.push(13011, { buff_list: [] });
            ok();
            this.push(20000, { combat_type: 2, combat_map: 10008 });
            this.push(20027, savedReplay.opening);
            break;
          }
          case 20221:
            answer({ rank: 2, score, worship: 0, rank_list: [
              { rid: SECOND_ROBOT - 4_000_000_700, srv_id: SERVER, name: "航海家", lev: 30, face: BUGGY, rank: 1, score: 1100, power: 3120 },
              { rid: RID, srv_id: SERVER, name: "索隆", lev: LEV, face: ZORO, rank: 2, score, power },
              { rid: FRIEND, srv_id: SERVER, name: "娜美", lev: 20, face: 20402, rank: 3, score: 1005, power: 1420 },
            ] }); break;
          case 20222: answer({ log_list: logs }); break;
          case 20036:
            assert.deepEqual(body, { replay_id: 91, replay_srv_id: "" });
            assert.ok(savedReplay);
            battle = { ...savedReplay, replay: true };
            this.push(20000, { combat_type: 2, combat_map: 0 });
            ok();
            this.push(20027, savedReplay.opening);
            break;
          case 20001: {
            assert.ok(battle && savedReplay);
            const objects = battle.opening.objects as Msg[];
            ok();
            this.push(20002, { combat_type: 2, action_count: 1, pos: objects[0].pos, skill_plays: [],
              all_alive: objects.map(({ pos }) => ({ pos })) });
            break;
          }
          case 20019: {
            assert.ok(battle);
            const objects = battle.opening.objects as Msg[];
            const actor = objects[0].pos, target = objects.find(h => h.group === 2)!.pos;
            this.push(20004, { skill_plays: [{ order: 1, actor, target, skill_bid: 200001,
              effect_play: [{ order: 1, actor, target, hp_changed: -460, hp: 0n, is_hit: 1, is_dead: 1 }] }] });
            break;
          }
          case 20005:
            assert.ok(battle);
            if (battle.replay) this.push(20006, { result: 1, combat_type: 1002 });
            else {
              displayedCoin = backendCoin; this.wallet(); this.push(20210, battle.result);
              this.push(20201, { type: 1, f_list: [opponents()[0]] });
            }
            battle = undefined;
            break;
          default: assert.fail(`Unexpected arena request ${cmd}`);
        }
      });
    },
  };
  const session = new Session(conn), store = new Store(session);
  conn.identity(7);
  await enterCity({ session, store, windows, query: new URLSearchParams(), log: { record() {} },
    toast: (message: string) => toasts.push(message), ensureConnected: async () => {} });
  await settle();

  function node(name: string, root = canvas) {
    const n = findActive(root, name);
    assert.ok(n, `Visible ${name} was not found`);
    return n;
  }
  const text = (name: string, root = canvas) => node(name, root).getComponent(cc.Label).string;
  const sprite = (name: string, root = canvas) => node(name, root).getComponent(cc.Sprite).spriteFrame;
  async function click(name: string, root = canvas) { tapCenter(node(name, root)); await settle(); }
  const sent = (cmd: number) => calls.filter(call => call.cmd === cmd);
  const last = (cmd: number) => sent(cmd).at(-1)?.body;

  await click("build_3");
  assert.equal(toasts.at(-1), "竞技场需达到 8 级");
  assert.equal(sent(20200).length, 0);
  conn.identity(LEV);
  conn.wallet();
  conn.bag();
  await click("build_3");
  const arena = node("arena_page");
  const list = node("scroll_container", arena);
  const viewport = node("arena_list_viewport", list);
  assert.equal(text("win_title", arena), "竞技场");
  assert.equal(text("score", arena), "1000");
  assert.equal(text("rank", arena), "排名: 3名");
  assert.equal(text("text_add_time", arena), "免费1 · 0");
  assert.equal(sprite("background", arena), await spriteFrame("bg/battle/10005/b_bg.webp"));
  assert.equal(sprite("Sprite_8", arena), await spriteFrame("bg/bigbg_4.webp"));
  assert.equal(text("role_name", node("arena_opponent_2", list)), "草帽路人");
  const opponentsShown = [1, 2, 3].map(i => node(`arena_opponent_${i}`, list));
  opponentsShown.forEach(row => assertInside(row, viewport));
  const [a, b, c] = opponentsShown.map(bounds);
  assert.equal(a.left, b.left);
  assert.equal(a.left, c.left);
  assert.equal(a.top - b.top, 137);
  assert.equal(b.top - c.top, 137);

  setVisibleHeight(1440);
  opponentsShown.forEach(row => assertInside(row, viewport));
  setVisibleHeight(1280);
  await click("refresh_btn", arena);
  assert.equal(sent(20206).length, 1);
  assert.equal(text("role_name", node("arena_opponent_2", list)), "无名剑士");
  await click("refresh_btn", arena);
  assert.equal(sent(20206).length, 1);
  assert.match(toasts.at(-1)!, /秒后刷新/);

  await click("arena_player_head", node("arena_opponent_1", list));
  assert.deepEqual(last(20202), { rid: FRIEND, srv_id: SERVER });
  const detail = node("arena_opponent");
  const enemyView = node("scroll_view", detail), enemyRoster = node("content", enemyView).children;
  assert.equal(enemyRoster.length, 6);
  assert.ok(enemyRoster.every((card, i) => !i || card.position.x - enemyRoster[i - 1].position.x === 110));
  enemyRoster.slice(0, 5).forEach(row => assertInside(row, enemyView));
  swipe(enemyView, -160, 0);
  await settle();
  enemyRoster.slice(1).forEach(row => assertInside(row, enemyView));
  await click("challenge_btn", detail);
  const form = node("formation_panel");
  const heroView = node("lay_scrollview", form);
  const cards = node("content", heroView).children;
  assert.equal(cards.length, heroes.length);
  cards.forEach(card => assertInside(card, heroView));
  assert.equal(new Set(cards.slice(0, 5).map(card => card.worldPosition.y)).size, 1);
  assert.equal(new Set(cards.slice(0, 5).map(card => card.worldPosition.x)).size, 5);
  assert.notEqual(cards[4].worldPosition.y, cards[5].worldPosition.y);
  assert.deepEqual(last(11211), { type: 0 });
  assert.equal(findActive(form, "formation_tab_1"), undefined);
  assert.equal(text("label", node("formation_tab_0", form)), "队伍");
  // Replace the hero in the sixth saved position through the original picker.
  const removed = node("hero_50504", heroView);
  await click(removed.name, heroView);
  await click("hero_40504", heroView);
  const fight = node("fight_btn", form);
  const p = bounds(fight);
  tapAt(p.right - 8, (p.top + p.bottom) / 2);
  await settle();
  const attack = (last(11212)?.pos_info as Msg[]);
  assert.deepEqual(attack, slots(heroes.slice(0, 5).concat(heroes[6])), "fallback keeps roster order and the user's edit");
  assert.equal(sent(20203).length, 1, toasts.join(" / "));
  const result = node("arena_result");
  assert.equal(text("settlement_score", result), "1020");
  assert.equal(text("settlement_score_change", result), "+20");
  assert.equal(text("settlement_foe_score_change", result), "-15");
  assert.deepEqual(sprite("success_bg", result).rect, (await atlasFrame("ui/common/common.json", "common_1064.png")).rect);
  assert.equal(text("num", node("arena_item_1", result)), "20,000"); // MoneyTool.GetMoneyString
  assert.equal(store.assets.coin, 47000);
  await click("harm_btn", result);
  const stats = node("arena_statistics");
  assert.equal(text("progress_value", stats), "2760");
  await click("close_btn", stats);
  await click("cancel_btn", result);
  assert.equal(text("score", arena), "1020");
  assert.equal(text("rank", arena), "排名: 2名");
  assert.equal(text("text_add_time", arena), "免费0 · 0");
  assert.equal(text("change_num", arena), "( 挑战10次 )");
  assert.ok(node("finish_img", node("arena_opponent_1", arena)));

  await click("challenge_btn", node("arena_opponent_2", arena));
  assert.equal(toasts.at(-1), "挑战次数不足");
  assert.equal(sent(11211).length, 1);
  assert.equal(sent(20203).length, 1);
  await click("protect_btn", arena);
  const defense = node("formation_panel");
  assert.equal(text("label", node("formation_tab_1", defense)), "竞技场防守");
  assert.deepEqual(last(11211), { type: 1 });
  // A stale pre-H5 roster update cannot add a four-star hero to the arena picker.
  conn.push(11001, { partners: [{ partner_id: 8698, bid: 10401, lev: 30, star: 4, power: 900 }] });
  await settle();
  assert.equal(findActive(node("lay_scrollview", defense), "hero_10401"), undefined);
  await click("save_btn", defense);
  assert.deepEqual(last(11212), { type: 1, formation_type: 1, hallows_id: 0, pos_info: slots(heroes.slice(0, 6)) });
  await click("close_btn", defense);

  await click("tab_btn_2", arena);
  const rank = node("arena_rank_panel", arena);
  assert.equal(text("arena_rank_score", node("my_container", rank)), "段位积分:1020");
  assert.equal(text("role_name", node("arena_rank_1", rank)), "航海家");
  for (const i of [1, 2, 3]) assertInside(node(`arena_rank_${i}`, rank), node("arena_list_viewport", rank));
  await click("tab_btn_1", arena);

  await click("my_log_btn", arena);
  const reports = node("arena_reports");
  const entry = node("arena_report_1", reports), older = node("arena_report_2", reports);
  assert.equal(text("fight_type", entry), "进攻成功");
  assert.equal(text("report_score", entry), "+20");
  assert.equal(text("fight_type", older), "防守失败");
  assert.equal(text("report_score", older), "-15");
  assert.deepEqual(sprite("check_fight_btn", entry).rect, (await atlasFrame("ui/common/common.json", "txt_cn_common_90006.png")).rect);
  [entry, older].forEach(row => assertInside(row, node("arena_list_viewport", reports)));
  await click("check_fight_btn", entry);
  assert.deepEqual(last(20036), { replay_id: 91, replay_srv_id: "" });
  assert.deepEqual([openingCount, roundCount, attackCount], [2, 2, 2]);
  assert.equal(findActive(canvas, "arena_result"), undefined);
  assert.equal(free, 0);
  assert.equal(score, 1020);
  assert.equal(logs.length, 2);
  assert.equal(backendCoin, 47000);
  assert.equal(displayedCoin, backendCoin);
  assert.equal(fights, 10);
  await click("close_btn", reports);

  await click("box_1", arena);
  assert.equal(store.items.find((item: { base_id: number }) => item.base_id === 10002)?.quantity, 5);
  await click("box_1", arena);
  assert.equal(text("chest_quantity", arena), "x5");
  await click("chest_reward", arena);
  await click("addtimes_btn", arena);
  const purchase = node("arena_purchase");
  await click("btn_add", purchase);
  assert.equal(text("ticket_cost", purchase), "40");
  await click("btn_buy", purchase);
  assert.equal(text("text_add_time", arena), "免费0 · 2");
  assert.equal(toasts.at(-1), "购买成功");
  await click("close_btn", arena);
  assert.equal(findActive(canvas, "arena_page"), undefined);
});

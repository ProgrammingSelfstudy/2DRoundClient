import assert from "node:assert/strict";
import { test } from "node:test";
import { decode, encode, type Msg } from "../src/proto/codec.ts";
import { recv, send } from "../src/proto/schema.ts";
import { cocosFixture, findActive } from "./fixtures/cocos.mjs";

const releaseDir = process.env.ENDLESS_RELEASE;

test("the original endless card opens, claims, and plays consecutive waves with five-star formations", {
  skip: !releaseDir && "requires the endless overlay and Cocos fixture",
}, async context => {
  const player = { rid: 80, srv_id: "symlf_1", lev: 91, name: "索隆", face_id: 70501 };
  const partner = { partner_id: 81, bid: 70501, star: 6, lev: 30, power: 6000 };
  const low = { partner_id: 82, bid: 10401, star: 4, lev: 35, power: 8000 };
  const team = [partner].concat([10508, 20504, 30504, 50504, 40504].map((bid, index) => ({
    partner_id: 83 + index, bid, star: 5, lev: 30, power: 5000 - index * 100,
  })));
  const played: number[] = [];
  const { canvas, cc, load, tapCenter, settle, assertInside, wheel } = await cocosFixture({
    engineDir: process.env.COCOS_JS_DIR, typescriptPath: process.env.COCOS_TYPESCRIPT, releaseDir, designOrigin: true,
    battleScene(engine, parent) {
      const root = new engine.Node("endless_combat");
      root.active = false;
      parent.addChild(root);
      return { root, stop() {}, show(on: boolean) { root.active = on; }, round() {}, play() {},
        async start(opening: Msg, map: number) {
          assert.equal(map, 10011);
          played.push(Number((opening.extra_args as Msg[])[0].param));
        },
      };
    },
  });
  const windows = new (load("windows").Windows)(canvas);
  context.after(async () => { windows.destroy(); await settle(); });
  const requests: number[] = [], formations: number[] = [], notices: string[] = [];
  let wave = 0, clears = 5, claimed = false;
  const socket = {
    onFrame(_cmd: number, _msg: Msg) {},
    watchState() { return () => {}; },
    push(cmd: number, msg: Msg) { this.onFrame(cmd, decode(recv[cmd], encode(recv[cmd], msg))); },
    send(cmd: number, args: Msg) {
      if (cmd === 1197) return;
      const body = decode(send[cmd], encode(send[cmd], args));
      requests.push(cmd);
      queueMicrotask(() => {
        const answer = (msg: Msg) => this.push(cmd, msg);
        const openWave = () => this.push(20027, { combat_type: 11, extra_args: [{ param: wave }] });
        switch (cmd) {
          case 23900: answer({ type: 0, select_type: 2, next_type: 3, next_time: 7200, current_round: 1, max_round: clears }); return;
          case 23902: answer({ type: 5, round: wave }); return;
          case 23903: answer({ type: body.type, id: claimed ? 2 : 1, max_id: clears, status: Number(!claimed), rewarded: claimed ? [{ id: 1 }] : [] }); return;
          case 23904: assert.deepEqual(body, { id: 1, type: 5 }); claimed = true; answer({ code: 1, type: 5 }); return;
          case 23913: answer({ my_idx: 1, rank_list: [{ ...player, idx: 1, val: clears }] }); return;
          case 23906: answer({ list: [] }); return;
          case 11025: answer({ partners: [low].concat(team) }); return;
          case 11211:
            formations.push(Number(body.type));
            answer({ type: body.type, formation_type: 1, pos_info: [{ pos: 1, id: low.partner_id }] }); return;
          case 23901:
            assert.deepEqual(body, { type: 5, formation_type: 1, pos_info: team.map((member, index) => ({
              pos: index + 1, id: member.partner_id, owner_id: player.rid, owner_srv_id: player.srv_id,
            })), hallows_id: 0 });
            wave = 1;
            answer({ code: 1 });
            this.push(23910, { is_select: 1, formation_type: 1, formation_lev: 1, round: wave,
              list: [{ group_id: 1, buff_id: 101 }, { group_id: 2, buff_id: 201 }, { group_id: 3, buff_id: 301 }],
              partner: [{ ...partner, id: partner.partner_id, hp_per: 100 }] }); return;
          case 23911: assert.equal(body.buff_id, 101); answer({ code: 1 }); openWave(); return;
          case 20001: this.push(20002, { combat_type: 11, action_count: 1 }); return;
          case 20019: this.push(20004, { skill_plays: [] }); return;
          case 20005:
            this.push(20006, { combat_type: 11, result: wave === 1 ? 1 : 2, show_panel_type: 1 });
            if (wave === 1) { wave++; openWave(); } else wave = 0;
            return;
          default: assert.fail(`Unexpected protocol ${cmd}`);
        }
      });
    },
  };
  const session = new (load("shared/session").Session)(socket);
  const store = new (load("store").Store)(session);
  socket.push(10301, player);
  const dungeons = load("dailydungeons").dailyDungeonFeature({ session, store, windows,
    query: new URLSearchParams(), ensureConnected: async () => {}, toast: (notice: string) => notices.push(notice), log: { record() {} } });
  const node = (name: string, root = canvas) => {
    const found = findActive(root, name);
    assert.ok(found, `${name} not visible: ${notices.join(" / ")} (${requests.join(", ")})`);
    return found;
  };
  const click = async (name: string, root = canvas) => { tapCenter(node(name, root)); await settle(); };
  await dungeons.open("dungeons");
  const menu = node("esercise_window"), card = node("training_entry_2", menu);
  assertInside(node("itemBG", card), node("scoreView", menu));
  await click("itemBG", card);
  const home = node("endlesstrail_main_window");
  const assertSupportButton = () => {
    const button = node("friend_btn", home);
    assert.ok(button.getComponent(cc.Sprite)?.spriteFrame);
    assert.equal(node("label", button).getComponent(cc.Label).string, "好友助阵");
    assert.ok(!findActive(button.parent, "Image_16"), "the empty support bubble must stay hidden");
    assert.ok(!findActive(button.parent, "friend_container"));
  };
  assertSupportButton();
  await click("info_touch", home);
  const rewards = node("endlesstrail_reward_window"), view = node("viewport", rewards);
  assertInside(node("endless_reward_1", view), view);
  wheel(view, -100000);
  await settle();
  assertInside(node("endless_reward_300", view), view);
  wheel(view, 100000);
  await settle();
  await click("btn_receive", node("endless_reward_1", view));
  assert.equal(claimed, true);
  await click("close_btn", rewards);
  await click("rank_info_btn", home);
  const rank = node("endless_rank_window");
  assertInside(node("endless_rank_1", rank), node("viewport", rank));
  await click("close_btn", rank);
  await click("ack_btn", home);
  const form = node("formation_panel");
  assert.equal(findActive(form, "hero_10401"), undefined);
  await click("fight_btn", form);
  const buffs = node("endlesstrail_buff_view");
  assertInside(node("endless_buff_101", buffs), node("buff_container", buffs));
  assertInside(node("endless_buff_301", buffs), node("buff_container", buffs));
  await click("select_btn", node("endless_buff_101", buffs));
  assert.deepEqual(played, [1, 2]);
  assert.equal(requests.filter(command => command === 23901).length, 1);
  assert.equal(node("personal_record", home).getComponent(cc.Label).string, "5");
  await click("dungeon_result_confirm", node("battle_fail_view"));
  await click("close_btn", home);
  clears = 200;
  await click("itemBG", card);
  await click("tab_btn_2", home);
  assertSupportButton();
  await click("ack_btn", home);
  const rotating = node("formation_panel"), roster = node("lay_scrollview", rotating);
  assert.deepEqual(formations, [7, 35]);
  assertInside(node("hero_20504", roster), roster);
  assert.equal(findActive(roster, "hero_70501"), undefined);
});

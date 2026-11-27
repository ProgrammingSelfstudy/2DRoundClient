import assert from "node:assert/strict";
import { test } from "node:test";
import { decode, encode, type Msg } from "../src/proto/codec.ts";
import { recv, send } from "../src/proto/schema.ts";
import { cocosFixture, findActive } from "./fixtures/cocos.mjs";

const releaseDir = process.env.MINE_RELEASE;

test("水晶秘境 stands in for floor 10, lists its mines, opens one, buys a challenge, takes a box, shows the panels and goes on", {
  skip: !releaseDir && "Set MINE_RELEASE to a release with the sky island and crystal mine overlay",
}, async context => {
  const { canvas, load, tapAt, tapCenter, settle, assertInside } = await cocosFixture({
    engineDir: process.env.COCOS_JS_DIR, typescriptPath: process.env.COCOS_TYPESCRIPT, releaseDir, designOrigin: true,
  });
  const windows = new (load("windows").Windows)(canvas);
  context.after(async () => { windows.destroy(); await settle(); });
  const epoch = 1795400000;
  const hero = { partner_id: 81, bid: 70501, star: 5, lev: 30, power: 6000 };
  const requests: { cmd: number; body: Msg }[] = [], notices: string[] = [];
  let floor = 10, count = 0, bought = 0, taken: number[] = [];
  // nine mines: a guard's (room 1), another role's (room 7, protected), the role's own (room 13)
  const places = [1, 4, 7, 9, 13, 17, 19, 21, 25].map(room => ({
    room_id: room, rid: room === 7 ? 99 : room === 13 ? 28 : 0, srv_id: room === 7 ? "s2" : room === 13 ? "s1" : "", lev: 60,
    name: room === 7 ? "别人" : room === 13 ? "我" : "灵矿守护者", mine_id: 101011, face: 0, status: room === 7 ? 2 : 0,
  }));
  const sock = {
    onFrame(_cmd: number, _msg: Msg) {},
    watchState() { return () => {}; },
    push(cmd: number, msg: Msg) { this.onFrame(cmd, decode(recv[cmd], encode(recv[cmd], msg))); },
    base() {
      this.push(20600, { pass_id: floor, pass_num: 0, id: floor, room: 13, is_kill_boss: 0, map_id: 1, is_all_finish: 0,
        start_time: epoch, end_time: epoch + 172800, current_id: floor });
    },
    send(cmd: number, data: Msg) {
      if (cmd === 1197) return;
      const body = decode(send[cmd], encode(send[cmd], data));
      requests.push({ cmd, body });
      queueMicrotask(() => {
        switch (cmd) {
          case 11025: this.push(cmd, { num: 50, partners: [hero] }); return;
          case 20600: this.base(); return;
          case 20601: this.push(cmd, { buff_list: [], holiday_buff_list: [] }); return;
          case 20602: this.push(cmd, { room_list: [] }); return;
          case 20604: this.push(20604, { id: 81, combat_num: 0, partners: [{ ...hero, now_hp: 1000, hp: 1000, skills: [] }] }); return;
          case 20609: this.push(cmd, { skill_list: [] }); return;
          case 20634: this.push(cmd, { kill_mon: 0, list: [] }); return;
          case 20640: this.push(cmd, { floor: body.floor, count, occupy_count: 1, list: places, buy_count: bought }); return;
          case 20641: this.push(cmd, { room_id: body.room_id, mine_id: 101011, rid: 0, srv_id: "", name: "灵矿守护者", lev: 80, face: 0,
            power: 68945, plunder_count: 3, occupy_time: 0, defense: [{ pos: 1, id: 1, bid: 70501, lev: 80, star: 5, use_skin: 0 }],
            items: [{ item_id: 32, num: 50 }], id: 1, hallows_id: 0 }); return;
          case 20647: this.push(cmd, { had_combat_num: 4, num_list: taken.map(num => ({ num })), count: 0 }); return;
          case 20648: taken.push(Number(body.num)); this.push(cmd, { code: 1, msg: "领取成功", num: body.num }); return;
          case 20655: count = 1; bought = 1; this.push(cmd, { code: 1, msg: "购买成功", count, buy_count: bought }); return;
          case 20652: this.push(cmd, { mine_list: [{ floor: 10, room_id: 13, mine_id: 101011, occupy_time: epoch - 600, primary_count: 0, senior_count: 0,
            hook_items: [{ item_id: 32, num: 50 }] }] }); return;
          case 20653: this.push(cmd, { floor_list: [{ floor: 10 }] }); return;
          case 20644: this.push(cmd, { log_list: [{ rid: 99, srv_id: "s2", name: "别人", lev: 60, face: 0, power: 1, floor: 10, room_id: 13,
            mine_id: 101011, ret: 2, replay_id: 0, time: epoch - 60, loss: [{ item_id: 32, num: 50 }] }] }); return;
          case 20620:
            if (Number(body.room_id) === 13 && Number(body.action) === 1) { floor = 11; this.base(); this.push(20602, { room_list: [] }); }
            this.push(cmd, { code: 2, msg: "", room_id: body.room_id, action: body.action }); return;
          default: assert.fail(`Unexpected protocol ${cmd}`);
        }
      });
    },
  };
  const session = new (load("shared/session").Session)(sock);
  const store = new (load("store").Store)(session);
  sock.push(1169, { time: epoch });
  sock.push(10301, { lev: 60, rid: 28, srv_id: "s1" });
  const feature = load("adventure").adventureFeature({ session, store, windows, ensureConnected: async () => {},
    toast: (message: string) => notices.push(message), log: { record() {} } }, () => {});
  const node = (name: string, root = canvas) => {
    const found = findActive(root, name);
    assert.ok(found, `${name} not visible: ${notices.join(" / ")} (${requests.map(r => r.cmd).join(", ")})`);
    return found;
  };
  const click = async (name: string, root = canvas) => { tapCenter(node(name, root)); await settle(); };
  const wait = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));
  const shut = async (name: string) => { node(name); tapAt(10, 10); await settle(); assert.equal(findActive(canvas, name), undefined); };

  // floor 10 is a mine floor: the mine window, not the rooms
  await feature.open();
  await settle();
  await wait(50);
  await settle();
  const page = node("adventure_mine_window");
  assert.equal(findActive(canvas, "adventure_main_window"), undefined);
  assert.deepEqual(requests.find(r => r.cmd === 20640)?.body, { floor: 10, is_notice: 1 });
  const field = node("cell_container", page);
  for (const spot of places) assertInside(node(`mine_place_${spot.room_id}`, field), field);
  const at = (room: number) => node(`mine_place_${room}`, field).worldPosition;
  assert.ok(at(1).x < at(4).x && at(1).y > at(21).y && Math.abs(at(1).y - at(4).y) < 1);
  assert.equal(node("name", node(`mine_place_13`, field)).getComponent("cc.Label").string, "我的灵矿");
  node("mark_img", node(`mine_place_13`, field));
  node("mine_head", node(`mine_place_7`, field));

  // a guard's mine: 准备进攻 with the guard's heroes and the plunder
  await click("container", node("mine_place_1", field));
  await wait(50);
  await settle();
  const panel = node("adventure_mine_fight_panel");
  assert.equal(node("win_title", panel).getComponent("cc.Label").string, "准备进攻");
  node("challenge_btn", panel);
  assert.equal(findActive(panel, "left_btn"), undefined);
  node("mine_defender_1", panel);
  node("reward_32", panel);
  // no challenge left: 挑战 asks to buy one first
  await click("challenge_btn", panel);
  await wait(50);
  await settle();
  // one place only at level 60, held already: 当前灵矿占领数量已达上限 first, then the purchase
  assert.match(node("dungeon_confirm_text").getComponent("cc.Label").string, /占领数量已达上限/);
  tapCenter(node("ok_btn"));
  await settle();
  await wait(50);
  await settle();
  assert.match(node("dungeon_confirm_text").getComponent("cc.Label").string, /挑战次数不足, 是否花费 钻石50/);
  tapCenter(node("ok_btn"));
  await settle();
  await wait(20);
  assert.ok(requests.some(r => r.cmd === 20655), requests.map(r => r.cmd).join(","));
  assert.ok(notices.includes("购买成功"));
  await shut("adventure_mine_fight_panel");

  // the challenge boxes: 3 and 5 are reached with 4 fights? 3 is, so it is taken; 5 is not and shows what it holds
  await click("mine_box_3", page);
  await wait(20);
  assert.deepEqual(requests.filter(r => r.cmd === 20648).map(r => r.body.num), [3]);
  await click("mine_box_5", page);
  await wait(50);
  await settle();
  node("mine_box_tips");
  tapAt(10, 10);
  await settle();
  assert.equal(findActive(canvas, "mine_box_tips"), undefined);

  // 我的灵矿, 水晶秘境 (the floors), 防守记录
  await click("my_mine_btn", page);
  await wait(50);
  await settle();
  const mine = node("adventure_mine_my_info_panel");
  node("my_mine_1", mine);
  assert.equal(node("lock_label", node("my_mine_2", mine)).getComponent("cc.Label").string, "达到100级解锁");
  await shut("adventure_mine_my_info_panel");
  await click("moon_btn", page);
  await wait(50);
  await settle();
  node("mine_floor_10", node("adventure_mine_layer_panel"));
  await shut("adventure_mine_layer_panel");
  await click("record_btn", page);
  await wait(50);
  await settle();
  node("strike_back_btn", node("mine_log_1"));
  await shut("adventure_mine_fight_record_panel");

  // 继续冒险: the door of the mine floor, then the rooms of floor 11
  await click("gotoadventure_btn", page);
  await wait(50);
  await settle();
  assert.ok(requests.some(r => r.cmd === 20620 && Number(r.body.room_id) === 13 && Number(r.body.action) === 1));
  node("adventure_main_window");
  assert.equal(findActive(canvas, "adventure_mine_window"), undefined);
  // passed floor 10: the map's mine button is there
  node("mine_btn", node("adventure_main_window"));
  feature.close();
});

import assert from "node:assert/strict";
import { test } from "node:test";
import { decode, encode, type Msg } from "../src/proto/codec.ts";
import { recv, send } from "../src/proto/schema.ts";
import { cocosFixture, findActive } from "./fixtures/cocos.mjs";

const releaseDir = process.env.ESCORT_RELEASE;

test("the original escort entry hires, confirms spending, and keeps target and log rows inside their viewports", {
  skip: !releaseDir && "requires the escort overlay and Cocos fixture",
}, async context => {
  const { canvas, cc, load, tapCenter, settle, assertInside, wheel } = await cocosFixture({
    engineDir: process.env.COCOS_JS_DIR, typescriptPath: process.env.COCOS_TYPESCRIPT, releaseDir, designOrigin: true,
    battleScene(engine, parent) {
      const root = new engine.Node("escort_combat");
      parent.addChild(root);
      return { root, stop() {}, show(on: boolean) { root.active = on; }, round() {}, play() {},
        async start(opening: Msg, map: number) { assert.equal(opening.combat_type, 13); assert.equal(map, 10012); } };
    },
  });
  const windows = new (load("windows").Windows)(canvas);
  context.after(async () => { windows.destroy(); await settle(); });
  const notices: string[] = [], requests: number[] = [];
  const now = Math.floor(Date.now() / 1000);
  const player = { rid: 50, srv_id: "symlf_1", lev: 45, name: "船长", face_id: 70501 };
  const targets = Array.from({ length: 15 }, (_, index) => ({ rid: index + 70, srv_id: player.srv_id,
    quality: 2, name: `雇主${index}`, end_time: now + 900, plunder_lists: [] }));
  const hero = { partner_id: 81, bid: 70501, star: 6, lev: 30, power: 6000 };
  let state = { status: 0, quality: 1, end_time: 0, datas: [{ id: 6, val: 3 }] }, helped = false;
  const sock = {
    onFrame(_cmd: number, _msg: Msg) {},
    watchState() { return () => {}; },
    push(cmd: number, msg: Msg) { this.onFrame(cmd, decode(recv[cmd], encode(recv[cmd], msg))); },
    send(cmd: number, args: Msg) {
      if (cmd === 1197) return;
      const body = decode(send[cmd], encode(send[cmd], args));
      requests.push(cmd);
      queueMicrotask(() => {
        const reply = (msg: Msg) => this.push(cmd, msg);
        const status = () => { this.push(24020, { code: 0 }); this.push(24006, state); };
        switch (cmd) {
          case 24000: status(); reply({ plunders: targets }); return;
          case 24006: status(); return;
          case 24001: assert.equal(body.type, 1); state.quality = 2; reply({ result: 1 }); return;
          case 24002: state.status = 1; state.end_time = now + 610; reply({ result: 1 }); return;
          case 24003: state.end_time = now - 1; reply({ result: 1 }); return;
          case 24004: state.status = 0; reply({ result: 1 }); return;
          case 24010: reply({ ...targets[0], lev: 42, face: 70501, p_list: [{ ...hero, pos: 1 }] }); return;
          case 11025: reply({ partners: [hero] }); return;
          case 11211: reply({ type: 0, formation_type: 1, pos_info: [{ pos: 1, id: hero.partner_id }] }); return;
          case 11212: assert.deepEqual(body.pos_info, [{ pos: 1, id: hero.partner_id }]); reply({ code: 1 }); return;
          case 24011: assert.equal(body.rid, 70); this.push(20027, { combat_type: 13 }); reply({ result: 1 }); return;
          case 20001: this.push(20002, { action_count: 1 }); return;
          case 20019: this.push(20004, { skill_plays: [] }); return;
          case 20005: this.push(24012, { result: 1, item_rewards: [{ bid: 2, num: 10 }] }); return;
          case 24013: reply({ type: body.type, logs: Array.from({ length: 10 }, (_, index) => ({ id: index + 1,
            rid: 70, srv_id: player.srv_id, quality: 1, face: player.face_id, lev: player.lev, name: "对手", ret: 1,
            help_count: Number(helped && index === 0), time: now, items: [{ bid: 2, num: 3 }] })) }); return;
          case 24017: assert.equal(body.id, 1); helped = true; reply({ code: 1 }); return;
          default: assert.fail(`Unexpected protocol ${cmd}`);
        }
      });
    },
  };
  const session = new (load("shared/session").Session)(sock);
  const store = new (load("store").Store)(session);
  sock.push(10301, player);
  sock.push(1169, { time: now });
  const app = { session, store, windows, ensureConnected: async () => {}, toast: (notice: string) => notices.push(notice), log: { record() {} } };
  const feature = load("escort").escortFeature(app, () => {});
  const node = (name: string, root = canvas) => {
    const found = findActive(root, name);
    assert.ok(found, `${name} not visible: ${notices.join(" / ")} (${requests.join(", ")})`);
    return found;
  };
  const click = async (name: string, root = canvas) => { tapCenter(node(name, root)); await settle(); };
  const bar = windows.layer("bar"), handle = new cc.Node("handle");
  handle.layer = bar.layer;
  handle.addComponent(cc.UITransform).setContentSize(74, 74);
  bar.addChild(handle);
  const icons = await load("iconbar").buildIconBar(bar, handle);
  icons.onIcon((id: number, name: string) => {
    assert.equal(id, 17);
    assert.equal(load("polishnav").entryId(name), "escort");
    void feature.open().catch((err: Error) => notices.push(err.message));
  });
  icons.setLevel(31);
  assert.equal(findActive(icons.root, "护送"), undefined);
  icons.setLevel(32);
  await settle();
  await click("button", node("护送", icons.root));
  const page = node("escort_main_window"), viewport = node("container", page);
  assertInside(node("escort_player_70", viewport), viewport);
  assertInside(node("escort_player_72", viewport), viewport);
  wheel(viewport, -100000);
  assertInside(node("escort_player_84", viewport), viewport);
  wheel(viewport, 100000);
  await click("finish_btn", page);
  const hire = node("escort_employ_window"), hireView = node("list_view", hire);
  assertInside(node("item_1", hire), hireView);
  assertInside(node("item_5", hire), hireView);
  await click("refresh_btn", hire);
  await click("cancel_btn", node("common_alert"));
  assert.equal(requests.includes(24001), false);
  await click("refresh_btn", hire);
  await click("ok_btn", node("common_alert"));
  assert.equal(state.quality, 2);
  await click("confirm_btn", hire);
  assert.equal(state.status, 1);
  await click("touch", node("escort_player_50", viewport));
  const own = node("escort_my_info_window");
  assertInside(node("hero_70501", own), node("Image_5", own));
  await click("finish_btn", own);
  await click("ok_btn", node("common_alert"));
  await click("finish_btn", page);
  assert.equal(state.status, 0);
  await click("touch", node("escort_player_70", viewport));
  const target = node("escort_plunder_window");
  assertInside(node("hero_70501", target), node("Image_5", target));
  await click("plunder_btn", target);
  await click("fight_btn", node("formation_panel"));
  await click("dungeon_result_confirm", node("battle_result_view"));
  await click("log_btn", page);
  const log = node("escort_log_window"), logs = node("viewport", log);
  assertInside(node("escort_log_1", logs), logs);
  wheel(logs, -100000);
  await settle();
  assertInside(node("escort_log_10", logs), logs);
  wheel(logs, 100000);
  await settle();
  await click("help_btn", node("escort_log_1", logs));
  assert.equal(helped, true);
  await click("tab_btn_2", log);
  const attack = node("viewport", log);
  assertInside(node("escort_log_1", attack), attack);
});

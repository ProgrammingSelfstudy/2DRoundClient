import assert from "node:assert/strict";
import { test } from "node:test";
import { decode, encode, type Msg } from "../src/proto/codec.ts";
import { recv, send } from "../src/proto/schema.ts";
import { cocosFixture, findActive } from "./fixtures/cocos.mjs";

const releaseDir = process.env.TRAININGCAMP_RELEASE;

test("all eight training lessons use original rows and loan slots and advance with the server result", {
  skip: !releaseDir && "requires the training camp overlay and Cocos fixture",
}, async context => {
  const played: number[] = [], hints: number[] = [];
  const { canvas, cc, load, tapCenter, settle, assertInside, wheel } = await cocosFixture({
    engineDir: process.env.COCOS_JS_DIR, typescriptPath: process.env.COCOS_TYPESCRIPT, releaseDir, designOrigin: true,
    battleScene(engine, parent) {
      const root = new engine.Node("camp_combat");
      parent.addChild(root);
      return { root, stop() {}, show(on: boolean) { root.active = on; }, round() {}, play() {},
        async start(opening: Msg, map: number) {
          assert.equal(map, 10030);
          assert.equal(opening.combat_type, 36);
          played.push(Number((opening.extra_args as Msg[])[0].param));
        } };
    },
  });
  const windows = new (load("windows").Windows)(canvas);
  context.after(async () => { windows.destroy(); await settle(); });
  const notices: string[] = [], requests: number[] = [];
  const loan = [96011, 96021, 96031, 96041, 96051, 96051, 0, 96081];
  const required: number[][] = [[], [96029], [96039], [96049], [96059], [96066],
    [96075, 96076, 96077, 96078, 96079], [96086, 96087, 96088, 96089]];
  const player = { rid: 77, srv_id: "symlf_1", lev: 25, name: "练习生", face_id: 70501 };
  let completed = 0, id = 0;
  const sock = {
    onFrame(_cmd: number, _msg: Msg) {},
    watchState() { return () => {}; },
    push(cmd: number, msg: Msg) { this.onFrame(cmd, decode(recv[cmd], encode(recv[cmd], msg))); },
    send(cmd: number, args: Msg) {
      if (cmd === 1197) return;
      const body = decode(send[cmd], encode(send[cmd], args));
      requests.push(cmd);
      queueMicrotask(() => {
        const answer = (msg: Msg) => this.push(cmd, msg);
        switch (cmd) {
          case 27600: answer({ ids: Array.from({ length: completed }, (_, index) => ({ id: index + 1 })), flag: Number(completed >= 7) }); return;
          case 27602:
            id = Number(body.id);
            assert.equal(id, completed + 1);
            answer({ flag: 1, is_first: 1, is_formation: 0 }); return;
          case 27603: hints.push(Number(body.id)); return;
          case 27601: {
            assert.equal(body.id, id);
            assert.equal(body.formation_type, id === 6 || id === 7 ? 4 : 1);
            const team = (body.pos_info as Msg[]).map(row => Number(row.id)).sort((left, right) => left - right);
            assert.deepEqual(team, required[id - 1].concat(loan[id - 1] || []).sort((left, right) => left - right));
            answer({ flag: 1 });
            this.push(20027, { combat_type: 36, extra_args: [{ param: id }] }); return;
          }
          case 20001: this.push(20002, { combat_type: 36, action_count: 1 }); return;
          case 20019: this.push(20004, { skill_plays: [] }); return;
          case 20005: completed++; this.push(20006, { combat_type: 36, result: 1, item_rewards: [{ bid: 3, num: 50 }] }); return;
          default: assert.fail(`Unexpected protocol ${cmd}`);
        }
      });
    },
  };
  const session = new (load("shared/session").Session)(sock);
  const store = new (load("store").Store)(session);
  sock.push(10301, player);
  const feature = load("trainingcamp").trainingCampFeature({ session, store, windows, ensureConnected: async () => {},
    toast: (message: string) => notices.push(message), log: { record() {} } }, () => {});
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
  icons.onIcon((icon: number, name: string) => {
    assert.equal(icon, 36);
    assert.equal(load("polishnav").entryId(name), "trainingcamp");
    void feature.open().catch((error: Error) => notices.push(error.message));
  });
  icons.setLevel(19);
  assert.equal(findActive(icons.root, "训练营"), undefined);
  icons.setLevel(20);
  await settle();
  await click("button", node("训练营", icons.root));
  const board = node("trainingcamp_window"), list = node("scroll_list", board);
  assertInside(node("camp_lesson_1", list), list);
  assert.equal(findActive(node("camp_lesson_2", list), "go_btn"), undefined);
  await click("tab_btn_2", board);
  assertInside(node("camp_lesson_8", list), list);
  assert.equal(findActive(node("camp_lesson_8", list), "go_btn"), undefined);
  await click("tab_btn_1", board);
  for (let stage = 1; stage <= 8; stage++) {
    if (stage === 8) await click("tab_btn_2", board);
    else if (stage > 2) {
      wheel(list, 100000);
      wheel(list, -210 * (stage - 2));
      await settle();
    }
    const row = node(`camp_lesson_${stage}`, list);
    assertInside(row, list);
    assertInside(node("reward_3", row), node("award_list", row));
    await click("go_btn", row);
    const duel = node("trainingcamp_main_window"), tips = node("trainingcamp_tips_view"), tipView = node("scroll_view", tips);
    if (stage === 1) {
      // the layout starts the paper and the instructor at 0.01 for an open timeline H5 does not play
      for (const name of ["container", "Image_2"]) {
        const part = node(name, tips);
        assert.ok(Math.abs(part.worldScale.x - 1) < 1e-6 && Math.abs(part.worldScale.y - 1) < 1e-6, `${name} must be shown at full size`);
        assert.ok(part.getComponent(cc.Sprite)?.spriteFrame, `${name} must carry its original picture`);
      }
      assertInside(node("camp_hint_0", tipView), tipView);
      wheel(tipView, -100000);
      assertInside(node("camp_hint_img_10", tipView), tipView);
    }
    await click("Image_1", tips);
    if (stage === 7) {
      await click("form_change_btn", duel);
      const picker = node("formation_picker");
      await click("formation_4", picker);
      await click("comfirm_btn", picker);
    } else {
      const roster = node("lay_scrollview", duel), lent = `camp_lent_${loan[stage - 1]}`;
      assertInside(node(lent, roster), roster);
      await click(lent, roster);
      assertInside(node(`camp_ally_${loan[stage - 1]}`, duel), node("left_panel", duel));
    }
    await click("go_btn", duel);
    await click("dungeon_result_confirm", node("battle_result_view"));
  }
  assert.deepEqual(played, [1, 2, 3, 4, 5, 6, 7, 8]);
  assert.deepEqual(hints, [7]);
  assert.equal(completed, 8);
  assert.equal(node("win_title", node("trainingcamp_tips_view")).getComponent(cc.Label).string, "训练结束");
});

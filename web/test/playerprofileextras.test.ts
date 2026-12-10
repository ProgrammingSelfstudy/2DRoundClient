import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { test } from "node:test";
import { cocosFixture, findActive } from "./fixtures/cocos.mjs";
import { decode, encode, type Msg } from "../src/proto/codec.ts";
import { recv, send } from "../src/proto/schema.ts";

const options = {
  engineDir: process.env.COCOS_JS_DIR,
  typescriptPath: process.env.COCOS_TYPESCRIPT,
  releaseDir: process.env.WIRE3_RELEASE,
};
const captures = process.env.CAPTURES;

test("original profile settings, decoration and space panels use the live role protocols", {
  skip: !(captures && options.releaseDir) && "requires CAPTURES and the dev54 profile overlay (WIRE3_RELEASE)",
}, async t => {
  assert.ok(options.engineDir && options.typescriptPath, "set COCOS_JS_DIR and COCOS_TYPESCRIPT");
  const trace = readFileSync(resolve(captures!, "original-2026-10-27/13-space-friend.jsonl"), "utf8")
    .trim().split("\n").map(line => JSON.parse(line));
  const captured = (cmd: number, match: (msg: Msg) => boolean = () => true) => {
    const frame = trace.find(line => line.cmd === cmd && line.dir === "s2c" && match(line.msg));
    assert.ok(frame, `capture for ${cmd}`);
    return decode(recv[cmd], Buffer.from(frame.payload_hex, "hex"));
  };
  const empty = captured(25837, msg => msg.num === 44 && msg.max_num === 0);
  const board = { rid: Number(empty.rid), srv_id: String(empty.srv_id) };
  const history = captured(25830, msg => msg.num === 10);
  const honors = captured(25806);
  const { cc, canvas, load, tapCenter, settle, wheel } = await cocosFixture({ ...options, designOrigin: true });
  const audio: AudioFixture[] = [];
  class AudioFixture {
    paused = true;
    plays = 0;
    constructor(source: string) { this.source = source; audio.push(this); }
    source: string;
    async play() { this.plays++; this.paused = false; }
    pause() { this.paused = true; }
  }
  const originalAudio = Object.getOwnPropertyDescriptor(globalThis, "Audio");
  Object.defineProperty(globalThis, "Audio", { value: AudioFixture, configurable: true });
  const windows = new (load("windows").Windows)(canvas);
  t.after(async () => {
    windows.destroy();
    await settle();
    if (originalAudio) Object.defineProperty(globalThis, "Audio", originalAudio);
    else Reflect.deleteProperty(globalThis, "Audio");
  });
  const requests: { cmd: number; body: Msg }[] = [], toasts: string[] = [];
  const calls = (cmd: number) => requests.filter(req => req.cmd === cmd).map(req => req.body);
  const messages: Msg[] = [];
  let equippedTitle = 0, model = 110501, sequence = 0;
  const post = (fields: Msg) => ({ ...board, bbs_id: ++sequence, bbs_type: 1, name: "冒险者", face_id: 10501,
    avatar_id: 2000, lev: 60, time: 1793162697, ...fields });
  const socket = {
    watchState() { return () => {}; },
    onFrame(_cmd: number, _msg: Msg) {},
    push(cmd: number, body: Msg) { this.onFrame(cmd, decode(recv[cmd], encode(recv[cmd], body))); },
    send(cmd: number, payload: Msg) {
      if (cmd === 1197) return;
      const body = decode(send[cmd], encode(send[cmd], payload));
      requests.push({ cmd, body });
      queueMicrotask(() => {
        const answer = (msg: Msg) => this.push(cmd, msg);
        switch (cmd) {
          case 13300: answer({ friend_list: [] }); return;
          case 13311: answer({ friend_req_list: [] }); return;
          case 13330: answer({ black_list: [] }); return;
          case 11025: answer({ partners: [], num: 50 }); return;
          case 11211: answer({ type: body.type, formation_type: 1, pos_info: [] }); return;
          case 10318: answer({ code: 1, msg: "", auto_pk: body.auto_pk }); return;
          case 10945: answer({ code: body.card_id === "OK" ? 1 : 0, msg: body.card_id === "OK" ? "兑换成功" : "兑换码不存在" }); return;
          case 10325: answer({ face_list: [{ face_id: 10501 }] }); return;
          case 21500: answer({ avatar_frame: [1000, 2000].map(base_id => ({ base_id })) }); return;
          case 21501: answer({ base_id: body.base_id }); return;
          case 10328: answer({ backdrop_list: [0, 100402].map(backdrop_id => ({ backdrop_id })) }); return;
          case 10329: answer({ code: 1, backdrop_id: body.backdrop_id }); return;
          case 23300: answer({ base_id: equippedTitle, honor: [{ base_id: 90003 }] }); return;
          case 23301: equippedTitle = Number(body.base_id); answer({ base_id: equippedTitle }); return;
          case 10345: answer({ use_id: model, list: [110501, 110502, 110401].map(id => ({ id })) }); return;
          case 10346: model = Number(body.id); answer({ code: 1, id: model }); return;
          case 25806: answer({ ...honors, honor_badges: [{ id: 1001 }] }); return;
          case 25830: answer(history); return;
          case 25835: messages.unshift(post({ msg: body.msg })); answer({ result: 1 }); return;
          case 25836: messages.unshift(post({ bbs_type: 2, reply_name: "冒险者", msg: body.msg })); answer({ result: 1 }); return;
          case 25837: answer({ ...empty, start: body.start, num: body.num, max_num: messages.length,
            room_bbs_info: messages.slice(Number(body.start), Number(body.start) + Number(body.num)) }); return;
          case 25838: messages.splice(messages.findIndex(row => row.bbs_id === body.bbs_id), 1);
            answer({ result: 1, bbs_id: body.bbs_id }); return;
          case 25839: answer({ result: 1, type: body.type }); return;
          case 25840: return;
          default: assert.fail(`Unexpected profile command ${cmd}`);
        }
      });
    },
  };
  const session = new (load("shared/session").Session)(socket), store = new (load("store").Store)(session);
  const social = new (load("shared/social").SocialSession)(session);
  let feedbackOpened = 0;
  socket.push(10301, { ...board, name: "冒险者", lev: 34, sex: 1, face_id: 10501, avatar_base_id: 1000, room_bbs_set: 1, gid: 7 });
  await load("game").enterCity({ session, store, windows, query: new URLSearchParams(), ensureConnected: async () => {},
    openFeedback: () => { feedbackOpened++; },
    toast: (text: string) => toasts.push(text), log: { record() {} } }, social);
  await settle();

  function node(name: string, within = canvas) {
    const found = findActive(within, name);
    assert.ok(found, `${name} is visible; last toast: ${toasts.at(-1)}`);
    return found;
  }
  const label = (name: string, within = canvas) => node(name, within).getComponent(cc.Label).string;
  const input = (name: string, within = canvas) => node(name, within).getComponent(cc.EditBox);
  const sprite = (name: string, within = canvas) => node(name, within).getComponent(cc.Sprite).spriteFrame;
  const click = async (name: string, within = canvas) => { tapCenter(node(name, within)); await settle(); };

  const city = node("head_container");
  const bubble = node("city_chat_bubble");
  const viewer = { name: "旅人", rid: board.rid + 1, srv_id: board.srv_id, gid: 7 };
  socket.push(12761, { channel: 1, msg: "世界", role_list: [viewer], tick: 1793162697 });
  socket.push(12761, { channel: 4, msg: "公会", role_list: [viewer], tick: 1793162698 });
  assert.equal(label("chat_red_num", bubble), "2");
  await click("player_head", city);
  const profile = node("role_personal_space_panel");
  await click("tab_btn_4", profile);
  assert.match(toasts.at(-1)!, /35/);
  await click("tab_btn_3", profile);
  assert.match(toasts.at(-1)!, /55/);
  assert.equal(calls(25837).length + calls(25830).length, 0);
  socket.push(10302, { lev: 60 });
  await click("set_btn_3", profile);
  assert.equal(toasts.at(-1), "暂未开放");

  await click("set_btn_4", profile);
  const settings = node("role_system_set_panel");
  assert.equal(label("win_title", settings), "系统设置");
  await click("contact_btn", settings);
  assert.equal(feedbackOpened, 1);
  assert.equal(audio[0].paused, false);
  await click("music_btn", settings);
  assert.equal(audio[0].paused, true);
  assert.equal(localStorage.getItem("2dround:music_is_open"), "0");
  await click("sound_btn", settings);
  const effects = audio[1].plays;
  await click("chat_red_btn", settings);
  assert.equal(audio[1].plays, effects);
  assert.equal(localStorage.getItem("2dround:chat_red_open"), "0");
  assert.equal(label("chat_red_num", bubble), "1");
  await click("auto_pk_btn", settings);
  assert.deepEqual(calls(10318), [{ auto_pk: 1 }]);
  assert.ok(node("checked", node("auto_pk_btn", settings)));
  await click("quit_btn", settings);
  assert.equal(toasts.at(-1), "暂未开放");
  await click("exchange_btn", settings);
  const redeem = node("profile_redeem");
  input("redeem_code", redeem).string = "NO";
  await click("ok_btn", redeem);
  assert.equal(toasts.at(-1), "兑换码不存在");
  input("redeem_code", redeem).string = " OK ";
  await click("ok_btn", redeem);
  assert.deepEqual(calls(10945), [{ card_id: "NO" }, { card_id: "OK" }]);
  assert.equal(findActive(canvas, "profile_redeem"), undefined);
  await click("close_btn", settings);
  await click("set_btn_4", profile);
  assert.equal(findActive(node("music_btn", settings), "checked"), undefined);
  await click("music_btn", settings);
  assert.equal(audio[0].paused, false);
  await click("close_btn", settings);

  const cityRim = sprite("avatar_border", city), header = node("main_panel", profile).getChildByName("title_img");
  const defaultBackground = header.getComponent(cc.Sprite).spriteFrame;
  await click("set_btn_2", profile);
  const decor = node("role_decorate_window");
  const title = node("title_90003", decor);
  assert.ok(label("title_condition", title).includes("冠军赛"));
  await click("title_90003", decor);
  await click("use_role_title", decor);
  assert.ok(node("in_use", title));
  assert.equal(store.role.titleId, 90003);
  assert.ok(sprite("honor_img", profile));
  await click("use_role_title", decor);
  assert.equal(findActive(title, "in_use"), undefined);
  assert.deepEqual(calls(23301), [{ base_id: 90003 }, { base_id: 0 }]);
  assert.equal(sprite("honor_img", profile), null);
  await click("tab_btn_2", decor);
  assert.equal(findActive(decor, "avatar_frame_2001"), undefined);
  await click("avatar_frame_2000", decor);
  await click("use_avatar_frame", decor);
  assert.deepEqual(calls(21501), [{ base_id: 2000 }]);
  assert.ok(node("in_use", node("avatar_frame_2000", decor)));
  assert.notEqual(sprite("avatar_border", city), cityRim);
  await click("tab_btn_5", decor);
  await click("backdrop_100402", decor);
  await click("use_space_background", decor);
  assert.ok(node("in_use", node("backdrop_100402", decor)));
  assert.notEqual(header.getComponent(cc.Sprite).spriteFrame, defaultBackground);
  await click("backdrop_0", decor);
  await click("use_space_background", decor);
  assert.deepEqual(calls(10329), [{ backdrop_id: 100402 }, { backdrop_id: 0 }]);
  assert.equal(header.getComponent(cc.Sprite).spriteFrame, defaultBackground);
  await click("tab_btn_3", decor);
  const looks = node("adventure_looks", decor);
  assert.equal(findActive(looks, "model_110401"), undefined);
  assert.equal(findActive(looks, "model_110503"), undefined);
  await click("model_110502", looks);
  assert.ok(node("spine", node("look_model_110502", looks)));
  await click("comfirm_btn", looks);
  assert.ok(node("in_use", node("model_110502", looks)));
  assert.deepEqual(calls(10346), [{ id: 110502 }]);
  await click("close_btn", decor);
  await click("set_btn_1", profile);
  assert.ok(node("in_use", node("model_110502", decor)));
  await click("close_btn", decor);

  await click("tab_btn_4", profile);
  const boardPanel = node("role_personal_space_tab_message_board_panel", profile);
  assert.ok(node("board_empty", boardPanel));
  assert.deepEqual(calls(25837), [{ ...board, start: 0, num: 44 }]);
  await click("combobox_btn", boardPanel);
  await click("board_access_2", boardPanel);
  assert.deepEqual(calls(25839), [{ type: 2 }]);
  assert.equal(label("label", node("combobox_btn", boardPanel)), "仅允许好友留言");
  input("board_input", boardPanel).string = "路".repeat(37);
  await click("message_btn", boardPanel);
  assert.equal(calls(25835).length, 0);
  input("board_input", boardPanel).string = " 出海了 ";
  await click("message_btn", boardPanel);
  const first = node("board_message_1", boardPanel);
  assert.equal(label("board_message_text", first), "出海了");
  assert.deepEqual(calls(25835), [{ ...board, msg: "出海了" }]);
  assert.equal(input("board_input", boardPanel).string, "");
  await click("chat_btn", first);
  const reply = node("role_message_board_reply_panel");
  input("board_reply_input", reply).string = "收到";
  await click("comfirm_btn", reply);
  assert.deepEqual(calls(25836), [{ ...board, bbs_id: 1, msg: "收到" }]);
  const second = node("board_message_2", boardPanel);
  assert.equal(label("board_message_text", second), "回复冒险者：收到");
  await click("remove_btn", second);
  await click("ok_btn", node("profile_board_confirm"));
  assert.deepEqual(calls(25838), [{ bbs_id: 2 }]);
  assert.equal(findActive(boardPanel, "board_message_2"), undefined);
  const remote = post({ name: "旅人", msg: "欢迎回来" });
  messages.unshift(remote);
  socket.push(25841, { ...board, max_num: messages.length, room_bbs_info: [remote] });
  await settle();
  assert.equal(label("board_message_text", node("board_message_3", boardPanel)), "欢迎回来");
  for (let index = 0; index < 43; index++) messages.unshift(post({ name: viewer.name, rid: viewer.rid, msg: `航海日志${index}` }));
  socket.push(25841, { ...board, max_num: messages.length, room_bbs_info: messages.slice(0, 1) });
  await settle();
  assert.equal(findActive(boardPanel, "board_message_1"), undefined);
  wheel(node("lay_srollview", boardPanel), -10000);
  await settle();
  assert.deepEqual(calls(25837).at(-1), { ...board, start: 44, num: 44 });
  assert.ok(node("board_message_1", boardPanel));

  await click("tab_btn_2", profile);
  assert.deepEqual(calls(25840), [{ ...board, bbs_id: 0 }]);
  const wall = node("role_personal_space_tab_honor_wall_panel", profile);
  assert.equal(label("honor_count", wall), "0");
  assert.equal(label("reward_count", wall), "1");
  assert.equal(node("badge_1001", wall).getComponent(cc.Sprite).grayscale, false);
  assert.equal(node("badge_1002", wall).getComponent(cc.Sprite).grayscale, true);
  await click("tab_btn_3", profile);
  assert.deepEqual(calls(25830), [{ start: 0, num: 10 }]);
  const growth = node("role_personal_space_tab_growth_way_panel", profile);
  assert.match(label("growth_desc", node("growth_6", growth)), /你加入了阳光公会，会长暗面的阿修罗/);
  assert.equal(label("growth_desc", node("growth_continue", growth)), "继续记录你的冒险之旅");
  await click("tab_btn_1", profile);
  assert.ok(node("set_btn_4", profile));
  assert.equal(findActive(profile, "profile_section"), undefined);
});

import assert from "node:assert/strict";
import { test } from "node:test";
import { cocosFixture, findActive } from "./fixtures/cocos.mjs";
import { md5 } from "../src/md5.ts";
import { decode, encode, type Msg } from "../src/proto/codec.ts";
import { recv, send } from "../src/proto/schema.ts";

const options = {
  engineDir: process.env.COCOS_JS_DIR,
  typescriptPath: process.env.COCOS_TYPESCRIPT,
  releaseDir: process.env.SOCIAL_RELEASE,
};
const server = "symlf_1", guild = "海图公会";
const starter = { partner_id: 1, bid: 70501, lev: 1, star: 5, power: 555 };
const role = { rid: 28, srv_id: server, name: "测试船长", lev: 5, gid: 7, gname: guild, face_id: 1001, sex: 0 };
const other = { rid: 29, srv_id: server, name: "绘图员", lev: 6, gid: 7, face_id: 1002, sex: 1, power: 1923 };
const applicant = { ...other, rid: 30, name: "桅杆瞭望员", face_id: 1001 };
const refused = { ...other, rid: 31, name: "新见习员" };
const tick = 1795348800;
const entry = (p: Msg) => ({ ...p, is_online: 1, is_present: 0, is_draw: 0, login_out_time: 0 });
const line = (channel: number, p: Msg, msg: string, at: number) =>
  ({ channel, role_list: [p], msg, tick: at, len: 0 });
const dm = (p: Msg, flag: number, msg: string, at: number) => ({ ...p, flag, msg, tick: at, len: 0 });
const profileHero = (id: number, star: number, lev: number, bid = 70501) =>
  ({ id, bid, star, lev, quality: 0, awaken_lev: 0, use_skin: 0, end_time: 0, resonate_lev: 0 });

function socialSocket() {
  const requests: { cmd: number; payload: Msg }[] = [];
  const friends = new Map<number, Msg>(), applications = new Map<number, Msg>(), blocked = new Map<number, Msg>();
  const blockedBy = new Set<number>();
  const outgoing = new Set<number>();
  const history = {
    1: [line(1, applicant, "舰队启航", tick - 50), line(1, other, "世界历史", tick - 41)],
    4: [line(4, applicant, "公会历史", tick - 30)],
  };
  let time = tick;
  const socket = {
    requests, friends, history, outgoing, blocked,
    watchState() { return () => {}; },
    onFrame(_cmd: number, _payload: Msg | null) {},
    push(cmd: number, payload: Msg) { this.onFrame(cmd, decode(recv[cmd], encode(recv[cmd], payload))); },
    accept(player: Msg) {
      const id = Number(player.rid);
      applications.delete(id);
      outgoing.delete(id);
      const friend = entry(player);
      friends.set(id, friend);
      this.push(13310, friend);
    },
    requestFriend(player: Msg) {
      applications.set(Number(player.rid), player);
      this.push(13304, player);
    },
    blockByOther(player: Msg) {
      const id = Number(player.rid);
      blockedBy.add(id);
      friends.delete(id);
      this.push(13308, { rid: id, srv_id: player.srv_id });
    },
    send(cmd: number, input: Msg) {
      if (cmd === 1197) return;
      const payload = decode(send[cmd], encode(send[cmd], input));
      requests.push({ cmd, payload });
      queueMicrotask(() => {
        switch (cmd) {
          case 12766: {
            const channel = Number(payload.channel) as 1 | 4;
            this.push(cmd, { channel, msg_list: history[channel].filter(msg => !blocked.has(Number(msg.role_list[0].rid))) });
            break;
          }
          case 12762: {
            const channel = Number(payload.channel) as 1 | 4;
            assert.equal(payload.len, 0);
            assert.equal(payload.sign, md5(`${role.rid}${role.srv_id}${channel}0${payload.msg}____`));
            const post = line(channel, role, String(payload.msg), ++time);
            history[channel].push(post);
            this.push(12761, post);
            this.push(cmd, { code: 1, msg: "" });
            break;
          }
          case 12720: {
            const id = Number(payload.to_rid);
            assert.equal(payload.to_srv_id, server);
            if (blockedBy.has(id) || blocked.has(id)) {
              this.push(cmd, { code: 0, msg: "暂时无法与该玩家私聊" });
              break;
            }
            assert.equal(id, other.rid);
            this.push(12721, dm(other, 1, String(payload.msg), ++time));
            this.push(cmd, { code: 1, msg: "" });
            break;
          }
          case 13300:
            this.push(cmd, { present_count: 10, draw_count: 0, draw_all: 30, friend_list: Array.from(friends.values()) });
            break;
          case 13311:
            this.push(cmd, { friend_req_list: Array.from(applications.values()) });
            break;
          case 13330:
            this.push(cmd, { black_list: Array.from(blocked.values()) });
            break;
          case 13320:
            this.push(cmd, { recommend_list: [other, applicant] });
            break;
          case 13314:
            this.push(cmd, { role_list: [other, applicant, refused].filter(player => player.name.includes(String(payload.name))) });
            break;
          case 13303:
            assert.equal(payload.rid, other.rid);
            outgoing.add(other.rid);
            this.push(cmd, { code: 1, msg: "已发送好友申请" });
            break;
          case 13305: {
            const id = Number(payload.rid), player = applications.get(id);
            assert.ok(player, "申请存在时才能处理");
            if (payload.agreed === 1) this.accept(player);
            applications.delete(id);
            this.push(cmd, { rid: id, srv_id: server, code: payload.agreed, msg: payload.agreed ? "已添加好友" : "已拒绝申请" });
            break;
          }
          case 10315: {
            const p = Number(payload.rid) === other.rid ? other : applicant;
            assert.equal(payload.rid, p.rid);
            assert.equal(payload.srv_id, server);
            const partners = p === other ? [
              profileHero(2, 6, 31), profileHero(1, 5, 1), profileHero(3, 5, 1), profileHero(4, 5, 1), profileHero(5, 5, 1),
            ] : [profileHero(6, 5, 1), profileHero(7, 5, 1, 10401)];
            this.push(cmd, { ...p, gname: guild, is_friend: Number(friends.has(p.rid)), partner_list: partners,
              room_partner_list: [], honor_list: [], use_badges: [], sprites: [] });
            break;
          }
          case 13332: {
            assert.equal(payload.rid, applicant.rid);
            blocked.set(applicant.rid, entry(applicant));
            friends.delete(applicant.rid);
            this.push(cmd, { ...payload, code: 1, msg: "已加入黑名单" });
            break;
          }
          case 13333:
            assert.equal(blocked.delete(Number(payload.rid)), true);
            this.push(cmd, { ...payload, code: 1, msg: "已移出黑名单" });
            break;
          default:
            assert.fail(`Unexpected social request ${cmd}`);
        }
      });
    },
  };
  return socket;
}

test("the original city entries open chat, friend lists and profile and process social wire replies", {
  skip: !options.releaseDir && "requires the Cocos 3.8.8 bundle, TypeScript, and dev54 social release",
}, async t => {
  assert.ok(options.engineDir && options.typescriptPath, "Set COCOS_JS_DIR and COCOS_TYPESCRIPT");
  const { cc, canvas, load, tap, tapCenter, wheel, settle, bounds, setVisibleHeight } = await cocosFixture({ ...options, designOrigin: true });
  t.mock.timers.enable({ apis: ["setTimeout", "setInterval"] });
  const socket = socialSocket();
  const session = new (load("shared/session").Session)(socket);
  const social = new (load("shared/social").SocialSession)(session);
  const store = new (load("store").Store)(session);
  const windows = new (load("windows").Windows)(canvas);
  t.after(async () => { windows.destroy(); await settle(); });
  socket.push(10301, role);
  socket.push(11025, { num: 50, partners: [starter] });
  socket.push(12722, { offline_list: [{ ...other, msg_list: [{ msg: "离线来信", tick: tick - 1000, len: 0 }] }] });
  const notices: string[] = [];
  const app = {
    session, store, windows, query: new URLSearchParams(),
    log: { record() {} }, ensureConnected: async () => {},
    toast(text: string) { notices.push(text); load("toast").toast(windows.layer("tip"), text); },
  };
  await load("game").enterCity(app, social);
  await settle();
  assert.deepEqual(store.heroes.map(h => [h.bid, h.star]), [[70501, 5]]);

  const active = (root, name: string) => {
    const node = findActive(root, name);
    assert.ok(node, `Expected visible node ${name}`);
    return node;
  };
  const label = (root, name: string) => active(root, name).getComponent(cc.Label).string;
  const chatText = (root, text: string) => {
    if (!root.activeInHierarchy) return undefined;
    if (root.name === "chat_message" && root.getComponent(cc.RichText).string === text) return root;
    for (const child of root.children) {
      const found = chatText(child, text);
      if (found) return found;
    }
  };
  const click = async (root, name: string) => { tapCenter(active(root, name)); await settle(); };
  const enter = async (root, name: string, value: string) => {
    const node = active(root, name);
    tapCenter(node);
    await settle();
    const edit = node.getComponent(cc.EditBox);
    const element = document.activeElement as HTMLInputElement;
    assert.ok(element, "Tapping the original input must focus its H5 text field");
    element.value = value;
    element.dispatchEvent(new Event("input"));
    assert.equal(edit.string, value);
    return edit;
  };
  const requests = (cmd: number) => socket.requests.filter(entry => entry.cmd === cmd).map(entry => entry.payload);
  const cdn = load("cdn");
  async function originalFrame(node, atlas: string, frame: string) {
    const actual = node.getComponent(cc.Sprite).spriteFrame;
    const expected = await cdn.atlasFrame(`ui/${atlas}/${atlas}.json`, frame + ".png");
    assert.deepEqual(actual.rect, expected.rect);
    assert.equal(actual.texture, expected.texture);
  }
  const inside = (child, viewport) => {
    const item = bounds(child), clip = bounds(viewport);
    assert.ok(item.left >= clip.left - .01 && item.right <= clip.right + .01 &&
      item.bottom >= clip.bottom - .01 && item.top <= clip.top + .01, `${child.name} ${JSON.stringify(item)} outside ${JSON.stringify(clip)}`);
  };
  const rows = (viewport, prefix: string) => active(viewport, prefix).children.filter(node => node.activeInHierarchy);
  const chatPanel = () => active(canvas, "social_chat");
  const friendPage = () => active(canvas, "social_friends");
  const friendId = (player: Msg) => `friend_row_${player.srv_id}:${player.rid}`;

  const bubble = active(canvas, "city_chat_bubble");
  assert.deepEqual([bubble.worldPosition.x, bubble.worldPosition.y], [675, 680]);
  await originalFrame(active(bubble, "chat_main_icon"), "mainui", "mainui_chat_main_icon");
  assert.equal(label(bubble, "chat_red_num"), "1");
  await click(canvas, "city_chat_bubble");
  const chat = chatPanel();
  await originalFrame(active(chat, "chat_shell"), "common", "common_1003");
  await originalFrame(active(chat, "chat_background"), "mainui", "mainui_chat_1004");
  assert.deepEqual(requests(12766), [{ channel: 1 }]);
  assert.ok(chatText(chat, "世界历史"));
  const world = active(chat, "chat_public_viewport");
  assert.deepEqual(bounds(world), { left: 21, right: 700, bottom: 316, top: 1077 });
  for (const row of rows(world, "chat_history")) inside(row, world);
  setVisibleHeight(1440);
  assert.deepEqual(bounds(world), { left: 21, right: 700, bottom: 236, top: 1157 });
  setVisibleHeight(1280);

  const editor = await enter(chat, "chat_input", "世界频道回显");
  const sendButton = active(chat, "chat_send");
  tap(sendButton, -16, 10);
  await settle();
  assert.equal(requests(12762).at(-1)?.msg, "世界频道回显");
  const echoed = chatText(chat, "世界频道回显");
  assert.ok(echoed);
  assert.equal(echoed.getComponent(cc.RichText).handleTouchEvent, false);
  assert.equal(editor.string, "");
  const long = "风向和潮汐已经记录".repeat(8);
  socket.push(12761, line(1, other, `${long}<b>记录</b>`, tick + 40));
  await settle();
  const wrapped = chatText(chat, `${long}&lt;b&gt;记录&lt;/b&gt;`)!;
  const wrappedArt = active(wrapped.parent, "chat_message_bg");
  assert.ok(bounds(wrappedArt).top - bounds(wrappedArt).bottom > 64);
  await originalFrame(wrappedArt, "mainui", "mainui_chat_bg_0");

  await click(chat, "chat_tab_4");
  assert.deepEqual(requests(12766).at(-1), { channel: 4 });
  assert.ok(chatText(chat, "公会历史"));
  assert.equal(chatText(chat, "世界历史"), undefined);
  await enter(chat, "chat_input", "公会频道回显");
  await click(chat, "chat_send");
  assert.equal(requests(12762).at(-1)?.channel, 4);
  assert.ok(chatText(chat, "公会频道回显"));

  await click(chat, "chat_tab_private");
  assert.ok(chatText(chat, "离线来信"));
  const contacts = active(chat, "chat_contact_viewport");
  inside(active(contacts, `chat_contact_${server}:${other.rid}`), contacts);
  await enter(chat, "chat_input", "私聊回显");
  await click(chat, "chat_send");
  assert.deepEqual(requests(12720).at(-1), { to_rid: other.rid, to_srv_id: server, len: 0, msg: "私聊回显" });
  assert.ok(chatText(chat, "私聊回显"));
  await click(chat, "chat_close");

  const handle = active(canvas, "handle_btn");
  tapCenter(handle);
  cc.TweenSystem.instance.update(.05);
  cc.TweenSystem.instance.update(.1);
  await settle();
  assert.equal(findActive(canvas, "好友"), undefined);
  tapCenter(handle);
  cc.TweenSystem.instance.update(.05);
  cc.TweenSystem.instance.update(.1);
  await settle();
  const friendIcon = active(canvas, "好友");
  assert.equal(friendIcon.parent.name, "row");
  assert.equal(friendIcon.worldPosition.x, 393);
  await click(canvas, "好友");
  const list = friendPage();
  assert.equal(label(list, "friend_count"), "好友数：0/100");
  await click(list, "btn_add");
  const search = active(canvas, "social_friend_search");
  await enter(search, "friend_search_input", other.name);
  await click(search, "find_btn");
  assert.deepEqual(requests(13314), [{ name: other.name }]);
  const candidates = active(search, "friend_search_viewport");
  const candidate = active(candidates, friendId(other));
  inside(candidate, candidates);
  await click(candidate, "apply_friend");
  assert.deepEqual(requests(13303), [{ rid: other.rid, srv_id: server }]);
  assert.equal(socket.outgoing.has(other.rid), true);
  assert.equal(label(candidate, "label"), "等待同意");
  socket.accept(other);
  await settle();
  assert.equal(findActive(search, friendId(other)), undefined);
  await click(search, "close_btn");
  assert.equal(label(list, "friend_count"), "好友数：1/100");

  socket.requestFriend(applicant);
  socket.requestFriend(refused);
  await settle();
  await click(list, "tab_btn_3");
  const pending = active(list, "friend_viewport");
  const pendingRows = rows(pending, "friend_rows");
  assert.equal(pendingRows.length, 2);
  assert.equal(bounds(pendingRows[0]).left, bounds(pendingRows[1]).left);
  for (const row of pendingRows) inside(row, pending);
  assert.equal(bounds(pendingRows[0]).top - bounds(pendingRows[1]).top, 114);
  await click(active(pending, friendId(refused)), "decline_friend");
  await click(active(pending, friendId(applicant)), "accept_friend");
  assert.deepEqual(requests(13305), [
    { rid: refused.rid, srv_id: server, agreed: 0 }, { rid: applicant.rid, srv_id: server, agreed: 1 },
  ]);
  assert.equal(label(list, "request_count"), "申请数：0/99");
  await click(list, "tab_btn_1");

  const viewport = active(list, "friend_viewport");
  assert.deepEqual(bounds(viewport), { left: 48, right: 672, bottom: 391, top: 1015 });
  for (const row of rows(viewport, "friend_rows")) inside(row, viewport);
  await click(active(viewport, friendId(other)), "friend_avatar");
  const card = active(canvas, "social_profile");
  assert.deepEqual(requests(10315).at(-1), { rid: other.rid, srv_id: server });
  assert.equal(label(card, "name"), other.name);
  assert.equal(label(card, "guild"), guild);
  const heroes = active(card, "profile_hero_viewport");
  const cells = rows(heroes, "content");
  assert.equal(cells.length, 5);
  assert.ok(cells.every(cell => cell.name === "hero_70501"));
  const first = bounds(cells[0]);
  const step = bounds(cells[1]).left - first.left;
  assert.equal(step, 106);
  assert.equal(cells[0].children.filter(child => child.name === "star").length, 1); // 6 stars use one of the original red stars.
  assert.equal(label(cells[0], "lev"), "31");
  for (const cell of cells) {
    inside(cell, heroes);
    assert.equal(bounds(cell).bottom, first.bottom);
  }

  await click(card, "friend_btn");
  assert.ok(chatText(chatPanel(), "离线来信"));
  socket.blockByOther(other);
  await settle();
  const draft = await enter(chatPanel(), "chat_input", "屏蔽后私聊");
  await click(chatPanel(), "chat_send");
  assert.equal(requests(12720).at(-1)?.msg, "屏蔽后私聊");
  assert.equal(notices.at(-1), "暂时无法与该玩家私聊");
  assert.equal(draft.string, "屏蔽后私聊");
  assert.equal(chatText(chatPanel(), "屏蔽后私聊"), undefined);
  await click(chatPanel(), "chat_close");

  await click(canvas, "city_chat_bubble");
  const worldChat = chatPanel();
  await click(chatText(worldChat, "舰队启航")!.parent, "chat_avatar_0");
  const secondCard = active(canvas, "social_profile");
  assert.equal(rows(active(secondCard, "profile_hero_viewport"), "content").length, 1);
  await click(secondCard, "black_btn");
  await click(active(canvas, "social_confirm"), "ok_btn");
  assert.deepEqual(requests(13332), [{ rid: applicant.rid, srv_id: server }]);
  assert.equal(findActive(canvas, "social_profile"), undefined);
  assert.equal(chatText(worldChat, "舰队启航"), undefined);
  socket.push(12761, line(1, applicant, "屏蔽后的世界消息", tick + 99));
  socket.push(12761, line(4, applicant, "屏蔽后的公会消息", tick + 100));
  await click(worldChat, "chat_tab_4");
  assert.equal(chatText(worldChat, "公会历史"), undefined);
  assert.equal(chatText(worldChat, "屏蔽后的公会消息"), undefined);
  await click(worldChat, "chat_tab_1");
  assert.equal(chatText(worldChat, "屏蔽后的世界消息"), undefined);
  assert.ok(chatText(worldChat, "世界历史"));
  await click(worldChat, "chat_close");

  await click(canvas, "好友");
  const afterBlock = friendPage();
  assert.equal(label(afterBlock, "friend_count"), "好友数：0/100");
  await click(afterBlock, "tab_btn_4");
  const blackViewport = active(afterBlock, "friend_viewport");
  const blackRow = active(blackViewport, friendId(applicant));
  inside(blackRow, blackViewport);
  assert.equal(label(afterBlock, "blocked_count"), "黑名单数：1/50");
  await click(blackRow, "unblock_friend");
  assert.deepEqual(requests(13333), [{ rid: applicant.rid, srv_id: server }]);
  assert.equal(label(afterBlock, "blocked_count"), "黑名单数：0/50");

  // Grow the recovered one-column list past its viewport and scroll to the last 610 × 114 row.
  const recruits = Array.from({ length: 8 }, (_, index) => entry({ ...other, rid: 100 + index, name: `船员${index + 1}` }));
  socket.push(13300, { present_count: 10, draw_count: 0, draw_all: 30, friend_list: recruits });
  await click(afterBlock, "tab_btn_1");
  const scrollView = active(afterBlock, "friend_viewport");
  const scrolledRows = rows(scrollView, "friend_rows");
  assert.equal(scrolledRows.length, 8);
  assert.ok(scrolledRows.every(row => bounds(row).left === bounds(scrolledRows[0]).left));
  for (const row of scrolledRows.slice(0, 5)) inside(row, scrollView);
  wheel(scrollView, -288);
  await settle();
  inside(active(scrollView, friendId(recruits[7])), scrollView);
});

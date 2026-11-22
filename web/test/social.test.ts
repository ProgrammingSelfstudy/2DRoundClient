import assert from "node:assert/strict";
import { test } from "node:test";
import type { GameSocket } from "../src/net.ts";
import { decode, encode, type Msg } from "../src/proto/codec.ts";
import { recv, send } from "../src/proto/schema.ts";
import { Session } from "../src/session.ts";
import { SocialSession, playerKey, type SocialPlayer } from "../src/social.ts";

const me = { rid: 11, srv_id: "symlf_1", name: "甲", lev: 7 };
const other = { rid: 12, srv_id: "symlf_1", name: "乙", lev: 5 };
const peer: SocialPlayer = { rid: other.rid, srvId: other.srv_id, name: other.name, level: other.lev };
const key = playerKey(peer);

function fixture(storage?: Pick<Storage, "getItem" | "setItem">) {
  const sent: [number, Msg][] = [];
  const sock = {
    onFrame: (_cmd: number, _msg: Msg | null) => {},
    watchState: () => () => {},
    send: (cmd: number, msg: Msg) => { if (cmd !== 1197) sent.push([cmd, decode(send[cmd], encode(send[cmd], msg))]); },
  };
  const social = new SocialSession(new Session(sock as unknown as GameSocket), storage);
  const receive = (cmd: number, msg: Msg) => sock.onFrame(cmd, decode(recv[cmd], encode(recv[cmd], msg)));
  const last = () => sent[sent.length - 1];
  return { social, receive, last, sent };
}

const privateLine = (msg: string, tick = 23, len = 0) => ({ msg, tick, len });
const post = (channel: 1 | 4, who: Msg, text: string, tick: number) => ({
  channel, role_list: [who], msg: text, tick, len: 0,
});

test("offline and early online private messages survive login, with one unread count per conversation", () => {
  const { social, receive } = fixture();
  receive(12721, { ...other, flag: 2, ...privateLine("上线时", 24) });
  receive(10301, me);
  receive(12722, { offline_list: [{ ...other, msg_list: [privateLine("此前", 22), privateLine("此前", 22), privateLine("语音", 22, 1)] }] });
  receive(12721, { ...other, flag: 1, ...privateLine("我的回复", 25) });
  assert.deepEqual(social.lines(peer).map(line => [line.text, line.mine]),
    [["此前", false], ["此前", false], ["上线时", false], ["我的回复", true]]);
  assert.equal(social.privateChats.get(key)?.unread, 3);
  social.read(peer);
  receive(12721, { ...other, flag: 2, ...privateLine("已读", 26) });
  assert.equal(social.unreadPrivate, 0);
  social.read(null);
  receive(12721, { ...other, flag: 2, ...privateLine("未读", 27) });
  receive(10301, me); // reconnecting the same role keeps its conversations
  assert.equal(social.unreadPrivate, 1);
  receive(10301, { ...me, rid: 20 });
  assert.deepEqual(social.lines(peer), []);
  assert.equal(social.unreadPrivate, 0);
});

test("private history is restored for the same role and cleared from storage when blocked", async () => {
  const saved = new Map<string, string>();
  const storage = {
    getItem: (key: string) => saved.get(key) ?? null,
    setItem: (key: string, value: string) => { saved.set(key, value); },
  };
  const first = fixture(storage);
  first.receive(10301, me);
  first.receive(12721, { ...other, flag: 2, ...privateLine("重开可见") });
  first.social.read(peer);
  const next = fixture(storage);
  next.receive(10301, { ...me, rid: 99 });
  assert.deepEqual(next.social.lines(peer), []);
  next.receive(10301, me);
  assert.deepEqual(next.social.lines(peer).map(line => line.text), ["重开可见"]);
  assert.equal(next.social.unreadPrivate, 0);
  next.receive(13330, { black_list: [other] });
  assert.deepEqual(next.social.lines(peer), []);
  const last = fixture(storage);
  last.receive(10301, me);
  assert.deepEqual(last.social.lines(peer), []);
});

test("channel history and live pushes do not repeat messages or expose another guild", async () => {
  const { social, receive, last } = fixture();
  receive(10301, { ...me, gid: 7, gname: "海图" });
  const worldHistory = social.history(1);
  assert.deepEqual(last(), [12766, { channel: 1 }]);
  const world = post(1, other, "大家好", 8);
  receive(12761, world);
  receive(12766, { channel: 1, msg_list: [world, post(1, me, "我的历史", 6)] });
  await worldHistory;
  receive(12761, world);
  assert.deepEqual(social.lines(1).map(line => line.text), ["我的历史", "大家好"]);
  assert.equal(social.unread(1), 1);
  const guild = post(4, { ...other, gid: 7 }, "会内消息", 9);
  receive(12761, guild);
  receive(12761, post(4, { ...other, gid: 8 }, "其他公会", 10));
  assert.deepEqual(social.lines(4).map(line => line.text), ["会内消息"]);
  assert.equal(social.unread(4), 1);
  const guildHistory = social.history(4);
  receive(10301, { ...me, gid: 8, gname: "新公会" });
  receive(12766, { channel: 4, msg_list: [guild] });
  await guildHistory;
  assert.deepEqual(social.lines(4), []);
  assert.equal(social.unread(4), 0);
  social.read(1);
  assert.equal(social.unread(1), 0);
});

test("friend search, application, acceptance, gifts and removal use the existing binary commands", async () => {
  const { social, receive, last, sent } = fixture();
  receive(10301, me);
  const sync = social.refreshFriends();
  assert.deepEqual(sent.slice(-3).map(([cmd]) => cmd), [13300, 13311, 13330]);
  receive(13300, { present_count: 10, draw_all: 30, friend_list: [] });
  receive(13311, { friend_req_list: [] });
  receive(13330, { black_list: [] });
  await sync;
  const search = social.search(" 乙 ");
  assert.deepEqual(last(), [13314, { name: "乙" }]);
  receive(13314, { role_list: [me, other] });
  assert.deepEqual((await search).map(playerKey), [key]);
  const apply = social.changeFriend("apply", peer);
  assert.deepEqual(last(), [13303, { rid: other.rid, srv_id: other.srv_id }]);
  receive(13303, { code: 1, msg: "好友申请已发送" });
  assert.equal(await apply, "好友申请已发送");
  receive(13304, other);
  receive(13304, other);
  assert.equal(social.requests.size, 1);
  const accept = social.changeFriend("accept", peer);
  assert.deepEqual(last(), [13305, { rid: other.rid, srv_id: other.srv_id, agreed: 1 }]);
  receive(13310, { ...other, is_online: 1 });
  receive(13305, { ...other, code: 1 });
  await accept;
  assert.equal(social.requests.size, 0);
  assert.equal(social.friends.get(key)?.online, true);
  receive(13301, { ...other, is_online: 0 });
  assert.equal(social.friends.get(key)?.online, false);

  const gift = social.changeFriend("gift", peer);
  assert.deepEqual(last(), [13316, { rid: other.rid, srv_id: other.srv_id, code: 0 }]);
  receive(13316, { ...other, code: 1, is_present: 1, present_count: 9 });
  await gift;
  assert.equal(social.friends.get(key)?.sentGift, true);
  assert.equal(social.giftsLeft, 9);
  receive(13302, { ...other, is_present: 1, is_draw: 1 });
  assert.equal(social.pendingGifts, 1);
  const claim = social.changeFriend("claim", peer);
  assert.deepEqual(last(), [13316, { rid: other.rid, srv_id: other.srv_id, code: 1 }]);
  receive(13316, { ...other, code: 1, is_present: 1, present_count: 9, draw_count: 1 });
  receive(10302, { friend_point: 10 });
  await claim;
  assert.equal(social.pendingGifts, 0);
  assert.equal(social.giftsDrawn, 1);
  assert.equal(social.points, 10);
  const remove = social.changeFriend("remove", peer);
  assert.deepEqual(last(), [13307, { rid: other.rid, srv_id: other.srv_id }]);
  receive(13307, { ...other, code: 1 });
  await remove;
  assert.equal(social.friends.has(key), false);
});

test("blocking clears local unread messages and unblocking allows new messages", async () => {
  const { social, receive, last } = fixture();
  receive(10301, me);
  receive(12761, post(1, me, "自己的消息", 1));
  receive(12761, post(1, other, "频道消息", 2));
  receive(12721, { ...other, flag: 2, ...privateLine("私聊消息") });
  const block = social.changeFriend("block", peer);
  assert.deepEqual(last(), [13332, { rid: other.rid, srv_id: other.srv_id }]);
  receive(13332, { ...other, code: 1 });
  await block;
  assert.equal(social.unreadPrivate, 0);
  assert.equal(social.unread(1), 0);
  assert.deepEqual(social.lines(1).map(line => line.text), ["自己的消息"]);
  receive(12721, { ...other, flag: 2, ...privateLine("迟到的消息") });
  assert.deepEqual(social.lines(peer), []);
  await assert.rejects(social.say(peer, "私聊"), /移出黑名单/);
  const unblock = social.changeFriend("unblock", peer);
  assert.deepEqual(last(), [13333, { rid: other.rid, srv_id: other.srv_id }]);
  receive(13333, { ...other, code: 1 });
  await unblock;
  receive(12721, { ...other, flag: 2, ...privateLine("解除后") });
  assert.deepEqual(social.lines(peer).map(line => line.text), ["解除后"]);
});

test("sends signed text, validates the 100-codepoint limit and preserves server rejection details", async () => {
  const { social, receive, last, sent } = fixture();
  receive(10301, me);
  await assert.rejects(social.say(4, "你好"), /没有加入公会/);
  await assert.rejects(social.say(1, "🛟".repeat(101)), /100 字/);
  await assert.rejects(social.say(1, "一\n二"), /单行/);
  assert.equal(sent.length, 0);
  const say = social.say(1, " 你好 ");
  assert.deepEqual(last(), [12762, { channel: 1, len: 0, msg: "你好", sign: "6dd9f81ea75af493c61014009c39a391" }]);
  receive(12762, { code: 1 });
  await say;
  const message = "🛟".repeat(100);
  const dm = social.say(peer, message);
  assert.deepEqual(last(), [12720, { to_rid: other.rid, to_srv_id: other.srv_id, len: 0, msg: message }]);
  receive(12720, { code: 0, msg: "发言太快了，请稍后再试" });
  await assert.rejects(dm, /发言太快/);
  assert.deepEqual(social.lines(peer), []);
});

import assert from "node:assert/strict";
import { test } from "node:test";
import { canDeleteMail, mailWelfareData, welfareTabForIcon } from "../../mini/assets/scripts/mailwelfaredata.ts";
import { decode, encode, type Msg } from "../src/proto/codec.ts";
import { recv, send } from "../src/proto/schema.ts";

class Wire {
  calls: Array<[number, Msg]> = [];
  private replies: Array<[number, Msg, (() => void)?]> = [];
  private subscribers = new Map<number, (m: Msg) => void>();

  on(cmd: number, fn: (m: Msg) => void) {
    this.subscribers.set(cmd, fn);
    return () => { this.subscribers.delete(cmd); };
  }

  reply(cmd: number, msg: Msg, before?: () => void) { this.replies.push([cmd, msg, before]); }

  push(cmd: number, msg: Msg) {
    const frame = decode(recv[cmd], encode(recv[cmd], msg));
    this.subscribers.get(cmd)?.(frame);
    return frame;
  }

  async request(cmd: number, msg: Msg, reply: number) {
    this.calls.push([cmd, decode(send[cmd], encode(send[cmd], msg))]);
    const next = this.replies.shift();
    assert.ok(next, `unscripted request ${cmd}`);
    assert.equal(next[0], reply);
    next[2]?.();
    return this.push(next[0], next[1]);
  }
}

const summary = (id: number, srv_id = "s1", has_items = 1) => ({
  id, srv_id, subject: `邮件 ${id}`, from_name: "客服", send_time: 100 + id, status: 0, has_items,
});

test("main city mails, welfare and eight-day login open their existing entries", () => {
  assert.deepEqual([2, 12, 508].map(welfareTabForIcon), ["mail", "checkin", "loginDay"]);
  assert.equal(welfareTabForIcon(3), undefined);
  assert.equal(welfareTabForIcon(6), undefined);
});

test("mail reads attachments and changes receipts only on matching successful replies", async () => {
  const wire = new Wire();
  const data = mailWelfareData(wire, () => {});
  wire.reply(10800, { mail: [summary(1)] }, () => wire.push(10803, { mail: [summary(2), summary(1, "s2")] }));
  await data.loadMail();
  assert.equal(data.mails().length, 3);
  assert.equal(data.mails()[0].id, 2);
  const mail = { id: 1, srv_id: "s1" };
  const other = { id: 1, srv_id: "s2" };
  wire.reply(10805, { ...mail, code: 1, read_time: 111 });
  wire.reply(10806, { ...summary(1), status: 1, content: "欢迎", assets: [{ label: 3, val: 20 }], items: [{ base_id: 10403, quantity: 2 }] });
  assert.deepEqual(await data.readMail(mail), {
    body: "欢迎", rewards: [{ id: 3, quantity: 20, asset: true }, { id: 10403, quantity: 2 }],
  });
  assert.deepEqual(wire.calls.slice(1), [[10805, mail], [10806, mail]]);
  assert.equal(canDeleteMail(data.mail(mail)!), false);
  assert.equal(data.mail(other)?.status, 0);
  wire.reply(10801, { ...other, code: 1 });
  await assert.rejects(data.claimMail(mail), /邮件状态已变化/);
  wire.reply(10801, { ...mail, code: 0, msg: "没有可领取的附件" });
  await assert.rejects(data.claimMail(mail), /没有可领取的附件/);
  assert.equal(data.mail(mail)?.hasItems, true);
  wire.reply(10801, { ...mail, code: 1 });
  await data.claimMail(mail);
  assert.equal(data.mail(mail)?.status, 2);
  assert.equal(canDeleteMail(data.mail(mail)!), true);
  wire.reply(10804, { ids: [] });
  await assert.rejects(data.deleteMail(mail), /无法删除邮件/);
  assert.ok(data.mail(mail));
  wire.reply(10804, { ids: [mail] });
  await data.deleteMail(mail);
  assert.equal(data.mail(mail), undefined);
  assert.deepEqual(wire.calls.at(-1), [10804, { ids: [mail] }]);
});

test("one-tap claim updates only attachment receipts in its reply", async () => {
  const wire = new Wire();
  const data = mailWelfareData(wire, () => {});
  wire.reply(10800, { mail: [summary(1), summary(2), summary(3, "s1", 0)] });
  await data.loadMail();
  wire.reply(10802, { ids: [{ id: 1, srv_id: "s1", read_time: 130 }, { id: 2, srv_id: "s1", read_time: 130 }] });
  assert.equal(await data.claimAllMail(), 2);
  assert.deepEqual(data.mails().map(mail => [mail.status, canDeleteMail(mail)]), [[0, false], [2, true], [2, true]]);
  wire.reply(10802, { ids: [], msg: "没有可领取的附件" });
  await assert.rejects(data.claimAllMail(), /没有可领取的附件/);
});

test("notice upserts preserve the board, opened notices are read, and removal pushes drop them", async () => {
  const wire = new Wire();
  const data = mailWelfareData(wire, () => {});
  wire.reply(10950, { board_list: [{ id: 1, title: "公告", content: "活动详情", start_time: 100 }] },
    () => wire.push(10950, { board_list: [{ id: 2, title: "新公告", start_time: 101 }] }));
  await data.loadNotices();
  assert.deepEqual(data.notices().map(n => n.title), ["新公告", "公告"]);
  wire.reply(10952, { id: 1, code: 1 });
  await data.readNotice(1);
  assert.equal(data.notice(1)?.body, "活动详情");
  assert.equal(data.notice(1)?.read, true);
  wire.push(10951, { id: 2 });
  assert.deepEqual(data.notices().map(n => n.id), [1]);
  data.dispose();
  wire.push(10951, { id: 1 });
  assert.ok(data.notice(1));
});

test("sign-in uses the server count and reloads the H5 backpack after success", async () => {
  const wire = new Wire();
  const data = mailWelfareData(wire, () => {});
  wire.reply(14100, { day: 2, status: 0 });
  assert.deepEqual(await data.loadCheckin(), { count: 2, signedToday: false });
  wire.reply(14101, { code: 1, day: 3, status: 1 });
  wire.reply(10500, { item_list: [{ base_id: 99955, quantity: 3 }] });
  assert.deepEqual(await data.signIn(), { count: 3, signedToday: true });
  assert.deepEqual(wire.calls.map(([cmd]) => cmd), [14100, 14101, 10500]);
  wire.reply(14101, { code: 0, msg: "今天已经签到过了" });
  await assert.rejects(data.signIn(), /今天已经签到过了/);
  assert.equal(wire.calls.filter(([cmd]) => cmd === 10500).length, 1);
  wire.reply(14100, { day: 3, status: 2 });
  assert.deepEqual(await data.loadCheckin(), { count: 3, signedToday: true });
});

test("eight-day status and redeem result are taken from the server", async () => {
  const wire = new Wire();
  const data = mailWelfareData(wire, () => {});
  wire.reply(21100, { status_list: [{ day: 3, status: 1 }, { day: 1, status: 3 }, { day: 2, status: 2 }] });
  assert.deepEqual(await data.loadLoginDays(), [{ day: 1, status: "claimed" }, { day: 2, status: "available" }, { day: 3, status: "locked" }]);
  wire.reply(21101, { code: 1, day: 2 });
  await data.claimLoginDay(2);
  wire.reply(21101, { code: 0, day: 2, msg: "奖励已经领取" });
  await assert.rejects(data.claimLoginDay(2), /奖励已经领取/);
  await assert.rejects(data.redeem(""), /请输入/);
  assert.deepEqual(wire.calls, [[21100, {}], [21101, { day: 2 }], [21101, { day: 2 }]]);
  wire.reply(10945, { code: 1 });
  await data.redeem("  Test123 ");
  assert.deepEqual(wire.calls.at(-1), [10945, { card_id: "Test123" }]);
  wire.reply(10945, { code: 0, msg: "你已经使用过该兑换码" });
  await assert.rejects(data.redeem("Test123"), /已经使用过/);
});

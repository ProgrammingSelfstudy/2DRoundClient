import assert from "node:assert/strict";
import { test } from "node:test";
import { cocosFixture, findActive } from "./fixtures/cocos.mjs";
import { decode, encode, type Msg } from "../src/proto/codec.ts";
import type { S10500, S10800, S10806, S10950, S21100 } from "../src/proto/messages.ts";
import { recv, send } from "../src/proto/schema.ts";

const options = {
  engineDir: process.env.COCOS_JS_DIR,
  typescriptPath: process.env.COCOS_TYPESCRIPT,
  releaseDir: process.env.MAIL_WELFARE_RELEASE,
};

const SERVER = "symlf_1", HERO = 70501, MAIL_ID = 101;
const CREATED = Date.UTC(2026, 10, 23, 1);
const FIRST_MIDNIGHT = Date.UTC(2026, 10, 23, 16);
const DAY = 86_400_000;
const DEVICE_SKEW = 180_000;
const serverNow = () => Date.now() - DEVICE_SKEW;
const address = (id: number) => ({ id, srv_id: SERVER });
const asiaShanghai = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Shanghai", dateStyle: "short" });
const calendarDay = (ms: number) => Date.parse(asiaShanghai.format(ms) + "T00:00:00Z");

type Brief = S10800["mail"][number];
type RecordMail = { summary: Brief; body: string; assets: S10806["assets"]; items: S10806["items"] };

function welfareSocket() {
  const inbox = new Map<number, RecordMail>();
  const bag = new Map([[10403, 1]]);
  const claims = new Set<number>();
  const requests: { cmd: number; payload: Msg }[] = [];
  const outputs: { cmd: number; payload: Msg }[] = [];
  const ledgers = { coin: 5000, gold: 0, heroExp: 0 };
  const loginRewards = [[1, 1000000], [22, 1000000], [10001, 10000], [3, 20000],
    [10403, 100], [10408, 100], [1, 2000000], [22, 2000000]];
  const notice: S10950["board_list"][number] = {
    id: 27, type: 1, title: "维护公告", summary: "补发说明", content: "维护已完成。",
    start_time: CREATED / 1000, end_time: (CREATED + DAY) / 1000, flag: 0,
  };
  let checkin = { day: 0, status: 0 };
  for (let id = MAIL_ID; id > MAIL_ID - 9; id--) {
    const hasReward = id === MAIL_ID || id === MAIL_ID - 1;
    inbox.set(id, {
      summary: { ...address(id), type: 1, from_name: "系统", subject: id === MAIL_ID ? "活动补发" : `航海通知 ${id}`,
        send_time: CREATED / 1000 - (MAIL_ID - id) * 60, read_time: 0, time_out: (CREATED + DAY) / 1000,
        status: 0, has_items: hasReward ? 1 : 0 },
      body: id === MAIL_ID ? "奖励见附件。<br/>感谢船长。" : "来自港口的消息。",
      assets: id === MAIL_ID ? [{ label: 3, val: 100 }] : [],
      items: hasReward ? [{ base_id: 10403, quantity: 2 }] : [],
    });
  }

  const reached = () => Math.min(8, 1 + (calendarDay(serverNow()) - calendarDay(CREATED)) / DAY);
  const now = () => Math.floor(serverNow() / 1000);
  function credit(id: number, amount: number) {
    if (id === 1) ledgers.coin += amount;
    else if (id === 3) ledgers.gold += amount;
    else if (id === 22) ledgers.heroExp += amount;
    else bag.set(id, (bag.get(id) ?? 0) + amount);
  }
  function claimMail(mail: RecordMail) {
    if (!mail.summary.has_items) return false;
    for (const item of mail.assets) credit(item.label, item.val);
    for (const item of mail.items) credit(item.base_id, item.quantity);
    mail.summary = { ...mail.summary, status: 2, has_items: 0, read_time: mail.summary.read_time || now() };
    return true;
  }
  const socket = {
    requests, outputs, inbox, bag, claims, ledgers,
    loseMailReceipt: false,
    watchState() { return () => {}; },
    onFrame(_cmd: number, _payload: Msg | null) {},
    push(cmd: number, body: Msg) {
      const payload = decode(recv[cmd], encode(recv[cmd], body));
      outputs.push({ cmd, payload });
      this.onFrame(cmd, payload);
    },
    pushLedgers() {
      this.push(10302, { lev: 6, coin: String(ledgers.coin), gold: String(ledgers.gold), hero_exp: String(ledgers.heroExp) });
      const items: S10500["item_list"] = Array.from(bag).sort(([a], [b]) => a - b).map(([base_id, quantity], i) => ({
        id: base_id, base_id, bind: base_id === 10403 || base_id === 99955 ? 1 : 0, quantity, pos: i + 1,
        expire_type: 0, expire_time: 0, main_attr: [], enchant: 0, attr: [], extra_attr: [], score: 0, all_score: 0, extra: [],
      }));
      const page = { volume: 300, open_times: 0, server_time: serverNow() % 0xFFFFFFFF };
      this.push(10500, { ...page, item_list: items });
      this.push(10501, { ...page, item_list: [] });
    },
    claimDayOnOtherSession(day: number) {
      assert.ok(day <= reached());
      assert.ok(!claims.has(day));
      claims.add(day);
      credit(...loginRewards[day - 1] as [number, number]);
    },
    send(cmd: number, input: Msg) {
      if (cmd === 1197) return;
      const payload = decode(send[cmd], encode(send[cmd], input));
      requests.push({ cmd, payload });
      queueMicrotask(() => {
        const id = Number(payload.id), mail = inbox.get(id);
        switch (cmd) {
          case 10800:
            this.push(cmd, { mail: Array.from(inbox.values(), row => row.summary) });
            break;
          case 10805:
            assert.equal(payload.srv_id, SERVER);
            assert.ok(mail);
            if (mail.summary.status === 0) mail.summary = { ...mail.summary, status: 1, read_time: now() };
            this.push(cmd, { ...address(id), code: 1, msg: "", read_time: mail.summary.read_time, is_delete: 0 });
            break;
          case 10806: {
            assert.equal(payload.srv_id, SERVER);
            assert.ok(mail);
            const { has_items, ...header } = mail.summary;
            this.push(cmd, { ...header, content: mail.body,
              assets: has_items ? mail.assets : [], items: has_items ? mail.items : [] });
            break;
          }
          case 10801: {
            assert.equal(payload.srv_id, SERVER);
            assert.ok(mail);
            const granted = claimMail(mail);
            if (this.loseMailReceipt) { assert.ok(granted); this.loseMailReceipt = false; }
            else this.push(cmd, { ...address(id), code: Number(granted), msg: granted ? "领取成功" : "没有可领取的附件" });
            if (granted) this.pushLedgers();
            break;
          }
          case 10802: {
            const ids = Array.from(inbox.values()).filter(claimMail)
              .map(row => ({ ...address(row.summary.id), read_time: row.summary.read_time }));
            this.push(cmd, { ids, msg: ids.length ? "领取成功" : "没有可领取的附件" });
            if (ids.length) this.pushLedgers();
            break;
          }
          case 10804: {
            const ids = (payload.ids as Msg[]).filter(want => {
              assert.equal(want.srv_id, SERVER);
              const row = inbox.get(Number(want.id));
              return row && row.summary.status !== 0 && !row.summary.has_items;
            });
            for (const row of ids) inbox.delete(Number(row.id));
            this.push(cmd, { ids, msg: ids.length ? "删除成功" : "没有可删除的邮件" });
            break;
          }
          case 10950:
            this.push(cmd, { type: 1, board_list: [notice] });
            break;
          case 10952:
            assert.equal(id, notice.id);
            notice.flag = 1;
            this.push(cmd, { id, code: 1, msg: "" });
            this.push(10950, { type: 1, board_list: [notice] });
            break;
          case 21100: {
            const status_list: S21100["status_list"] = loginRewards.map((_, i) => {
              const day = i + 1;
              return { day, status: claims.has(day) ? 3 : day <= reached() ? 2 : 1 };
            });
            this.push(cmd, { status_list, type: 1 });
            break;
          }
          case 21101: {
            const day = Number(payload.day);
            if (claims.has(day)) { this.push(cmd, { day, code: 0, msg: "奖励已经领取" }); break; }
            if (day > reached()) { this.push(cmd, { day, code: 0, msg: "还没到这一天" }); break; }
            this.claimDayOnOtherSession(day);
            this.push(cmd, { day, code: 1, msg: "领取成功" });
            this.pushLedgers();
            if (claims.size === 8) this.push(10923, { id: 508, status: 0, int_args: [], ext_args: [] });
            break;
          }
          case 14100:
            this.push(cmd, checkin);
            break;
          case 14101:
            checkin = { day: checkin.day + 1, status: 1 };
            credit(99955, 1);
            this.push(cmd, { code: 1, msg: "", ...checkin });
            break;
          case 10500:
            this.pushLedgers();
            break;
          case 10945:
            assert.equal(payload.card_id, "TEST2026");
            this.push(cmd, { code: 1, msg: "兑换成功" });
            break;
          default:
            assert.fail(`Unexpected welfare request ${cmd}`);
        }
      });
    },
  };
  return socket;
}

test("the original city icons, inbox and eight-day window complete the H5 receipt and midnight flows", {
  skip: !options.releaseDir && "requires the Cocos 3.8.8 bundle, TypeScript, and dev54 mail and welfare release",
}, async t => {
  assert.ok(options.engineDir && options.typescriptPath, "Set COCOS_JS_DIR and COCOS_TYPESCRIPT");
  const { cc, canvas, load, tap, tapCenter, swipe, wheel, settle, bounds } = await cocosFixture({ ...options, designOrigin: true });
  t.mock.timers.enable({ apis: ["Date", "setTimeout", "setInterval"], now: FIRST_MIDNIGHT - 30_000 + DEVICE_SKEW });
  const socket = welfareSocket();
  const session = new (load("shared/session").Session)(socket);
  const store = new (load("store").Store)(session);
  const windows = new (load("windows").Windows)(canvas);
  t.after(async () => { windows.destroy(); await settle(); });
  socket.push(10301, { rid: 77, srv_id: SERVER, name: "测试船长", lev: 6, face_id: 1001 });
  socket.push(11025, { num: 50, partners: [{ partner_id: 1, bid: HERO, lev: 1, star: 5, power: 555 }] });
  socket.push(10922, { act_list: [{ id: 508, status: 1, int_args: [], ext_args: [] }] });
  socket.push(10924, { act_list: [{ id: 508, status: 1, int_args: [], ext_args: [] }] });
  socket.pushLedgers();
  const popup = windows.layer("popup");
  const notices: string[] = [];
  const log: string[] = [];
  const app = {
    session, store, windows, query: new URLSearchParams(), log: { record(event: string) { log.push(event); } },
    ensureConnected: async () => {}, toast(text: string) { notices.push(text); },
  };
  await load("game").enterCity(app);
  socket.push(1169, { time: Math.floor(serverNow() / 1000) });
  await settle();
  assert.deepEqual(store.heroes.map(h => [h.bid, h.star]), [[HERO, 5]]);

  function active(root, name: string) {
    const node = findActive(root, name);
    assert.ok(node, `Expected visible node ${name}`);
    return node;
  }
  const label = (node, name: string) => active(node, name).getComponent(cc.Label).string;
  const sprite = (node, name: string) => active(node, name).getComponent(cc.Sprite).spriteFrame;
  const requests = (cmd: number) => socket.requests.filter(entry => entry.cmd === cmd).map(entry => entry.payload);
  const cdn = load("cdn");
  const cityMail = active(canvas, "邮件");
  assert.equal(sprite(cityMail, "button"), await cdn.spriteFrame("icons/function/icon_2.webp"));
  assert.equal(sprite(active(canvas, "八天登陆"), "button"), await cdn.spriteFrame("icons/function/icon_133.webp"));

  tapCenter(cityMail);
  await settle();
  const inbox = active(popup, "mail_window");
  assert.equal(label(inbox, "win_title"), "邮箱");
  assert.deepEqual(requests(10800), [{}]);
  const viewport = active(inbox, "good_cons");
  const clip = active(viewport, "scroll_clip");
  const viewportBounds = bounds(viewport);
  const mailRow = (id: number) => active(viewport, `mail_${SERVER}_${id}`);
  assert.deepEqual(bounds(clip), viewportBounds);
  assert.equal(viewportBounds.right - viewportBounds.left, 615);
  assert.equal(viewportBounds.top - viewportBounds.bottom, 696);
  for (let i = 0; i < 5; i++) {
    const row = bounds(mailRow(MAIL_ID - i));
    assert.deepEqual(row, { left: viewportBounds.left, right: viewportBounds.left + 616,
      top: viewportBounds.top - i * 124, bottom: viewportBounds.top - (i + 1) * 124 });
    assert.ok(clip.getComponent(cc.Mask).isHit(new cc.Vec2((row.left + row.right) / 2, (row.bottom + row.top) / 2)));
  }
  const unread = await cdn.atlasFrame("ui/mail/mail.json", "mail_icon2.png");
  assert.deepEqual(sprite(mailRow(MAIL_ID), "icon").rect, unread.rect);
  assert.equal(sprite(mailRow(MAIL_ID), "icon").texture, unread.texture);
  swipe(mailRow(MAIL_ID - 2), 0, 124);
  await settle();
  assert.deepEqual(requests(10805), []);
  wheel(viewport, -1000);
  assert.equal(bounds(mailRow(MAIL_ID - 8)).bottom, viewportBounds.bottom);
  wheel(viewport, 1000);

  tapCenter(mailRow(MAIL_ID));
  await settle();
  const detail = () => active(popup, "mail_info_window");
  const button = () => active(detail(), "btn");
  assert.deepEqual(requests(10805), [address(MAIL_ID)]);
  assert.deepEqual(requests(10806), [address(MAIL_ID)]);
  assert.equal(label(detail(), "title"), "活动补发");
  assert.match(label(detail(), "youxiao"), /有效期/);
  const content = active(detail(), "description").getComponent(cc.RichText);
  assert.match(content.string, /感谢船长/);
  assert.equal(content.handleTouchEvent, false);
  assert.equal(label(detail(), "take_label"), "占用背包空间：1");
  const goods = active(detail(), "goods_scroll");
  for (const i of [1, 2]) {
    const cell = bounds(active(goods, `attachment_${i}`)), outer = bounds(goods);
    assert.ok(cell.left >= outer.left && cell.right <= outer.right);
    assert.ok(cell.bottom >= outer.bottom && cell.top <= outer.top);
  }
  const closeRewardTip = () => {
    const tip = active(popup, "inventory_dialog");
    tapCenter(active(tip, "close_btn"));
  };
  tapCenter(active(goods, "attachment_2"));
  await settle();
  assert.equal(label(active(popup, "inventory_dialog"), "quantity"), "奖励：2");
  closeRewardTip();
  assert.equal(label(button(), "text"), "领取");
  socket.loseMailReceipt = true;
  tap(button(), 0, bounds(button()).right - button().worldPosition.x - 2);
  await settle();
  assert.deepEqual(requests(10801), [address(MAIL_ID)]);
  assert.equal(store.assets.gold, 100);
  assert.equal(store.items.find(i => i.base_id === 10403)?.quantity, 3);
  t.mock.timers.tick(8000);
  await settle();
  assert.match(notices.at(-1)!, /请求未确认/);
  assert.deepEqual(log, ["actionFailed"]);
  tapCenter(button());
  await settle();
  assert.deepEqual(requests(10801), [address(MAIL_ID), address(MAIL_ID)]);
  assert.equal(store.assets.gold, 100);
  assert.equal(socket.bag.get(10403), 3);
  assert.equal(notices.at(-1), "没有可领取的附件");
  assert.equal(findActive(detail(), "goods_scroll"), undefined);
  assert.equal(label(button(), "text"), "删除");

  tapCenter(button());
  await settle();
  assert.deepEqual(requests(10804), [{ ids: [address(MAIL_ID)] }]);
  assert.equal(findActive(inbox, `mail_${SERVER}_${MAIL_ID}`), undefined);
  assert.equal(findActive(popup, "mail_info_window"), undefined);
  tapCenter(active(inbox, "get_btn"));
  await settle();
  assert.deepEqual(requests(10802), [{}]);
  assert.equal(socket.bag.get(10403), 5);
  tapCenter(active(inbox, "del_btn"));
  await settle();
  assert.deepEqual(requests(10804).at(-1), { ids: [address(MAIL_ID - 1)] });
  tapCenter(active(inbox, "tab_btn_2"));
  await settle();
  const noticeRow = active(inbox, "notice_27");
  assert.deepEqual(requests(10950), [{}]);
  assert.equal(label(noticeRow, "title"), "维护公告");
  tapCenter(noticeRow);
  await settle();
  assert.deepEqual(requests(10952), [{ id: 27 }]);
  assert.equal(label(detail(), "win_title"), "公告");
  assert.equal(findActive(detail(), "btn"), undefined);
  tapCenter(active(detail(), "close_btn"));
  tapCenter(active(inbox, "close_btn"));
  await settle();
  assert.equal(findActive(popup, "mail_window"), undefined);

  t.mock.timers.setTime(FIRST_MIDNIGHT - 2000 + DEVICE_SKEW);
  tapCenter(active(canvas, "八天登陆"));
  await settle();
  const login = active(popup, "action_eight_login_window");
  const tile = (day: number) => active(login, `login_reward_${day}`);
  const grid = bounds(active(login, "seven_con"));
  const coords = Array.from({ length: 8 }, (_, i) => {
    const cell = bounds(tile(i + 1));
    assert.ok(cell.left >= grid.left && cell.right <= grid.right && cell.bottom >= grid.bottom && cell.top <= grid.top);
    assert.deepEqual(cell, bounds(active(login, `day${i + 1}`)));
    return [Math.round(cell.left * 100) / 100, Math.round(cell.bottom * 10) / 10];
  });
  assert.deepEqual(coords, [[81.74, 371], [224.74, 371], [368.74, 371], [511.6, 371],
    [81.74, 199], [224.74, 199], [368.74, 199], [511.6, 199]]);
  assert.equal(sprite(tile(1), "icon"), await cdn.spriteFrame("icons/item/1.webp"));
  assert.equal(sprite(tile(5), "icon"), await cdn.spriteFrame("icons/item/10403.webp"));
  assert.equal(label(tile(2), "title_day"), "00:00:02");
  assert.equal(label(tile(3), "title_day"), "2天后");
  assert.ok(findActive(tile(1), "available_effect"));
  assert.equal(findActive(tile(2), "available_effect"), undefined);
  assert.deepEqual(requests(21100), [{}]);

  tapCenter(active(login, "btn"));
  await settle();
  const stars = active(popup, "star_node");
  assert.equal(stars.children.filter(child => child.activeInHierarchy).length, 5);
  let preview = stars;
  while (preview.parent !== popup) preview = preview.parent;
  tapCenter(active(preview, "close_btn"));
  assert.equal(findActive(popup, "star_node"), undefined);

  tapCenter(tile(2));
  await settle();
  assert.equal(notices.at(-1), "还没到这一天");
  assert.deepEqual(requests(21101), []);
  assert.equal(label(active(popup, "inventory_dialog"), "quantity"), "奖励：1,000,000");
  closeRewardTip();
  tapCenter(tile(1));
  await settle();
  assert.deepEqual(requests(21101), [{ day: 1 }]);
  assert.equal(requests(21100).length, 2);
  assert.ok(findActive(tile(1), "get"));
  assert.equal(store.assets.coin, 1_005_000);
  tapCenter(tile(1));
  await settle();
  assert.equal(notices.at(-1), "奖励已经领取");
  assert.deepEqual(requests(21101), [{ day: 1 }]);
  closeRewardTip();

  t.mock.timers.tick(2000);
  await settle();
  assert.equal(requests(21100).length, 3);
  assert.equal(label(tile(2), "title"), "可领取");
  assert.equal(label(tile(2), "title_day"), "第2天");
  socket.claimDayOnOtherSession(2);
  tapCenter(tile(2));
  await settle();
  assert.equal(notices.at(-1), "奖励已经领取");
  assert.deepEqual(requests(21101), [{ day: 1 }, { day: 2 }]);
  assert.equal(requests(21100).length, 4);
  assert.ok(findActive(tile(2), "get"));
  assert.equal(socket.ledgers.heroExp, 1_000_000);

  tapCenter(active(login, "close_btn"));
  t.mock.timers.setTime(FIRST_MIDNIGHT + 6 * DAY + DEVICE_SKEW);
  for (const day of [3, 4, 5, 6, 7]) socket.claimDayOnOtherSession(day);
  tapCenter(active(canvas, "八天登陆"));
  await settle();
  assert.equal(label(tile(8), "title"), "可领取");
  tapCenter(tile(8));
  await settle();
  assert.equal(requests(21100).length, 6);
  assert.deepEqual(requests(21101), [{ day: 1 }, { day: 2 }, { day: 8 }]);
  assert.deepEqual(socket.outputs.filter(({ cmd }) => cmd === 10923).map(({ payload }) => payload),
    [{ id: 508, status: 0, int_args: [], ext_args: [] }]);
  assert.equal(store.assets.heroExp, 3_000_000);
  assert.ok(findActive(tile(8), "get"));
  assert.equal(findActive(canvas, "八天登陆"), undefined);
  tapCenter(active(login, "close_btn"));

  tapCenter(active(canvas, "福利"));
  await settle();
  const sign = active(popup, "welfare_main_view");
  assert.equal(requests(14100).length, 1);
  const signCell = active(sign, "sign_day_1");
  const signGrid = bounds(active(sign, "goods_con"));
  const first = bounds(signCell), fifth = bounds(active(sign, "sign_day_5")), sixth = bounds(active(sign, "sign_day_6"));
  assert.equal(first.left, sixth.left);
  assert.equal(first.top, fifth.top);
  assert.ok(first.left >= signGrid.left && fifth.right <= signGrid.right && sixth.bottom >= signGrid.bottom);
  tapCenter(signCell);
  await settle();
  assert.deepEqual(requests(14101), [{}]);
  assert.ok(findActive(signCell, "get"));
  assert.equal(store.items.find(i => i.base_id === 99955)?.quantity, 1);

  tapCenter(active(sign, "redeem_tab"));
  await settle();
  const redeem = active(popup, "redeem_dialog");
  active(redeem, "code_input").getComponent(cc.EditBox).string = "TEST2026";
  tapCenter(active(redeem, "ok_btn"));
  await settle();
  assert.deepEqual(requests(10945), [{ card_id: "TEST2026" }]);
  assert.equal(findActive(popup, "redeem_dialog"), undefined);
  tapCenter(active(sign, "close_btn"));
  assert.equal(findActive(popup, "welfare_main_view"), undefined);
});

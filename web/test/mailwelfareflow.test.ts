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

const SERVER = "symlf_1", HERO = 70501, LEVEL = 40, MAIL_ID = 101, ITEM_MAIL_ID = 102;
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

function mailSummary(id: number, subject: string, has_items: number, status = 0): Brief {
  return { ...address(id), subject, has_items, status, type: 1, from_name: "GM",
    send_time: CREATED / 1000 + id, read_time: status ? CREATED / 1000 + id : 0, time_out: (CREATED + 7 * DAY) / 1000 };
}

function welfareSocket() {
  const inbox = new Map<number, RecordMail>([
    [MAIL_ID, { summary: mailSummary(MAIL_ID, "测试邮件 101", 1), body: "奖励见附件。<br/>感谢船长。",
      assets: [{ label: 1, val: 500 }], items: [{ base_id: 10034, quantity: 5 }] }],
    [ITEM_MAIL_ID, { summary: mailSummary(ITEM_MAIL_ID, "测试邮件 102", 1), body: "道具奖励见附件。",
      assets: [], items: [{ base_id: 10428, quantity: 10 }] }],
  ]);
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
      this.push(10302, { lev: LEVEL, coin: String(ledgers.coin), gold: String(ledgers.gold), hero_exp: String(ledgers.heroExp) });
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
    deliver(rows: RecordMail[]) {
      for (const row of rows) inbox.set(row.summary.id, row);
      this.push(10803, { mail: rows.map(row => row.summary) });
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
            if (checkin.status) { this.push(cmd, { code: 0, msg: "今天已经签到过了", ...checkin }); break; }
            checkin = { day: checkin.day + 1, status: 1 };
            credit(99955, 1);
            this.push(cmd, { code: 1, msg: "", ...checkin });
            break;
          case 10400:
            this.push(cmd, { quest_list: [] });
            break;
          case 16400:
            this.push(cmd, { feat_list: [] });
            break;
          case 20300:
            this.push(cmd, { activity_box: [] });
            break;
          case 25810:
            this.push(cmd, { feat_list: [], finish_list: [] });
            break;
          case 12902:
            assert.deepEqual(payload, { is_cluster: 0 });
            this.push(cmd, { is_cluster: 0, rank_list: [{ type: 6, rid: 81, srv_id: SERVER, name: "索隆", face_id: HERO, val1: 3000 }] });
            break;
          case 12900:
            assert.deepEqual(payload, { type: 6, start: 1, num: 100, is_cluster: 0 });
            this.push(cmd, { type: 6, start: 1, num: 1, len: 1, my_idx: 1, my_val1: 3000,
              rank_list: [{ idx: 1, rid: 81, srv_id: SERVER, name: "索隆", lev: LEVEL, face_id: HERO, val1: 3000 }] });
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

test("the city fold menu opens mail, eight-day login and daily sign-in with the original layout and wire replies", {
  skip: !options.releaseDir && "requires the Cocos 3.8.8 bundle, TypeScript, and dev54 mail and welfare release",
}, async t => {
  assert.ok(options.engineDir && options.typescriptPath, "Set COCOS_JS_DIR and COCOS_TYPESCRIPT");
  const { cc, canvas, load, tap, tapAt, tapCenter, swipe, wheel, settle, bounds, assertInside } = await cocosFixture({ ...options, designOrigin: true });
  t.mock.timers.enable({ apis: ["Date", "setTimeout", "setInterval"], now: FIRST_MIDNIGHT - 30_000 + DEVICE_SKEW });
  const socket = welfareSocket();
  const session = new (load("shared/session").Session)(socket);
  const store = new (load("store").Store)(session);
  const windows = new (load("windows").Windows)(canvas);
  t.after(async () => { windows.destroy(); await settle(); });
  socket.push(10301, { rid: 28, srv_id: SERVER, name: "测试船长", lev: LEVEL, face_id: 1001 });
  socket.push(11025, { num: 50, partners: [{ partner_id: 1, bid: HERO, lev: 1, star: 5, power: 555 }] });
  socket.push(10800, { mail: Array.from(socket.inbox.values(), row => row.summary) });
  socket.push(10922, { act_list: [{ id: 508, status: 1, int_args: [], ext_args: [] }] });
  socket.push(10924, { act_list: [{ id: 508, status: 1, int_args: [], ext_args: [] }] });
  socket.pushLedgers();
  const full = windows.layer("full"), bar = windows.layer("bar"), popup = windows.layer("popup");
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
  const city = active(canvas, "city_scene");
  const icons = active(bar, "icon_bar");
  const bottomMenu = active(bar, "bottom_container");
  function assertCityVisible(visible: boolean) {
    assert.equal(city.activeInHierarchy, visible);
    assert.equal(icons.activeInHierarchy, visible);
    assert.equal(bottomMenu.activeInHierarchy, true);
  }
  const cityMail = active(canvas, "邮件");
  const mailBadge = active(cityMail, "num").getComponent(cc.Label);
  const mailBadgeArt = active(cityMail, "tips");
  assert.equal(label(cityMail, "name"), "邮件");
  assert.equal(cityMail.parent.name, "row");
  assert.deepEqual([cityMail.worldPosition.x, cityMail.worldPosition.y], [487, 168]);
  assert.equal(sprite(cityMail, "button"), await cdn.spriteFrame("icons/function/icon_2.webp"));
  assert.equal(label(cityMail, "num"), "2");
  assert.deepEqual(sprite(cityMail, "tips").rect, (await cdn.atlasFrame("ui/mainui/mainui.json", "mainui_1034.png")).rect);
  assert.equal(sprite(active(canvas, "八天登陆"), "button"), await cdn.spriteFrame("icons/function/icon_133.webp"));
  assert.deepEqual(requests(10800), []);

  const menu = active(canvas, "handle_btn");
  cc.TweenSystem.instance ??= new cc.TweenSystem();
  const toggleMenu = () => {
    tapCenter(menu);
    cc.TweenSystem.instance.update(.05);
    cc.TweenSystem.instance.update(.1);
  };
  toggleMenu();
  assert.equal(findActive(canvas, "邮件"), undefined);
  assert.equal(findActive(canvas, "日常"), undefined);
  toggleMenu();
  assert.equal(active(canvas, "邮件"), cityMail);
  assert.equal(label(cityMail, "num"), "2");
  assert.equal(findActive(canvas, "扫一扫"), undefined);
  for (const [name, res] of [["排行榜", 5], ["录像馆", 4], ["好友", 1]] as const) {
    const node = active(canvas, name);
    assert.equal(sprite(node, "button"), await cdn.spriteFrame(`icons/function/icon_${res}.webp`));
    if (name === "好友") continue; // The social flow test exercises this icon's window.
    if (name === "录像馆" && cdn.hasFile("tables/arena_plus_ui.json")) continue; // Covered by arenaplusflow.
    tapCenter(node);
    if (name === "排行榜" && cdn.hasFile("tables/arena_ui.json")) {
      await settle();
      const ranks = active(popup, "rank_menu");
      const power = active(ranks, "rank_menu_6");
      assert.equal(label(power, "name"), "索隆");
      tapCenter(power);
      await settle();
      const board = active(popup, "global_rank");
      assert.equal(label(active(board, "global_rank_1"), "rank_value"), "3000");
      tapCenter(active(board, "close_btn"));
      tapCenter(active(ranks, "close_btn"));
      continue;
    }
    assert.equal(notices.at(-1), `${name}暂未开放`);
  }
  const daily = active(canvas, "日常");
  assert.equal(daily.parent.name, "column");
  assert.equal(sprite(daily, "button"), await cdn.spriteFrame("icons/function/icon_3.webp"));
  tapCenter(daily);
  await settle();
  assert.deepEqual(requests(10400), [{}]);
  assert.equal(label(popup, "win_title"), "日常");
  tapCenter(active(popup, "close_btn"));

  tapCenter(cityMail);
  await settle();
  const inbox = active(full, "mail_window");
  assertCityVisible(false);
  assert.ok(full.getSiblingIndex() < bar.getSiblingIndex());
  assert.equal(label(inbox, "win_title"), "邮箱");
  assert.deepEqual(requests(10800), [{}]);
  const viewport = active(inbox, "good_cons");
  const clip = active(viewport, "scroll_clip");
  const viewportBounds = bounds(viewport);
  const mailRow = (id: number) => active(viewport, `mail_${SERVER}_${id}`);
  const paper = active(inbox, "scrollCon");
  const [rowWidth, rowHeight] = (await cdn.loadJson("layouts/mail/mail_item.json")).size;
  assert.deepEqual([rowWidth, rowHeight], [616, 124]);
  assert.deepEqual(bounds(paper), { left: 49, right: 671, bottom: 313, top: 1024 });
  assert.deepEqual(viewportBounds, { left: 52, right: 668, bottom: 322, top: 1018 });
  assert.deepEqual(bounds(clip), viewportBounds);
  assert.equal(active(clip, "content").children[0].children.length, 2);
  for (const [i, id] of [ITEM_MAIL_ID, MAIL_ID].entries()) {
    const row = bounds(mailRow(id));
    assert.deepEqual(row, { left: viewportBounds.left, right: viewportBounds.right,
      top: viewportBounds.top - i * rowHeight, bottom: viewportBounds.top - (i + 1) * rowHeight });
    assert.equal(row.right - row.left, rowWidth);
    assert.ok(row.bottom >= viewportBounds.bottom);
    const y = (row.bottom + row.top) / 2;
    for (const x of [row.left + .5, row.right - .5]) assert.ok(clip.getComponent(cc.Mask).isHit(new cc.Vec2(x, y)));
  }
  for (const [name, x] of [["del_btn", 138.42], ["get_btn", 582.5]] as const) {
    const node = active(inbox, name);
    assert.deepEqual([node.worldPosition.x, node.worldPosition.y].map(v => Math.round(v * 100) / 100), [x, 276.49]);
    assert.ok(bounds(node).top <= bounds(paper).bottom);
  }
  const unread = await cdn.atlasFrame("ui/mail/mail.json", "mail_icon2.png");
  for (const id of [MAIL_ID, ITEM_MAIL_ID]) {
    assert.deepEqual(sprite(mailRow(id), "icon").rect, unread.rect);
    assert.equal(sprite(mailRow(id), "icon").texture, unread.texture);
    assert.equal(label(mailRow(id), "title"), `测试邮件 ${id}`);
  }

  const detail = () => active(popup, "mail_info_window");
  const button = () => active(detail(), "btn");
  const tapMail = (index: number) => tapAt(viewportBounds.left + 15, viewportBounds.top - (index + .5) * rowHeight);
  tapMail(0);
  await settle();
  assert.deepEqual(requests(10805), [address(ITEM_MAIL_ID)]);
  assert.deepEqual(requests(10806), [address(ITEM_MAIL_ID)]);
  assert.equal(label(detail(), "title"), "测试邮件 102");
  tapCenter(active(detail(), "close_btn"));
  tapMail(1);
  await settle();
  assert.deepEqual(requests(10805), [address(ITEM_MAIL_ID), address(MAIL_ID)]);
  assert.deepEqual(requests(10806), [address(ITEM_MAIL_ID), address(MAIL_ID)]);
  assert.equal(label(detail(), "title"), "测试邮件 101");
  assert.equal(mailBadge.string, "2"); // Read, with attachments still available.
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
  assert.equal(sprite(active(goods, "attachment_1"), "icon"), await cdn.spriteFrame("icons/item/1.webp"));
  assert.equal(label(active(goods, "attachment_1"), "num"), "500");
  assert.equal(sprite(active(goods, "attachment_2"), "icon"), await cdn.spriteFrame("icons/item/10034.webp"));
  assert.equal(label(active(goods, "attachment_2"), "num"), "5");
  const closeRewardTip = () => {
    const tip = active(popup, "inventory_dialog");
    tapCenter(active(tip, "close_btn"));
  };
  tapCenter(active(goods, "attachment_2"));
  await settle();
  assert.equal(label(active(popup, "inventory_dialog"), "quantity"), "奖励：5");
  closeRewardTip();
  assert.equal(label(button(), "text"), "领取");
  socket.loseMailReceipt = true;
  tap(button(), 0, bounds(button()).right - button().worldPosition.x - 2);
  await settle();
  assert.deepEqual(requests(10801), [address(MAIL_ID)]);
  assert.equal(store.assets.coin, 5500);
  assert.equal(store.items.find(i => i.base_id === 10034)?.quantity, 5);
  t.mock.timers.tick(8000);
  await settle();
  assert.match(notices.at(-1)!, /请求未确认/);
  assert.deepEqual(log, ["actionFailed"]);
  tapCenter(button());
  await settle();
  assert.deepEqual(requests(10801), [address(MAIL_ID), address(MAIL_ID)]);
  assert.equal(store.assets.coin, 5500);
  assert.equal(socket.bag.get(10034), 5);
  assert.equal(notices.at(-1), "没有可领取的附件");
  assert.equal(findActive(detail(), "goods_scroll"), undefined);
  assert.equal(label(button(), "text"), "删除");
  assert.equal(mailBadge.string, "1");

  tapCenter(button());
  await settle();
  assert.deepEqual(requests(10804), [{ ids: [address(MAIL_ID)] }]);
  assert.equal(findActive(inbox, `mail_${SERVER}_${MAIL_ID}`), undefined);
  assert.equal(findActive(popup, "mail_info_window"), undefined);

  tapMail(0);
  await settle();
  const opened = [address(ITEM_MAIL_ID), address(MAIL_ID), address(ITEM_MAIL_ID)];
  assert.deepEqual(requests(10805), opened);
  assert.deepEqual(requests(10806), opened);
  assert.equal(label(detail(), "title"), "测试邮件 102");
  const itemMail = active(detail(), "attachment_1");
  assert.equal(sprite(itemMail, "icon"), await cdn.spriteFrame("icons/item/10429.webp"));
  assert.equal(label(itemMail, "num"), "10");
  assert.equal(findActive(detail(), "attachment_2"), undefined);
  tapCenter(button());
  await settle();
  assert.deepEqual(requests(10801).at(-1), address(ITEM_MAIL_ID));
  assert.equal(store.items.find(i => i.base_id === 10428)?.quantity, 10);
  assert.equal(label(button(), "text"), "删除");
  assert.equal(mailBadgeArt.active, false);
  tapCenter(button());
  await settle();
  assert.deepEqual(requests(10804), [{ ids: [address(MAIL_ID)] }, { ids: [address(ITEM_MAIL_ID)] }]);
  assert.equal(findActive(inbox, `mail_${SERVER}_${ITEM_MAIL_ID}`), undefined);

  const later = Array.from({ length: 9 }, (_, i): RecordMail => ({
    summary: mailSummary(200 + i, `航海通知 ${i + 1}`, Number(i === 0), i === 0 ? 0 : 1),
    body: "来自港口的消息。", assets: [], items: i === 0 ? [{ base_id: 10403, quantity: 2 }] : [],
  }));
  socket.deliver(later);
  await settle();
  assert.equal(mailBadge.string, "1");
  swipe(mailRow(206), 0, 124);
  await settle();
  assert.deepEqual(requests(10805), opened);
  wheel(viewport, -1000);
  assert.equal(bounds(mailRow(200)).bottom, viewportBounds.bottom);
  wheel(viewport, 1000);
  tapCenter(active(inbox, "get_btn"));
  await settle();
  assert.deepEqual(requests(10802), [{}]);
  assert.equal(socket.bag.get(10403), 3);
  assert.equal(mailBadgeArt.active, false);
  tapCenter(active(inbox, "del_btn"));
  await settle();
  assert.deepEqual(requests(10804).at(-1), { ids: later.map(row => address(row.summary.id)) });
  tapCenter(active(inbox, "tab_btn_2"));
  await settle();
  const noticeRow = active(inbox, "notice_27");
  assert.deepEqual(bounds(paper), { left: 49, right: 671, bottom: 249, top: 1024 });
  const noticeBounds = { ...viewportBounds, bottom: 257 };
  assert.deepEqual(bounds(viewport), noticeBounds);
  assert.deepEqual(bounds(clip), noticeBounds);
  assert.deepEqual(bounds(noticeRow), { ...noticeBounds, bottom: noticeBounds.top - rowHeight });
  assert.equal(findActive(inbox, "del_btn"), undefined);
  assert.equal(findActive(inbox, "get_btn"), undefined);
  assert.deepEqual(requests(10950), [{}]);
  assert.equal(label(noticeRow, "title"), "维护公告");
  tapAt(noticeBounds.right - 15, noticeBounds.top - rowHeight / 2);
  await settle();
  assert.deepEqual(requests(10952), [{ id: 27 }]);
  assert.equal(label(detail(), "win_title"), "公告");
  assert.equal(findActive(detail(), "btn"), undefined);
  tapCenter(active(detail(), "close_btn"));
  tapCenter(active(inbox, "close_btn"));
  await settle();
  assert.equal(findActive(full, "mail_window"), undefined);
  assertCityVisible(true);

  t.mock.timers.setTime(FIRST_MIDNIGHT - 2000 + DEVICE_SKEW);
  tapCenter(active(canvas, "八天登陆"));
  await settle();
  const login = active(popup, "action_eight_login_window");
  assertCityVisible(true);
  assert.ok(bar.getSiblingIndex() < popup.getSiblingIndex());
  assert.equal(active(login, "background").getComponent(cc.Sprite).color.a, 178);
  tapCenter(cityMail); // The dialog intercepts touches to the city while leaving it visible behind the shade.
  await settle();
  assert.equal(findActive(full, "mail_window"), undefined);
  assert.equal(findActive(popup, "action_eight_login_window"), login);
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
  assert.equal(store.assets.coin, 1_005_500);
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

  const loginClose = active(login, "close_btn");
  assert.deepEqual(sprite(login, "close_btn").rect, (await cdn.atlasFrame("ui/actioneightlogin/actioneightlogin.json", "action_eight_2.png")).rect);
  assert.ok(loginClose.worldPosition.x > 600 && loginClose.worldPosition.y > 1050);
  assert.equal(bounds(loginClose).right - bounds(loginClose).left, 56);
  assert.equal(bounds(active(loginClose, "close_hit_area")).right - bounds(active(loginClose, "close_hit_area")).left, 64);
  tap(loginClose, 30);
  assert.equal(findActive(popup, "action_eight_login_window"), undefined);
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
  tapAt(12, 45); // The original background closes below the main panel.
  assert.equal(findActive(popup, "action_eight_login_window"), undefined);

  tapCenter(active(canvas, "福利"));
  await settle();
  const sign = active(full, "welfare_main_view");
  assertCityVisible(false);
  assert.equal(requests(14100).length, 1);
  const signDay = (day: number) => active(sign, `sign_day_${day}`);
  const signCell = signDay(1), signViewport = active(sign, "goods_con");
  const signGrid = bounds(signViewport);
  const tabViewport = active(sign, "scroll_container");
  assert.deepEqual(bounds(tabViewport), { left: 0, right: 720, bottom: 998, top: 1280 });
  function assertTabsVisible(bottom: number, top: number) {
    const outer = bounds(tabViewport);
    const tabClip = active(tabViewport, "scroll_clip");
    assert.deepEqual(bounds(tabClip), outer);
    assert.deepEqual([tabClip.worldPosition.x, tabClip.worldPosition.y], [outer.left, outer.bottom]);
    assert.equal(outer.top, top);
    for (const [name, title, x] of [["sign_tab", "签到", 50], ["redeem_tab", "礼包兑换", 178]] as const) {
      const tab = active(tabViewport, name);
      const transform = tab.getComponent(cc.UITransform);
      assert.deepEqual([transform.anchorX, transform.anchorY], [0, .5]);
      assert.deepEqual([tab.worldPosition.x, tab.worldPosition.y], [x, outer.bottom + 79]);
      const box = transform.getBoundingBoxToWorld();
      assert.ok(box.yMin >= bottom && box.yMax <= top, `${title} is inside the game canvas`);
      assert.equal(label(tab, "name"), title);
      const parts = name === "sign_tab" ? ["stage", "icon", "name", "select"] : ["stage", "icon", "name"];
      for (const part of parts) {
        const art = bounds(active(tab, part));
        assert.ok(art.left >= outer.left && art.right <= outer.right && art.bottom >= outer.bottom && art.top <= outer.top,
          `${title} ${part} fits inside the tab viewport`);
      }
    }
  }
  assertTabsVisible(0, 1280);
  assert.equal(active(sign, "close_btn").worldPosition.y, 153);
  assert.ok(bounds(active(sign, "close_btn")).bottom >= bounds(bottomMenu).top);
  assert.equal(sprite(sign, "title_img"), await cdn.spriteFrame("ui/welfare/welfare_banner/txt_cn_welfare_banner2.webp"));
  assert.deepEqual(signGrid, { left: 13, right: 707, bottom: 208.5, top: 854.5 });
  assert.deepEqual(bounds(active(signViewport, "scroll_clip")), signGrid);
  const first = bounds(signCell), fifth = bounds(signDay(5)), sixth = bounds(signDay(6));
  assert.deepEqual(first, { left: 38, right: 145, bottom: 726.5, top: 833.5 });
  assert.equal(fifth.left - first.left, 4 * 135);
  assert.equal(first.top, fifth.top);
  assert.equal(first.left, sixth.left);
  assert.equal(first.top - sixth.top, 137);

  const visible = cc.view.getVisibleSize;
  cc.view.getVisibleSize = () => new cc.Size(720, 1440);
  cc.view.emit("design-resolution-changed");
  assertTabsVisible(-80, 1360);
  assert.equal(bounds(signViewport).top, signGrid.top + 80);
  assert.equal(active(sign, "close_btn").worldPosition.y, 73);
  cc.view.getVisibleSize = visible;
  cc.view.emit("design-resolution-changed");
  assertTabsVisible(0, 1280);

  assert.equal(label(signCell, "sign_day_label"), "第1天 开始签到");
  assert.equal(label(signDay(2), "sign_day_label"), "第2天 未到");
  assert.ok(findActive(signCell, "sign_available"));
  assert.equal(findActive(signCell, "get"), undefined);
  for (const day of [1, 2, 30]) {
    assert.equal(sprite(signDay(day), "icon"), await cdn.spriteFrame("icons/item/34013.webp"));
    assert.equal(label(signDay(day), "num"), "1");
  }
  assert.equal(findActive(sign, "sign_day_31"), undefined);
  wheel(signViewport, -1000);
  assert.equal(bounds(signDay(30)).bottom, signGrid.bottom);
  wheel(signViewport, 1000);
  tapCenter(signDay(2));
  assert.equal(notices.at(-1), "未达到签到天数");
  assert.deepEqual(requests(14101), []);
  tapCenter(signCell);
  await settle();
  assert.deepEqual(requests(14101), [{}]);
  assert.ok(findActive(signCell, "get"));
  assert.equal(label(signCell, "sign_day_label"), "第1天");
  assert.equal(findActive(sign, "sign_available"), undefined);
  assert.equal(label(signDay(2), "sign_day_label"), "第2天 未到");
  assert.equal(store.items.find(i => i.base_id === 99955)?.quantity, 1);
  tapCenter(signCell);
  await settle();
  assert.deepEqual(requests(14101), [{}]);
  assert.equal(notices.at(-1), "今天已经签到过了");
  tapCenter(active(sign, "close_btn"));
  assertCityVisible(true);
  tapCenter(active(canvas, "福利"));
  await settle();
  assert.equal(requests(14100).length, 2);
  assert.ok(findActive(signCell, "get"));
  assert.equal(findActive(sign, "sign_available"), undefined);

  tapCenter(active(sign, "redeem_tab"));
  await settle();
  const redeem = active(popup, "redeem_dialog");
  const field = active(redeem, "code_input");
  const { left, right, bottom, top } = bounds(field);
  const panel = bounds(active(redeem, "main_container"));
  assert.deepEqual([right - left, top - bottom], [300, 60]);
  assert.ok(Math.abs((left + right) / 2 - (panel.left + panel.right) / 2) < .01);
  assert.ok(Math.abs((top + bottom) / 2 - panel.bottom - 105) < .01);
  const frame = field.getComponent(cc.Sprite)?.spriteFrame;
  const original = await load("cdn").atlasFrame("ui/common/common.json", "common_1021.png");
  assert.ok(frame, "The original input frame stays visible when the EditBox is enabled");
  assert.deepEqual(frame.rect, original.rect);
  assert.equal(frame.texture, original.texture);
  const edit = field.getComponent(cc.EditBox);
  assert.equal(edit.placeholder, "请输入正确的兑换码");
  assertInside(edit.placeholderLabel.node, field);
  tapAt(left + 20, (top + bottom) / 2);
  const input = document.activeElement as HTMLInputElement;
  assert.equal(input?.tagName, "INPUT", "Tapping inside the original frame focuses the H5 input");
  input.value = "TEST2026";
  input.dispatchEvent(new Event("input"));
  assert.equal(edit.string, "TEST2026");
  tapCenter(active(redeem, "ok_btn"));
  await settle();
  assert.deepEqual(requests(10945), [{ card_id: "TEST2026" }]);
  assert.equal(document.activeElement, null);
  assert.equal(findActive(popup, "redeem_dialog"), undefined);
  tapCenter(active(bottomMenu, "mainui_tab_1"));
  assert.equal(log.at(-1), "city");
  assert.equal(findActive(full, "welfare_main_view"), undefined);
  assertCityVisible(true);
});

import assert from "node:assert/strict";
import { test } from "node:test";
import { cocosFixture, findActive } from "./fixtures/cocos.mjs";
import { loadH5City } from "../src/city.ts";
import { decode, encode, type Msg } from "../src/proto/codec.ts";
import { recv, send } from "../src/proto/schema.ts";
import { Session } from "../src/session.ts";
import { scheduledTabs, sevenLoginStatus } from "../../mini/assets/scripts/festivalactivitydata.ts";
import { festivalIcon, festivalTarget } from "../../mini/assets/scripts/polishnav.ts";

const options = { releaseDir: process.env.FESTIVAL_ACTIVITY_RELEASE, engineDir: process.env.COCOS_JS_DIR,
  typescriptPath: process.env.COCOS_TYPESCRIPT };
const icon = (id: number, status = 1) => ({ id, status, int_args: [], ext_args: [] });
const holiday = (bid: number, cli_type: number, sort_val = 1, remain_sec = 3600) => ({
  bid, camp_id: 7, cli_type, sort_val, remain_sec, title: `第${bid}项活动`, rule_str: "领取开放的活动奖励", ico: "222", panel_type: 16,
});
const deadline = Date.UTC(2026, 10, 28) / 1000;

function fixtureSocket(reply: (cmd: number, payload: Msg, push: (cmd: number, msg: Msg) => void) => void) {
  const requests: [number, Msg][] = [];
  return {
    requests, isOpen: true,
    watchState() { return () => {}; },
    onFrame(_cmd: number, _msg: Msg) {},
    push(cmd: number, msg: Msg) { this.onFrame(cmd, decode(recv[cmd], encode(recv[cmd], msg))); },
    send(cmd: number, msg: Msg) {
      if (cmd === 1197) return;
      const payload = decode(send[cmd], encode(send[cmd], msg));
      requests.push([cmd, payload]);
      queueMicrotask(() => reply(cmd, payload, (next, frame) => this.push(next, frame)));
    },
  };
}

test("only open scheduler rows in the correct group can supply a festival or container tab", () => {
  const rows = [holiday(51, 15), holiday(24, 13, 2), holiday(22, 13), holiday(22, 13), holiday(13, 13, 1, 0),
    holiday(991011, 0), holiday(991024, 15), holiday(991025, 1102)];
  assert.deepEqual(scheduledTabs(festivalIcon(13)!, { holiday_list: rows }, 100).map(row => row.id), [22, 24]);
  assert.equal(scheduledTabs(festivalTarget("lanternLogin")!, { holiday_list: rows }, 100)[0].endAt, 3700);
  assert.deepEqual(scheduledTabs(festivalIcon(1101)!, { holiday_list: rows }, 100), []);
  assert.deepEqual(scheduledTabs(festivalIcon(1102)!, { holiday_list: rows }, 100).map(row => row.id), [991025]);
  assert.deepEqual(Array.from({ length: 8 }, (_, index) => festivalIcon(609 + index)!).map(entry => "period" in entry && entry.period),
    [3, 4, 5, 6, 7, 8, 9, 10]);
  const status_list = [{ day: 1, status: 2 }, { day: 8, status: 2 }];
  assert.equal(sevenLoginStatus({ type: 1, status_list }, 1), 0);
  assert.equal(sevenLoginStatus({ type: 0, status_list }, 1), 2);
  assert.equal(sevenLoginStatus({ type: 0, status_list }, 8), 0);
});

test("city boot preserves both queried season icons and applies explicit closures in wire order", async () => {
  const socket = fixtureSocket((cmd, payload, push) => {
    if (cmd === 10300) {
      push(10301, { rid: 77, lev: 40 });
      push(10302, { lev: 40 });
    } else if (cmd === 10925) push(cmd, icon(Number(payload.id)));
    else if (cmd === 10922) push(cmd, { act_list: [icon(13), icon(505)] });
    else if (cmd === 10924) push(cmd, { act_list: [icon(13, 0), icon(806)] });
    else if (cmd === 24900) push(10923, icon(505, 0));
    else if (cmd === 10800) push(cmd, {});
  });
  const city = await loadH5City(new Session(socket as unknown as ConstructorParameters<typeof Session>[0]));
  assert.deepEqual(city.icons, [615, 616, 806]);
});

test("advertised activity icons open original windows with reachable, correctly anchored rewards and tasks", {
  skip: !options.releaseDir && "requires the dev54 festival overlay, Cocos 3.8.8, and TypeScript",
}, async context => {
  assert.ok(options.engineDir && options.typescriptPath, "Set COCOS_JS_DIR and COCOS_TYPESCRIPT");
  const { cc, canvas, load, tapCenter, swipe, wheel, settle, bounds, assertInside, setVisibleHeight } =
    await cocosFixture({ ...options, designOrigin: true });
  context.mock.timers.enable({ apis: ["Date", "setTimeout", "setInterval"], now: Date.UTC(2026, 10, 23) });

  const scheduled = [holiday(991011, 0), holiday(991024, 1101), holiday(991025, 1102), holiday(1011, 909), holiday(515, 15),
    ...Array.from({ length: 7 }, (_, index) => holiday(51300 + index, 13, 7 - index)), holiday(999, 13, 0, 0)];
  const claimed = new Set<string>();
  let loginType = 1, returnOpen = false, drawCount = 0, levelTaken = false, taskTaken = false, period = 7;
  let returnTask = 0;
  const socket = fixtureSocket((cmd, payload, push) => {
    const bid = Number(payload.bid), day = Number(payload.day);
    switch (cmd) {
      case 21100:
        push(cmd, { type: loginType, status_list: Array.from({ length: loginType === 1 ? 8 : 7 }, (_, index) => ({
          day: index + 1, status: claimed.has(`login:${index + 1}`) ? 3 : index === 0 || index === 6 ? 2 : 1,
        })) });
        break;
      case 21101:
        assert.equal(loginType, 0);
        claimed.add(`login:${day}`);
        push(cmd, { code: 1, day });
        break;
      case 16601:
        push(cmd, { holiday_list: scheduled });
        break;
      case 16602:
        push(cmd, { holiday_list: [{ bid: 51306, can_get_num: 1 }] });
        break;
      case 16603: {
        const group = scheduled.find(row => row.bid === bid)!;
        push(cmd, { bid, cli_type: group.cli_type, remain_sec: group.remain_sec,
          aim_list: Array.from({ length: 8 }, (_, index) => ({
            aim: index + 1, aim_str: `累计登陆${index + 1}天`, status: claimed.has(`${bid}:${index + 1}`) ? 2 : 1,
            item_list: [{ bid: 1, num: 10 }, { bid: 24300, num: 1 }, { bid: 24310, num: 1 }],
          })) });
        break;
      }
      case 16604:
        claimed.add(`${bid}:${payload.aim}`);
        push(cmd, { code: 1 });
        push(16606, { bid, can_get_num: 0 });
        break;
      case 27902: push(cmd, { period: 1, open_day: 2, is_open: returnOpen ? 1 : 0 }); break;
      case 27900: push(cmd, { flag: claimed.has("gift") ? 1 : 0, endtime: deadline }); break;
      case 27901: claimed.add("gift"); push(cmd, { code: 1 }); break;
      case 27903: push(cmd, { endtime: deadline, draw_time: drawCount, limit_draw_time: 100, free_time: drawCount ? 0 : 1 }); break;
      case 27904: drawCount += Number(payload.type) === 3 ? 10 : 1; push(cmd, { code: 1 }); break;
      case 27905:
        push(cmd, { endtime: deadline, period: 1, quest_list: Array.from({ length: 7 }, (_, index) => ({ id: 101 + index,
          finish: index === 0 ? returnTask : 0, target_val: 1, value: index === 0 && returnTask > 0 ? 1 : 0,
        })) });
        break;
      case 27907: returnTask = 2; push(cmd, { code: 1, id: payload.id }); break;
      case 27908:
        push(cmd, { endtime: deadline, status_list: Array.from({ length: 7 }, (_, index) => ({ day: index + 1,
          status: claimed.has(`return:${index + 1}`) ? 2 : index < 2 ? 1 : 0,
        })) });
        break;
      case 27909: claimed.add(`return:${day}`); push(cmd, { code: 1, day }); break;
      case 25300:
        push(cmd, { period, end_time: deadline, lev: 1, exp: 1000, list: [{ id: 41333, type: 1,
          finish: taskTaken ? 2 : 1, target_val: 1, value: 1 }] });
        break;
      case 25303: push(cmd, { lev: 1, reward_list: levelTaken ? [{ id: 1, status: 1 }] : [] }); break;
      case 25304: levelTaken = true; push(cmd, { flag: 1 }); break;
      case 25302: taskTaken = true; push(cmd, { code: 1 }); break;
      default: assert.fail(`Unexpected activity request ${cmd}`);
    }
  });
  const session = new (load("shared/session").Session)(socket);
  const store = new (load("store").Store)(session);
  const windows = new (load("windows").Windows)(canvas);
  context.after(async () => { windows.destroy(); await settle(); });
  const popup = windows.layer("popup"), notices: string[] = [];
  socket.push(10301, { rid: 77, srv_id: "fixture", name: "测试船长", lev: 75, face_id: 1001 });
  socket.push(16601, { holiday_list: scheduled });
  await load("game").enterCity({ session, store, windows, query: new URLSearchParams("module=13"),
    ensureConnected: async () => {}, toast: (value: string) => notices.push(value), log: { record() {} } });
  await settle();
  assert.deepEqual(notices, ["限时活动暂未开放"]);
  assert.deepEqual(socket.requests, []);
  [13, 15, 505, 908, 806, 613].forEach(id => assert.equal(findActive(canvas, festivalIcon(id)!.title), undefined));

  function active(root: typeof canvas, name: string) {
    const found = findActive(root, name);
    assert.ok(found, `Expected visible node ${name} in ${root.name}`);
    return found;
  }
  const label = (root: typeof canvas, name: string) => active(root, name).getComponent(cc.Label).string;
  const clip = (root: typeof canvas) => active(root, "scroll_clip");
  const click = async (root: typeof canvas, name: string) => { tapCenter(active(root, name)); await settle(); };
  const requests = (cmd: number) => socket.requests.filter(([code]) => code === cmd).map(([, payload]) => payload);
  let previous = 0;
  async function open(id: number, layout: string) {
    if (previous) socket.push(10923, icon(previous, 0));
    socket.push(10925, icon(id));
    previous = id;
    await settle();
    await click(canvas, festivalIcon(id)!.title);
    return active(popup, layout);
  }

  let seven = await open(505, "action_seven_login_window");
  assert.equal(label(seven, "login_status"), "七天登陆暂未开放");
  await click(seven, "get_btn");
  assert.deepEqual(requests(21101), []);
  await click(seven, "close_btn");
  loginType = 0;
  seven = await open(505, "action_seven_login_window");
  const grid = active(seven, "seven_con");
  Array.from({ length: 7 }, (_, index) => active(grid, `seven_login_day_${index + 1}`)).forEach(card => assertInside(card, grid));
  const lastCard = active(seven, "seven_login_day_7");
  assert.equal(bounds(lastCard).left, bounds(active(seven, "day7")).left);
  await click(lastCard, "main_container");
  assert.ok(active(lastCard, "select"));
  const preview = active(seven, "seven_login_rewards_7");
  assertInside(active(preview, "reward_14001"), clip(preview));
  assertInside(active(preview, "reward_22"), clip(preview));
  const sevenClaim = active(seven, "get_btn");
  tapCenter(sevenClaim);
  tapCenter(sevenClaim);
  await settle();
  assert.ok(active(lastCard, "get"));
  assert.deepEqual(requests(21101), [{ day: 7 }]);

  for (const [id, bid] of [[908, 991011], [1101, 991024], [1102, 991025], [909, 1011]]) {
    const page = await open(id, "action_festval_login_window"), viewport = active(page, "good_cons");
    const first = active(page, "festival_aim_1");
    assertInside(first, clip(viewport));
    assert.equal(bounds(first).left - bounds(viewport).left, 8);
    assert.equal(bounds(viewport).top - bounds(first).top, 11);
    assert.ok(active(first, "reward_0"));
    assert.equal(findActive(first, "reward_24300"), undefined);
    assertInside(active(first, "reward_24310"), clip(active(first, "goods_con")));
    assert.equal(requests(16603).at(-1)?.bid, bid);
    if (id !== 908) continue;
    const last = active(page, "festival_aim_8");
    assert.ok(bounds(last).bottom < bounds(viewport).bottom);
    wheel(viewport, -2000);
    await settle();
    assertInside(last, clip(viewport));
    await click(last, "btn_get");
    assert.deepEqual(requests(16604), [{ bid, aim: 8, arg: 0 }]);
    assert.ok(active(active(page, "festival_aim_8"), "has_bg"));
  }

  let shell = await open(13, "welfare_main_view");
  const strip = active(shell, "scroll_container");
  const top = bounds(strip).top;
  setVisibleHeight(1440);
  assert.equal(bounds(strip).top, top + 80);
  setVisibleHeight(1280);
  assert.ok(active(active(strip, "activity_tab_51306"), "red_point"));
  assert.equal(findActive(strip, "activity_tab_515"), undefined);
  assert.equal(findActive(strip, "activity_tab_999"), undefined);
  assert.equal(requests(16603).at(-1)?.bid, 51306);
  swipe(strip, -500, 0);
  await settle();
  const edge = active(strip, "activity_tab_51300");
  const edgeBody = active(edge, "main_container");
  assertInside(active(edgeBody, "name"), clip(strip));
  await click(strip, "activity_tab_51300");
  assert.equal(requests(16603).at(-1)?.bid, 51300);
  assertInside(active(shell, "scheduled_aim_1"), clip(active(shell, "charge_con")));
  await click(active(shell, "scheduled_aim_1"), "btn_get");
  assert.deepEqual(requests(16604).at(-1), { bid: 51300, aim: 1, arg: 0 });
  socket.push(16607, { type: 0 });
  await settle();
  assert.equal(requests(16603).at(-1)?.bid, 51300);
  shell = await open(15, "welfare_main_view");
  assert.ok(active(shell, "activity_tab_515"));
  const scheduledList = active(shell, "charge_con");
  assertInside(active(shell, "scheduled_aim_1"), clip(scheduledList));
  wheel(scheduledList, -2000);
  await settle();
  const lastAim = active(shell, "scheduled_aim_8");
  assertInside(lastAim, clip(scheduledList));
  context.mock.timers.tick(3600_000);
  await click(lastAim, "btn_get");
  assert.equal(requests(16604).length, 2);
  assert.equal(label(shell, "label_time"), "已结束");

  const oldReturn = await open(801, "returnaction_main_window");
  assert.match(label(oldReturn, "activity_status"), /未满足回归条件/);
  returnOpen = true;
  const returning = await open(806, "returnaction_main_window");
  const gift = active(returning, "returnaction_privilege_panel");
  const giftRewards = active(gift, "goods_item");
  assertInside(clip(giftRewards).children[0].children[0], clip(giftRewards));
  await click(gift, "btn_buy");
  assert.deepEqual(requests(27901), [{}]);
  await click(returning, "activity_tab_102");
  const wish = active(returning, "returnaction_summon_panel");
  const wishRewards = active(wish, "award_panel");
  assertInside(clip(wishRewards).children[0].children[0], clip(wishRewards));
  await click(wish, "summon_btn_1");
  assert.deepEqual(requests(27904), [{ type: 1 }]);
  await click(wish, "summon_btn_10");
  assert.deepEqual(requests(27904), [{ type: 1 }]);
  await click(popup, "ok_btn");
  assert.deepEqual(requests(27904), [{ type: 1 }, { type: 3 }]);
  await click(returning, "activity_tab_103");
  const tasks = active(returning, "returnaction_task_panel");
  const taskList = active(tasks, "goods_item");
  assertInside(active(tasks, "return_task_101"), clip(taskList));
  wheel(taskList, -2000);
  await settle();
  assertInside(active(tasks, "return_task_107"), clip(taskList));
  wheel(taskList, 2000);
  socket.push(27906, { id: 101, finish: 1, value: 1, target_val: 1 });
  await settle();
  await click(active(tasks, "return_task_101"), "btn_get");
  assert.deepEqual(requests(27907), [{ id: 101 }]);
  await click(returning, "activity_tab_104");
  const signin = active(returning, "returnaction_signin_panel"), signList = active(signin, "goods_item");
  assertInside(active(signin, "return_signin_1"), clip(signList));
  await click(active(signin, "return_signin_1"), "btn_get");
  assert.deepEqual(requests(27909), [{ day: 1 }]);
  wheel(signList, -2000);
  await settle();
  assertInside(active(signin, "return_signin_7"), clip(signList));

  let season = await open(609, "orderaction_main_window1");
  assert.equal(label(season, "activity_status"), "本期活动暂未开放");
  assert.equal(requests(25303).length, 0);
  season = await open(613, "orderaction_main_window1");
  const levelPanel = active(season, "reward_panel1"), levels = active(levelPanel, "goods_item");
  const firstLevel = active(levelPanel, "season_level_1");
  assertInside(firstLevel, clip(levels));
  assertInside(active(firstLevel, "reward_29"), clip(active(firstLevel, "free_reward")));
  wheel(levels, -10000);
  await settle();
  assertInside(active(levelPanel, "season_level_40"), clip(levels));
  await click(season, "all_get");
  assert.deepEqual(requests(25304), [{ id: 0 }]);
  await click(season, "tab_2");
  const taskPanel = active(season, "tesk_panel1"), task = active(taskPanel, "season_task_41333");
  assertInside(task, clip(active(taskPanel, "task_item")));
  await click(task, "btn_get");
  assert.deepEqual(requests(25302), [{ id: 41333 }]);
  period = 8;
  socket.push(10924, { act_list: [icon(613, 0), icon(614)] });
  await settle();
  assert.equal(findActive(popup, "festival_activities"), undefined);
  assert.equal(findActive(canvas, festivalIcon(613)!.title), undefined);
  assert.deepEqual(store.icons, [614]);
  assert.ok(notices.includes("领取成功"));
});

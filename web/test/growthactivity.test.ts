import assert from "node:assert/strict";
import { test } from "node:test";
import { cocosFixture, findActive } from "./fixtures/cocos.mjs";
import { applyIconStatuses, readCity } from "../src/city.ts";
import { decode, encode, type Msg } from "../src/proto/codec.ts";
import { recv, send } from "../src/proto/schema.ts";
import { applyGrowthUpdate, growthEntry, growthIconFor, growthIsOpen, growthKind,
  growthLevelStatus, growthRewardAllowed, growthTasks, readGrowthState } from "../../mini/assets/scripts/growthactivitydata.ts";

const options = { releaseDir: process.env.GROWTH_ACTIVITY_RELEASE, engineDir: process.env.COCOS_JS_DIR,
  typescriptPath: process.env.COCOS_TYPESCRIPT };
const iconStatus = (id: number, status = 1) => ({ id, status, int_args: [], ext_args: [] });
const task = (id: number, finish = 0, value = 0, target_val = 1) => ({ id, finish, value, target_val });
const deadline = Date.UTC(2026, 10, 28) / 1000;

test("the growth icon family routes only advertised aliases; explicit closed statuses win", () => {
  const ids = [503, 604, 605, 602, 1503, 603, 2503, 3503, 4503, 617];
  assert.deepEqual(ids.map(id => growthKind(growthEntry(id)!)), ["seven", "seven", "seven", "seven", "seven",
    "seven", "seven", "seven", "seven", "order"]);
  assert.equal(growthEntry(608), undefined);
  assert.equal(growthIconFor("diary", []), undefined);
  assert.equal(growthIconFor("diary", [617, 1503]), 1503);
  assert.equal(growthIconFor("diary", [602]), 602);

  const city = readCity(new Map([[10922, { act_list: [iconStatus(602), iconStatus(603, 2)] }],
    [10924, { act_list: [iconStatus(602, 0), iconStatus(617)] }]]));
  assert.deepEqual(city.icons, [603, 617]);
  assert.deepEqual(applyIconStatuses(city.icons, [iconStatus(617, 0), iconStatus(603)]), [603]);
});

test("recovered metadata never invents a task or a claim, and seven-goal rewards do not overwrite level", () => {
  const state = readGrowthState("seven", { period: 2, cur_day: 1, end_time: deadline, lev: 2, exp: 70, list: [task(211, 1, 1)] });
  assert.ok(growthIsOpen(state, deadline - 1));
  assert.equal(growthIsOpen(state, deadline), false);
  const period = { tasks: { 211: { title: "", desc: "登录", shortcut: 401, rewards: [], day: 1 },
    221: { title: "", desc: "未开放", shortcut: 401, rewards: [], day: 2 } }, levels: [] };
  assert.deepEqual(growthTasks(state, period).map(row => row.id), [211]);
  assert.equal(applyGrowthUpdate(state, 25301, { list: [task(221, 1, 1)] }), false);
  applyGrowthUpdate(state, 13605, { list: [task(211, 2, 1)] });
  applyGrowthUpdate(state, 13607, { lev: 1, reward_list: [{ id: 1 }] });
  assert.equal(growthTasks(state, period)[0].status, 2);
  assert.equal(state.level, 2);
  assert.equal(growthLevelStatus(state, { level: 2, exp: 70, free: [], premium: [] }), 1);
  assert.equal(growthLevelStatus(state, { level: 1, exp: 0, free: [], premium: [] }), 2);
  const box = readGrowthState("seven", { period: 3, lev: 1, exp: 0 });
  const firstBoxReward = { level: 1, exp: 50, free: [], premium: [] };
  assert.equal(growthLevelStatus(box, firstBoxReward), 0);
  applyGrowthUpdate(box, 13609, { lev: 1, exp: 50 });
  assert.equal(growthLevelStatus(box, firstBoxReward), 1);
  assert.equal(growthRewardAllowed(3, 4), false);
  assert.equal(growthRewardAllowed(3, 5), true);
  assert.equal(growthRewardAllowed(2, 0), true);
});

function socketFixture() {
  let period = 2, sevenLevel = 1, sevenExp = 60;
  let warLevel = 1, warExp = 1000, premium = false;
  let tasks = [task(211, 1, 1), task(212, 0, 2, 5), task(221, 1, 1), task(2001, 0, 0, 100)];
  let warTasks = [{ ...task(41333, 1, 1), type: 1 }, { ...task(44027, 0, 10, 120), type: 3 }];
  let sevenRewards = [{ id: 1 }], warRewards: Msg[] = [];
  const requests: [number, Msg][] = [];
  return {
    requests,
    watchState() { return () => {}; },
    onFrame(_cmd: number, _body: Msg) {},
    push(cmd: number, body: Msg) { this.onFrame(cmd, decode(recv[cmd], encode(recv[cmd], body))); },
    secret() { period = 3; tasks = [task(311, 1, 1), task(312, 0, 0, 5)]; },
    arenaDone() {
      tasks = tasks.map(row => row.id === 212 ? task(212, 1, 5, 5) : row);
      this.push(13605, { list: [task(212, 1, 5, 5)] });
    },
    activateCard() {
      premium = true;
      this.push(25306, { rmb_status: 1, exp_status: 0, list: [] });
    },
    send(cmd: number, input: Msg) {
      if (cmd === 1197) return;
      const payload = decode(send[cmd], encode(send[cmd], input));
      const id = Number(payload.id);
      requests.push([cmd, payload]);
      queueMicrotask(() => {
        switch (cmd) {
          case 13604:
            this.push(cmd, { period, cur_day: 2, end_time: deadline, lev: sevenLevel, exp: sevenExp, list: tasks });
            break;
          case 13606: {
            const row = tasks.find(row => row.id === id)!;
            assert.equal(row.finish, 1);
            row.finish = 2;
            sevenLevel = 2;
            sevenExp += 10;
            this.push(cmd, { code: 1, msg: "领取成功" });
            this.push(13605, { list: [row] });
            this.push(13609, { lev: sevenLevel, exp: sevenExp });
            break;
          }
          case 13607:
            this.push(cmd, { lev: 1, reward_list: sevenRewards });
            break;
          case 13608:
            assert.equal(id, 2);
            sevenRewards = [...sevenRewards, { id }];
            this.push(cmd, { flag: 1, msg: "领取成功" });
            this.push(13607, { lev: 1, reward_list: sevenRewards });
            break;
          case 25300:
            this.push(cmd, { period: 7, cur_day: 22, end_time: deadline, lev: warLevel, exp: warExp,
              rmb_status: premium ? 1 : 0, exp_status: 0, list: warTasks });
            break;
          case 25302:
            assert.equal(id, 41333);
            warTasks = warTasks.map(row => row.id === id ? { ...row, finish: 2 } : row);
            warExp += 100;
            this.push(cmd, { code: 1, msg: "领取成功" });
            this.push(25301, { list: [warTasks[0]] });
            this.push(25305, { lev: warLevel, exp: warExp });
            break;
          case 25303:
            this.push(cmd, { lev: warLevel, reward_list: warRewards });
            break;
          case 25304:
          case 25308:
            assert.ok(cmd === 25304 ? id === 1 && !premium : premium);
            warRewards = [{ id: 1, status: 1, rmb_status: premium ? 1 : 0 }];
            this.push(cmd, { flag: 1, msg: "领取成功" });
            this.push(25303, { lev: warLevel, reward_list: warRewards });
            break;
          case 25306:
            this.push(cmd, { rmb_status: premium ? 1 : 0, exp_status: 0, list: [] });
            break;
          default:
            assert.fail(`Unexpected growth activity request ${cmd}`);
        }
      });
    },
  };
}

test("the city icons open their original CSBs, apply pushes, and claim on both protocol families", {
  skip: !options.releaseDir && "requires a dev54 growth-activity overlay, Cocos 3.8.8, and TypeScript",
}, async context => {
  assert.ok(options.engineDir && options.typescriptPath, "Set COCOS_JS_DIR and COCOS_TYPESCRIPT");
  const { cc, canvas, load, tapCenter, settle } = await cocosFixture({ ...options, designOrigin: true });
  context.mock.timers.enable({ apis: ["Date", "setTimeout", "setInterval"], now: Date.UTC(2026, 10, 23) });
  const socket = socketFixture();
  const session = new (load("shared/session").Session)(socket);
  const store = new (load("store").Store)(session);
  const windows = new (load("windows").Windows)(canvas);
  context.after(async () => { windows.destroy(); await settle(); });
  const popup = windows.layer("popup"), notices: string[] = [];
  socket.push(10301, { rid: 77, srv_id: "fixture", name: "测试船长", lev: 40, face_id: 1001 });
  const queries = { query: new URLSearchParams("lev=100&module=diary"), ensureConnected: async () => {},
    toast: (message: string) => notices.push(message), log: { record() {} } };
  await load("game").enterCity({ session, store, windows, ...queries });
  await settle();
  assert.equal(findActive(canvas, "七日目标"), undefined);
  assert.equal(findActive(canvas, "冒险日记"), undefined);
  assert.equal(findActive(canvas, "英灵战令"), undefined);
  assert.deepEqual(socket.requests, []);

  function active(root: typeof canvas, name: string) {
    const node = findActive(root, name);
    assert.ok(node, `Expected visible node ${name}`);
    return node;
  }
  const label = (root: typeof canvas, name: string) => active(root, name).getComponent(cc.Label).string;
  const click = async (root: typeof canvas, name: string) => { tapCenter(active(root, name)); await settle(); };
  let iconId = -1;
  async function open(id: number, name: string, layout: string) {
    socket.push(10924, { act_list: [iconStatus(iconId < 0 ? 999 : iconId, 0), iconStatus(id)] });
    iconId = id;
    await settle();
    await click(canvas, name);
    return active(popup, layout);
  }

  const dayGoals = await open(503, "七日目标", "action_seven_goal_window");
  assert.ok(active(dayGoals, "Image_bg").getComponent(cc.Sprite).spriteFrame);
  assert.equal(label(active(dayGoals, "growth_task_221"), "title_txt"), "荣誉登场：登录冒险大陆一次");
  await click(dayGoals, "reward_1");
  assert.equal(findActive(dayGoals, "growth_task_221"), undefined);
  assert.ok(active(dayGoals, "growth_task_211"));
  await click(dayGoals, "close_btn");

  const diary = await open(602, "冒险日记", "seven_goal_adventure_windown");
  const login = active(diary, "growth_task_211");
  const claim = active(login, "btn_get");
  tapCenter(claim);
  tapCenter(claim);
  await settle();
  assert.deepEqual(socket.requests.filter(([cmd]) => cmd === 13606), [[13606, { id: 211 }]]);
  assert.equal(label(diary, "level"), "2");
  socket.arenaDone();
  assert.ok(active(active(diary, "growth_task_212"), "btn_get"));
  await click(diary, "btn_more");
  const levelPopup = active(popup, "seven_goal_adventure_lev_reward");
  await click(active(levelPopup, "growth_level_2"), "btn_get");
  assert.deepEqual(socket.requests.filter(([cmd]) => cmd === 13608), [[13608, { id: 2 }]]);
  assert.ok(active(active(levelPopup, "growth_level_2"), "has_spr"));
  await click(levelPopup, "btn_close");
  await click(diary, "total_more");
  assert.equal(label(active(popup, "growth_charge_2001"), "num_txt"), "0/100");
  await click(levelPopup, "btn_close");
  await click(diary, "btn_close");

  socket.secret();
  const secret = await open(603, "魔盒秘密", "seven_goal_secret_window");
  assert.ok(active(secret, "role_spr").getComponent(cc.Sprite).spriteFrame);
  assert.ok(active(secret, "growth_task_311"));
  await click(secret, "btn_close");
  for (const [id, title] of [[604, "七日目标3"], [605, "七日目标4"], [1503, "冒险日记"], [2503, "旅行游记"],
    [3503, "华彩绘章"], [4503, "星梦奇缘"]] as const) {
    const page = await open(id, title, "action_seven_goal_window");
    await click(page, "close_btn");
  }

  const order = await open(617, "英灵战令", "neworderaction_window");
  assert.match(label(order, "medal_num"), /1000.*1级/);
  await click(active(order, "growth_level_1"), "btn_get");
  assert.ok(active(active(order, "growth_level_1"), "finish_img"));
  await click(order, "tab_2");
  await click(active(order, "growth_task_41333"), "btn_get");
  assert.match(label(order, "medal_num"), /1100/);
  await click(order, "tab_3");
  assert.equal(label(active(order, "growth_task_44027"), "big_title_head"), "【周期】");
  await click(order, "btn_open_lock");
  const card = active(popup, "neworderaction_untie_reward_window");
  assert.equal(label(card, "Text_6"), "尚未激活");
  await click(card, "btn_change");
  assert.equal(socket.requests.filter(([cmd]) => cmd === 25308).length, 0);
  socket.activateCard();
  assert.equal(label(card, "Text_6"), "领取进阶奖励");
  await click(card, "btn_change");
  assert.equal(label(card, "Text_6"), "暂无可领取");
  assert.deepEqual(socket.requests.filter(([cmd]) => [25302, 25304, 25308].includes(cmd)), [
    [25304, { id: 1 }], [25302, { id: 41333 }], [25308, {}],
  ]);
  socket.push(10923, iconStatus(617, 0));
  await settle();
  assert.equal(findActive(popup, "growth_activity"), undefined);
  assert.equal(findActive(canvas, "英灵战令"), undefined);
  assert.deepEqual(store.icons, []);
  assert.ok(notices.includes("领取成功"));
});

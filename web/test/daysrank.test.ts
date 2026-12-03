import assert from "node:assert/strict";
import { test } from "node:test";
import { entryId, entryLock } from "../../mini/assets/scripts/polishnav.ts";
import { DAYSRANK, daysRankClaimable, daysRankRemaining, readDaysRankBoard, readDaysRankTabs, readDaysRankTasks } from "../src/daysrank.ts";
import { decode, encode, type Msg } from "../src/proto/codec.ts";
import { recv, send } from "../src/proto/schema.ts";
import { cocosFixture, findActive } from "./fixtures/cocos.mjs";

const options = { releaseDir: process.env.DAYSRANK_RELEASE, engineDir: process.env.COCOS_JS_DIR,
  typescriptPath: process.env.COCOS_TYPESCRIPT };
const wallClock = Date.UTC(2026, 10, 23), serverNow = wallClock / 1000 + 180;
const deadline = serverNow + 40;
const titles = ["剧情冲刺", "爬塔达人", "寻宝专家", "最强伙伴", "武道宗师", "无尽试炼", "超神阵容"];
const iconStatus = (status: number) => ({ id: 108, status, int_args: [], ext_args: [] });
const overview = (is_cluster = 0) => ({ is_cluster, rank_list: titles.map((_, index) => ({ id: index + 1, end_time: deadline })) });
const feat = (id: number, finish = 0, value = 0, target_val = 1) => ({ id, finish, end_time: deadline, finish_time: 0,
  progress: [{ id: 1, finish: Number(value >= target_val), target: 30, target_val, value }] });
const board = (id: number) => ({ id, end_time: deadline, rank: id === 1 ? 11 : 0, rank_list: Array.from({ length: id === 7 ? 1 : 20 }, (_, index) => ({
  idx: index + 1, name: `榜${id}船长${index + 1}`, lev: 21 + index, face_id: [10401, 999999, 1001][index] ?? 1001,
  avatar_id: 0, rid: 100 + index, srv_id: "fixture",
})) });
const reply = (cmd: number, msg: Msg) => decode(recv[cmd], encode(recv[cmd], msg));

test("daysrank reads the original wire fields and partial quest pushes without guessing progress", () => {
  assert.equal(entryId("开服冲榜"), "daysrank");
  assert.equal(entryId("108"), "daysrank");
  assert.equal(entryLock("daysrank", { level: 5, maxStage: 0 }), "6级开启冲榜活动");
  const tabs = readDaysRankTabs(reply(DAYSRANK.overview, overview()));
  assert.deepEqual(tabs.map(row => row.id), [1, 2, 3, 4, 5, 6, 7]);
  assert.deepEqual(readDaysRankTabs(reply(DAYSRANK.overview, overview(1))), []);
  const snapshot = readDaysRankBoard(reply(DAYSRANK.board, board(1)));
  assert.equal(snapshot.ownRank, 11);
  assert.equal(snapshot.players[19].place, 20);
  const tasks = readDaysRankTasks(reply(DAYSRANK.tasks, { feat_list: [feat(1001, 0, 1), feat(1002, 0)] }));
  assert.equal(daysRankClaimable(tasks.get(1001), deadline, serverNow), false);
  const later = readDaysRankTasks(reply(DAYSRANK.taskUpdate, { feat_list: [feat(1001, 1, 1)] }), tasks);
  assert.equal(later.get(1002)?.value, 0);
  assert.equal(daysRankClaimable(later.get(1001), deadline, serverNow), true);
  assert.equal(daysRankClaimable(later.get(1001), deadline, deadline), false);
  assert.equal(daysRankRemaining(deadline, deadline + 1), 0);
  assert.equal(readDaysRankTasks({ feat_list: [{ id: 1002, finish: 0 }] }).get(1002)?.value, undefined);
});

function socketFixture() {
  const requests: [number, Msg][] = [], defer = new Set<number>();
  const tasks = titles.flatMap((_, index) => [feat((index + 1) * 1000 + 1), feat((index + 1) * 1000 + 2)]);
  tasks[0] = feat(1001, 1, 1);
  const state = new Set<(value: string) => void>();
  let refuse = true, lose = false;
  return {
    requests, defer, isOpen: true,
    onFrame(_cmd: number, _msg: Msg) {},
    watchState(listener: (value: string) => void) { state.add(listener); return () => state.delete(listener); },
    push(cmd: number, msg: Msg) { this.onFrame(cmd, reply(cmd, msg)); },
    pushTask(task: ReturnType<typeof feat>) {
      tasks[tasks.findIndex(row => row.id === task.id)] = task;
      this.push(DAYSRANK.taskUpdate, { feat_list: [task] });
    },
    disconnect() { state.forEach(listener => listener("closed")); },
    loseNextClaim() { lose = true; },
    send(cmd: number, msg: Msg) {
      if (cmd === 1197) return;
      msg = decode(send[cmd], encode(send[cmd], msg));
      requests.push([cmd, msg]);
      queueMicrotask(() => {
        switch (cmd) {
          case DAYSRANK.overview:
            assert.equal(msg.is_cluster, 0);
            this.push(cmd, overview());
            break;
          case DAYSRANK.board: {
            const id = Number(msg.id);
            if (!defer.has(id)) this.push(cmd, board(id));
            break;
          }
          case DAYSRANK.tasks:
            this.push(cmd, { feat_list: tasks });
            break;
          case DAYSRANK.claim: {
            const index = tasks.findIndex(row => row.id === msg.quest_id);
            assert.equal(tasks[index].finish, 1);
            if (refuse) {
              refuse = false;
              this.push(cmd, { result: 0, msg: "暂不能领取", quest_id: msg.quest_id });
            } else {
              tasks[index] = { ...tasks[index], finish: 2 };
              if (lose) { lose = false; this.disconnect(); }
              else this.push(cmd, { result: 1, msg: "领取成功", quest_id: msg.quest_id });
            }
            break;
          }
          default: assert.fail(`Unexpected daysrank request ${cmd}`);
        }
      });
    },
  };
}

test("icon 108 opens the original rankings, scrolls original slots, claims once and closes on push", {
  skip: !options.releaseDir && "requires the daysrank overlay, Cocos 3.8.8, and TypeScript",
}, async context => {
  assert.ok(options.engineDir && options.typescriptPath, "Set COCOS_JS_DIR and COCOS_TYPESCRIPT");
  const { cc, canvas, load, tapCenter, swipe, wheel, settle, bounds, assertInside, setVisibleHeight } =
    await cocosFixture({ ...options, designOrigin: true });
  context.mock.timers.enable({ apis: ["Date", "setTimeout", "setInterval"], now: wallClock });
  const socket = socketFixture(), session = new (load("shared/session").Session)(socket);
  const store = new (load("store").Store)(session), windows = new (load("windows").Windows)(canvas);
  context.after(async () => { windows.destroy(); await settle(); });
  const popup = windows.layer("popup"), notices: string[] = [];
  socket.push(10301, { rid: 77, srv_id: "fixture", name: "测试船长", lev: 40, face_id: 1001 });
  socket.push(1169, { time: serverNow });
  await load("game").enterCity({ session, store, windows, query: new URLSearchParams("module=108"), ensureConnected: async () => {},
    toast: (message: string) => notices.push(message), log: { record() {} } });
  await settle();
  assert.equal(findActive(canvas, "冲榜活动"), undefined);
  assert.deepEqual(socket.requests, []);
  assert.equal(notices.at(-1), "冲榜活动暂未开放");
  socket.push(10923, iconStatus(1));
  await settle();

  function active(root: typeof canvas, name: string) {
    const node = findActive(root, name);
    assert.ok(node, `Expected visible node ${name}`);
    return node;
  }
  const label = (root: typeof canvas, name: string) => active(root, name).getComponent(cc.Label).string;
  const click = async (root: typeof canvas, name: string) => { tapCenter(active(root, name)); await settle(); };
  await click(canvas, "冲榜活动");
  const main = active(popup, "action_seven_rank_window");
  assert.deepEqual(socket.requests, [[22700, { is_cluster: 0 }], [22703, {}], [22701, { id: 1 }]]);
  assert.equal(label(main, "rank_name"), titles[0]);
  assert.equal(label(main, "my_rank"), "11");
  assert.equal(label(main, "rank_time"), "00:00:40");
  assert.equal(active(main, "description").getComponent(cc.RichText).handleTouchEvent, false);
  assert.equal(label(active(main, "no1_con"), "name"), "榜1船长1");
  assert.equal(active(active(main, "no2_con"), "portrait").getComponent(cc.Sprite).spriteFrame, null);
  assert.ok(active(main, "background").getComponent(cc.Sprite).spriteFrame);
  setVisibleHeight(1450);
  assert.ok(bounds(active(main, "background")).top >= 1365);
  setVisibleHeight(1280);

  const tabs = active(main, "tab_container"), tabBox = active(tabs, "scroll_clip");
  const first = active(tabs, "daysrank_tab_1"), last = active(tabs, "daysrank_tab_7");
  assert.equal(bounds(first).left - bounds(tabBox).left, 10);
  assert.equal(bounds(first).bottom - bounds(tabBox).bottom, 2);
  await click(last, "main_container");
  assert.equal(label(main, "rank_name"), titles[0]);

  const taskViewport = active(main, "scroll_con"), taskClip = active(taskViewport, "scroll_clip");
  const firstTask = () => active(main, "daysrank_task_1001");
  const leaders = active(main, "top_3_view");
  assert.equal(bounds(leaders).top, bounds(taskClip).top);
  assert.equal(bounds(firstTask()).top, bounds(leaders).bottom);
  assert.equal(bounds(firstTask()).left, bounds(active(main, "no3_con")).left);
  assert.equal(label(firstTask(), "desc_value"), "达成:1/1");
  assert.equal(active(active(firstTask(), "empty_reward_0"), "icon").getComponent(cc.Sprite).spriteFrame, null);
  assert.equal(label(active(main, "daysrank_task_1002"), "label"), "未达成");
  await click(active(main, "daysrank_task_1002"), "get_btn");
  assert.equal(socket.requests.filter(([cmd]) => cmd === 22704).length, 0);

  const topCard = active(main, "no1_con"), topStrip = active(topCard, "srcoll_con");
  const topClip = active(topStrip, "scroll_clip");
  assert.equal(bounds(topStrip).left - bounds(topCard).left, 170);
  assert.equal(bounds(topClip).top - bounds(active(topStrip, "reward_50038")).top, 4);
  swipe(topStrip, -500, 0);
  assertInside(active(topStrip, "reward_99899"), topClip);
  const movingRows = [topCard, active(main, "no2_con"), active(main, "no3_con"), firstTask()];
  const startingTops = movingRows.map(row => bounds(row).top);
  const fixedNodes = [active(main, "rank_title"), active(main, "close_btn"), active(main, "detail_btn")];
  const fixedTops = fixedNodes.map(node => bounds(node).top);
  swipe(topStrip, 0, 95);
  assert.deepEqual(movingRows.map(row => bounds(row).top), startingTops.map(y => y + 95));
  swipe(firstTask(), 0, -45);
  assert.deepEqual(movingRows.map(row => bounds(row).top), startingTops.map(y => y + 50));
  assert.deepEqual(fixedNodes.map(node => bounds(node).top), fixedTops);
  wheel(taskViewport, -10000);
  assertInside(active(main, "daysrank_tier_第11~20名"), taskClip);
  assert.equal(bounds(active(main, "daysrank_tier_第11~20名")).bottom, bounds(taskClip).bottom);
  wheel(taskViewport, 10000);
  assert.deepEqual(movingRows.map(row => bounds(row).top), startingTops);

  const claim = active(firstTask(), "get_btn");
  tapCenter(claim);
  tapCenter(claim);
  await settle();
  assert.deepEqual(socket.requests.filter(([cmd]) => cmd === 22704), [[22704, { quest_id: 1001 }]]);
  assert.equal(notices.at(-1), "暂不能领取");
  await click(firstTask(), "get_btn");
  assert.equal(notices.at(-1), "领取成功");
  assert.equal(findActive(main, "daysrank_task_1001"), undefined);
  assert.equal(socket.requests.filter(([cmd]) => cmd === 22703).length, 3);
  socket.pushTask(feat(1002, 1, 1));
  await settle();
  const secondTask = () => active(main, "daysrank_task_1002");
  assert.equal(label(secondTask(), "label"), "领取");
  socket.loseNextClaim();
  await click(secondTask(), "get_btn");
  assert.equal(socket.requests.filter(([cmd]) => cmd === 22704).length, 3);
  await click(secondTask(), "get_btn");
  assert.equal(socket.requests.filter(([cmd]) => cmd === 22704).length, 3);
  assert.equal(findActive(main, "daysrank_task_1002"), undefined);

  await click(main, "tips_button");
  const rules = active(popup, "common_alert");
  assert.match(label(rules, "daysrank_rules"), /剧情副本/);
  await click(rules, "ok_btn");
  await click(main, "detail_btn");
  const detail = active(popup, "rank_window");
  assert.equal(label(detail, "my_rank_level"), "40");
  const leader = (rank: number) => active(detail, `daysrank_leader_${rank}`);
  assert.ok(active(leader(1), "leader_model"));
  assert.equal(findActive(leader(1), "leader_head"), undefined);
  for (const rank of [2, 3]) {
    assert.ok(active(leader(rank), "portrait").getComponent(cc.Sprite).spriteFrame);
    assert.equal(findActive(leader(rank), "leader_model"), undefined);
  }
  const detailViewport = active(detail, "daysrank_detail_viewport");
  const detailClip = active(detailViewport, "scroll_clip");
  assertInside(active(detail, "daysrank_place_1"), detailClip);
  assert.equal(label(active(detail, "daysrank_place_20"), "player"), "榜1船长20");
  wheel(detailViewport, -10000);
  assertInside(active(detail, "daysrank_place_20"), detailClip);
  await click(detail, "close_btn");

  const select = (id: number) => click(active(tabs, `daysrank_tab_${id}`), "main_container");
  socket.defer.add(2);
  await select(2);
  assert.equal(label(main, "my_rank"), "查询中…");
  await select(3);
  assert.equal(label(main, "rank_name"), titles[2]);
  socket.push(22701, board(3));
  await settle();
  assert.equal(label(main, "my_rank"), "查询中…");
  socket.push(22701, board(2));
  await settle();
  assert.equal(label(main, "my_rank"), "未上榜");
  assert.equal(label(active(main, "no1_con"), "name"), "榜3船长1");
  assert.equal(active(main, "daysrank_task_3002").active, true);
  socket.defer.delete(2);
  socket.disconnect();
  await select(2);
  assert.ok(active(main, "daysrank_task_2002"));
  assert.equal(socket.requests.filter(([cmd]) => cmd === 22703).length, 5);
  await select(4);
  assert.ok(active(main, "daysrank_task_4002"));
  swipe(tabs, -500, 0);
  assertInside(last, tabBox);
  await select(5);
  assert.ok(active(main, "daysrank_task_5002"));
  await select(6);
  assert.ok(active(main, "daysrank_task_6002"));
  await select(7);
  assert.ok(active(main, "daysrank_task_7002"));
  assert.equal(label(main, "rank_name"), titles[6]);
  assert.equal(label(active(main, "no1_con"), "name"), "榜7船长1");

  socket.pushTask(feat(7001, 1, 100, 100));
  await settle();
  context.mock.timers.tick(41000);
  await settle();
  assert.equal(label(main, "rank_time"), "已结束");
  const expired = active(main, "daysrank_task_7001");
  assert.equal(label(expired, "label"), "已结束");
  await click(expired, "get_btn");
  assert.equal(socket.requests.filter(([cmd]) => cmd === 22704).length, 3);
  await click(main, "detail_btn");
  assert.ok(active(popup, "rank_window"));
  assert.equal(label(detail, "rank_id"), "未上榜");
  assert.equal(label(detail, "my_rank_level"), "40");
  for (const rank of [2, 3]) {
    assert.equal(label(leader(rank), "leader_name"), "虚位以待");
    assert.equal(findActive(leader(rank), "leader_head"), undefined);
    assert.equal(findActive(leader(rank), "leader_model"), undefined);
  }
  socket.push(10925, iconStatus(0));
  await settle();
  assert.equal(findActive(popup, "rank_window"), undefined);
  assert.equal(findActive(popup, "action_seven_rank_window"), undefined);
  assert.equal(findActive(canvas, "冲榜活动"), undefined);
});

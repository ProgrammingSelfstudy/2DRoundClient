import { test } from "node:test";
import assert from "node:assert/strict";
import { beginnerGuide } from "../../mini/assets/scripts/polishguide.ts";
import { campaignAttention, campaignEntry, entryId, entryLock, entryUnavailable, hasAttention, sideTabEntry } from "../../mini/assets/scripts/polishnav.ts";
import { actionErrorMessage, imageSlot, PageAssetError } from "../../mini/assets/scripts/polishstate.ts";
import { playtestTimings } from "../../mini/assets/scripts/polishtiming.ts";

test("city, shortcut and campaign names resolve to the same destinations and lock messages", () => {
  for (const name of ["summon", "recruit", "召唤图标", "高级召唤"]) assert.equal(entryId(name), "summon");
  for (const name of ["tasks", "daily", "日常", "日常任务"]) assert.equal(campaignEntry(name), "tasks");
  assert.equal(entryId("深海监狱图标"), "tower");
  assert.equal(campaignEntry("constructor"), undefined);
  assert.equal(entryUnavailable("guild"), "公会暂未开放");
  assert.equal(entryUnavailable("unknown"), "该功能暂未开放");
  assert.deepEqual([5, 6, 7].map(sideTabEntry), ["trials", "guild", "hallows"]);

  assert.equal(entryLock("世界等级", { level: 59, maxStage: 0 }), "60级开启世界等级");
  assert.equal(entryLock("world", { level: 60, maxStage: 0 }), undefined);
  assert.equal(entryLock("快速挂机", { level: 1, maxStage: 10010 }), "通关「伟大航路2」后开启快速作战");
  assert.equal(entryLock("quick", { level: 1, maxStage: 10020 }), undefined);
  assert.equal(entryLock("tower", { level: 15, maxStage: 0 }, { level: 16 }), "16级开启海底监狱");
  assert.equal(entryLock("hallows", { level: 80, maxStage: 10020 }, { stage: 10030, stageName: "伟大航路3" }), "通关「伟大航路3」后开启神技");
});

test("only visible and claimable entries light their own dot and the campaign tab", () => {
  const state = {
    tasksRed: false, rewardRed: false, voyage: { red: false },
    online: { visible: false, claimable: true }, hallows: { visible: false, red: true },
  };
  assert.equal(campaignAttention(state).campaign, false);
  const tasks = campaignAttention({ ...state, tasksRed: true });
  assert.equal(hasAttention(tasks, "日常"), true);
  assert.equal(hasAttention(tasks, "daily"), true);
  assert.equal(hasAttention(tasks, "通关奖励"), false);
  assert.equal(hasAttention(tasks, "闯关"), true);
  assert.deepEqual(campaignAttention({ ...state, online: { visible: true, claimable: true } }), {
    tasks: false, milestones: false, online: true, hallows: false, voyage: false, campaign: true,
  });
});

test("the guide follows the current page and real first-clear progress, with a per-character skip", () => {
  const data = new Map<string, string>();
  const storage = () => ({
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => { data.set(key, value); },
  });
  const guide = beginnerGuide(storage, "s1", 11);
  assert.equal(guide.step(1, undefined), undefined);
  assert.equal(guide.step(1, 0), "city");
  assert.equal(guide.step(4, 0), "challenge");
  assert.equal(guide.step(2, 0), undefined);
  assert.equal(guide.step(4, 10010), undefined);
  guide.skip();
  assert.equal(guide.step(1, 0), undefined);
  assert.equal(beginnerGuide(storage, "s1", 11).step(4, 0), undefined);
  assert.equal(beginnerGuide(storage, "s1", 12).step(1, 0), "city");
  assert.equal(beginnerGuide(storage, "s2", 11).step(1, 0), "city");
});

test("skipping still works for the current visit when local storage is blocked", () => {
  const guide = beginnerGuide(() => { throw new Error("storage disabled"); }, "s1", 11);
  assert.equal(guide.step(1, 0), "city");
  guide.skip();
  assert.equal(guide.step(1, 0), undefined);
});

test("action errors provide player copy without URLs, protocol IDs or raw error strings", () => {
  assert.equal(actionErrorMessage(new PageAssetError("tables/items.json", new Error("HTTP 404"))), "页面素材加载失败，请稍后重试");
  assert.equal(actionErrorMessage(new Error("not connected")), "游戏连接异常，请检查网络");
  assert.equal(actionErrorMessage(new Error("no answer 13003 to 13003 within 8000 ms")), "服务器响应超时，请先查看操作结果");
  assert.equal(actionErrorMessage(new Error("https://example.test/internal")), "操作未完成，请稍后重试");
  assert.equal(actionErrorMessage(null), "操作未完成，请稍后重试");
});

test("a missing icon uses the same item's alternate image, then a named placeholder", async () => {
  let drawing: [string | null, string] = [null, ""];
  const draw = imageSlot(async path => {
    if (path !== "base") throw new Error("missing");
    return path;
  }, (image, label) => { drawing = [image, label]; }, () => true);

  await draw(["missing", "base"], "索隆");
  assert.deepEqual(drawing, ["base", ""]);
  await draw(["missing"], "破损的地图");
  assert.deepEqual(drawing, [null, "破损的地图"]);
  await draw([]);
  assert.deepEqual(drawing, [null, ""]);
});

test("a late icon load cannot paint onto a recycled slot or a removed node", async () => {
  let releaseOld: (image: string) => void = () => {};
  let active = true;
  const drawn: Array<[string | null, string]> = [];
  const draw = imageSlot(path => path === "slow"
    ? new Promise<string>(resolve => { releaseOld = resolve; })
    : Promise.resolve(path), (image, label) => { drawn.push([image, label]); }, () => active);
  const old = draw(["slow"], "旧物品");
  await draw(["new"], "新物品");
  releaseOld("old");
  await old;
  assert.deepEqual(drawn.at(-1), ["new", ""]);

  const pending = draw(["slow"], "即将关闭");
  active = false;
  releaseOld("late");
  await pending;
  assert.deepEqual(drawn.at(-1), [null, ""]);
});

test("timing marks wait for a visible frame and use the first successful battle request", () => {
  const pending: Array<() => void> = [];
  const marks = new Map<string, number>();
  const measures = new Map<string, number>();
  let now = 0;
  const timing = playtestTimings({
    now: () => now,
    mark(name: string) { marks.set(name, now); },
    measure(name: string, { start, end }: { start: number; end: string }) {
      measures.set(name, marks.get(end)! - start);
    },
  } as Pick<Performance, "now" | "mark" | "measure">, callback => { pending.push(callback); });
  const frame = (time: number) => {
    now = time;
    for (const f of pending.splice(0)) f();
  };
  timing.loginReady(() => true);
  frame(100);
  assert.equal(marks.size, 0);
  frame(110);
  assert.equal(measures.get("2dround:navigation-to-login"), 110);
  timing.cityReady(120, () => true);
  frame(400);
  frame(430);
  assert.equal(measures.get("2dround:navigation-to-city"), 430);
  assert.equal(measures.get("2dround:login-to-city"), 310);
  timing.firstBattleReady(600, () => false);
  frame(630);
  frame(660);
  assert.equal(measures.has("2dround:first-battle-load"), false);
  timing.firstBattleReady(1000, () => true);
  frame(1035);
  frame(1070);
  timing.firstBattleReady(2000, () => true);
  frame(2300);
  frame(2400);
  assert.equal(measures.get("2dround:first-battle-load"), 70);
});

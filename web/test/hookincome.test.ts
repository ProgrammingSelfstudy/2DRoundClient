import { test } from "node:test";
import assert from "node:assert/strict";
import { HookIncomeClock } from "../../mini/assets/scripts/hookincome.ts";
import { cocosFixture, findActive } from "./fixtures/cocos.mjs";

test("income stays unloaded before a reply and uses the original chest thresholds and HH:MM", () => {
  const clock = new HookIncomeClock();
  assert.equal(clock.read(900000).canClaim, false);
  assert.equal(clock.read(900000).seconds, 0);
  clock.set(59, 1000);
  assert.equal(clock.read(1999).action, "action");
  assert.equal(clock.read(2000).action, "action1");
  assert.equal(clock.read(2000).time, "00:01");
  assert.equal(clock.read(242000).action, "action3");
  assert.equal(clock.read(3542000).action, "action5");
  assert.equal(clock.read(3542000).openAction, "action6");
});

test("time advances across hidden pages, caps at 12h, and a server claim reset wins", () => {
  const clock = new HookIncomeClock();
  clock.set(43199, 1000);
  assert.equal(clock.read(5000).time, "12:00");
  assert.equal(clock.read(5000).progress, 1);
  clock.set(0, 5000);
  assert.equal(clock.read(5000).canClaim, false);
  assert.equal(clock.read(65000).canClaim, true);
  assert.equal(clock.read(4000).seconds, 0);
});

test("settled quick battles and hook claims show rewards without the optional Spine title", {
  skip: !process.env.POLISH_RELEASE && "requires the released campaign layouts",
}, async () => {
  const { cc, canvas, load } = await cocosFixture({
    engineDir: process.env.COCOS_JS_DIR, typescriptPath: process.env.COCOS_TYPESCRIPT,
    releaseDir: process.env.POLISH_RELEASE, omitAssets: ["spine/fx/E51024/action.json"],
  });
  await load("cdn").loadRelease();
  const reward = await load("hookreward").buildHookReward(canvas, () => 0);
  const label = (name: string) => findActive(reward.root, name)?.getComponent(cc.Label)?.string;
  try {
    reward.open({ type: 2, time: 7200, new_lev: 10, items: [{ bid: 1, num: 12345 }] });
    assert.equal(label("reward_title"), "快速作战奖励");
    assert.equal(label("time_value"), "02:00:00");
    assert.ok(findActive(reward.root, "item_1"));
    reward.close();
    assert.equal(reward.root.active, false);
    reward.open({ type: 1, time: 120, new_lev: 10, items: [{ bid: 22, num: 40 }] });
    assert.equal(label("reward_title"), "挂机奖励");
    assert.equal(label("time_value"), "00:02:00");
    assert.ok(findActive(reward.root, "item_22"));
  } finally {
    reward.close();
    reward.root.destroy();
  }
});

test("quick battle estimates match the settlement income and follow new cleared stages", {
  skip: !process.env.POLISH_RELEASE && "requires the released campaign layouts",
}, async () => {
  const { cc, canvas, load, settle } = await cocosFixture({
    engineDir: process.env.COCOS_JS_DIR, typescriptPath: process.env.COCOS_TYPESCRIPT,
    releaseDir: process.env.POLISH_RELEASE,
  });
  await load("cdn").loadRelease();
  const quick = await load("quickwindow").buildQuickWindow(canvas);
  const amount = (id: number) => findActive(quick.root, `item_${id}`)?.getChildByName("label")?.getComponent(cc.Label)?.string;
  try {
    quick.open(10010, { fast_combat_free_num: 1 });
    assert.equal(amount(1), "24000");
    assert.equal(amount(5), "1200");
    assert.equal(amount(3), undefined);
    quick.setStage(10030);
    await settle();
    assert.equal(amount(1), "25200");
  } finally {
    quick.root.destroy();
  }
});

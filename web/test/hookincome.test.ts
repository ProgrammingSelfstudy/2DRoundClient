import { test } from "node:test";
import assert from "node:assert/strict";
import { HookIncomeClock } from "../../mini/assets/scripts/hookincome.ts";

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

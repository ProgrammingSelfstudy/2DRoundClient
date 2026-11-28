import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { decode, encode, type Msg } from "../src/proto/codec.ts";
import { recv, send } from "../src/proto/schema.ts";
import { entryId, entryLock } from "../../mini/assets/scripts/polishnav.ts";
import { cocosFixture, findActive } from "./fixtures/cocos.mjs";

const releaseDir = process.env.TREASURE_RELEASE;
const options = { skip: !releaseDir && "Set TREASURE_RELEASE to the lucky treasure release" };
test("the treasure entry uses the ordinary wheel's level gate", () => {
  assert.equal(entryId("幸运探宝"), "treasure");
  assert.match(entryLock("treasure", { level: 9, maxStage: 0 })!, /10级/);
  assert.equal(entryLock("treasure", { level: 10, maxStage: 0 }), undefined);
});
async function wheelFixture(t: TestContext) {
  const { canvas, load, settle, tapCenter } = await cocosFixture({
    releaseDir,
    engineDir: process.env.COCOS_JS_DIR,
    typescriptPath: process.env.COCOS_TYPESCRIPT,
    designOrigin: true,
  });
  const wheels = [1, 2].map((type) => ({
    type,
    lucky: 0,
    count: 0,
    end_time: 0,
    lucky_award: [] as Msg[],
    log_list: [] as Msg[],
    rand_lists: (type === 1 ? [185, 192, 198, 202, 207, 214, 220, 223] : [271, 280, 284, 289, 294, 296, 303, 310]).map(
      (id, i) => ({ id, pos: i + 1, status: 0 }),
    ),
  }));
  const calls: [number, Msg][] = [],
    notices: string[] = [];
  let rejectDraw = false;
  const sock = {
    onFrame(_cmd: number, _m: Msg) {},
    watchState() {
      return () => {};
    },
    push(cmd: number, m: Msg) {
      this.onFrame(cmd, decode(recv[cmd], encode(recv[cmd], m)));
    },
    send(cmd: number, arg: Msg) {
      if (cmd === 1197) return;
      const m = decode(send[cmd], encode(send[cmd], arg));
      calls.push([cmd, m]);
      queueMicrotask(() => {
        if (cmd === 16637) {
          this.push(cmd, { dial_data: wheels });
          return;
        }
        const w = wheels[Number(m.type) - 1];
        if (cmd === 16638 || cmd === 16643) {
          if (rejectDraw) {
            rejectDraw = false;
            this.push(cmd, { code: 0, msg: "请先刷新探宝奖励" });
            return;
          }
          const count = m.type2 === 1 ? 1 : w.type === 1 ? 15 : 10;
          w.lucky += count * 10;
          w.count += count;
          const reply = {
            code: 1,
            awards1: [{ bid: 18, num: count * 10 }],
            awards2: Array.from({ length: count }, () => ({ bid: 10452, num: 1 })),
            awards3: Array.from({ length: count }, () => ({ pos: 4 })),
          };
          if (w.type === 1) this.push(16639, w);
          this.push(cmd, reply);
          if (w.type === 2) this.push(16639, w);
        } else if (cmd === 16642) {
          w.end_time = Math.floor(Date.now() / 1000) + 10800;
          this.push(16639, w);
          this.push(cmd, { code: 1, type: w.type });
        } else if (cmd === 16640) {
          w.lucky_award.push({ lucky: m.id });
          this.push(16639, w);
          this.push(cmd, { code: 1, type: w.type });
        } else assert.fail("Unexpected treasure request " + cmd);
      });
    },
  };
  const session = new (load("shared/session").Session)(sock),
    store = new (load("store").Store)(session),
    windows = new (load("windows").Windows)(canvas);
  Object.assign(store.role, { lev: 40, vipLev: 2 });
  sock.push(10302, { lev: 40, gold: "100" });
  const bag = (normal: number, advanced: number) =>
    sock.push(10500, {
      item_list: [
        { id: 1, base_id: 37001, quantity: normal },
        { id: 2, base_id: 37002, quantity: advanced },
      ],
    });
  bag(16, 15);
  const feature = load("treasure").treasureFeature(
    {
      session,
      store,
      windows,
      ensureConnected: async () => {},
      log: { record() {} },
      toast: (msg: string) => notices.push(msg),
    },
    () => {},
  );
  t.after(async () => {
    feature.close();
    windows.destroy();
    await settle();
  });
  await feature.open();
  await settle();
  const node = (name: string, scope = canvas) => {
    const n = findActive(scope, name);
    assert.ok(n, name + " missing");
    return n;
  };
  const waitNode = async (name: string, scope = canvas) => {
    for (let i = 0; i < 200 && !findActive(scope, name); i++) {
      await delay(20);
      await settle();
    }
    const n = findActive(scope, name);
    assert.ok(n, name + " missing: " + notices.join(", "));
    return n;
  };
  const click = async (name: string, scope = canvas) => {
    tapCenter(await waitNode(name, scope));
    await settle();
  };
  const label = (name: string, scope = canvas) => node(name, scope).getComponent("cc.Label").string;
  const requests = (cmd: number) => calls.filter(([c]) => c === cmd).map(([, m]) => m);
  const result = async () => {
    for (let i = 0; i < 160 && !findActive(canvas, "treasure_result_ok"); i++) {
      await delay(20);
      await settle();
    }
    return node("augury_get_window");
  };
  return {
    store,
    feature,
    node,
    waitNode,
    click,
    label,
    requests,
    notices,
    result,
    bag,
    tapCenter,
    settle,
    denyNextDraw() {
      rejectDraw = true;
    },
    visible(name: string) {
      return !!findActive(canvas, name);
    },
  };
}

test(
  "wheel tabs, level, VIP and ticket checks, local tab switching and paid refresh cancellation",
  options,
  async (t) => {
    const f = await wheelFixture(t);
    assert.equal(f.label("draw_count", f.node("btn_treasure_2")), "探宝15次");
    f.store.role.lev = 29;
    await f.click("tab_btn_2");
    assert.match(f.notices.at(-1)!, /30级/);
    f.store.role.vipLev = 0;
    await f.click("btn_treasure_2");
    assert.match(f.notices.at(-1)!, /VIP2/);
    f.store.role.lev = 40;
    await f.click("tab_btn_2");
    assert.equal(f.label("draw_count", f.node("btn_treasure_2")), "探宝10次");
    assert.deepEqual(f.requests(16642), []);
    await f.click("btn_treasure_3");
    assert.deepEqual(f.requests(16642), [{ type: 2 }]);
    assert.equal(f.label("refresh_price"), "30钻石刷新");
    await f.click("btn_treasure_3");
    await f.click("cancel_btn", await f.waitNode("common_alert"));
    assert.equal(f.requests(16642).length, 1);
    await f.click("btn_treasure_3");
    await f.click("ok_btn", await f.waitNode("common_alert"));
    assert.equal(f.requests(16642).length, 2);
    await f.click("tab_btn_1");
    assert.equal(f.label("refresh_price"), "免费刷新");
    f.bag(0, 0);
    await f.click("btn_treasure_1");
    assert.match(f.notices.at(-1)!, /券不足/);
    assert.deepEqual(f.requests(16638), []);
    f.bag(1, 0);
    f.denyNextDraw();
    await f.click("btn_treasure_1");
    assert.equal(f.notices.at(-1), "请先刷新探宝奖励");
    assert.equal(f.label("text_lucky_num"), "0/1000");
    assert.equal(f.visible("augury_get_window"), false);
  },
);

test(
  "draw replies land on the server position, prevent double taps and award each wheel's milestone once",
  options,
  async (t) => {
    const f = await wheelFixture(t);
    await f.click("treasure_gift_1");
    assert.deepEqual(f.requests(16640), []);
    for (const type of [1, 2]) {
      if (type === 2) await f.click("tab_btn_2");
      const b = f.node("btn_treasure_2");
      f.tapCenter(b);
      f.tapCenter(b);
      await f.settle();
      const popup = await f.result();
      assert.equal(f.requests(16638).length, type);
      assert.equal(f.label("label", f.node("treasure_again", popup)), type === 1 ? "再探15次" : "再探10次");
      assert.equal(f.node("treasure_reward_1").active, true);
      assert.equal(f.node("treasure_reward_" + (type === 1 ? 16 : 11)).active, true);
      await f.click("treasure_result_ok");
      assert.equal(f.label("text_lucky_num"), (type === 1 ? 150 : 100) + "/1000");
      await f.click("treasure_gift_1");
      await f.result();
      await f.click("treasure_result_ok");
      await f.click("treasure_gift_1");
      assert.match(f.notices.at(-1)!, /已经领取/);
    }
    assert.deepEqual(f.requests(16638), [
      { type: 1, type2: 2 },
      { type: 2, type2: 2 },
    ]);
    assert.deepEqual(f.requests(16640), [
      { type: 1, id: 1 },
      { type: 2, id: 6 },
    ]);
    await f.click("btn_treasure_1");
    await f.result();
    await f.click("treasure_again");
    await f.result();
    assert.deepEqual(f.requests(16643), [{ type: 2, type2: 1 }]);
  },
);

import assert from "node:assert/strict";
import { test } from "node:test";
import { cocosFixture, findActive } from "./fixtures/cocos.mjs";
import { decode, encode, type Msg } from "../src/proto/codec.ts";
import { recv, send } from "../src/proto/schema.ts";

const options = {
  engineDir: process.env.COCOS_JS_DIR,
  typescriptPath: process.env.COCOS_TYPESCRIPT,
  releaseDir: process.env.HERO_GROWTH_RELEASE,
};

test("the original Cocos star tab submits distinct copies of one hero, retains picks on failure, and rejects a short roster", {
  skip: !Object.values(options).some(Boolean) && "requires the Cocos 3.8.8 bundle, TypeScript, and dev54 growth release",
}, async () => {
  assert.ok(Object.values(options).every(Boolean), "Set COCOS_JS_DIR, COCOS_TYPESCRIPT, and HERO_GROWTH_RELEASE");
  const { cc, canvas, load, tap, settle } = await cocosFixture(options);
  const windows = new (load("windows").Windows)(canvas);
  const target = { partner_id: 77, bid: 70501, lev: 11, star: 5, power: 555 };
  const fodder = [85, 86, 87, 88, 89, 90, 91].map(partner_id => ({ ...target, partner_id, lev: 1, power: 10 }));
  const [specific, ...camp] = fodder;
  const keyed = (heroes: typeof fodder) => heroes.map(({ partner_id }) => ({ partner_id }));
  const payload = { partner_id: target.partner_id, expend1: keyed([specific]), expend2: keyed(camp), item_expend: [] };
  let roster = [target, ...fodder];
  const starRequests: Msg[] = [], attrRequests: Msg[] = [], notices: string[] = [];
  const socket = {
    watchState() { return () => {}; },
    onFrame(_cmd: number, _msg: Msg | null) {},
    send(cmd: number, msg: Msg) {
      if (cmd === 1197) return;
      if (cmd === 11005) {
        starRequests.push(decode(send[cmd], encode(send[cmd], msg)));
        return;
      }
      let reply: Msg;
      if (cmd === 11025) reply = decode(recv[cmd], encode(recv[cmd], { partners: roster, num: 300 }));
      else if (cmd === 10500) reply = { item_list: [] };
      else if (cmd === 11063) {
        attrRequests.push(msg);
        reply = { partner_id: target.partner_id, atk: roster[0].star === 5 ? 30 : 48 };
      } else assert.fail(`Unexpected command: ${cmd}`);
      queueMicrotask(() => this.onFrame(cmd, reply));
    },
  };
  const session = new (load("shared/session").Session)(socket);
  const store = new (load("store").Store)(session);
  await store.refreshHeroes();
  let checkConnection = () => {};
  const app = { windows, session, store, log: { record() {} }, ensureConnected: async () => checkConnection(), toast: (message: string) => notices.push(message) };
  const { page } = load("heroes").heroFeature(app, { onInspect() {} });
  const heroPage = await page.front();
  heroPage.show(true);
  const full = windows.layer("full"), popup = windows.layer("popup");
  const text = (node, name: string) => node.getChildByName(name).getComponent(cc.Label).string;
  const slots = () => findActive(full, "item_node").children;
  const counts = () => slots().map(slot => text(slot, "count"));
  const cards = () => findActive(popup, "scroll_clip").getChildByName("content").children.filter(node => node.name.startsWith("hero_"));
  const marks = () => cards().map(card => card.getChildByName("selected").active);
  const compare = () => ["left", "right"].map(name => text(findActive(full, "param1"), name));
  const openStarTab = async () => {
    tap(findActive(heroPage.root, "hero_70501"));
    await settle();
    tap(findActive(full, "tab_btn_2"));
    await settle();
  };
  const openPicker = async (index: number) => {
    tap(slots()[index].getChildByName("name"));
    await settle();
  };
  const confirmPick = async () => {
    tap(findActive(popup, "right_btn"));
    await settle();
    assert.equal(findActive(popup, "hero_growth_dialog"), undefined);
  };

  await openStarTab();
  assert.deepEqual(counts(), ["0/1", "0/6"]);
  assert.deepEqual(compare(), ["100", "145"]);
  assert.deepEqual(attrRequests, [{ partner_id: target.partner_id }]);

  await openPicker(0);
  assert.equal(cards().length, 7, "the target must not be offered as material");
  tap(cards()[0]);
  assert.deepEqual(marks(), [true, false, false, false, false, false, false]);
  await confirmPick();
  assert.deepEqual(counts(), ["1/1", "0/6"]);

  await openPicker(1);
  assert.equal(cards().length, 6, "the exact copy already picked must not be offered again");
  tap(findActive(popup, "select_btn"));
  assert.deepEqual(marks(), Array(6).fill(true));
  await confirmPick();
  assert.deepEqual(counts(), ["1/1", "6/6"]);
  assert.deepEqual(starRequests, []);

  const button = findActive(full, "up_btn");
  assert.ok(button.getComponent(cc.Sprite).spriteFrame);
  const textEdge = button.getChildByName("label").getComponent(cc.UITransform).width / 2;
  assert.ok(textEdge > 1 && textEdge + 1 < button.getComponent(cc.UITransform).width / 2);
  tap(button, textEdge - 1, textEdge + 1);
  await settle();
  assert.deepEqual(starRequests, [payload], "a tap within the button must submit even if it crosses the label edge");
  assert.deepEqual(notices, []);
  tap(button);
  await settle();
  assert.equal(starRequests.length, 1, "only one request while pending");

  socket.onFrame(11005, { result: 0, msg: "所需材料不足" });
  await settle();
  assert.equal(notices.at(-1), "所需材料不足");
  assert.deepEqual(counts(), ["1/1", "6/6"]);
  await openPicker(1);
  assert.deepEqual(marks(), Array(6).fill(true), "reopening a picker must retain the confirmed heroes");
  await confirmPick();

  checkConnection = () => socket.onFrame(11002, { ...specific, is_lock: [{ lock_type: 1, is_lock: 1 }] });
  tap(button);
  await settle();
  assert.deepEqual(starRequests, [payload], "revalidation must not send a now-locked material");
  assert.equal(notices.at(-1), "英雄或材料已更新，请重新选择");
  assert.deepEqual(counts(), ["1/1", "6/6"]);
  checkConnection = () => {};
  socket.onFrame(11002, specific);

  tap(button);
  await settle();
  assert.deepEqual(starRequests, [payload, payload]);
  socket.onFrame(11005, null);
  await settle();
  assert.match(notices.at(-1), /升星结果尚未确认/);
  assert.deepEqual(counts(), ["1/1", "6/6"], "an unchanged roster after resync must not discard the draft");

  tap(button);
  await settle();
  assert.deepEqual(starRequests, [payload, payload, payload]);
  const updated = { ...target, star: 6, power: 987 };
  roster = [updated];
  socket.onFrame(11002, updated);
  socket.onFrame(11006, { expend2: [...payload.expend1, ...payload.expend2] });
  socket.onFrame(11005, { result: 1 });
  await settle();
  assert.deepEqual(store.heroes.map(({ partner_id, star, power }) => ({ partner_id, star, power })),
    [{ partner_id: target.partner_id, star: 6, power: 987 }]);
  assert.equal(notices.at(-1), "升星成功");
  assert.deepEqual(findActive(full, "left_star_node").children.map(star => star.name), ["common_90075"]);
  const power = findActive(full, "power_click");
  assert.ok(power.children.some(child => child.getComponent(cc.Label)?.string === "987"));
  assert.deepEqual(compare(), ["145", "165"]);
  assert.deepEqual(counts(), ["0/2", "0/2"]);
  assert.deepEqual(attrRequests, [{ partner_id: target.partner_id }, { partner_id: target.partner_id }]);
  tap(findActive(full, "tab_btn_1"));
  assert.equal(findActive(full, "attr_label1").getComponent(cc.Label).string, "48");

  windows.hideLayer("full");
  roster = [target, ...fodder.slice(0, 5)];
  await store.refreshHeroes();
  await openStarTab();
  assert.deepEqual(counts(), ["0/1", "0/6"]);
  await openPicker(0);
  assert.equal(cards().length, 5);
  tap(cards()[0]);
  await confirmPick();
  await openPicker(1);
  assert.equal(cards().length, 4);
  tap(findActive(popup, "select_btn"));
  assert.deepEqual(marks(), Array(4).fill(true));
  await confirmPick();
  assert.deepEqual(counts(), ["1/1", "4/6"]);
  const beforeShortage = notices.length;
  tap(findActive(full, "up_btn"));
  await settle();
  assert.deepEqual(notices.slice(beforeShortage), ["所需材料不足"]);
  assert.deepEqual(starRequests, [payload, payload, payload], "a short roster must not send 11005");
});

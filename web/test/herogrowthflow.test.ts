import assert from "node:assert/strict";
import { test } from "node:test";
import { cocosFixture, findActive } from "./fixtures/cocos.mjs";
import { decode, encode, type Msg } from "../src/proto/codec.ts";
import { send } from "../src/proto/schema.ts";

const options = {
  engineDir: process.env.COCOS_JS_DIR,
  typescriptPath: process.env.COCOS_TYPESCRIPT,
  releaseDir: process.env.HERO_GROWTH_RELEASE,
};

test("the original Cocos star tab submits both material groups, keeps picks on failure, and redraws on success", {
  skip: !Object.values(options).some(Boolean) && "requires the Cocos 3.8.8 bundle, TypeScript, and dev54 growth release",
}, async () => {
  assert.ok(Object.values(options).every(Boolean), "Set COCOS_JS_DIR, COCOS_TYPESCRIPT, and HERO_GROWTH_RELEASE");
  const { cc, canvas, load, tap, settle } = await cocosFixture(options);
  const windows = new (load("windows").Windows)(canvas);
  const hero = (partner_id: number, bid: number, power = 10) => ({ partner_id, bid, lev: 1, star: 5, power });
  const target = hero(10, 70501, 555), specific = hero(11, target.bid);
  const camp = [21, 22, 23, 24, 25, 26].map(id => hero(id, 30501));
  const keyed = (heroes: typeof camp) => heroes.map(({ partner_id }) => ({ partner_id }));
  const payload = { partner_id: target.partner_id, expend1: keyed([specific]), expend2: keyed(camp), item_expend: [] };
  let roster = [target, specific, ...camp];
  const starRequests: Msg[] = [], attrRequests: Msg[] = [], notices: string[] = [];
  const socket = {
    onFrame(_cmd: number, _msg: Msg | null) {},
    send(cmd: number, msg: Msg) {
      if (cmd === 1197) return;
      if (cmd === 11005) {
        starRequests.push(decode(send[cmd], encode(send[cmd], msg)));
        return;
      }
      let reply: Msg;
      if (cmd === 11025) reply = { partners: roster, num: 100 };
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
  const counts = () => findActive(full, "item_node").children.map(slot => text(slot, "count"));
  const cards = () => findActive(popup, "scroll_clip").getChildByName("content").children.filter(node => node.name.startsWith("hero_"));
  const marks = () => cards().map(card => card.getChildByName("selected").active);
  const compare = () => ["left", "right"].map(name => text(findActive(full, "param1"), name));

  tap(findActive(heroPage.root, "hero_70501"));
  await settle();
  tap(findActive(full, "tab_btn_2"));
  await settle();
  assert.deepEqual(counts(), ["0/1", "0/6"]);
  assert.deepEqual(compare(), ["100", "145"]);
  assert.deepEqual(attrRequests, [{ partner_id: target.partner_id }]);
  const slots = findActive(full, "item_node").children;

  tap(slots[0].getChildByName("name"));
  await settle();
  assert.equal(cards().length, 1);
  tap(cards()[0]);
  assert.deepEqual(marks(), [true]);
  tap(findActive(popup, "right_btn"));
  await settle();
  assert.deepEqual(counts(), ["1/1", "0/6"]);

  tap(slots[1].getChildByName("name"));
  await settle();
  assert.equal(cards().length, 6);
  tap(findActive(popup, "select_btn"));
  assert.deepEqual(marks(), Array(6).fill(true));
  tap(findActive(popup, "right_btn"));
  await settle();
  assert.equal(findActive(popup, "hero_growth_dialog"), undefined);
  assert.deepEqual(counts(), ["1/1", "6/6"]);
  assert.deepEqual(starRequests, []);

  const button = findActive(full, "up_btn");
  assert.ok(button.getComponent(cc.Sprite).spriteFrame);
  const textEdge = button.getChildByName("label").getComponent(cc.UITransform).width / 2;
  assert.ok(textEdge > 1 && textEdge + 1 < button.getComponent(cc.UITransform).width / 2);
  tap(button, textEdge - 1, textEdge + 1);
  await settle();
  assert.deepEqual(starRequests, [payload], "a tap within the button must submit even if it crosses the label edge");
  tap(button);
  await settle();
  assert.equal(starRequests.length, 1, "only one request while pending");

  socket.onFrame(11005, { result: 0, msg: "所需材料不足" });
  await settle();
  assert.equal(notices.at(-1), "所需材料不足");
  assert.deepEqual(counts(), ["1/1", "6/6"]);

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
});

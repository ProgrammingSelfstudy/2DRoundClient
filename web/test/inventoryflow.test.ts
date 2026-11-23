import assert from "node:assert/strict";
import { test } from "node:test";
import { cocosFixture, findActive } from "./fixtures/cocos.mjs";
import { decode, encode, type Msg } from "../src/proto/codec.ts";
import { recv, send } from "../src/proto/schema.ts";

const options = {
  engineDir: process.env.COCOS_JS_DIR,
  typescriptPath: process.env.COCOS_TYPESCRIPT,
  releaseDir: process.env.BACKPACK_RELEASE,
};

test("original backpack and equipment windows drive the H5 inventory through Cocos touches", {
  skip: !options.releaseDir && "requires the Cocos 3.8.8 bundle, TypeScript, and dev54 backpack release",
}, async () => {
  assert.ok(options.engineDir && options.typescriptPath, "Set COCOS_JS_DIR and COCOS_TYPESCRIPT");
  const { cc, canvas, load, tap, tapCenter, swipe, settle, bounds, assertInside } = await cocosFixture(options);
  const { Store } = load("store");
  const windows = new (load("windows").Windows)(canvas);
  const starter = { partner_id: 77, bid: 70501, lev: 1, star: 5, power: 555 };
  const roster = [starter];
  const bag = new Map([[99955, 2], [29400, 2], [29900, 120], [10428, 120], [10034, 3]]);
  const equipment = new Map([[40101, 2], [40102, 1], [40401, 1]]);
  const worn = new Map([[77, new Map<number, number>()]]);
  const values = new Map([[40101, 43], [40102, 52], [40401, 340]]);
  const gearType = (bid: number) => bid === 40401 ? 2 : 1;
  const attributes = (bid: number) => values.has(bid) ? [{ attr_id: bid === 40401 ? 104 : 101, attr_val: values.get(bid)! }] : [];
  const itemID = (bid: number) => bid * 1000 + 1;
  const stacks = (storage: number) => Array.from(storage === 3 ? equipment : bag, ([bid, quantity], i) => ({
    id: storage === 3 ? itemID(bid) : bid, base_id: bid, bind: bid === 99955 ? 1 : 0,
    quantity, pos: i + 1, main_attr: storage === 3 ? attributes(bid) : [],
  })).filter(item => item.quantity > 0);
  function heroAttrs(id: number) {
    const hero = roster.find(h => h.partner_id === id)!;
    const eqms = Array.from(worn.get(id) ?? [], ([type, bid]) => ({ id: bid, base_id: bid, type }));
    const atk = 100 + (values.get(eqms.find(e => e.type === 1)?.base_id ?? 0) ?? 0);
    return { ...hero, eqms, atk, hp: 200, power: hero.power + atk - 100 };
  }
  const gifts = [[43, 250000], [10001, 10000], [1, 50000000], [22, 50000000],
    [37002, 70], [10090, 10], [10450, 50000], [10103, 10]].map(([bid, num]) => ({ bid, num }));
  let nextPartnerId = 78;
  const row = (bid: number) => ({
    bid, name: "", description: "", type: 0, sellable: 0, usable: 0, use_name: "", gift_rand: 0,
    rewards: [], compose_cmd: 0, compose_id: 0, compose_name: "", cost: [], main_attr: [], ...(
      values.has(bid) ? { type: gearType(bid), sellable: 1, main_attr: attributes(bid) }
      : bid === 99955 ? { type: 100, description: "每日签到礼包，开启获得如下：\n<div fontcolor=#9e501b>贝里*5000W</div>", usable: 1, rewards: gifts }
      : bid === 29400 ? { usable: 1, use_name: "索隆(和之国)" }
      : bid === 29900 ? { type: 102, sellable: 1, compose_cmd: 11008, compose_id: bid, compose_name: "索隆(和之国)", cost: [{ bid, num: 50 }] }
      : bid === 10428 ? { compose_cmd: 10523, compose_id: 10421, compose_name: "战技·神之耀", cost: [{ bid, num: 50 }] }
      : { sellable: 1 }
    ),
  });
  function giveCopies(count: number) {
    return Array.from({ length: count }, () => {
      const partner_id = nextPartnerId++;
      const hero = { ...starter, partner_id, power: starter.power - partner_id + 77 };
      roster.push(hero);
      return hero;
    });
  }
  const requests: { cmd: number; payload: Msg }[] = [];
  const socket = {
    watchState() { return () => {}; },
    onFrame(_cmd: number, _payload: Msg | null) {},
    push(cmd: number, payload: Msg) { this.onFrame(cmd, decode(recv[cmd], encode(recv[cmd], payload))); },
    bags() {
      this.push(10500, { item_list: stacks(1) });
      this.push(10501, { item_list: stacks(3) });
    },
    send(cmd: number, input: Msg) {
      if (cmd === 1197) return;
      const payload = decode(send[cmd], encode(send[cmd], input));
      requests.push({ cmd, payload });
      queueMicrotask(() => {
        const id = Number(payload.partner_id);
        switch (cmd) {
          case 10560:
            assert.ok((payload.items as Msg[]).length <= 64);
            this.push(cmd, { items: (payload.items as Msg[]).map(({ bid }) => row(Number(bid))) });
            break;
          case 11025: this.push(cmd, { num: 50, partners: roster }); break;
          case 11063: this.push(cmd, heroAttrs(id)); break;
          case 11026: this.push(cmd, { partners: (payload.partner_ids as Msg[]).map(({ partner_id }) => heroAttrs(Number(partner_id))) }); break;
          case 10515: {
            const bid = Number(payload.id), count = Number(payload.quantity);
            bag.set(bid, bag.get(bid)! - count);
            this.push(cmd, { flag: 1, base_id: bid, msg: "使用成功" });
            if (bid === 29400) this.push(11001, { partners: giveCopies(count) });
            if (bid === 99955) {
              for (const { bid: reward, num } of gifts) {
                if (reward !== 1 && reward !== 22 && reward !== 43) bag.set(reward, (bag.get(reward) ?? 0) + count * num);
              }
              this.push(10302, { lev: 1, coin: String(count * 50000000), hero_exp: String(count * 50000000) });
            }
            this.bags();
            break;
          }
          case 11008: {
            const bid = Number(payload.bid), count = Number(payload.num), partners = giveCopies(count);
            bag.set(bid, bag.get(bid)! - count * 50);
            this.push(cmd, { result: 1, msg: "合成成功", partners: partners.map(h => ({ partner_bid: h.bid })) });
            this.push(11001, { partners });
            this.bags();
            break;
          }
          case 10523: {
            const count = Number(payload.num) || Math.floor(bag.get(10428)! / 50);
            bag.set(10428, bag.get(10428)! - count * 50);
            bag.set(10421, (bag.get(10421) ?? 0) + count);
            this.push(cmd, { flag: 1, msg: "合成成功" });
            this.bags();
            break;
          }
          case 11010:
          case 11011: {
            let slots = worn.get(id);
            if (!slots) worn.set(id, slots = new Map());
            const raw = Number(payload.item_id ?? payload.pos_id);
            if (cmd === 11010) {
              const candidates = raw ? [Math.floor(raw / 1000)] : [40102, 40401];
              for (const bid of candidates) {
                const type = gearType(bid), previous = slots.get(type);
                if (previous) equipment.set(previous, equipment.get(previous)! + 1);
                equipment.set(bid, equipment.get(bid)! - 1);
                slots.set(type, bid);
              }
            } else {
              for (const [type, bid] of slots) if (raw === 0 || raw === bid) {
                equipment.set(bid, equipment.get(bid)! + 1);
                slots.delete(type);
              }
            }
            this.push(cmd, { result: 1, msg: cmd === 11010 ? "穿戴成功" : "卸下成功" });
            this.push(11012, heroAttrs(id));
            this.push(10501, { item_list: stacks(3) });
            break;
          }
          case 10521: {
            const coins = (payload.args as Msg[]).reduce((n, { bid, num }) => n + Number(num) *
              (bid === 40102 ? 500 : bid === 10034 ? 50000 : 250), 0);
            this.push(cmd, { items: [{ bid: 1, num: coins }] });
            break;
          }
          case 10522: {
            const ledger = payload.storage === 3 ? equipment : bag;
            for (const { bid, num } of payload.args as Msg[]) ledger.set(Number(bid), ledger.get(Number(bid))! - Number(num));
            this.push(cmd, { flag: 1, msg: "出售成功" });
            this.bags();
            break;
          }
          default: assert.fail(`Unexpected command ${cmd}`);
        }
      });
    },
  };
  const session = new (load("shared/session").Session)(socket);
  const store = new Store(session);
  const notices: string[] = [];
  const app = { store, session, windows, log: { record() {} }, ensureConnected: async () => {}, toast: (s: string) => notices.push(s) };
  await store.refreshHeroes();
  socket.bags();
  const inventory = load("inventoryfeature").inventoryFeature(app, () => {
    windows.hideLayer("page");
    windows.hideLayer("popup");
    heroPage.show(true);
  });
  const heroes = load("heroes").heroFeature(app, { onInspect() {} }, inventory.gear);
  const backpack = await inventory.page.front();
  const heroPage = await heroes.page.front();
  const full = windows.layer("full"), popup = windows.layer("popup");
  backpack.show(true);

  function active(root, name: string) {
    const n = findActive(root, name);
    assert.ok(n, `Expected visible node ${name}`);
    return n;
  }
  const button = (name: string) => active(popup, name);
  const goods = (bid: number) => active(backpack.root, `goods_${bid}`);
  const click = async node => { tapCenter(node); await settle(); };
  const sendFor = (cmd: number) => requests.filter(r => r.cmd === cmd).map(r => r.payload);
  const panelLabel = (name: string) => button(name).getComponent(cc.Label).string;
  const tab = (index: number) => active(backpack.root, `tab_btn_${index}`);
  const dialog = () => findActive(popup, "inventory_dialog");

  await settle();
  assert.equal(store.heroes[0].bid, 70501);
  assert.ok(goods(99955).getChildByName("main_container").getChildByName("icon").getComponent(cc.Sprite).spriteFrame);
  swipe(goods(99955), 0, 60);
  await settle();
  assert.equal(dialog(), undefined, "dragging an item does not open its tip");
  const viewport = active(backpack.root, "item_scrollview");
  const content = active(viewport, "content");
  assert.ok(content.position.y > 300);
  swipe(viewport, 0, -150);
  await settle();
  await click(goods(99955));
  assert.equal(panelLabel("name"), "每日签到礼包");
  const description = button("description");
  assert.equal(description.getComponent(cc.RichText).handleTouchEvent, false);
  const detailClip = button("scroll_view").getChildByName("scroll_clip").getComponent(cc.UITransform);
  const textStart = detailClip.convertToNodeSpaceAR(description.worldPosition);
  assert.equal(textStart.x + detailClip.width / 2, 20);
  assert.deepEqual(sendFor(10560), [{ items: [{ bid: 99955 }] }]);
  await click(button("tab_btn_3"));
  assert.equal(panelLabel("title_label"), "批量使用");
  await click(button("max_btn"));
  assert.equal(panelLabel("value"), "2");
  await click(button("use_btn"));
  assert.deepEqual(sendFor(10515), [{ id: 99955, quantity: 2, args: [] }]);
  assert.equal(dialog(), undefined);
  assert.equal(store.items.some(s => s.base_id === 99955), false);
  assert.equal(store.assets.coin, 100000000);
  assert.equal(store.items.find(s => s.base_id === 10001).quantity, 20000);

  await click(active(backpack.root, "right_arrow"));
  assert.ok(findActive(backpack.root, "goods_29900"), "the right arrow opens 碎片");
  await click(goods(29400));
  await click(button("tab_btn_3"));
  await click(button("max_btn"));
  await click(button("use_btn"));
  assert.deepEqual(sendFor(10515).at(-1), { id: 29400, quantity: 2, args: [] });
  assert.deepEqual(store.heroes.map(h => [h.partner_id, h.bid, h.star]), [[77, 70501, 5], [78, 70501, 5], [79, 70501, 5]]);
  await click(goods(29900));
  await click(button("com_btn"));
  await click(button("btn_add"));
  assert.equal(button("quantity_input").getComponent(cc.EditBox).string, "2");
  await click(button("btn_comp"));
  assert.deepEqual(sendFor(11008), [{ bid: 29900, num: 2 }]);
  assert.equal(store.heroes.length, 5);
  assert.equal(store.items.find(s => s.base_id === 29900).quantity, 20);
  roster.splice(roster.findIndex(h => h.partner_id === 79), 1);
  socket.push(11006, { expend2: [{ partner_id: 79 }] });
  assert.deepEqual(store.heroes.map(h => h.partner_id), [77, 78, 80, 81]);

  await click(goods(10428));
  await click(button("com_btn"));
  assert.equal(panelLabel("title"), "物品合成");
  await click(button("fast_compose_btn"));
  assert.deepEqual(sendFor(10523), [{ id: 10421, num: 0 }]);
  assert.equal(store.items.find(s => s.base_id === 10421).quantity, 2);

  await click(tab(1));
  await click(goods(40101));
  assert.equal(panelLabel("name"), "粗制铁剑");
  await click(button("tab_btn_1"));
  await click(button("btn_redu"));
  const quantity = button("quantity_input").getComponent(cc.EditBox);
  const quantityFrame = button("Image_2");
  const fieldBounds = bounds(quantityFrame), labelBounds = bounds(quantity.textLabel.node);
  assert.equal(quantity.string, "1");
  assertInside(quantity.textLabel.node, quantityFrame);
  assert.ok(Math.abs((labelBounds.top + labelBounds.bottom) - (fieldBounds.top + fieldBounds.bottom)) < .02);
  assert.equal(quantity.textLabel.verticalAlign, cc.Label.VerticalAlign.CENTER);
  await click(button("btn_add"));
  assert.equal(quantity.string, "2");
  tapCenter(quantityFrame);
  const input = document.activeElement as HTMLInputElement;
  assert.equal(input?.tagName, "INPUT");
  input.value = "1";
  input.dispatchEvent(new Event("input"));
  input.blur();
  assert.equal(quantity.string, "1");
  await click(button("btn_comp"));
  const quote = { storage: 3, args: [{ id: 40101001, bid: 40101, num: 1 }] };
  assert.deepEqual(sendFor(10521), [quote]);
  assert.deepEqual(sendFor(10522), []);
  await click(button("cancel_btn"));
  assert.equal(button("quantity_input").getComponent(cc.EditBox).string, "1");
  await click(button("btn_comp"));
  await click(button("confirm_btn"));
  assert.deepEqual(sendFor(10521), [quote, quote]);
  assert.deepEqual(sendFor(10522), [quote]);
  assert.equal(store.equips.find(s => s.base_id === 40101).quantity, 1);

  await click(goods(40101));
  await click(button("tab_btn_3"));
  assert.equal(backpack.root.active, false);
  assert.equal(heroPage.root.active, true);
  const card = active(heroPage.root, "hero_70501");
  await click(card);
  assert.equal(active(full, "name").getComponent(cc.Label).string, "索隆(和之国)");
  await click(active(full, "tab_btn_2"));
  assert.ok(findActive(full, "up_btn"), "the merged star panel remains available");
  await click(active(full, "tab_btn_1"));
  tap(active(full, "equip_node1"));
  await settle();
  const pick = () => active(button("equipment_scroll"), "lev_btn");
  await click(pick());
  assert.deepEqual(sendFor(11010).at(-1), { partner_id: 77, item_id: 40102001 });
  assert.equal(store.heroes.find(h => h.partner_id === 77).power, 607);
  assert.equal(store.heroes.find(h => h.partner_id === 78).power, 554);
  assert.equal(active(full, "attr_label1").getComponent(cc.Label).string, "152");

  tap(active(full, "equip_node1"));
  await settle();
  assert.equal(panelLabel("name"), "黑铁巨剑");
  await click(button("tab_btn_3"));
  await click(pick());
  assert.deepEqual(sendFor(11010).at(-1), { partner_id: 77, item_id: 40101001 });
  tap(active(full, "equip_node1"));
  await settle();
  await click(button("tab_btn_1"));
  assert.deepEqual(sendFor(11011).at(-1), { partner_id: 77, pos_id: 40101 });

  await click(active(full, "key_up_btn"));
  assert.deepEqual(sendFor(11010).at(-1), { partner_id: 77, item_id: 0 });
  await click(active(full, "discharge_btn"));
  assert.deepEqual(sendFor(11011).at(-1), { partner_id: 77, pos_id: 0 });
  assert.equal(active(full, "attr_label1").getComponent(cc.Label).string, "100");

  windows.hideLayer("full");
  windows.hideLayer("page");
  backpack.show(true);
  await click(active(backpack.root, "quick_sell_btn"));
  await click(button("btn_all"));
  assert.equal(button("btn_all").getChildByName("checked").active, true);
  await click(button("confirm_btn"));
  assert.match(panelLabel("sell_title"), /包含3件装备/);
  const batch = sendFor(10521).at(-1);
  assert.deepEqual(batch?.args, [
    { id: 40101001, bid: 40101, num: 1 }, { id: 40102001, bid: 40102, num: 1 }, { id: 40401001, bid: 40401, num: 1 },
  ]);
  await click(button("confirm_btn"));
  assert.deepEqual(sendFor(10522).at(-1), batch);
  assert.equal(store.equips.length, 0);
  assert.equal(dialog(), undefined);
  await click(tab(2));
  await click(goods(10034));
  await click(button("tab_btn_3"));
  await click(button("btn_comp"));
  assert.equal(panelLabel("sell_desc"), "物品出售后将不可找回");
  await click(button("confirm_btn"));
  assert.deepEqual(sendFor(10522).at(-1), { storage: 1, args: [{ id: 10034, bid: 10034, num: 3 }] });
  assert.equal(store.items.some(s => s.base_id === 10034), false);
  assert.ok(notices.every(message => /成功|已合成/.test(message)), notices.join("\n"));
});

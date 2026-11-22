import assert from "node:assert/strict";
import test from "node:test";
import {
  EQUIPMENT_BAG, ITEM_BAG, attributeText, compositionLimit, findSlot, patchBag, readBagSlot, saleLine,
} from "../../mini/assets/scripts/inventorymodel.ts";
import { decode, encode } from "../src/proto/codec.ts";
import { recv, send } from "../src/proto/schema.ts";

test("inventory updates use storage and instance ID with absolute quantities", () => {
  const item = readBagSlot({ id: 99955, base_id: 99955, quantity: 4, pos: 1, bind: 1, main_attr: [] });
  const gear = readBagSlot({ id: 40101001, base_id: 40101, quantity: 2, pos: 1, bind: 0,
    main_attr: [{ attr_id: 101, attr_val: 43 }] });
  const inventory = [item];
  const equipment = [gear];
  const update = { item_list: [{ ...gear, storage: EQUIPMENT_BAG, quantity: 1 }] };
  assert.strictEqual(patchBag(inventory, ITEM_BAG, update, false), inventory);
  const updated = patchBag(equipment, EQUIPMENT_BAG, update, false);
  assert.deepEqual(updated, [{ ...gear, quantity: 1 }]);
  assert.equal(attributeText(updated[0].main_attr), "攻击 +43");
  assert.equal(findSlot(updated, { ...gear, id: gear.base_id }), undefined);
  assert.equal(findSlot(updated, gear)?.quantity, 1);
  assert.deepEqual(patchBag(updated, EQUIPMENT_BAG, { item_list: [{ storage: EQUIPMENT_BAG, id: gear.id }] }, true), []);
});

test("sale preview and confirmation send the same owned instance and quantity", () => {
  const gear = { id: 40101001, base_id: 40101, quantity: 70_000 };
  assert.equal(saleLine(gear, 65_536), null);
  assert.equal(saleLine({ ...gear, quantity: 2 }, 3), null);
  assert.equal(saleLine({ base_id: gear.base_id, quantity: 5 }, 1), null);
  const payload = { storage: EQUIPMENT_BAG, args: [saleLine(gear, 65_535)!] };
  assert.deepEqual(payload.args, [{ id: 40101001, bid: 40101, num: 65_535 }]);
  for (const cmd of [10521, 10522]) assert.deepEqual(decode(send[cmd], encode(send[cmd], payload)), payload);
});

test("composition is capped by all materials and the free hero slots", () => {
  const bag = [{ base_id: 29901, quantity: 120 }, { base_id: 10428, quantity: 40 }];
  const hero = [{ bid: 29901, num: 50 }];
  assert.equal(compositionLimit(hero, bag, 20), 2);
  assert.equal(compositionLimit(hero, bag, 1), 1);
  assert.equal(compositionLimit(hero, bag, 0), 0);
  assert.equal(compositionLimit([{ bid: 10428, num: 50 }], bag, 10), 0);
  assert.equal(compositionLimit([...hero, { bid: 29901, num: 20 }], bag, 10), 1);
  assert.equal(compositionLimit([...hero, { bid: 10428, num: 0 }], bag, 10), 0);
});

test("item details carry use, rewards, sale and composition capabilities through the wire", () => {
  const request = { items: [{ bid: 99955 }, { bid: 29901 }] };
  assert.deepEqual(decode(send[10560], encode(send[10560], request)), request);
  const common = { gift_rand: 0, main_attr: [], use_name: "", compose_name: "", compose_id: 0, compose_cmd: 0, cost: [] };
  const reply = { items: [
    { ...common, bid: 99955, name: "每日签到礼包", description: "打开获得贝里", type: 100, sellable: 0, usable: 1,
      rewards: [{ bid: 1, num: 50_000_000 }] },
    { ...common, bid: 29901, name: "罗(和之国)碎片", description: "集齐50个碎片可合成", type: 102, sellable: 1, usable: 0,
      rewards: [], compose_cmd: 11008, compose_id: 29901, compose_name: "罗(和之国)", cost: [{ bid: 29901, num: 50 }] },
  ] };
  assert.deepEqual(decode(recv[10560], encode(recv[10560], reply)), reply);
});

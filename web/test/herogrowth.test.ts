import assert from "node:assert/strict";
import { test } from "node:test";
import type { Hero, PartnerTable } from "../../mini/assets/scripts/herocell.ts";
import { BREAK_RULES, STAR_RECIPES } from "../../mini/assets/scripts/herogrowthdata.ts";
import { materialSlots, materialSoul, readGrowthHero, readGrowthRefund, removedHeroIds, starRequest } from "../../mini/assets/scripts/herogrowthrules.ts";
import { decode, encode } from "../src/proto/codec.ts";
import { recv, send } from "../src/proto/schema.ts";

const table: PartnerTable = {
  base: {
    30501: ["鳄鱼", 3, 5, 4, 0, 0, 0],
    30502: ["暴君熊", 3, 5, 4, 0, 0, 0],
    30403: ["Mr.1", 3, 4, 3, 0, 0, 0],
    10501: ["幽冥公主", 1, 5, 2, 0, 0, 0],
  },
  head: {},
};
const hero = (partner_id: number, bid: number, star = 5): Hero => ({ partner_id, bid, star, lev: 1, power: 1000 });

test("H5 keeps the exact duplicate and allows five-star material from the hidden base's camp", () => {
  const slots = materialSlots(STAR_RECIPES[30501][6]);
  assert.deepEqual(slots, [
    { kind: "specific", id: 30501, star: 5, count: 1 },
    { kind: "camp", id: 3, star: 5, count: 4 },
  ]);
  assert.deepEqual(materialSlots(STAR_RECIPES[70501][6]), [
    { kind: "specific", id: 70501, star: 5, count: 1 },
    { kind: "camp", id: 0, star: 5, count: 6 },
  ]);
  assert.deepEqual(BREAK_RULES["4_501_0"], [0, [[1, 10000], [10001, 50]]]);
  assert.deepEqual(BREAK_RULES["4_501_5"], [6, [[1, 500000], [10001, 2000]]]);
  assert.equal(STAR_RECIPES[70533]?.[6], undefined);
});

test("11005 encodes separate exact heroes, camp heroes and one soul per slot", () => {
  const slots = materialSlots(STAR_RECIPES[30501][6]);
  const have = [hero(1, 30501), hero(2, 30501), hero(3, 30502), hero(4, 30502), hero(5, 30403)];
  const picks = [{ heroes: [2], souls: 0 }, { heroes: [3, 4, 5], souls: 1 }];
  const available = (id: number) => Number(id === 90503);
  const payload = starRequest(1, slots, picks, have, table, available);
  assert.deepEqual(payload, {
    partner_id: 1, expend1: [{ partner_id: 2 }],
    expend2: [{ partner_id: 3 }, { partner_id: 4 }, { partner_id: 5 }],
    item_expend: [{ item_id: 90503, num: 1 }],
  });
  assert.deepEqual(decode(send[11005], encode(send[11005], payload!)), payload);
  assert.equal(materialSoul(slots[0]), 0);
  assert.equal(starRequest(1, slots, picks, have, table, () => 0), null);
  for (const replacement of [
    { ...have[2], locked: true }, { ...have[2], temporary: true }, { ...have[2], resonating: true },
    hero(3, 30403, 4), hero(3, 10501), hero(3, 30502, 6),
  ]) {
    assert.equal(starRequest(1, slots, picks, have.map(h => h.partner_id === 3 ? replacement : h), table, available), null);
  }
  for (const invalid of [[2, 4, 5], [1, 4, 5], [3, 4]]) {
    assert.equal(starRequest(1, slots, [picks[0], { heroes: invalid, souls: 1 }], have, table, available), null);
  }
});

test("hero updates read manual lock and unlock, deleted heroes and server refund quantities", () => {
  const h = { ...hero(10, 30501, 6), break_lev: 5 };
  const msg = { ...h, is_lock: [{ lock_type: 1, is_lock: 1 }], end_time: 0, resonate_lev: 0 };
  assert.deepEqual(readGrowthHero(msg), { ...h, locked: true, temporary: false, resonating: false });
  assert.equal(readGrowthHero({ ...msg, is_lock: [{ lock_type: 1, is_lock: 0 }] }).locked, false);
  assert.deepEqual(removedHeroIds({ expend2: [{ partner_id: 11 }, { partner_id: 12 }] }), new Set([11, 12]));
  const gains = { asset_list: [{ bid: 1, num: "50190" }, { bid: 40101, num: "1" }] };
  assert.deepEqual(readGrowthRefund(decode(recv[12742], encode(recv[12742], gains))), [[1, 50190], [40101, 1]]);
});

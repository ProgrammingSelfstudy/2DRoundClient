import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { Feed, runFight } from "../../mini/assets/scripts/battleflow.ts";
import type { BattleScene } from "../../mini/assets/scripts/battlescene.ts";
import type { DungeonArt } from "../../mini/assets/scripts/dungeondata.ts";
import type { PartnerTable } from "../../mini/assets/scripts/herocell.ts";
import {
  dungeonRewards, expeditionHealth, expeditionTeam, isDungeonHero, readExpeditionState, readStoneState, stoneAttempts,
  stoneGate, stonePreview, type StoneKind, type StoneStage,
} from "../../mini/assets/scripts/dungeonrules.ts";
import { decode, encode, type Msg } from "../src/proto/codec.ts";
import { recv } from "../src/proto/schema.ts";
import type { Session } from "../src/session.ts";

test("material dungeon gates combine level, previous clear, power and paid attempts", () => {
  const coin: StoneKind = { id: 1, name: "金币副本", level: 15, buys: [[0, 0], [0, 0], [1, 50], [3, 50]], stages: [] };
  const stage: StoneStage = { id: 102, level: 1, previous: 101, power: 40000, name: "普通", ribbon: "activity_22",
    color: [255, 255, 255, 255], rewards: [[1, 150000]], first: [] };
  const state = readStoneState({ list: [{ type: 1, day_num: 2 }, { type: 5, day_num: 1 }], pass_list: [{ id: 101 }] });
  assert.equal(state.used.get(1), 2);
  assert.deepEqual(stoneAttempts(coin, 0, 0, 2), { free: 2, remaining: 2, nextVip: 0, cost: 0 });
  assert.deepEqual(stoneAttempts(coin, 2, 0, 2), { free: 0, remaining: 0, nextVip: 1, cost: 50 });
  assert.deepEqual(stoneAttempts(coin, 2, 1, 2), { free: 0, remaining: 1, nextVip: 1, cost: 50 });
  assert.deepEqual(stoneAttempts(coin, 4, 3, 2), { free: 0, remaining: 0, nextVip: undefined, cost: 0 });
  assert.equal(stoneGate(coin, stage, 14, 1000, state.cleared), "15级开启");
  assert.equal(stoneGate(coin, stage, 15, 1000, state.cleared), "战力不足");
  assert.equal(stoneGate(coin, stage, 15, 40000, state.cleared), "");
  assert.equal(stoneGate(coin, stage, 15, 40000, new Set()), "通关前置难度后开启");
});

test("H5 previews sum random shards one-for-one and accept the server's promoted heroes", () => {
  assert.deepEqual(stonePreview([[29903, 20], [1, 100], [29904, 2], [29905, 1]]), [[1, 100], [29905, 23]]);
  const table: PartnerTable = { base: { 70501: ["索隆(和之国)", 7, 5, 3, 1, 1, 1], 10401: ["修罗", 1, 4, 4, 1, 0, 1] }, head: {} };
  assert.equal(isDungeonHero(table, { bid: 70501, star: 6 }), true);
  assert.equal(isDungeonHero(table, { bid: 10401, star: 5 }), true);
  assert.equal(isDungeonHero(table, { bid: 10401, star: 4 }), false);
  assert.equal(isDungeonHero(table, { bid: 9, star: 5 }), false);
});

test("expedition reads guard, claimed boxes and rewards after auto-sweep", () => {
  const message = { guard_id: 6, difficulty: 1, max_difficulty: 0,
    reward: [{ reward_id: 4 }], rewards: [{ bid: 1, num: 352500 }, { bid: 25, num: 505 }] };
  const state = readExpeditionState(decode(recv[24400], encode(recv[24400], message)));
  assert.deepEqual(state, { guard: 6, mode: 1, maxMode: 0, taken: new Set([4]), rewards: [[1, 352500], [25, 505]] });
  assert.deepEqual(dungeonRewards([{ bid: 1, num: "100000" }, { bid: 10001, num: "10" }, { bid: 25, num: 0 }]), [[1, 100000], [10001, 10]]);
});

test("expedition filters casualties from saved positions and falls back to healthy heroes", () => {
  const formation = { formation_type: 2, hallows_id: 8, pos_info: [{ pos: 4, id: 1 }, { pos: 6, id: 3 }] };
  const heroes = [{ partner_id: 1, power: 100 }, { partner_id: 2, power: 200 }, { partner_id: 3, power: 300 }];
  const health = expeditionHealth({ p_list: [{ id: 1, hp_per: 0 }, { id: 3, hp_per: 51 }] });
  assert.deepEqual(expeditionTeam(formation, heroes, health),
    { formation_type: 2, hallows_id: 0, pos_info: [{ pos: 6, id: 3 }] });
  health.set(3, 0);
  assert.deepEqual(expeditionTeam(formation, heroes, health).pos_info, [{ pos: 1, id: 2 }]);
  assert.equal(formation.hallows_id, 8);
});

test("live dungeon battles acknowledge both rounds and read 20006 without a replay caption", async () => {
  const handlers = new Map<number, (msg: Msg) => void>();
  const sent: number[] = [];
  let round = 1;
  const session = {
    on(cmd: number, fn: (msg: Msg) => void) { handlers.set(cmd, fn); return () => handlers.delete(cmd); },
    send(cmd: number) {
      sent.push(cmd);
      if (cmd === 20001) handlers.get(20002)!({ action_count: round });
      if (cmd === 20019) handlers.get(20004)!({ skill_plays: [] });
      if (cmd === 20005 && ++round === 2) handlers.get(20002)!({ action_count: round });
      else if (cmd === 20005) handlers.get(20006)!({ combat_type: 14, result: 1 });
    },
  } as unknown as Session;
  const frames: number[] = [];
  const scene = {
    async start() {}, show() {}, async play() {},
    round(n: number) { frames.push(n); },
    caption() { assert.fail("live battle rendered as replay"); },
  } as unknown as BattleScene;
  const feed = new Feed(session, [20002, 20004, 20006]);
  try {
    assert.deepEqual(await runFight(session, feed, scene, { combat_type: 14 }, 10007, 20006, false), { combat_type: 14, result: 1 });
    assert.deepEqual(sent, [20001, 20019, 20005, 20019, 20005]);
    assert.deepEqual(frames, [1, 2]);
  } finally { feed.close(); }
  assert.equal(handlers.size, 0);
});

const serverData = join(process.env.CAPTURES ?? join(import.meta.dirname, "../../../2DRoundServer/testdata/captures"), "../../internal/game/data");
const release = process.env.DUNGEON_RELEASE;
test("recovered dungeon selections, progression and previews agree with server data", {
  skip: !(release && existsSync(serverData)) && "requires the dungeon release and server config",
}, () => {
  const { version, files } = JSON.parse(readFileSync(join(release!, "manifest.web.json"), "utf8"));
  assert.equal(version, "dev54");
  const { hash, ext } = files["tables/dungeons_ui.json"];
  const art: DungeonArt = JSON.parse(readFileSync(join(release!, "f", hash.slice(0, 2), hash + "." + ext), "utf8"));
  const stone = JSON.parse(readFileSync(join(serverData, "stone_dungeon.json"), "utf8"));
  assert.equal(art.free, stone.free);
  assert.deepEqual(art.stone.map(kind => kind.id), stone.types);
  for (const kind of art.stone) {
    assert.equal(kind.level, stone.open_lev[kind.id]);
    assert.deepEqual(kind.buys, stone.buys[kind.id].map(({ vip, cost }) => [vip, cost]));
    assert.deepEqual(kind.stages.map(({ id, level, previous, power, name, rewards, first }) => [id, level, previous, power, name, rewards, first]),
      stone.dungeons.filter(row => row.type === kind.id).map(row => [row.id, row.lev_limit, row.pre_id, row.power, row.title, row.show, row.first]));
    for (const row of stone.dungeons.filter(row => row.type === kind.id)) {
      for (const [id] of row.monsters) {
        assert.ok(art.units[id], "Missing original unit " + id);
        const [model] = art.units[id];
        assert.ok(files[`spine/hero/${model}/stand2.json`], "Missing original stand pose " + model);
      }
    }
  }
  const expedition = JSON.parse(readFileSync(join(serverData, "expedition.json"), "utf8"));
  assert.deepEqual(art.points.map(({ id, floor }) => ({ id, floor, type: floor ? 1 : 2 })), expedition.points);
  assert.deepEqual(art.modes.map(({ id, power }) => ({ id, power })), expedition.modes.map(({ id, power }) => ({ id, power })));
});

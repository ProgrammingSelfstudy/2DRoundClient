import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { Feed, runFight } from "../../mini/assets/scripts/battleflow.ts";
import type { BattleScene } from "../../mini/assets/scripts/battlescene.ts";
import { STONE_DIFFICULTY, STONE_KINDS } from "../../mini/assets/scripts/dungeondata.ts";
import {
  EXPEDITION_MODES, EXPEDITION_POINTS, dungeonRewards, expeditionHealth, expeditionTeam,
  readExpeditionState, readStoneState, stoneAttempts, stoneGate,
} from "../../mini/assets/scripts/dungeonrules.ts";
import { decode, encode, type Msg } from "../src/proto/codec.ts";
import { recv } from "../src/proto/schema.ts";
import type { Session } from "../src/session.ts";

test("material dungeon predicts level, previous clear, power, free and paid attempt gates", () => {
  const [coin] = STONE_KINDS;
  const runes = STONE_KINDS.find(kind => kind.id === 5)!;
  const state = readStoneState({
    list: [{ type: 1, day_num: 2 }, { type: 5, day_num: 1 }],
    pass_list: [{ id: 101 }],
  });
  assert.equal(state.used.get(1), 2);
  assert.equal(state.used.get(5), 1);
  assert.deepEqual(stoneAttempts(1, 0, 0), { free: 2, remaining: 2, nextVIP: 0, cost: 0 });
  assert.deepEqual(stoneAttempts(1, 2, 0), { free: 0, remaining: 0, nextVIP: 1, cost: 50 });
  assert.deepEqual(stoneAttempts(1, 2, 1), { free: 0, remaining: 1, nextVIP: 1, cost: 50 });
  assert.equal(stoneAttempts(5, 2, 1).cost, 100);
  assert.equal(stoneAttempts(5, 9, 14).cost, 50);
  assert.equal(stoneAttempts(5, 26, 30).remaining, 0);
  assert.equal(stoneGate(coin, coin.stages[0], 14, 1000, state.cleared), "15级开启");
  assert.equal(stoneGate(coin, coin.stages[1], 15, 1000, state.cleared), "战力不足");
  assert.equal(stoneGate(coin, coin.stages[1], 15, 40000, state.cleared), "");
  assert.equal(stoneGate(coin, coin.stages[2], 100, 1000000, state.cleared), "通关上一难度后开启");
  assert.equal(stoneGate(runes, runes.stages[1], 70, 1000000, new Set([501])), "75级开启");
});

test("expedition rebuilds the floor route, claimed boxes and rewards from the server after auto-sweep", () => {
  const message = {
    guard_id: 6, difficulty: 1, max_difficulty: 0,
    reward: [{ reward_id: 4 }], rewards: [{ bid: 1, num: 352500 }, { bid: 25, num: 505 }],
  };
  const state = readExpeditionState(decode(recv[24400], encode(recv[24400], message)));
  assert.deepEqual(state, { guard: 6, mode: 1, maxMode: 0, cleared: 4, taken: new Set([4]), rewards: [[1, 352500], [25, 505]] });
  assert.equal(EXPEDITION_POINTS.find(point => point.id === state.guard)?.floor, 5);
  assert.deepEqual(EXPEDITION_POINTS.filter(point => !point.floor).map(point => point.id), [4, 8, 12, 16, 20]);
  assert.equal(readExpeditionState({ guard_id: 21 }).cleared, 15);
  assert.deepEqual(dungeonRewards([{ bid: 1, num: "100000" }, { bid: 10001, num: "10" }, { bid: 25, num: 0 }]), [[1, 100000], [10001, 10]]);
});

test("expedition filters casualties from the saved lineup and falls back to healthy heroes", () => {
  const formation = { formation_type: 2, hallows_id: 8, pos_info: [{ pos: 4, id: 1 }, { pos: 6, id: 3 }] };
  const heroes = [{ partner_id: 1, power: 100 }, { partner_id: 2, power: 200 }, { partner_id: 3, power: 300 }];
  const hp = expeditionHealth({ p_list: [{ id: 1, hp_per: 0 }, { id: 3, hp_per: 51 }] });
  assert.deepEqual(expeditionTeam(formation, heroes, hp),
    { formation_type: 2, hallows_id: 0, pos_info: [{ pos: 6, id: 3 }] });
  hp.set(3, 0);
  assert.deepEqual(expeditionTeam(formation, heroes, hp).pos_info, [{ pos: 1, id: 2 }]);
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
    assert.deepEqual(await runFight(session, feed, scene, { combat_type: 14 }, 10008, 20006, false), { combat_type: 14, result: 1 });
    assert.deepEqual(sent, [20001, 20019, 20005, 20019, 20005]);
    assert.deepEqual(frames, [1, 2]);
  } finally {
    feed.close();
  }
  assert.equal(handlers.size, 0);
});

const serverData = join(process.env.CAPTURES ?? join(import.meta.dirname, "../../../2DRoundServer/testdata/captures"), "../../internal/game/data");
test("dungeon selections and previews agree with the server tables", { skip: !existsSync(serverData) }, () => {
  const stone = JSON.parse(readFileSync(join(serverData, "stone_dungeon.json"), "utf8"));
  assert.deepEqual(STONE_KINDS.map(kind => kind.id), stone.types);
  for (const kind of STONE_KINDS) {
    assert.equal(kind.level, stone.open_lev[kind.id]);
    assert.deepEqual(kind.stages, stone.dungeons.filter(row => row.type === kind.id).map(row =>
      [row.id, row.lev_limit, row.pre_id, row.power, row.show,
        row.monsters.filter(monster => /^\d+$/.test(monster[5])).map(monster => [monster[0], Number(monster[5])])]));
    assert.deepEqual(STONE_DIFFICULTY, stone.dungeons.filter(row => row.type === kind.id).map(row => row.title));
    for (const [index, row] of stone.buys[kind.id].entries()) {
      const attempts = stoneAttempts(kind.id, index, row.vip);
      assert.equal(attempts.cost, row.cost);
      assert.equal(attempts.nextVIP, row.vip);
    }
  }
  const expedition = JSON.parse(readFileSync(join(serverData, "expedition.json"), "utf8"));
  assert.deepEqual(EXPEDITION_POINTS.map(({ id, floor }) => ({ id, floor, type: floor ? 1 : 2 })), expedition.points);
  assert.deepEqual(EXPEDITION_MODES.map(({ id, power }) => ({ id, power })), expedition.modes.map(({ id, power }) => ({ id, power })));
});

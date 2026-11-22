import assert from "node:assert/strict";
import { test } from "node:test";
import {
  arenaApi, arenaAttemptCost, arenaChestStatus, arenaRefreshSeconds, arenaResult, arenaTicketCount,
} from "../../mini/assets/scripts/arenadata.ts";
import { Feed, runFight } from "../../mini/assets/scripts/battleflow.ts";
import { decode, encode, type Msg } from "../src/proto/codec.ts";
import { recv, send } from "../src/proto/schema.ts";

function wireSession(cases: { cmd: number; body?: Msg; reply: Msg }[]) {
  let i = 0;
  return {
    async request(cmd: number, body: Msg, response: number) {
      const next = cases[i++];
      assert.equal(cmd, next?.cmd);
      assert.equal(response, next.cmd);
      assert.deepEqual(decode(send[cmd], encode(send[cmd], body)), next.body ?? {});
      return decode(recv[response], encode(recv[response], next.reply));
    },
    done() { assert.equal(i, cases.length); },
  };
}

test("arena reads a full lobby after standing and loads the current defense", async () => {
  const target = { rid: 4_000_000_111, srv_id: "symlf_1" };
  const conn = wireSession([
    { cmd: 20200, reply: { rank: 3, score: 1000, can_combat_num: 2, ref_time: 100, end_time: 500 } },
    { cmd: 20201, reply: { f_list: [
      { ...target, idx: 2, name: "对手", get_score: 19, status: 1 },
      { rid: 45, srv_id: "symlf_1", idx: 1, name: "玩家", status: 0 },
    ] } },
    { cmd: 20202, body: target, reply: { ...target, name: "对手", p_list: [
      { bid: 70501, pos: 6, lev: 30, star: 5 }, { bid: 10401, pos: 2, lev: 40, star: 4 },
    ] } },
  ]);
  const api = arenaApi(conn);
  const lobby = await api.lobby();
  assert.deepEqual(lobby.standing, { rank: 3, score: 1000, free: 2, refreshAt: 100, seasonEnd: 500 });
  assert.deepEqual(lobby.opponents.map(o => [o.slot, o.id, o.fought]), [[1, 45, false], [2, target.rid, true]]);
  const detail = await api.detail(lobby.opponents[1]);
  assert.deepEqual(detail.heroes.map(h => h.pos), [6]);
  assert.equal(detail.points, 19);
  assert.equal(detail.fought, true);
  conn.done();
});

test("arena uses free attempts before tickets and shares the refresh deadline", () => {
  const tickets = arenaTicketCount([{ base_id: 10103, quantity: 2 }, { base_id: 4, quantity: 20 }, { base_id: 10103, quantity: 1 }]);
  assert.equal(tickets, 3);
  assert.equal(arenaAttemptCost(1, tickets), "free");
  assert.equal(arenaAttemptCost(0, tickets), "ticket");
  assert.equal(arenaAttemptCost(0, 0), "none");
  assert.equal(arenaRefreshSeconds(100, 97.6), 3);
  assert.equal(arenaRefreshSeconds(100, 101), 0);
});

test("arena sends refresh, one ticket purchase and only the selected season chest", async () => {
  const conn = wireSession([
    { cmd: 20206, reply: { code: 1 } },
    { cmd: 20207, body: { num: 1 }, reply: { code: 1 } },
    { cmd: 20208, reply: { had_combat_num: 35, num_list: [{ num: 10 }] } },
    { cmd: 20209, body: { num: 35 }, reply: { code: 1 } },
    { cmd: 20208, reply: { had_combat_num: 35, num_list: [{ num: 10 }, { num: 35 }] } },
  ]);
  const api = arenaApi(conn);
  assert.equal((await api.refresh()).code, 1);
  assert.equal((await api.buy()).code, 1);
  const before = await api.rewards();
  assert.deepEqual([10, 20, 35, 50].map(count => arenaChestStatus(count, before)), ["claimed", "ready", "ready", "locked"]);
  assert.equal((await api.claim(35)).code, 1);
  assert.equal(arenaChestStatus(35, await api.rewards()), "claimed");
  conn.done();
});

test("arena sends a challenge with the listed realm and shows the server's loss reward", async () => {
  const conn = wireSession([
    { cmd: 20200, reply: {} },
    { cmd: 20201, reply: { f_list: [{ idx: 1, rid: 457, srv_id: "realm_2", name: "对手" }] } },
    { cmd: 20203, body: { rid: 457, srv_id: "realm_2", is_auto: 0 }, reply: { code: 1 } },
  ]);
  const api = arenaApi(conn);
  const [enemy] = (await api.lobby()).opponents;
  assert.equal((await api.challenge(enemy)).code, 1);
  const settlement = { result: 2, score: 1005, get_score: 0, tar_name: "对手", tar_lev: 28, tar_face: 10508, tar_score: 1080,
    replay_id: 88, items: [{ bid: 1, num: 12000 }] };
  const result = arenaResult(decode(recv[20210], encode(recv[20210], settlement)));
  assert.deepEqual(result, { opponent: "对手", opponentFace: 10508, opponentLevel: 28, opponentScore: 1080, opponentChange: 0,
    won: false, score: 1005, change: 0, replay: 88, rewards: [{ bid: 1, quantity: 12000 }] });
  conn.done();
});

test("arena reports preserve the defense perspective and the signed score change", async () => {
  const conn = wireSession([
    { cmd: 20222, reply: { log_list: [
      { name: "对手", face: 10508, type: 2, ret: 2, score: -15, replay_id: 101, time: 1234 },
      { name: "海军", face: 10508, type: 1, ret: 1, score: 20, replay_id: 0, time: 1200 },
    ] } },
    { cmd: 20036, body: { replay_id: 101, replay_srv_id: "" }, reply: { code: 1, msg: "" } },
  ]);
  const api = arenaApi(conn);
  const entries = await api.reports();
  assert.deepEqual(entries.map(r => [r.defense, r.won, r.change, r.replay]), [[true, false, -15, 101], [false, true, 20, 0]]);
  assert.equal((await api.replay(entries[0].replay)).code, 1);
  conn.done();
});

test("arena and general rankings use the matching self-rank and row fields", async () => {
  const conn = wireSession([
    { cmd: 12902, body: { is_cluster: 0 }, reply: { rank_list: [{ type: 6, name: "乙", face_id: 10508 }] } },
    { cmd: 20221, reply: { rank: 2, score: 985, worship: 2, rank_list: [{ rank: 1, score: 1120, name: "甲", lev: 30, face: 20401, power: 1298 }] } },
    ...[2, 3, 6].map(kind => ({
      cmd: 12900, body: { type: kind, start: 1, num: 100, is_cluster: 0 }, reply: { type: kind, my_idx: 0, rank_list: [
        { idx: 1, val1: kind === 2 ? 10010 : 7, name: "乙", lev: 11, face_id: 10508 },
      ] },
    })),
  ]);
  const api = arenaApi(conn);
  assert.deepEqual(await api.rankLeaders(), [{ kind: 6, name: "乙", face: 10508 }]);
  const arena = await api.rank(5);
  assert.deepEqual(arena, { rank: 2, value: 985, worship: 2, rows: [{ rank: 1, value: 1120, name: "甲", level: 30, face: 20401, power: 1298, worship: 0 }] });
  for (const kind of [2, 3, 6] as const) {
    const board = await api.rank(kind);
    assert.equal(board.rank, 0);
    assert.deepEqual(board.rows[0], { rank: 1, value: kind === 2 ? 10010 : 7, name: "乙", level: 11, face: 10508, power: 0, worship: 0 });
  }
  conn.done();
});

test("arena battle and replay can finish before the next animation frame", async () => {
  for (const resultCmd of [20210, 20006]) {
    const sends: number[] = [];
    const callbacks = new Map<number, (m: Msg) => void>();
    const result = { result: 1 };
    const network = {
      on(cmd: number, callback: (m: Msg) => void) {
        callbacks.set(cmd, callback);
        return () => callbacks.delete(cmd);
      },
      send(cmd: number) {
        sends.push(cmd);
        if (cmd === 20001) callbacks.get(20002)?.({ action_count: 1, skill_plays: [] });
        if (cmd === 20019) callbacks.get(resultCmd)?.(result);
      },
    } as unknown as Parameters<typeof runFight>[0];
    const scene = {
      start: async () => {}, show: () => {}, caption: () => {}, round: () => {},
      playRoundStart: async () => {}, play: async () => assert.fail("playback continued after the result"),
    } as unknown as Parameters<typeof runFight>[2];
    const feed = new Feed(network, [20002, 20004, resultCmd]);
    try {
      assert.equal(await runFight(network, feed, scene, { combat_type: 2 }, 10008, resultCmd), result);
      assert.deepEqual(sends, [20001, 20019]);
    } finally {
      feed.close();
    }
  }
});

import assert from "node:assert/strict";
import { test } from "node:test";
import { betCeiling, championApi, championBase, championCommands, championPhaseKey, chipAmount, clockText, countdown,
  ladderApi, ladderCalendar, recordingsApi } from "../../mini/assets/scripts/arenaplusdata.ts";
import { competitiveIconEntry, competitiveIconOpen, entryId, entryLock } from "../../mini/assets/scripts/polishnav.ts";
import { decode, encode, type Msg } from "../src/proto/codec.ts";
import { recv, send } from "../src/proto/schema.ts";

function wire(cases: { cmd: number; body?: Msg; reply: Msg }[]) {
  let index = 0;
  return {
    async request(cmd: number, body: Msg, response: number) {
      const expected = cases[index++];
      assert.equal(cmd, expected?.cmd);
      assert.equal(response, cmd);
      assert.deepEqual(decode(send[cmd], encode(send[cmd], body)), expected.body ?? {});
      return decode(recv[cmd], encode(recv[cmd], expected.reply));
    },
    done() { assert.equal(index, cases.length); },
  };
}

const srv = "symlf_1", target = { rid: 4_000_000_111, srv_id: srv };
const heroes = [{ pos: 1, bid: 20402, star: 4, lev: 42 }, { pos: 2, bid: 70501, star: 5, lev: 21 }];

test("recovered competition icons use their original levels and the 55-level ladder gate", () => {
  assert.deepEqual([6, 24, 14, 16].map(competitiveIconEntry), ["recordings", "ladder", "champion", "weekly-champion"]);
  assert.equal(entryId("周冠军赛图标"), "weekly-champion");
  assert.equal(entryLock("录像馆", { level: 19, maxStage: 0 }), "20级开启录像馆");
  assert.equal(competitiveIconOpen(24, 54, 990, false, true), false);
  assert.equal(competitiveIconOpen(24, 55, 990, false, true), true);
  assert.equal(competitiveIconOpen(16, 55, 55, false, true), true);
  assert.equal(competitiveIconOpen(16, 55, 55, false, false), false);
  assert.equal(competitiveIconOpen(26, 54, 115, false, true), false);
  assert.equal(competitiveIconOpen(26, 55, 115, false, true), true);
});

test("recordings send the original filters, keep reported pagination and handle public actions", async () => {
  const row = { id: 15, a_srv_id: srv, combat_type: 18, a_plist: heroes, b_plist: [{ ...heroes[1], pos: 12 }] };
  const replay = { id: 15, srv_id: srv, combat_type: 18 };
  const conn = wire([
    { cmd: 19902, body: { type: 98, cond_type: 0, start: 1, num: 30 }, reply: { start: 1, type: 98, len: 31, replay_list: [row] } },
    { cmd: 19901, body: { type: 99 }, reply: { type: 99, replay_list: [{ ...row, is_collect: 1 }] } },
    { cmd: 19906, reply: { like: 3 } },
    { cmd: 19903, body: replay, reply: { code: 1 } },
    { cmd: 19904, body: { ...replay, type: 1 }, reply: { code: 1 } },
    { cmd: 19904, body: { ...replay, type: 0 }, reply: { code: 1 } },
    { cmd: 19905, body: { ...replay, channel: 2 }, reply: { code: 1 } },
    { cmd: 19903, body: replay, reply: { code: 0, msg: "一天只能点赞一次" } },
  ]);
  const api = recordingsApi(conn), page = await api.publicPage(98, 1), item = page.entries[0];
  assert.ok(page.more);
  assert.deepEqual(item.a.heroes.map(hero => hero.pos), [2]);
  assert.deepEqual(item.b.heroes.map(hero => hero.pos), [12]);
  const [saved] = await api.privatePage(99);
  assert.equal(await api.todayLikes(), 3);
  await api.like(item);
  await api.collect(item);
  await api.collect(saved);
  await api.share(item);
  await assert.rejects(api.like(item), /一天只能点赞一次/);
  conn.done();
});

test("weekend ladder defers to the server gate and carries the chosen target through combat", async () => {
  const saturday = Date.parse("2026-11-21T00:00:00+08:00") / 1000;
  assert.equal(ladderCalendar(saturday - 1).inSeason, false);
  assert.equal(ladderCalendar(saturday).inSeason, true);
  assert.equal(ladderCalendar(saturday + 47 * 3600).inSeason, false);
  assert.equal(ladderCalendar(saturday + 47 * 3600).next, saturday + 7 * 86400);
  assert.equal(clockText(countdown(saturday + 17, saturday + .8)), "00:00:17");
  const conn = wire([
    { cmd: 24312, reply: { code: 0 } }, { cmd: 24300, reply: {} },
    { cmd: 24312, reply: { code: 1 } }, { cmd: 24300, reply: { rank: 78, best_rank: 78, can_combat_num: 3, buy_combat_num: 0 } },
    { cmd: 24301, reply: { f_list: [{ ...target, idx: 2, rank: 70 }] } },
    { cmd: 24302, body: target, reply: { ...target, rank: 70, p_list: heroes } },
    { cmd: 24303, body: target, reply: { code: 1 } },
    { cmd: 24304, reply: { code: 1 } }, { cmd: 24305, reply: { code: 1 } }, { cmd: 24306, reply: { code: 1 } },
    { cmd: 24310, reply: { replay_srv_id: srv, log_list: [{ replay_id: 19 }] } },
  ]);
  const api = ladderApi(conn);
  assert.equal((await api.lobby()).open, false);
  const lobby = await api.lobby();
  assert.deepEqual([lobby.rank, lobby.attempts, lobby.foes[0].slot], [78, 3, 2]);
  const other = await api.detail(lobby.foes[0]);
  assert.deepEqual(other.heroes.map(hero => hero.bid), [70501]);
  assert.equal((await api.challenge(other)).code, 1);
  await api.refresh(); await api.buy(); await api.quick();
  assert.equal((await api.reports(false)).replay_srv_id, srv);
  conn.done();
});

test("both champion protocol families agree on the push phases and only allow a funded, current bet", async () => {
  const announced = { start_time: 1000, end_time: 6500, step: 1, step_status: 0, step_status_time: 1005 };
  assert.equal(championBase().phase, "closed");
  assert.equal(championBase(announced).phase, "announced");
  const running = { ...announced, step_status: 1, step: 32, round: 1, round_status_time: 1110 };
  assert.equal(championBase({ ...running, round_status: 1 }).phase, "ready");
  const match = { step: 32, round: 1, group: 4, a_rid: 111, b_rid: 222, a_plist: heroes, bet_type: 0, b_bet_ratio: 1700 };
  const betting = championBase({ ...running, round_status: 2 });
  const fighting = championBase({ ...running, round_status: 3, flag: 2 });
  assert.notEqual(championPhaseKey(betting), championPhaseKey(fighting));
  assert.equal(championBase({ ...running, step_status: 2, round_status: 3, flag: 2 }).phase, "finished");
  for (const mode of ["local", "weekly"] as const) {
    const cmds = championCommands(mode);
    assert.equal(cmds.base, mode === "local" ? 20250 : 26200);
    const conn = wire([
      { cmd: cmds.base, reply: { ...running, round_status: 2 } },
      { cmd: cmds.role, reply: { rank: 12, best_rank: 2, can_bet: 125, group: 4 } },
      { cmd: cmds.guess, reply: match },
      { cmd: cmds.bet, body: { bet_type: 2, bet_val: 120 }, reply: { code: 1, can_bet: 5, bet_type: 2, bet_val: 120 } },
      { cmd: cmds.guessAt, reply: { group: 4, pos: 3 } },
      { cmd: cmds.matchAt, body: { group: 4, pos: 3 }, reply: { ...match, replay_id: 98, ret: 1 } },
    ]);
    const api = championApi(conn, mode);
    assert.deepEqual(championBase(await api.base()), betting);
    const role = await api.role(), guess = (await api.guess())!;
    assert.equal(guess.a.heroes.length, 1);
    assert.equal(guess.bOdds, 1700);
    const cap = betCeiling(betting, role, guess, 1000, 1101);
    assert.equal(cap, 125);
    assert.equal(chipAmount(185, cap, 10), 120);
    assert.equal(betCeiling(betting, role, guess, 1000, 1110), 0);
    assert.equal(betCeiling(fighting, role, guess, 1000, 1101), 0);
    assert.equal(betCeiling({ ...betting, round: 2 }, role, guess, 1000, 1101), 0);
    assert.equal((await api.bet(2, 120)).can_bet, 5);
    assert.equal(betCeiling(betting, role, { ...guess, betSide: 2 }, 1000, 1101), 0);
    assert.deepEqual(await api.guessAt(), { group: 4, pos: 3 });
    assert.equal((await api.matchAt(4, 3))?.replay, 98);
    conn.done();
  }
});

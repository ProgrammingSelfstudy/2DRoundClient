import type { Msg } from "./shared/proto/codec";
import type { GameplaySession } from "./shared/session";

export const ARENA_PLUS_UI = "tables/arena_plus_ui.json";
export const LADDER_COMBAT = 18, CHAMPION_COMBAT = 10, WEEKLY_COMBAT = 31, CHAMPION_FORM = 6;
export const REPLAY_PAGE = 30;
export const PUBLIC_REPLAY_TABS = [{ type: 98, name: "热门" }, { type: 97, name: "最新" }, { type: 1, name: "竞技场" }] as const;

export type ChampionMode = "local" | "weekly";
export type RankAward = { min: number; max: number; items: [number, number][] };
export interface ArenaPlusArt {
  maps: Record<number, number>;
  looks: Record<number, string>;
  ladder: { join_min_lev: number; arena_rank: number; join_times: number; swap_times: [number, number][];
    buy: { cost: number; vip: number }[]; awards: RankAward[] };
  champion: { limit: number; increment: number; awards: RankAward[] }[];
}

export const number = (value: unknown) => Number(value ?? 0);
export const text = (value: unknown) => String(value ?? "");
export const rows = (value: unknown): Msg[] => Array.isArray(value) ? value : [];
type Requests = Pick<GameplaySession, "request">;
const api = (session: Requests) => (cmd: number, body: Msg = {}) => session.request(cmd, body, cmd);

export function accepted(reply: Msg, fallback = "操作未成功", field = "code") {
  if (number(reply[field]) !== 1) throw new Error(text(reply.msg) || fallback);
  return text(reply.msg);
}

export interface OpponentHero { bid: number; pos: number; star: number; level: number }
export function opponentHeroes(value: unknown): OpponentHero[] {
  return rows(value).map(hero => ({ bid: number(hero.bid), pos: number(hero.pos), star: number(hero.star), level: number(hero.lev) }))
    .filter(hero => hero.bid > 0 && hero.star >= 5).sort((a, b) => a.pos - b.pos);
}

export interface MatchSide { id: number; server: string; name: string; level: number; face: number; rank: number; power: number;
  formation: number; heroes: OpponentHero[] }
export const matchSide = (row: Msg, prefix = ""): MatchSide => ({
  id: number(row[`${prefix}rid`]), server: text(row[`${prefix}srv_id`]), name: text(row[`${prefix}name`]),
  level: number(row[`${prefix}lev`]), face: number(row[`${prefix}face`]), rank: number(row[`${prefix}rank`]),
  power: number(row[`${prefix}power`]), formation: number(row[`${prefix}formation_type`]),
  heroes: opponentHeroes(row[prefix ? `${prefix}plist` : "p_list"]),
});

export interface Recording { id: number; combat: number; result: number; round: number; time: number; a: MatchSide; b: MatchSide;
  liked: boolean; collected: boolean; likes: number; shares: number; plays: number }
const recording = (row: Msg): Recording => ({
  id: number(row.id), combat: number(row.combat_type), result: number(row.ret), round: number(row.round), time: number(row.time),
  a: matchSide(row, "a_"), b: matchSide(row, "b_"), liked: number(row.flag) === 1, collected: number(row.is_collect) === 1,
  likes: number(row.like), shares: number(row.share), plays: number(row.play),
});
const recordList = (reply: Msg) => rows(reply.replay_list).map(recording).filter(row => row.id > 0);

export function recordingsApi(session: Requests) {
  const call = api(session);
  const id = (row: Recording) => ({ id: row.id, srv_id: row.a.server, combat_type: row.combat });
  const publish = async (replayId: number, server: string, combat: number) =>
    accepted(await call(19905, { id: replayId, srv_id: server, combat_type: combat, channel: 2 }));
  return {
    async publicPage(type: number, start: number) {
      const reply = await call(19902, { type, cond_type: 0, start, num: REPLAY_PAGE });
      if (number(reply.type) !== type || number(reply.start) !== start) throw new Error("录像列表已变化，请重试");
      const entries = recordList(reply);
      return { entries, more: entries.length > 0 && start + entries.length <= number(reply.len) };
    },
    async privatePage(type: 1 | 99) {
      const reply = await call(19901, { type });
      if (number(reply.type) !== type) throw new Error("录像列表已变化，请重试");
      return recordList(reply);
    },
    async todayLikes() { return number((await call(19906)).like); },
    async like(row: Recording) { return accepted(await call(19903, id(row))); },
    async collect(row: Recording) { return accepted(await call(19904, { ...id(row), type: row.collected ? 0 : 1 })); },
    publish,
    share: (row: Recording) => publish(row.id, row.a.server, row.combat),
  };
}

export interface LadderOpponent extends MatchSide { slot: number; look: number }
export interface LadderLobby { open: boolean; rank: number; best: number; attempts: number; bought: number; refreshAt: number;
  foes: LadderOpponent[] }

export function ladderApi(session: Requests) {
  const call = api(session);
  const target = (foe: LadderOpponent) => ({ rid: foe.id, srv_id: foe.server });
  return {
    async lobby(): Promise<LadderLobby> {
      const open = number((await call(24312)).code) === 1;
      const info = await call(24300);
      const foes = open ? rows((await call(24301)).f_list).map(row => ({
        ...matchSide(row), slot: number(row.idx), look: number(row.look),
      })) : [];
      return { open, rank: number(info.rank), best: number(info.best_rank), attempts: number(info.can_combat_num),
        bought: number(info.buy_combat_num), refreshAt: number(info.ref_time), foes };
    },
    async detail(foe: LadderOpponent): Promise<LadderOpponent> {
      const other = matchSide(await call(24302, target(foe)));
      if (other.id !== foe.id || other.server !== foe.server) throw new Error("对手已变化，请刷新列表");
      return { ...foe, ...other };
    },
    challenge: (foe: LadderOpponent) => call(24303, target(foe)),
    async refresh() { return accepted(await call(24304)); },
    async buy() { return accepted(await call(24305)); },
    async quick() { return accepted(await call(24306)); },
    async ranking() { return call(24309); },
    async statues() { return rows((await call(24308)).rank_list); },
    async reports(top: boolean) { return call(top ? 24311 : 24310); },
  };
}

export const countdown = (deadline: number, now: number) => Math.max(0, Math.ceil(deadline - now));
export function clockText(seconds: number) {
  return [Math.floor(seconds / 3600), Math.floor((seconds % 3600) / 60), seconds % 60]
    .map(part => String(part).padStart(2, "0")).join(":");
}

export function ladderCalendar(now: number) {
  const day = 86400, chinaSeconds = now + 8 * 3600;
  const dayOfWeek = new Date(chinaSeconds * 1000).getUTCDay();
  const start = Math.floor(chinaSeconds / day) * day - ((dayOfWeek + 1) % 7) * day - 8 * 3600;
  const close = start + 47 * 3600;
  return { close, next: start + 7 * day, inSeason: now < close };
}

const local = { base: 20250, role: 20251, mine: 20252, guess: 20253, bet: 20254, bets: 20255, result: 20256, pool: 20257,
  reports: 20258, groups: 20260, finals: 20261, guessAt: 20262, matchAt: 20263, statues: 20280, rank: 20281, top: 20282 } as const;
const weekly: Record<keyof typeof local, number> = { base: 26200, role: 26201, mine: 26202, guess: 26203, bet: 26204, bets: 26205,
  result: 26206, pool: 26207, reports: 26208, groups: 26209, finals: 26210, guessAt: 26211, matchAt: 26212, statues: 26213,
  rank: 26214, top: 26215 };
export const championCommands = (mode: ChampionMode) => mode === "local" ? local : weekly;

export type ChampionPhase = "closed" | "announced" | "ready" | "betting" | "fight" | "finished";
export interface ChampionBase { phase: ChampionPhase; start: number; end: number; step: number; round: number; until: number; flag: number }
export function championBase(msg?: Msg): ChampionBase {
  const step = number(msg?.step), stepStatus = number(msg?.step_status), roundStatus = number(msg?.round_status);
  const phase: ChampionPhase = !step ? "closed" : !stepStatus ? "announced" : stepStatus === 2 ? "finished" :
    roundStatus === 2 ? "betting" : roundStatus === 3 ? "fight" : "ready";
  return { phase, start: number(msg?.start_time), end: number(msg?.end_time), step, round: number(msg?.round),
    until: phase === "announced" ? number(msg?.step_status_time) : number(msg?.round_status_time), flag: number(msg?.flag) };
}
export const championRoundKey = (base: ChampionBase) => `${base.start}/${base.step}/${base.round}`;
export const championPhaseKey = (base: ChampionBase) => `${championRoundKey(base)}/${base.phase}/${base.until}`;

export interface ChampionRole { rank: number; best: number; chips: number; group: number }
export const championRole = (msg?: Msg): ChampionRole => ({ rank: number(msg?.rank), best: number(msg?.best_rank),
  chips: number(msg?.can_bet), group: number(msg?.group) });
export interface ChampionMatch { step: number; round: number; group: number; replay: number; result: number; a: MatchSide; b: MatchSide;
  betSide: number; bet: number; aPool: number; bPool: number; aOdds: number; bOdds: number }
export function championMatch(msg: Msg): ChampionMatch | undefined {
  if (!number(msg.step) || !number(msg.a_rid) || !number(msg.b_rid)) return;
  return { step: number(msg.step), round: number(msg.round), group: number(msg.group), replay: number(msg.replay_id), result: number(msg.ret),
    a: matchSide(msg, "a_"), b: matchSide(msg, "b_"), betSide: number(msg.bet_type), bet: number(msg.bet_val),
    aPool: number(msg.a_bet), bPool: number(msg.b_bet), aOdds: number(msg.a_bet_ratio), bOdds: number(msg.b_bet_ratio) };
}
export const championMatchInRound = (match: ChampionMatch, base: ChampionBase) => match.step === base.step && match.round === base.round;
export function betCeiling(base: ChampionBase, role: ChampionRole, match: ChampionMatch | undefined, limit: number, now: number) {
  return base.phase === "betting" && countdown(base.until, now) > 0 && match && championMatchInRound(match, base) && !match.betSide
    ? Math.min(role.chips, limit) : 0;
}

export function chipAmount(input: number, cap: number, increment: number) {
  return Math.max(0, Math.floor(Math.min(input, cap) / increment) * increment);
}

export function championApi(session: Requests, mode: ChampionMode) {
  const call = api(session), cmd = championCommands(mode);
  return {
    base: () => call(cmd.base), role: async () => championRole(await call(cmd.role)),
    mine: async () => championMatch(await call(cmd.mine)), guess: async () => championMatch(await call(cmd.guess)),
    bet: async (side: 1 | 2, amount: number) => {
      const reply = await call(cmd.bet, { bet_type: side, bet_val: amount });
      accepted(reply, "竞猜未成功");
      return reply;
    },
    bets: async () => rows((await call(cmd.bets)).list),
    reports: async () => rows((await call(cmd.reports)).list),
    groups: async () => rows((await call(cmd.groups)).list),
    finals: async () => rows((await call(cmd.finals)).pos_list),
    guessAt: () => call(cmd.guessAt),
    matchAt: async (group: number, pos: number) => championMatch(await call(cmd.matchAt, { group, pos })),
    statues: async () => rows((await call(cmd.statues)).rank_list),
    ranking: () => call(cmd.rank),
  };
}

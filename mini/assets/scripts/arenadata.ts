import type { Msg } from "./shared/proto/codec";
import type { Session } from "./shared/session";

export const ARENA_LEVEL = 8;
export const ARENA_DEFENSE = 1;
export const ARENA_COMBAT = 2;
export const ARENA_TICKET = 10103;
export const ARENA_TICKET_PRICE = 20;
export const ARENA_MIN_HERO_STAR = 5;
export const ARENA_UI = "tables/arena_ui.json";

export interface ArenaArt {
  map: number;
  skipCount: number;
  chestEffects: string[];
  winEffect: string;
  loseEffect: string;
}

// Display counterparts of the server's season chests and ticket price. The server applies all costs and rewards.
export const ARENA_CHESTS = [
  { count: 10, bid: 10002, quantity: 5 }, { count: 20, bid: 10403, quantity: 1 },
  { count: 35, bid: 10403, quantity: 1 }, { count: 50, bid: 37002, quantity: 1 },
  { count: 70, bid: 37002, quantity: 1 }, { count: 90, bid: 14001, quantity: 1 },
  { count: 120, bid: 14001, quantity: 1 },
] as const;

export const RANKINGS = [
  { id: 6, title: "战力", value: "战力" },
  { id: 2, title: "闯关", value: "关卡" },
  { id: 3, title: "海底监狱", value: "层数" },
  { id: 5, title: "竞技场", value: "积分" },
] as const;
export type Ranking = typeof RANKINGS[number]["id"];

export interface Standing {
  rank: number;
  score: number;
  free: number;
  seasonEnd: number;
  refreshAt: number;
}
export interface ArenaOpponent {
  slot: number;
  id: number;
  server: string;
  name: string;
  level: number;
  face: number;
  power: number;
  score: number;
  points: number;
  fought: boolean;
  heroes: { pos: number; bid: number; lev: number; star: number }[];
}
export interface ArenaLobby { standing: Standing; opponents: ArenaOpponent[] }
export interface ArenaRewards { fights: number; claimed: Set<number> }
export interface ArenaReport {
  name: string;
  face: number;
  defense: boolean;
  won: boolean;
  change: number;
  replay: number;
  time: number;
}
export interface ArenaResult {
  opponent: string;
  opponentFace: number;
  opponentLevel: number;
  opponentScore: number;
  opponentChange: number;
  won: boolean;
  score: number;
  change: number;
  replay: number;
  rewards: { bid: number; quantity: number }[];
}
export interface RankRow { rank: number; name: string; level: number; face: number; value: number; power: number; worship: number }
export interface RankList { rank: number; value: number; worship: number; rows: RankRow[] }
export interface RankLeader { kind: number; name: string; face: number }

const num = (v: unknown) => Number(v ?? 0);
const rows = (v: unknown): Msg[] => Array.isArray(v) ? v : [];

function standing(msg: Msg): Standing {
  return { rank: num(msg.rank), score: num(msg.score), free: num(msg.can_combat_num), seasonEnd: num(msg.end_time), refreshAt: num(msg.ref_time) };
}

function opponent(row: Msg): ArenaOpponent {
  return {
    slot: num(row.idx), id: num(row.rid), server: String(row.srv_id), name: String(row.name), level: num(row.lev), face: num(row.face),
    power: num(row.power), score: num(row.score), points: num(row.get_score), fought: num(row.status) !== 0,
    heroes: rows(row.p_list).map(h => ({ pos: num(h.pos), bid: num(h.bid), lev: num(h.lev), star: num(h.star) }))
      .filter(h => h.star >= ARENA_MIN_HERO_STAR).sort((a, b) => a.pos - b.pos),
  };
}

export const arenaTicketCount = (items: { base_id: number; quantity: number }[]) =>
  items.reduce((total, item) => total + (item.base_id === ARENA_TICKET ? item.quantity : 0), 0);

export type AttemptCost = "free" | "ticket" | "none";
export const arenaAttemptCost = (free: number, tickets: number): AttemptCost => free > 0 ? "free" : tickets > 0 ? "ticket" : "none";
export const arenaChestStatus = (count: number, rewards: ArenaRewards) =>
  rewards.claimed.has(count) ? "claimed" : rewards.fights >= count ? "ready" : "locked";
export const arenaRefreshSeconds = (refreshAt: number, now: number) => Math.max(0, Math.ceil(refreshAt - now));

export function arenaResult(reply: Msg): ArenaResult {
  return {
    opponent: String(reply.tar_name || reply.target_role_name || "对手"), won: num(reply.result) === 1,
    opponentFace: num(reply.tar_face), opponentLevel: num(reply.tar_lev), opponentScore: num(reply.tar_score),
    opponentChange: num(reply.result) === 1 ? -Math.abs(num(reply.lose_score)) : Math.abs(num(reply.lose_score)),
    score: num(reply.score), change: num(reply.get_score), replay: num(reply.replay_id),
    rewards: rows(reply.items).map(r => ({ bid: num(r.bid), quantity: num(r.num) })),
  };
}

export function arenaApi(session: Pick<Session, "request">) {
  const call = (cmd: number, body: Msg = {}) => session.request(cmd, body, cmd);
  return {
    async lobby(): Promise<ArenaLobby> {
      // The standing is a barrier for list pushes sent after 20206/20210. Then request a full list.
      const mine = standing(await call(20200));
      const list = await call(20201);
      return { standing: mine, opponents: rows(list.f_list).map(opponent).sort((a, b) => a.slot - b.slot) };
    },
    async detail(selected: ArenaOpponent): Promise<ArenaOpponent> {
      const reply = await call(20202, { rid: selected.id, srv_id: selected.server });
      if (num(reply.rid) !== selected.id || String(reply.srv_id) !== selected.server) throw new Error("对手已变化，请刷新列表");
      return { ...opponent(reply), slot: selected.slot, points: selected.points, fought: selected.fought };
    },
    refresh: () => call(20206),
    buy: (count = 1) => call(20207, { num: count }),
    challenge: (o: ArenaOpponent, auto = false) => call(20203, { rid: o.id, srv_id: o.server, is_auto: Number(auto) }),
    claim: (count: number) => call(20209, { num: count }),
    replay: (id: number) => call(20036, { replay_id: id, replay_srv_id: "" }),
    async rewards(): Promise<ArenaRewards> {
      const reply = await call(20208);
      return { fights: num(reply.had_combat_num), claimed: new Set(rows(reply.num_list).map(row => num(row.num))) };
    },
    async reports(): Promise<ArenaReport[]> {
      const reply = await call(20222);
      return rows(reply.log_list).map(r => ({
        name: String(r.name), face: num(r.face), defense: num(r.type) === 2, won: num(r.ret) === 1,
        change: num(r.score), replay: num(r.replay_id), time: num(r.time),
      }));
    },
    async rankLeaders(): Promise<RankLeader[]> {
      const reply = await call(12902, { is_cluster: 0 });
      return rows(reply.rank_list).map(r => ({ kind: num(r.type), name: String(r.name), face: num(r.face_id) }));
    },
    async rank(kind: Ranking): Promise<RankList> {
      if (kind === 5) {
        const reply = await call(20221);
        return { rank: num(reply.rank), value: num(reply.score), worship: num(reply.worship), rows: rows(reply.rank_list).map(r => ({
          rank: num(r.rank), name: String(r.name), level: num(r.lev), face: num(r.face), value: num(r.score),
          power: num(r.power), worship: num(r.worship),
        })) };
      }
      const reply = await call(12900, { type: kind, start: 1, num: 100, is_cluster: 0 });
      if (num(reply.type) !== kind) throw new Error("排行榜已切换，请重试");
      return { rank: num(reply.my_idx), value: num(reply.my_val1), worship: 0, rows: rows(reply.rank_list).map(r => ({
        rank: num(r.idx), name: String(r.name), level: num(r.lev), face: num(r.face_id), value: num(r.val1),
        power: num(r.power), worship: num(r.worship),
      })) };
    },
  };
}

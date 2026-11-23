import type { Msg } from "./proto/codec.ts";

export const DAYSRANK_TABLE = "tables/daysrank.json";
export const DAYSRANK = { overview: 22700, board: 22701, taskUpdate: 22702, tasks: 22703, claim: 22704 } as const;

export type DaysRankTab = { id: number; endAt: number };
export type DaysRankPlayer = { place: number; name: string; face: number; level: number };
export type DaysRankBoard = DaysRankTab & { ownRank: number; players: DaysRankPlayer[] };
export type DaysRankTask = { id: number; status: number; endAt: number; value?: number };
export type DaysRankReward = readonly [number, number];
export type DaysRankTier = { low: number; high: number; rewards: DaysRankReward[] };
export type DaysRankTaskConfig = { id: number; desc: string; progress: string; rewards: DaysRankReward[] };
export type DaysRankConfig = { id: number; name: string; icon: number; desc: string; tips: string;
  tiers: DaysRankTier[]; tasks: DaysRankTaskConfig[] };

const rows = (value: Msg[string]) => Array.isArray(value) ? value : [];
const number = (value: Msg[string]) => Number(value) || 0;

export function readDaysRankTabs(msg: Msg): DaysRankTab[] {
  if (number(msg.is_cluster) !== 0) return [];
  return rows(msg.rank_list).map(row => ({ id: number(row.id), endAt: number(row.end_time) }))
    .filter(row => row.id >= 1 && row.id <= 7).sort((left, right) => left.id - right.id);
}

export function readDaysRankBoard(msg: Msg): DaysRankBoard {
  return {
    id: number(msg.id), endAt: number(msg.end_time), ownRank: number(msg.rank),
    players: rows(msg.rank_list).map(row => ({ place: number(row.idx), name: String(row.name ?? ""),
      face: number(row.face_id), level: number(row.lev) })).filter(row => row.place > 0)
      .sort((left, right) => left.place - right.place),
  };
}

export function readDaysRankTasks(msg: Msg, previous?: ReadonlyMap<number, DaysRankTask>): Map<number, DaysRankTask> {
  const tasks = new Map(previous);
  rows(msg.feat_list).forEach(row => {
    const id = number(row.id);
    const progress = rows(row.progress)[0];
    tasks.set(id, { id, status: number(row.finish), endAt: number(row.end_time), value: progress && number(progress.value) });
  });
  return tasks;
}

export const daysRankRemaining = (endAt: number, now: number) => Math.max(0, endAt - now);
export const daysRankClaimable = (task: DaysRankTask | undefined, endAt: number, now: number) =>
  task?.status === 1 && endAt > now && (!task.endAt || task.endAt > now);

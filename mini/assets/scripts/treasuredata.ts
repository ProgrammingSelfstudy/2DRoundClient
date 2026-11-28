import type { DungeonReward } from "./dungeonrules";
import type { Msg } from "./shared/proto/codec";

export const TREASURE_TABLE = "tables/treasure_ui.json";
export type WheelType = 1 | 2;
export type DrawMode = 1 | 2;
export interface Draw { wheel: WheelType; mode: DrawMode; count: number; cost: DungeonReward; level: number; vip: number }
export interface Gift { wheel: WheelType; id: number; lucky: number; reward: DungeonReward }
export interface TreasureArt {
  items: Record<number, DungeonReward>;
  draws: Draw[];
  gifts: Gift[];
  refresh: DungeonReward;
  rules: string[];
  odds: { min: number; max: number; items: DungeonReward[] }[][];
}
export interface Wheel {
  type: WheelType; lucky: number; end: number; claimed: number[];
  slots: { pos: number; id: number; taken: boolean }[];
  log: Msg[];
}

export const rows = (value: unknown): Msg[] => Array.isArray(value) ? value : [];
export function readWheel(msg: Msg, prev?: Wheel): Wheel {
  return { type: Number(msg.type) as WheelType, lucky: Number(msg.lucky), end: Number(msg.end_time),
    claimed: rows(msg.lucky_award).map(row => Number(row.lucky)),
    slots: rows(msg.rand_lists).map(row => ({ pos: Number(row.pos), id: Number(row.id), taken: Number(row.status) === 1 })),
    log: msg.log_list === undefined ? prev?.log ?? [] : rows(msg.log_list) };
}

export const canClaim = (w: Wheel, gift: Gift) => w.type === gift.wheel && w.lucky >= gift.lucky && !w.claimed.includes(gift.id);
export function luckyProgress(value: number, gifts: Gift[]) {
  const index = gifts.findIndex(gift => value < gift.lucky);
  if (index < 0) return 1;
  const start = index > 0 ? gifts[index - 1].lucky : 0;
  return (index + (value - start) / (gifts[index].lucky - start)) / gifts.length;
}

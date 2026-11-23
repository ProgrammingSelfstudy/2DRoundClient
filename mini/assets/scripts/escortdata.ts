import { dungeonRows, type DungeonReward } from "./dungeonrules";
import type { Msg } from "./shared/proto/codec";

export const ESCORT_ART = "tables/escort_ui.json";
export const ESCORT_ICON = 17;
export const ESCORT_LAYOUT = "escort/escort_";
export const ESCORT_COMBAT = 13;

export interface EscortArt {
  const: {
    escort_time: number; plunder_time: number; revenge_time: number; request_time: number; free_refresh_time: number;
    quality_protect: number; mon_plunder_limit: number; single_revenge_limit: number;
    refresh_cost: DungeonReward[]; steprefresh_cost: DungeonReward[];
  };
  beasts: Record<string, { title: string; quality: number; res: string }>;
  rewards: Record<string, [DungeonReward[], DungeonReward[]]>;
  finish: { end_time: number; expend: DungeonReward[] }[];
  map: number;
}

export const escortUsed = (state: Msg, id: number) => Number(dungeonRows(state.datas).find(row => Number(row.id) === id)?.val ?? 0);
export const escortLoot = (art: EscortArt, quality: number, level: number) =>
  art.rewards[`${quality}_${Math.max(1, Math.min(100, level))}`] ?? [[], []];
export const escortFinishCost = (art: EscortArt, seconds: number) =>
  art.finish.reduce((cost, tier) => seconds >= tier.end_time ? tier.expend[0][1] : cost, 0);
export function escortTime(seconds: number) {
  const left = Math.max(0, seconds);
  return `${String(Math.floor(left / 60)).padStart(2, "0")}:${String(left % 60).padStart(2, "0")}`;
}

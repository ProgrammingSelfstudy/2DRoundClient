import type { DungeonReward } from "./dungeonrules";

export const ENDLESS_ART = "tables/endless_ui.json";
export const ENDLESS_LAYOUT = "endlesstrail/endlesstrail_";
export const ENDLESS_COMBAT = 11;
export const ENDLESS_FORM = 7;
export const ENDLESS_CLASSIC = 5;

export interface EndlessReward { id: number; limit_id?: number; min?: number; max?: number; items: DungeonReward[] }
export interface EndlessArt {
  first: Record<string, EndlessReward[] | Record<string, EndlessReward>>;
  daily: Record<string, EndlessReward[] | Record<string, EndlessReward>>;
  ranks: Record<string, EndlessReward[] | Record<string, EndlessReward>>;
  buffs: Record<string, { desc: string; icon: string }>;
  modes: { id: number; title: string }[];
  rotateLevel: number;
  rotateFloor: number;
  showLevel: number;
  dailyCount: number;
  map: number;
}

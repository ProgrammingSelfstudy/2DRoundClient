import { loadJson } from "./cdn";
import type { DungeonReward, StoneKind } from "./dungeonrules";
import type { PartnerTable } from "./herocell";

export interface TrainingEntry {
  id: number;
  target: number;
  name: string;
  desc: string;
  level: number;
  lock: string;
  image: string;
  items: number[];
}

export interface ExpeditionPoint { id: number; floor: number; pos: [number, number] }
export interface ExpeditionMode { id: number; image: string; power: number; items: DungeonReward[] }

export interface DungeonArt {
  entries: TrainingEntry[];
  stone: StoneKind[];
  free: number;
  stoneRule: string;
  stoneMap: number;
  units: Record<string, [string, number]>;
  points: ExpeditionPoint[];
  modes: ExpeditionMode[];
  expeditionMap: number;
  expeditionRule: string;
  hireLimit: number;
}

let art: Promise<DungeonArt> | undefined;
let partners: Promise<PartnerTable> | undefined;
export const dungeonArt = () => art ??= loadJson<DungeonArt>("tables/dungeons_ui.json").catch(err => { art = undefined; throw err; });
export const dungeonPartners = () => partners ??= loadJson<PartnerTable>("tables/partners.json").catch(err => { partners = undefined; throw err; });

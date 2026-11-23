import type { DungeonReward } from "./dungeonrules";

export const CAMP_ART = "tables/trainingcamp_ui.json";
export const CAMP_LAYOUT = "trainingcamp/trainingcamp_";
export const CAMP_UI = "ui/trainingcamp/trainingcamp.json";
export const CAMP_ICON = 36;
export const CAMP_COMBAT = 36;

export interface CampHero { unit: number; pos: number; bid: number; camp: number; lev: number; star: number }
export interface CampLesson {
  id: number; name: string; type: number; desc: string; tips: string; message: string; flag: number;
  formation: number; ban_pos: number[]; unlock: number[]; reward: DungeonReward[];
  pool: CampHero[]; required: CampHero[]; enemy: CampHero[]; enemyForm: number; enemyName: string;
}
export interface CampArt {
  lessons: CampLesson[]; positions: Record<number, Record<number, number>>; map: number;
  rules: string; greeting: string; completeTitle: string; completeText: string;
}

export const campUnlocked = (lesson: CampLesson, done: ReadonlySet<number>, basic: boolean) =>
  (lesson.type === 1 || basic) && lesson.unlock.every(id => done.has(id));

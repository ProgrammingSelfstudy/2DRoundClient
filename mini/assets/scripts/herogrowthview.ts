import type { MaterialPicks } from "./herogrowthrules";

export const GROWTH_UI_DATA = "tables/hero_growth_ui.json";
export const STAR_TAB_LAYOUT = "layouts/hero/hero_main_tab_upgrade_star_panel.json";
export const REFUND_NOTE = "(100%返还材料英雄升级、进阶消耗的贝里、经验和突破卡)";

type SkillSlot = readonly [slot: number, skill: number];
type AttrRow = readonly [key: string, before?: string, after?: string];
type StarRow = readonly [rows: readonly AttrRow[], skills: readonly SkillSlot[], hasSource: boolean];

export interface GrowthViewData {
  stars: Record<string, StarRow>;
  breaks: Record<string, [attrs: string[], skillSlots: number]>;
  randomHeads: Record<number, number>;
}

export function starPreview(stars: GrowthViewData["stars"], bid: number, star: number, upgrade: boolean) {
  const current = stars[`${bid}_${star}`]?.[1] ?? [];
  const next = upgrade ? stars[`${bid}_${star + 1}`] : undefined;
  const rows = next?.[0].slice(0, 3) ?? [];
  let skills: number[] = [];
  if (!upgrade) {
    const first = current.find(([slot]) => slot !== 1);
    if (first) skills = [first[1]];
  } else if (star >= 6 && star < 11 && next) {
    const previous = new Map(current);
    for (const [slot, skill] of next[1]) {
      const prior = previous.get(slot);
      if (slot !== 1 && prior && prior !== skill) {
        skills = [prior, skill];
        break;
      }
    }
  }
  return { rows, skills, rowX: star >= 6 && star < 10 ? 485 : 340 };
}

export interface PickerChoice { id: number; locked?: boolean }

export function pickerIds(pick: MaterialPicks): Set<number> {
  return new Set([...pick.heroes, ...Array.from({ length: pick.souls }, (_, index) => -1 - index)]);
}

export function pickerResult(ids: ReadonlySet<number>): MaterialPicks {
  const heroes = Array.from(ids).filter(id => id > 0);
  return { heroes, souls: ids.size - heroes.length };
}

export function fillPicker(ids: ReadonlySet<number>, choices: readonly PickerChoice[], limit: number): Set<number> {
  const next = new Set(ids);
  for (const choice of choices) {
    if (next.size >= limit) break;
    if (!choice.locked) next.add(choice.id);
  }
  return next;
}

// Shared by the compendium, button page and automatic demo. A preview selects animation rows directly;
// HP, cooldowns, unlock notes and combat transformations never decide whether a skill can be played.
export interface HeroSkills {
  h: { [heroStar: string]: [string, number[]] };
  k: { [skill: string]: [string, number[]] };
  a?: { [skill: string]: [string, number[]] };
}
export interface SkillInfo {
  h: { [heroStar: string]: number[] };
  k: { [skill: string]: [string, string, string, number, string] };
  t?: { [skill: string]: {
    level: number; cd: number; first: number; description: string;
    unlock: string; next: string; buffs: [string, string][];
  } };
}
export interface PreviewSkill {
  id: number;
  label: string;
  name: string;
  description: string;
  passive: boolean;
  effects: number[];
}

export function previewSkill(table: HeroSkills, info: SkillInfo, id: number, label: string, explicit = false): PreviewSkill | undefined {
  const meta = info.k[String(id)];
  const row = table.a?.[String(id)] ?? table.k[String(id)];
  const name = meta?.[0] ?? row?.[0];
  if (!name) return;
  const passive = meta?.[3] === 1;
  return { id, label, name, description: meta?.[1] ?? "", passive, effects: passive && !explicit ? [] : row?.[1] ?? [] };
}

export function previewSkills(table: HeroSkills, info: SkillInfo, bid: number, star: number): PreviewSkill[] {
  let key = `${bid}_${star}`;
  while (!info.h[key] && !table.h[key] && star > 1) key = `${bid}_${--star}`;
  const ids = info.h[key] ?? table.h[key]?.[1] ?? [];
  const kinds = [0, 0], skills: PreviewSkill[] = [], forms: PreviewSkill[] = [];
  ids.forEach((id, index) => {
    const passive = info.k[String(id)]?.[3] === 1;
    const label = index === 0 && !passive ? "普攻" : `${passive ? "被动" : "主动"}${++kinds[passive ? 1 : 0]}`;
    const skill = previewSkill(table, info, id, label);
    if (!skill) return;

    // Original skill_data1.lua: 541301..541305 are the ordinary form; 541311..541315
    // are the corresponding Asura ranks. Preview the full second active directly, with
    // the ordinary-form cast still available separately, without simulating its HP/buff gate.
    const asura = bid === 70501 && id >= 541301 && id <= 541305 ? previewSkill(table, info, id + 10, label) : undefined;
    if (asura?.effects.length) {
      skills.push({ ...asura, name: "亡者戏（阿修罗形态）" });
      forms.push({ ...skill, name: "亡者戏（普通形态）", label: `${label} · 普通形态` });
    } else {
      skills.push(skill);
    }
  });
  return skills.concat(forms);
}

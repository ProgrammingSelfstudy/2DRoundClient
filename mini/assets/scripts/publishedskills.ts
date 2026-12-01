import type { BuffTable } from "./battlebuffs";
import { hasFile, loadJson } from "./cdn";
import type { Msg } from "./shared/proto/codec";
import type { SkillInfo } from "./skillcatalog";

export interface PublishedSkills {
  skills: Record<string, { name: string; description: string; first: number; cooldown: number }>;
  buffs: BuffTable;
  presentation?: Record<string, { icon?: string; description?: string }> | null;
  heroStars?: Record<string, number[]>;
}

export interface BattlePresentation { names: Record<string,string>; buffs: BuffTable; trainingPreview?: boolean }

export function openingSkills(opening: Msg): BattlePresentation {
  const prefix = "2dround.skills:";
  for (const entry of (opening.string_ext_args ?? []) as Msg[]) {
    if (typeof entry.param !== "string" || !entry.param.startsWith(prefix)) continue;
    try {
      const data = JSON.parse(entry.param.slice(prefix.length)) as BattlePresentation;
      if (data.names && data.buffs) return data;
    } catch { /* Old recordings can contain unrelated extension strings. */ }
  }
  return { names: {}, buffs: {} };
}

// Older servers and offline releases retain their packaged skill descriptions.
export async function publishedSkills(): Promise<PublishedSkills> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 2500);
  try {
    const res = await fetch("/loginapi/client/skills", { cache: "no-store", signal: controller.signal });
    if (res.ok) {
      const data = await res.json() as PublishedSkills;
      if (data.skills && data.buffs) return data;
    }
  } catch { /* The release can still play recorded battles offline. */ }
  finally { clearTimeout(timer); }
  return { skills: {}, buffs: {} };
}

export async function heroSkillInfo(): Promise<SkillInfo> {
  const [info, overrides] = await Promise.all([loadJson<SkillInfo>("tables/hero_skill_info.json"), publishedSkills()]);
  Object.assign(info.h, overrides.heroStars);
  for (const [id, skill] of Object.entries(overrides.skills)) {
    if (!info.k[id]) continue;
    info.k[id][0] = skill.name;
    info.k[id][1] = skill.description;
    const detail = info.t?.[id];
    if (detail) Object.assign(detail, { description: skill.description, first: skill.first, cd: skill.cooldown, buffs: [], next: "" });
  }
  for (const [id, display] of Object.entries(overrides.presentation ?? {})) {
    const row = info.k[id];
    if (!row) continue;
    if (display.icon && hasFile(`icons/skill/${display.icon}.webp`)) row[2] = display.icon;
    if (display.description) {
      row[1] = display.description;
      const detail = info.t?.[id];
      if (detail) detail.description = display.description;
    }
  }
  return info;
}

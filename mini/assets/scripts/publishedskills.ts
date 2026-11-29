import type { BuffTable } from "./battlebuffs";
import { loadJson } from "./cdn";
import type { Msg } from "./shared/proto/codec";
import type { SkillInfo } from "./skillcatalog";

export interface PublishedSkills {
  skills: Record<string, { name: string; description: string; first: number; cooldown: number }>;
  buffs: BuffTable;
}

export interface BattlePresentation { names: Record<string,string>; buffs: BuffTable }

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
  for (const [id, skill] of Object.entries(overrides.skills)) {
    if (!info.k[id]) continue;
    info.k[id][0] = skill.name;
    info.k[id][1] = skill.description;
    const detail = info.t?.[id];
    if (detail) Object.assign(detail, { description: skill.description, first: skill.first, cd: skill.cooldown, buffs: [], next: "" });
  }
  return info;
}

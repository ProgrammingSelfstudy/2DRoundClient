import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { previewSkill, previewSkills } from "../../mini/assets/scripts/skillcatalog.ts";
import type { HeroSkills, SkillInfo } from "../../mini/assets/scripts/skillcatalog.ts";
import { attackOf, previewCasts } from "../../mini/assets/scripts/skillplan.ts";
import type { Fx } from "../../mini/assets/scripts/skillplan.ts";

test("preview exposes locked, health-consuming skills without combat state and keeps passives descriptive", () => {
  const table: HeroSkills = { h: { "10_5": ["hero", [11, 12]] }, k: { 11: ["普攻", [101]], 12: ["终极技", [102, 103]] } };
  const info: SkillInfo = { h: { "10_5": [11, 12, 13] }, k: {
    11: ["普攻", "", "", 0, ""],
    12: ["终极技", "消耗生命，冷却两回合，变身后发动", "", 0, "达到3阶解锁"],
    13: ["被动", "血量低于一半触发", "", 1, "达到6星解锁"],
  } };
  const before = JSON.stringify({ table, info });
  const skills = previewSkills(table, info, 10, 5);
  assert.deepEqual(skills.map(skill => [skill.id, skill.label, skill.effects]), [[11, "普攻", [101]], [12, "主动1", [102, 103]], [13, "被动1", []]]);
  assert.deepEqual(previewSkills(table, info, 10, 5), skills); // No cooldown or HP is consumed between clicks.
  assert.equal(JSON.stringify({ table, info }), before);
  assert.deepEqual(previewSkills(table, info, 99, 5), []); // Missing source skills are not replaced with another hero's.
  table.a = { "13": ["被动", [104]] };
  assert.deepEqual(previewSkill(table, info, 13, "13", true)?.effects, [104]); // Explicit skill IDs remain directly playable on the debug page.
});

const assets = process.env.ASSETS ?? join(import.meta.dirname, "../../../2DRoundAssets");
const builds = join(assets, "build");
const versions = existsSync(builds) ? readdirSync(builds).filter(v => /^dev\d+$/.test(v)).sort((a, b) => Number(a.slice(3)) - Number(b.slice(3))) : [];
const release = versions.length ? join(builds, versions[versions.length - 1]) : "";
const opts = { skip: release ? false : "no local asset release" };
const manifest = release ? JSON.parse(readFileSync(join(release, "manifest.web.json"), "utf8")) : null;
function table<T>(name: string): T {
  const f = manifest.files[`tables/${name}.json`];
  return JSON.parse(readFileSync(join(release, "f", f.hash.slice(0, 2), `${f.hash}.${f.ext}`), "utf8"));
}

test("Zoro's second active previews the original Asura animation directly at every configured rank", opts, () => {
  const skills = table<HeroSkills>("hero_skills"), info = table<SkillInfo>("hero_skill_info"), fx = table<Fx>("skill_fx");
  let checked = 0;
  for (const [key, ids] of Object.entries(info.h)) {
    if (!key.startsWith("70501_")) continue;
    const ordinary = ids.find(id => id >= 541301 && id <= 541305);
    if (!ordinary) continue;
    const entries = previewSkills(skills, info, 70501, Number(key.split("_")[1]));
    const active = entries.find(skill => skill.label === "主动2")!;
    assert.equal(active.id, ordinary + 10, key);
    assert.equal(attackOf(fx, active.id, active.effects).anim, "skill2", key);
    assert.deepEqual(active.effects, skills.a![String(active.id)][1]);
    assert.ok(entries.some(skill => skill.id === ordinary && skill.name.includes("普通形态")), key);
    assert.ok(previewCasts(fx, active.id, active.effects).length > 0);
    checked++;
  }
  assert.ok(checked > 0);
});

test("all catalog heroes keep their source skills and effect rows in the unrestricted preview", opts, () => {
  const skills = table<HeroSkills>("hero_skills"), info = table<SkillInfo>("hero_skill_info");
  const partners = table<{ base: Record<string, [string, unknown, number]> }>("partners");
  for (const [bid, hero] of Object.entries(partners.base)) {
    if (hero[2] !== 5) continue;
    const entries = previewSkills(skills, info, Number(bid), 5);
    for (const id of info.h[`${bid}_5`] ?? []) {
      const entry = entries.find(skill => skill.id === id);
      assert.ok(entry, `${hero[0]} ${id} remains selectable`);
      const row = skills.a?.[String(id)] ?? skills.k[String(id)];
      assert.deepEqual(entry.effects, info.k[String(id)]?.[3] === 1 ? [] : row?.[1] ?? [], `${hero[0]} ${id}`);
    }
  }
});

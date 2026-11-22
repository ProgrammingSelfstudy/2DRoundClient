// Dev convenience: ?skilldemo=10401_4 (a hero's bid and star) plays every active skill of that hero in turn on the battle scene, against a standing
// dummy (the first stage's pirate, H30012), with the skill's name, number and animation over the field. Several can be given, ?skilldemo=10401_4,10101_1.
// The preview scene plays actions and effects without combat stats. Progress is kept in window.__skilldemo for scripted checks.
import { loadJson } from "./cdn";
import { chapterMap } from "./design";
import type { PartnerTable } from "./herocell";
import { PREVIEW_ACTOR, attackOf, previewCasts, previewOpening } from "./skillplan";
import { previewSkill, previewSkills } from "./skillcatalog";
import type { HeroSkills, PreviewSkill, SkillInfo } from "./skillcatalog";
import type { Fx } from "./skillplan";
import type { BattleScene } from "./battlescene";

export interface DemoStep { hero: string; model: string; skill: number; name: string; anim: string; effects: number; ms: number }
export interface DemoHero { hero: string; model: string; disc: boolean; skills: number }

const wait = (ms: number) => new Promise<void>(r => setTimeout(r, ms));
async function availablePreviews(requested: string[]): Promise<string[]> {
  const { removed = [] } = await loadJson<PartnerTable>("tables/partners.json");
  const available = requested.filter(key => !removed.includes(Number(key.split("_", 1)[0])));
  if (requested.length && !available.length) window.location.replace("/heroes");
  return available;
}

async function startPreview(scene: BattleScene, hero: string, fx: Fx, effects: number[][]): Promise<void> {
  const [bid, star] = hero.split("_").map(Number);
  await scene.start(previewOpening(fx, bid, star, hero, effects), chapterMap(1));
  scene.show(true);
}

export async function runSkillDemo(scene: BattleScene, spec: string): Promise<void> {
  const [fx, table, info, available] = await Promise.all([
    loadJson<Fx>("tables/skill_fx.json"), loadJson<HeroSkills>("tables/hero_skills.json"), loadJson<SkillInfo>("tables/hero_skill_info.json"),
    availablePreviews(spec.split(",").filter(Boolean)),
  ]);
  const steps: DemoStep[] = [], heroes: DemoHero[] = [], warns: string[] = [];
  (window as unknown as { __skilldemo: unknown }).__skilldemo = { done: false, steps, heroes, warns };
  const warn = console.warn; // what the scene warns while a model loads (a file the release lacks) belongs to the hero on show
  console.warn = (...a: unknown[]) => { warns.push(a.map(String).join(" ")); warn.apply(console, a); };
  try {
    for (const hero of available) {
      const entry = table.h[hero];
      if (!entry) { console.warn(`skilldemo: no hero ${hero}`); continue; }
      const [bid, star] = hero.split("_").map(Number);
      const model = entry[0], skills = previewSkills(table, info, bid, star).filter(skill => skill.effects.length);
      await startPreview(scene, hero, fx, skills.map(skill => skill.effects));
      heroes.push({ hero, model, disc: scene.isPlaceholder(PREVIEW_ACTOR), skills: skills.length });
      for (const { id: sid, name, effects } of skills) {
        const anim = attackOf(fx, sid, effects).anim;
        scene.caption(`${hero} ${model}  ${name} ${sid}  ${anim}`);
        const t0 = performance.now();
        const casts = previewCasts(fx, sid, effects);
        await scene.prepare(casts);
        await scene.play(casts);
        steps.push({ hero, model, skill: sid, name, anim, effects: effects.length, ms: Math.round(performance.now() - t0) });
        await wait(700);
      }
    }
  } finally {
    console.warn = warn;
  }
  scene.caption("演示结束");
  (window as unknown as { __skilldemo: { done: boolean } }).__skilldemo.done = true;
}

// Dev convenience: ?skillbtn=70501_5 (a hero's bid and star) stands the hero against the dummy and puts one temporary button over the page for each
// skill the hero has, in slot order: the normal attack first as 普攻, then named by kind: 主动1 被动1 主动2 被动2 ... (hero_skill_info.json). An
// active plays through the scene's own play() as in skilldemo; a passive has no cast animation in the client's tables, so its name and text show.

// ?skillbtn=70501_5:541314,541104 puts a button on each skill number after the colon instead of the hero's own, any skill number being playable.
export async function runSkillButtons(scene: BattleScene, spec: string): Promise<(sid: number) => void> {
  const [hero, extra] = spec.split(":");
  const [fx, table, info, available] = await Promise.all([
    loadJson<Fx>("tables/skill_fx.json"), loadJson<HeroSkills>("tables/hero_skills.json"), loadJson<SkillInfo>("tables/hero_skill_info.json"),
    availablePreviews([hero]),
  ]);
  if (!available.length) return () => {};
  const [bid, star] = hero.split("_").map(Number);
  const skills = extra
    ? extra.split(",").filter(Boolean).map(id => previewSkill(table, info, Number(id), id, true)).filter((skill): skill is PreviewSkill => !!skill)
    : previewSkills(table, info, bid, star);
  await startPreview(scene, hero, fx, skills.map(skill => skill.effects));
  scene.caption(skills.length ? `${hero}  纯动画预览` : `${hero}  暂无技能资料`);

  const controls: HTMLButtonElement[] = [];
  const status = document.createElement("div");
  status.setAttribute("role", "status");
  status.style.cssText = "padding:6px 10px;font:14px/1.5 sans-serif;color:#fff0d5;background:#2a1b13;text-align:center;border-radius:6px";
  status.textContent = skills.length ? "点选即可播放，无血量、冷却或形态条件" : "原版未配置技能";
  let busy = false;
  const cast = async (skill: PreviewSkill) => {
    if (busy) return;
    busy = true;
    for (const button of controls) { button.disabled = true; button.style.opacity = "0.65"; }
    const { id: sid, label, name, description, effects } = skill;
    try {
      if (effects.length) {
        status.textContent = `${name} · 准备中`;
        const casts = previewCasts(fx, sid, effects);
        await scene.prepare(casts);
        scene.caption(`${label} ${name} ${sid}  ${attackOf(fx, sid, effects).anim}`);
        status.textContent = `${name} · 播放中`;
        await scene.play(casts);
        status.textContent = `${name} · 播放完成，可再次播放`;
      } else {
        scene.caption(`${label} ${name} ${sid}  ${description.length > 16 ? description.slice(0, 16) + "…" : description}`);
        status.textContent = `${name} · ${skill.passive ? "被动技能，无独立施法动画" : "暂无动画配置"}`;
      }
    } catch (e) {
      status.textContent = e instanceof Error && e.message === "缺少该技能动作素材" ? `${name} · 缺少该技能动作素材` : `${name} · 加载或播放失败，请再次点选重试`;
      throw e;
    } finally {
      busy = false;
      for (const button of controls) { button.disabled = false; button.style.opacity = "1"; }
    }
  };
  const bar = document.createElement("div");
  bar.style.cssText = "position:fixed;left:50%;bottom:max(18px,env(safe-area-inset-bottom));transform:translateX(-50%);z-index:9999;width:min(640px,calc(100vw - 24px));display:flex;flex-direction:column;gap:8px";
  const buttons = document.createElement("div");
  buttons.setAttribute("role", "group");
  buttons.setAttribute("aria-label", "技能预览");
  buttons.style.cssText = "display:flex;flex-wrap:wrap;justify-content:center;gap:8px";
  const play = (skill: PreviewSkill) => { void cast(skill).catch(e => console.warn(`skillbtn ${skill.id}: ${(e as Error).message}`)); };
  for (const skill of skills) {
    const b = document.createElement("button");
    b.textContent = skill.label;
    b.title = skill.name;
    b.style.cssText = "padding:10px 12px;min-height:44px;font-size:16px;border-radius:8px;border:2px solid #f8c23c;background:#4a3322;color:#fff;cursor:pointer";
    b.onclick = () => play(skill);
    controls.push(b);
    buttons.appendChild(b);
  }
  bar.append(buttons, status);
  document.body.appendChild(bar);
  return sid => { const skill = skills.find(item => item.id === sid) ?? previewSkill(table, info, sid, String(sid), true); if (skill) play(skill); };
}

import { heroSkillInfo } from "./publishedskills";
// Skill playback from the hero bag or compendium. The preview has its own scene and uses skill rows directly.
import { Color, Graphics, HorizontalTextAlignment, Label, Mask, Node, UIOpacity, UITransform, VerticalTextAlignment, view } from "cc";
import { buildBattleScene } from "./battlescene";
import { buildSkillDamagePanel, playSkillReport, type SkillReport } from "./skillreport";
import { skillTrainer, type TrainingOptions } from "./skilltrainer";
import { preloadPiercingPreview, usesPiercingPreview } from "./piercingpreview";
import { loadJson } from "./cdn";
import { W, H, chapterMap } from "./design";
import type { PartnerTable } from "./herocell";
import type { OperationLog } from "./operationlog";
import type { Msg } from "./shared/proto/codec";
import { PREVIEW_ACTOR, previewCasts, previewOpening } from "./skillplan";
import type { Fx } from "./skillplan";
import { previewSkills } from "./skillcatalog";
import type { HeroSkills, PreviewSkill as Skill, SkillInfo } from "./skillcatalog";
import { opaqueBase } from "./ui";
import { dragScroll } from "./widgets";

const BTN_H = 84, GAP = 8;
const INK = new Color(255, 240, 213, 255);
const GOLD = new Color(224, 174, 91, 255);
const PAPER = new Color(42, 27, 19, 250);
const BUTTON = new Color(85, 53, 33, 255);

export interface SkillPreview { root: Node; open(bid: number, star: number): Promise<void>; close(): void }

async function heroReport(bid: number, star: number, skill: number, options: Partial<TrainingOptions>) {
  const params = new URLSearchParams({ bid: String(skill), training: JSON.stringify({ ...options, hero: bid, star }) });
  const response = await fetch("/loginapi/client/skills/preview?" + params, { cache: "no-store" });
  if (response.status === 405) return null;
  if (!response.ok) throw new Error((await response.text()).trim() || "无法读取技能战报");
  const report = await response.json() as SkillReport;
  const actor = (report.opening.objects as Msg[]).find(o => Number(o.group) === 1 && Number(o.object_bid) === bid);
  if (actor) actor.star = star;
  return report;
}

export async function buildSkillPreview(parent: Node, log?: OperationLog, onBack?: () => void): Promise<SkillPreview> {
  const [fx, table, info, partners] = await Promise.all([
    loadJson<Fx>("tables/skill_fx.json"),
    loadJson<HeroSkills>("tables/hero_skills.json"),
    heroSkillInfo(),
    loadJson<PartnerTable>("tables/partners.json"),
  ]);
  const root = new Node("skill_preview");
  root.layer = parent.layer;
  root.addComponent(UITransform).setContentSize(W, H);
  root.active = false;
  parent.addChild(root);

  const node = (parent: Node, name: string, x: number, y: number, w: number, h: number) => {
    const n = new Node(name);
    n.layer = root.layer;
    n.addComponent(UITransform).setContentSize(w, h);
    n.setPosition(x, y, 0);
    parent.addChild(n);
    return n;
  };
  const base = node(root, "base_layer", -W / 2, -H / 2, W, H);
  opaqueBase(base, W, H);
  const scene = await buildBattleScene(root, "heroPreview");
  const controls = node(root, "preview_controls", -W / 2, -H / 2, W, H);

  const label = (parent: Node, text: string, size: number, w: number, h: number, x = 0, y = 0) => {
    const n = node(parent, "text", x, y, w, h);
    const l = n.addComponent(Label);
    l.string = text;
    l.fontSize = size;
    l.lineHeight = size + 7;
    l.horizontalAlign = HorizontalTextAlignment.CENTER;
    l.verticalAlign = VerticalTextAlignment.CENTER;
    l.overflow = Label.Overflow.CLAMP;
    l.enableWrapText = true;
    l.color = INK;
    return l;
  };
  const box = (parent: Node, name: string, x: number, y: number, w: number, h: number, fill: Color) => {
    const n = node(parent, name, x, y, w, h);
    const g = n.addComponent(Graphics);
    g.fillColor = fill;
    g.strokeColor = GOLD;
    g.lineWidth = 2;
    g.roundRect(-w / 2, -h / 2, w, h, 12);
    g.fill();
    g.stroke();
    return n;
  };
  const button = (parent: Node, name: string, text: string, x: number, y: number, w: number, onTap: () => void, font = 26) => {
    const n = box(parent, name, x, y, w, BTN_H, BUTTON);
    label(n, text, font, w - 16, BTN_H - 6);
    n.on(Node.EventType.TOUCH_END, onTap);
    return n;
  };

  const header = box(controls, "preview_header", W / 2, H - 64, W - 44, 100, PAPER);
  const title = label(header, "", 27, 460, 86, -79);
  const status = label(controls, "", 27, W - 40, 44, W / 2, H - 141);
  status.overflow = Label.Overflow.SHRINK;
  status.enableWrapText = false;
  status.enableOutline = true;
  status.outlineColor = PAPER;
  status.outlineWidth = 3;
  const content = node(controls, "preview_content", 0, 0, W, H);
  let token = 0;
  let trainer: ReturnType<typeof skillTrainer> | undefined;
  const damage = buildSkillDamagePanel(root, open => trainer?.show(!open));

  const clear = (container: Node) => {
    for (const child of container.children.slice()) {
      child.removeFromParent();
      child.destroy();
    }
  };
  root.once(Node.EventType.NODE_DESTROYED, () => trainer?.destroy());
  const close = () => {
    token++;
    trainer?.destroy();
    trainer = undefined;
    root.active = false;
    damage.hide();
    scene.stop();
    clear(content);
  };
  button(header, "preview_back", "返回", 242, 0, 142, () => { close(); onBack?.(); });

  const showDescription = (skill: Skill, grid: Node) => {
    grid.active = false;
    const panel = box(content, "preview_description", W / 2, 255, W - 44, 390, PAPER);
    label(panel, skill.name, 28, 600, 64, 0, 152);
    const viewport = node(panel, "description_view", 0, 20, 612, 194);
    viewport.addComponent(Mask).type = Mask.Type.GRAPHICS_RECT;
    const text = skill.description || "暂无技能说明";
    const body = label(viewport, text, 25, 596, Math.max(194, (Math.ceil(text.length / 21) + 2) * 33));
    const transform = body.node.getComponent(UITransform)!;
    transform.setAnchorPoint(0.5, 1);
    body.node.setPosition(0, 97, 0);
    body.horizontalAlign = HorizontalTextAlignment.LEFT;
    body.verticalAlign = VerticalTextAlignment.TOP;
    dragScroll(viewport, body.node, "y").range(97, 97 + transform.height - 194);
    button(panel, "preview_skill_list", "返回技能列表", 0, -142, 260, () => {
      panel.removeFromParent();
      panel.destroy();
      grid.active = true;
    });
  };

  const render = (skills: Skill[], generation: number, bid: number, star: number, heroName: string) => {
    const columns = Math.min(skills.length || 1, Math.max(2, Math.ceil(skills.length / 2)));
    const rows = Math.max(1, Math.ceil(skills.length / columns));
    const width = Math.min(308, (W - 64 - GAP * (columns - 1)) / columns);
    const height = rows * BTN_H + (rows - 1) * GAP + 12;
    const grid = box(content, "preview_skills", W / 2, 0, W - 44, height, PAPER);
    const fit = () => grid.setPosition(W / 2, (H - view.getVisibleSize().height) / 2 + 8 + height / 2);
    fit();
    view.on("design-resolution-changed", fit);
    grid.once(Node.EventType.NODE_DESTROYED, () => view.off("design-resolution-changed", fit));
    if (!skills.length) {
      label(grid, "原版未配置技能", 30, 600, 64);
      return;
    }
    const opacity = grid.addComponent(UIOpacity);
    const active = () => generation === token && root.activeInHierarchy;
    trainer = skillTrainer(root, skills, skills.find(s => !s.passive)?.id ?? skills[0].id, {
      openTeam() { location.assign("/?skillpreview=team&hero=" + bid + "&star=" + star); },
      openReport: damage.open,
      estimate: (id, options) => heroReport(bid, star, id, options),
      async reset(r) {
        damage.hide();
        if (r) await scene.start(r.opening, r.map, { names: { [r.sid]: r.name }, buffs: r.buffs, trainingPreview: true });
        if (active()) { scene.show(true); status.string = "选择要预览的技能"; }
      },
      async cast(id, report, onHits) {
        const skill = skills.find(s => s.id === id)!;
        damage.hide(); log?.record("skill", id);
        status.string = (report?.statistics.hitPositions?.length === 0 && report.statistics.livingOpponents === 0) ? "敌方已全部阵亡，可重置战场" : skill.name + " · 播放中"; opacity.opacity = 0;
        try {
          if (report) {
            const final = await playSkillReport(scene, report, active, onHits);
            if (!active() || !final) return;
            damage.show(report.statistics); status.string = report.name;
            if (!skill.effects.length && !(report.actions.skill_plays as Msg[] | null)?.length) showDescription(skill, grid);
            log?.record("skillPlayed", id);
            return final.hp;
          }
          if (!skill.effects.length) { showDescription(skill, grid); status.string = skill.name; return; }
          const casts = previewCasts(fx, id, skill.effects);
          await scene.start(previewOpening(fx, bid, star, heroName, [skill.effects]), chapterMap(1));
          if (!active()) return;
          scene.show(true); await scene.prepare(casts);
          if (!active()) return;
          await scene.play(casts);
          if (active()) { status.string = "仅播放动作，暂无伤害数据"; log?.record("skillPlayed", id); }
        } finally { if (active()) opacity.opacity = 255; }
      }
    }, false);
    skills.forEach((skill, i) => {
      const row = Math.floor(i / columns), count = Math.min(columns, skills.length - row * columns);
      const x = (i % columns - (count - 1) / 2) * (width + GAP);
      const y = height / 2 - 6 - BTN_H / 2 - row * (BTN_H + GAP);
      const name = skill.passive ? skill.name + "（被动）" : skill.name;
      button(grid, "preview_skill_" + skill.id, name, x, y, width, () => { void trainer?.cast(skill.id); }, columns >= 3 ? 23 : 26);
    });
  };

  return {
    root,
    async open(bid, star) {
      log?.record("preview", bid);
      const generation = ++token;
      trainer?.destroy();
      trainer = undefined;
      scene.stop();
      damage.hide();
      clear(content);
      const name = partners.base[String(bid)]?.[0] ?? String(bid);
      const skills = previewSkills(table, info, bid, star);
      if (skills.some(skill => usesPiercingPreview(bid, skill.id))) {
        // Fetch the player and film while the user selects a skill. A failed load is retried on tap.
        void preloadPiercingPreview().catch(() => {});
      }
      title.string = `${name} · 技能预览`;
      status.string = "正在加载预览";
      root.active = true;
      try {
        const first = skills.find(skill => !skill.passive) ?? skills[0];
        const report = first ? await heroReport(bid, star, first.id, { interactive: true, event: "equip" }).catch(() => null) : null;
        if (generation !== token) return;
        const opening = report?.opening ?? previewOpening(fx, bid, star, name, skills.map(skill => skill.effects));
        await scene.start(opening, report?.map ?? chapterMap(1), report ? { names: {}, buffs: report.buffs, trainingPreview: true } : undefined);
        if (generation !== token) return;
        scene.show(true);
        const actor = (opening.objects as Msg[]).find(o => Number(o.group) === 1 && Number(o.object_bid) === bid);
        status.string = scene.isPlaceholder(Number(actor?.pos ?? PREVIEW_ACTOR)) ? "暂无可用模型" : "选择要预览的技能";
        render(skills, generation, bid, star, name);
      } catch (e) {
        if (generation !== token) return;
        console.warn("skill preview", bid, e);
        log?.record("previewFailed", bid);
        status.string = "预览加载失败，请返回后重试";
      }
    },
    close,
  };
}

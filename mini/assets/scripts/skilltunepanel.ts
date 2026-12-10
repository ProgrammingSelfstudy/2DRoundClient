// Development route ?skilltune=70501_5. Corrections are stored by the local preview server.
import { EditBox, Node, Slider } from "cc";
import { canvasButton, canvasColors, canvasEdit, canvasPanel, canvasScroll, canvasText } from "./canvasui";
import { H, W } from "./design";
import { uiNode } from "./moduleui";
import { runSkillButtons } from "./skilldemo";
import { solidSprite } from "./ui";
import { MOVE_KEYS, animKey, applyMove, hitShiftOf, pruned, speedOf, tune } from "./skilltune";
import type { MoveKey } from "./skilltune";
import type { BattleScene, CastInfo } from "./battlescene";
import type { MovePlan } from "./skillplan";

const MOVE_RANGE: Record<MoveKey, [number, number, number, string]> = {
  delay: [0, 2, 0.01, "冲出延迟(秒)"], time: [0, 2, 0.01, "冲刺用时(秒)"],
  x: [-400, 400, 1, "冲到目标 x"], y: [-300, 300, 1, "冲到目标 y"],
  backDelay: [0, 2, 0.01, "回位延迟(秒)"], backTime: [0, 2, 0.01, "回位用时(秒)"], backX: [-400, 400, 1, "回位 x"],
};

export async function runSkillTune(scene: BattleScene, spec: string): Promise<void> {
  const cast = await runSkillButtons(scene, spec);
  const bases: Record<string, MovePlan> = {};
  const width = 512, height = 844;
  const panel = canvasPanel(scene.root, "skill_tune", width, height, W - width / 2 - 13, H - height / 2 - 86);
  const toggle = canvasButton(scene.root, "tune_toggle", "收起调参", W - 103, H - 41, 168, 58, () => {
    panel.active = !panel.active;
    toggle.label.string = panel.active ? "收起调参" : "展开调参";
  });
  const heading = canvasText(panel, "heading", "先播放一个技能", 0, height / 2 - 43, width - 38, 53, 29);
  const replay = canvasButton(panel, "replay", "重播", -162, height / 2 - 105, 146, 55, () => { if (current) cast(current.skill); });
  const save = canvasButton(panel, "save", "保存", 0, height / 2 - 105, 146, 55, () => { void saveTune(); }, true);
  const reset = canvasButton(panel, "reset", "还原本技能", 162, height / 2 - 105, 146, 55, () => {
    if (!current) return;
    const key = animKey(current.model, current.anim);
    delete tune().anim[key];
    delete tune().move[key];
    for (const id of current.entities) delete tune().fx[String(id)];
    build(current);
  });
  const status = canvasText(panel, "status", "从下方选择技能，播放后可调整动作参数。", 0, height / 2 - 162, width - 38, 48, 21, canvasColors.muted);
  const measured = canvasText(panel, "timing", "", 0, height / 2 - 211, width - 38, 48, 21, canvasColors.accent);
  const scroll = canvasScroll(panel, "tuning_fields", 0, -114, width - 34, height - 264);
  for (const control of [replay, save, reset]) control.button.interactable = false;
  let current: CastInfo | undefined, shown = "", offset = 0;
  async function saveTune() {
    save.button.interactable = false;
    try {
      const result = await fetch("/tune/skill_tune.json", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify(pruned(tune(), { move: bases })),
      });
      status.string = result.ok ? "已保存到 pipeline/skill_tune.json" : "保存失败 " + result.status;
    } catch (error) {
      status.string = "保存失败 " + (error instanceof Error ? error.message : String(error));
    } finally {
      if (save.node.isValid) save.button.interactable = true;
    }
  }
  function title(text: string) {
    canvasText(scroll.content, "section_" + offset, text, (width - 34) / 2, -offset - 26, width - 48, 50, 23, canvasColors.accent);
    offset += 52;
  }
  function row(label: string, minimum: number, maximum: number, step: number, value: number, set: (v: number) => void) {
    const y = -offset - 32;
    canvasText(scroll.content, "label_" + offset, label, 85, y, 165, 52, 23);
    const field = canvasEdit(scroll.content, "value_" + offset, "", 421, y, 100, 50, { numeric: true, limit: 12 });
    const track = uiNode(scroll.content, "range_" + offset, 274, y, 158, 48);
    const rail = uiNode(track, "rail", 0, 0, 158, 6);
    solidSprite(rail, canvasColors.line);
    const handle = uiNode(track, "handle", 0, 0, 29, 40);
    const range = track.addComponent(Slider);
    range.handle = solidSprite(handle, canvasColors.accent);
    const update = (next: number, apply = true) => {
      if (!Number.isFinite(next)) return;
      if (apply) set(next);
      range.progress = Math.max(0, Math.min(1, (next - minimum) / (maximum - minimum)));
      field.string = String(next);
    };
    track.on("slide", () => update(Number((minimum + Math.round(range.progress * (maximum - minimum) / step) * step).toFixed(4))));
    field.node.on(EditBox.EventType.EDITING_DID_ENDED, () => {
      if (field.string.trim()) update(Number(field.string));
    });
    update(value, false);
    offset += 66;
  }
  function build(c: CastInfo) {
    current = c;
    const key = animKey(c.model, c.anim);
    bases[key] = c.base;
    heading.string = "技能 " + c.skill + "  " + key;
    for (const control of [replay, save, reset]) control.button.interactable = true;
    scroll.clear();
    offset = 0;
    title("动画速度（命中点随速度变化）");
    row("速度倍数", 0.3, 2.5, 0.05, speedOf(c.model, c.anim), v => { (tune().anim[key] ??= {}).speed = v; });
    title(c.hits.length ? "原始命中 " + c.hits.map(h => h.toFixed(2)).join("、") + " 秒" : "这个动画没有命中点");
    row("命中偏移(秒)", -1.5, 1.5, 0.01, hitShiftOf(c.model, c.anim), v => { (tune().anim[key] ??= {}).hit = v; });
    title("冲向目标和回位");
    const now = applyMove(c.base, c.model, c.anim);
    for (const k of MOVE_KEYS) {
      const [min, max, step, label] = MOVE_RANGE[k];
      row(label, Math.min(min, now[k]), Math.max(max, now[k]), step, Number(now[k].toFixed(3)), v => { (tune().move[key] ??= {})[k] = v; });
    }
    for (const id of c.entities) {
      title("特效 " + id);
      const t = tune().fx[String(id)] ?? {};
      const set = (f: "dx" | "dy" | "scale" | "delay") => (v: number) => { (tune().fx[String(id)] ??= {})[f] = v; };
      row("左右 dx", -300, 300, 1, t.dx ?? 0, set("dx"));
      row("上下 dy", -300, 300, 1, t.dy ?? 0, set("dy"));
      row("大小倍数", 0.2, 3, 0.05, t.scale ?? 1, set("scale"));
      row("延迟(秒)", 0, 2, 0.01, t.delay ?? 0, set("delay"));
    }
    scroll.resize(offset);
  }
  const timer = setInterval(() => {
    const c = scene.lastCast;
    if (!c) return;
    measured.string = c.landed.length ? "上次实际命中 " + c.landed.map(t => t.toFixed(2)).join("、") + " 秒" : "上次实际命中 · 尚未记录";
    const id = [c.skill, c.model, c.anim, c.hits.length].join("/");
    if (id !== shown) {
      shown = id;
      build(c);
    }
  }, 300);
  panel.once(Node.EventType.NODE_DESTROYED, () => clearInterval(timer));
}

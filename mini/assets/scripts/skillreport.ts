import { BlockInputEvents, Color, Graphics, HorizontalTextAlignment, Mask, Node } from "cc";
import type { BattleScene } from "./battlescene";
import type { BuffTable } from "./battlebuffs";
import { W, H } from "./design";
import { uiLabel, uiNode } from "./moduleui";
import type { Msg } from "./shared/proto/codec";
import { dragScroll } from "./widgets";

interface Target {
  pos: number;
  name: string;
  before: number;
  after: number;
  maxHP: number;
  damage: number;
  healing: number;
  hpLoss?: number;
  hpCost?: number;
  exchanged?: boolean;
  damageHits: number;
  misses: number;
  selected: boolean;
}
interface Statistics {
  totalDamage: number;
  totalHpLoss?: number;
  totalHealing: number;
  damagedTargets: number;
  hitPositions?: number[];
  livingOpponents?: number;
  rows: Target[];
}
export interface PassiveTrace {
  bid: number;
  name: string;
  description: string;
  triggered: boolean;
  events?: { event: string; pos: number; detail: string }[];
  checks?: { event: string; pos: number; detail: string }[];
  hpLossWith: number;
  hpLossWithout: number;
  statsWithout: CasterStats;
  statsWith: CasterStats;
  damageWithout: number;
  damageWith: number;
  takenWithout: number;
  takenWith: number;
}
export function castTargetsLabel(s: Statistics, hits = s.hitPositions) {
  if (!hits) return "";
  if (!hits.length) return s.livingOpponents === 0 ? "敌方已全部阵亡" : "命中对方 0 人";
  return "命中对方 " + hits.length + " 人（" + hits.join("、") + "号位）";
}

export interface SkillReport {
  snapshot?: string;
  stateHealth?: Record<number, number>;
  roundNumber?: number;
  caster?: CasterStats;
  casterAfter?: CasterStats;
  passives?: PassiveTrace[];
  opening: Msg;
  round: Msg;
  actions: Msg;
  map: number;
  name: string;
  sid: number;
  targets: number[];
  buffs: BuffTable;
  statistics?: Statistics;
  attribute?: { key: string; before: number; after: number };
}
export interface CasterStats {
  mitigation?: number;
  dodge?: number;
  critDamage?: number;
  hp: number;
  maxHp: number;
  attack: number;
  speed: number;
  defense: number;
  damageBonus: number;
  crit: number;
}

export async function playSkillReport(scene: BattleScene, r: SkillReport, active = () => true, onHits?: (hits: number[]) => void) {
  await scene.start(r.opening, r.map, {
    names: { [r.sid]: r.name },
    buffs: r.buffs,
    trainingPreview: true,
  });
  if (!active()) return;
  scene.show(true);
  const before = scene.health();
  const start = (r.round.skill_plays ?? []) as Msg[];
  const plays = (r.actions.skill_plays ?? []) as Msg[];
  await scene.prepare(plays);
  if (active() && start.length) await scene.playRoundStart(start);
  const openingBuffs = (r.round.round_buff ?? []) as Msg[];
  if (active() && openingBuffs.length) await scene.playRoundBuffs(openingBuffs);
  if (active()) {
    const arrived = new Set<number>();
    const ordered = r.statistics?.hitPositions ?? [];
    await scene.play(plays, onHits && ((skill, pos) => {
      if (skill !== r.sid || !ordered.includes(pos) || arrived.has(pos)) return;
      arrived.add(pos);
      onHits(ordered.filter(p => arrived.has(p)));
    }));
  }
  const closingBuffs = (r.actions.round_buff ?? []) as Msg[];
  if (active() && closingBuffs.length) await scene.playRoundBuffs(closingBuffs);
  if (!active()) return;
  const hp = scene.health();
  return {
    hp,
    damaged: Object.keys(hp)
      .map(Number)
      .filter((pos) => hp[pos] < before[pos]),
  };
}

const paper = new Color(49, 33, 25, 251),
  gold = new Color(244, 209, 143),
  cream = new Color(255, 242, 223);
const number = new Intl.NumberFormat("zh-CN");
function plate(parent: Node, name: string, x: number, y: number, w: number, h: number) {
  const n = uiNode(parent, name, x, y, w, h);
  const g = n.addComponent(Graphics);
  g.fillColor = paper;
  g.strokeColor = gold;
  g.lineWidth = 2;
  g.roundRect(-w / 2, -h / 2, w, h, 9);
  g.fill();
  g.stroke();
  return n;
}

// The readout sits above the battlefield. Opening it keeps the last cast and the fighters' HP on screen.
export function buildSkillDamagePanel(parent: Node, onOpen?: (open: boolean) => void) {
  const toggle = plate(parent, "skill_damage_stats", 0, H / 2 - 209, 340, 66);
  toggle.active = false;
  const summary = uiLabel(toggle, "summary", "", 0, 0, 322, 54, 25, gold);
  const overlay = uiNode(parent, "skill_damage_details", 0, 0, W, H);
  overlay.active = false;
  overlay.addComponent(BlockInputEvents);
  const dim = overlay.addComponent(Graphics);
  dim.fillColor = new Color(12, 8, 5, 145);
  dim.rect(-W / 2, -H / 2, W, H);
  dim.fill();
  let result: Statistics | undefined;
  let sheet: Node | undefined;
  function hide() {
    result = undefined;
    if (overlay.active) onOpen?.(false);
    toggle.active = overlay.active = false;
    if (sheet) {
      sheet.removeFromParent();
      sheet.destroy();
      sheet = undefined;
    }
  }
  const close = () => {
    overlay.active = false;
    onOpen?.(false);
  };
  overlay.on(Node.EventType.TOUCH_END, close);
  const open = () => {
    if (!result) return;
    overlay.active = true;
    onOpen?.(true);
    if (sheet) return;
    const lineH = 65,
      viewH = Math.max(75, Math.min(8, result.rows.length) * lineH);
    const height = viewH + 210,
      top = height / 2;
    sheet = plate(overlay, "report", 0, 0, 642, height);
    sheet.addComponent(BlockInputEvents);
    uiLabel(sheet, "title", "伤害统计", -185, top - 45, 218, 56, 33, gold).horizontalAlign =
      HorizontalTextAlignment.LEFT;
    const done = plate(sheet, "close", 236, top - 44, 120, 56);
    uiLabel(done, "label", "返回", 0, 0, 110, 52, 25, cream);
    done.on(Node.EventType.TOUCH_END, close);
    const totals =
      "技能伤害 " +
      number.format(result.totalDamage) +
      "  ·  实际扣血 " +
      number.format(result.totalHpLoss ?? result.totalDamage) +
      "\n" +
      result.damagedTargets +
      " 个目标受伤" +
      (result.totalHealing ? "  ·  治疗 " + number.format(result.totalHealing) : "");
    uiLabel(sheet, "totals", totals, 0, top - 105, 594, 60, 22, cream).horizontalAlign = HorizontalTextAlignment.LEFT;
    const columns = [
      { x: -196, w: 203, title: "目标" },
      { x: -10, w: 134, title: "技能伤害" },
      { x: 178, w: 225, title: "生命变化" },
    ];
    for (const col of columns) uiLabel(sheet, "column", col.title, col.x, top - 159, col.w, 37, 22, gold);
    const list = uiNode(sheet, "targets", 0, top - 183 - viewH / 2, 596, viewH);
    list.addComponent(Mask).type = Mask.Type.GRAPHICS_RECT;
    const content = uiNode(list, "rows", 0, 0, 596, viewH);
    dragScroll(list, content, "y").range(0, Math.max(0, result.rows.length * lineH - viewH));
    if (!result.rows.length) uiLabel(content, "empty", "本次没有目标受到技能效果", 0, 0, 570, 56, 24, cream);
    for (let i = 0; i < result.rows.length; i++) {
      const row = result.rows[i],
        y = viewH / 2 - (i + 0.5) * lineH;
      const state = row.exchanged ? "换血" :
        row.after === 0
          ? "已阵亡"
          : row.hpCost
            ? "消耗 " + number.format(row.hpCost)
            : row.healing
              ? "治疗 +" + number.format(row.healing)
              : row.damageHits
                ? row.damageHits + " 段伤害"
                : row.misses
                  ? "未命中"
                  : row.selected
                    ? "已选中"
                    : "未选中";
      const health =
        number.format(row.before) +
        " → " +
        number.format(row.after) +
        (row.hpLoss ? "\n扣血 " + number.format(row.hpLoss) : "");
      const values = [row.pos + " 号位 · " + row.name, number.format(row.damage) + "\n" + state, health];
      columns.forEach((col, j) =>
        uiLabel(content, "target_" + row.pos + "_" + j, values[j], col.x, y, col.w, lineH - 3, 22, cream),
      );
    }
  };
  toggle.on(Node.EventType.TOUCH_END, open);
  return {
    hide,
    open,
    show(stats?: Statistics) {
      hide();
      if (!stats) return;
      result = stats;
      summary.string = "伤害统计  ·  " + number.format(stats.totalDamage);
      toggle.active = true;
    },
  };
}

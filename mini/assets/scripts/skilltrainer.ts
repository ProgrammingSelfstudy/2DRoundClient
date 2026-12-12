// The same training controls drive a draft sent by the admin and a published hero skill in the game.
import { Node, UITransform } from "cc";
import { hasFile } from "./cdn";
import { canvasButton, canvasChoice, canvasColors, canvasModal, canvasPanel, canvasRows, canvasScroll, canvasText } from "./canvasui";
import { H, W } from "./design";
import { uiImage, uiNode } from "./moduleui";
import { castTargetsLabel } from "./skillreport";
import type { CasterStats, PassiveTrace, SkillReport } from "./skillreport";

export interface TrainingOptions {
  team?: import("./teampreview").TeamAction;
  interactive?: boolean;
  event?: string;
  snapshot?: string;
  targetStatus?: string;
  targetCareer?: number;
  allyCamp?: number;
  enemyDefense?: number;
  hitPercent?: number;
  targetCount: number;
  attribute: string;
  bonus: number;
  health: Record<number, number>;
  passives: number[];
  casterMaxHp: number;
}
export interface TrainingSkill {
  id: number;
  name: string;
  icon?: string;
  passive?: boolean;
  description?: string;
}
interface Actions {
  estimate(id: number, options: TrainingOptions): Promise<SkillReport | null>;
  cast(id: number, report: SkillReport | null, onHits?: (hits: number[]) => void): Promise<Record<number, number> | undefined>;
  reset(report: SkillReport | null): Promise<void>;
  openTeam?(): void;
  openReport(): void;
}
const attrs: Record<string, string> = {
  atk: "攻击力",
  def: "防御力",
  speed: "速度",
};
const fmt = (n: number) => n.toLocaleString("zh-CN");

export function skillTrainer(parent: Node, skills: TrainingSkill[], initial: number, actions: Actions, palette: boolean) {
  const root = uiNode(parent, "skill_training", 0, 0, W, H);
  const top = canvasPanel(root, "training_header", 658, 142, 0, H / 2 - (palette ? 83 : 252));
  const settings = canvasModal(root, "training_settings", 650, 900);
  const { panel } = settings;
  canvasText(panel, "heading", "训练设置", -53, 399, 478, 56, 32);
  canvasButton(panel, "close", "返回", 247, 399, 96, 52, () => settings.show(false));
  const summary = canvasText(top, "battle_status", "", -222, -51, 186, 38, 24, canvasColors.accent);
  const damage = canvasText(top, "damage_total", "", -8, -51, 225, 38, 24);
  const hpLoss = canvasText(top, "hp_loss", "", 208, -51, 210, 38, 24);
  for (const label of [summary, damage, hpLoss]) label.enableWrapText = false;
  function showResult(result?: SkillReport["statistics"]) {
    summary.string = result ? castTargetsLabel(result) || (result.damagedTargets + " 人受伤") : "";
    damage.string = result ? "伤害 " + fmt(result.totalDamage) : "";
    hpLoss.string = result ? "扣血 " + fmt(result.totalHpLoss ?? result.totalDamage) : "";
    reportButton.node.active = !!result;
  }
  const output = canvasText(panel, "estimate", "", 0, 183, 602, 86, 25, canvasColors.muted);
  const caster = canvasText(top, "caster", "", 0, -15, 616, 46, 23);
  const note = canvasText(panel, "note", "", 0, 128, 602, 38, 22, canvasColors.accent);
  const stats = canvasButton(top, "settings", "训练设置", -216, 36, 186, 52, () => settings.show(true));
  const teamButton = canvasButton(top, "team", "组队试战", 30, 36, 158, 52, () => actions.openTeam?.());
  const reportButton = canvasButton(top, "report", "伤害统计", 230, 36, 154, 52, actions.openReport);
  teamButton.node.active = !!actions.openTeam;
  reportButton.node.active = false;
  const trace = canvasScroll(panel, "passive_history", 0, -322, 602, 220);
  const pickHistory = canvasChoice(panel, root, "history_round", "被动结算记录", 0, -164, 596, 53,
    value => renderTrace(Number(value)));
  pickHistory.node.active = false;
  const positions: Record<string, [string, number, number]> = {
    target: ["攻击人数", -152, 324], attr: ["施法者属性", 152, 324], bonus: ["属性加成", -152, 259],
    event: ["战斗事件", -152, 70], strength: ["减伤前伤害", 152, 70],
    condition: ["敌方状态", -152, 9], career: ["敌方职业", 152, 9],
    camp: ["我方阵营", -152, -52], armor: ["敌方防御", 152, -52],
  };
  const choose = (key: string, choices: [string, string][], update = true) => {
    const [caption, x, y] = positions[key];
    const picker = canvasChoice(panel, root, key, caption, x, y, 286, 54, () => { if (update) refresh(); });
    picker.setChoices(choices.map(([value, label]) => ({ value, label })));
    return picker;
  };
  const target = choose("target", [["0", "技能默认"], ...Array.from({ length: 9 }, (_, index): [string, string] => [String(index + 1), (index + 1) + " 人"])]);
  const attr = choose("attr", Object.entries(attrs));
  const bonus = choose("bonus", [0, 10, 25, 50, 100, 200, 500, 1000].map(value => [String(value), "+" + value + "%"]));
  const event = choose("event", [
    ["round", "下一回合"],
    ["incoming", "敌方攻击我"],
    ["allyAct", "队友攻击"],
    ["allyHit", "敌方攻击队友"],
    ["allyCrit", "队友暴击"],
    ["controlSelf", "我方英雄受控"],
    ["allyControl", "队友受控"],
    ["allySpeed", "队友获得加速"],
    ["allyDebuff", "我方受到中毒"],
    ["enemyBuff", "敌方获得增益"],
    ["enemyAct", "敌方施放法术"],
    ["selfDot", "我方受到持续伤害"],
    ["foeDot", "敌方受到出血伤害"],
    ["healAlly", "我方施放治疗"],
    ["heroCrit", "我方打出暴击"],
  ], false);
  const strength = choose("strength", [
    ["30", "生命上限的 30%"],
    ["10", "10%"],
    ["50", "50%"],
    ["75", "75%"],
    ["100", "100%"],
    ["200", "200%"],
  ], false);
  const condition = choose("condition", [
    ["", "无预设"],
    ...[
      "出血",
      "大出血",
      "迟缓",
      "魅惑",
      "空间撕裂",
      "黑暗印记",
      "缓伤",
      "年糕附着",
      "灼烧",
      "高压",
      "低压",
      "弹簧阻击",
    ].map((v): [string, string] => [v, v]),
  ]);
  const career = choose("career", [
    ["0", "木桩默认"],
    ["2", "法师"],
    ["3", "战士"],
    ["4", "坦克"],
    ["5", "辅助"],
  ]);
  const armor = choose("armor", [
    ["0", "0"],
    ["150", "150"],
    ["600", "600"],
    ["1200", "1,200"],
  ]);
  const camp = choose("camp", [
    ["0", "与英雄相同"],
    ["1", "海贼新星"],
    ["2", "草帽联盟"],
    ["3", "强者"],
    ["4", "海军"],
    ["5", "五皇团"],
    ["7", "传奇"],
  ]);
  const history: { round: number; action: string; passives: PassiveTrace[] }[] = [];
  let hasActed = false;
  let snapshot = "";
  let round = 1;
  let selected =
    skills.find((s) => s.id === initial && !s.passive)?.id ?? skills.find((s) => !s.passive)?.id ?? initial;
  let busy = false,
    disposed = false,
    version = 0,
    casterMaxHp = 0;
  let passives: number[] = [];
  const paletteButtons: { control: ReturnType<typeof canvasButton>; skill: TrainingSkill }[] = [];
  const simulate = canvasButton(panel, "simulate", "执行事件", -152, -108, 286, 50,
    () => { void cast(selected, event.value); });
  const reset = canvasButton(panel, "reset", "重置战场", 152, 259, 286, 54, () => { void resetBattle(); });
  const editable = [stats, teamButton, reportButton, target, attr, bonus, condition, career, camp, armor, event, strength, simulate, reset];
  let health: Record<number, number> = {};
  let cached: { key: string; report: Promise<SkillReport | null> } | undefined;
  const options = (eventName = "cast"): TrainingOptions => ({
    snapshot,
    event: eventName,
    interactive: true,
    hitPercent: Number(strength.value),
    targetStatus: condition.value,
    targetCareer: Number(career.value),
    enemyDefense: Number(armor.value),
    allyCamp: Number(camp.value),
    targetCount: Number(target.value),
    attribute: attr.value,
    bonus: Number(bonus.value),
    health,
    passives,
    casterMaxHp,
  });
  function get(id: number, eventName = "cast") {
    const opt = options(eventName),
      key = JSON.stringify([id, opt]);
    if (cached?.key === key) return cached.report;
    const report = actions.estimate(id, opt);
    cached = { key, report };
    report.catch(() => {
      if (cached?.key === key) cached = undefined;
    });
    return report;
  }
  function showCaster(c?: CasterStats) {
    if (!c) return;
    const values = [
      "第 " + round + " 回合",
      "生命 " + fmt(c.hp) + " / " + fmt(c.maxHp),
      "攻击力 " + fmt(c.attack),
      "防御力 " + fmt(c.defense),
      "速度 " + fmt(c.speed),
    ];
    if (c.damageBonus) values.push("伤害加成 +" + c.damageBonus + "%");
    caster.string = values.join("  ·  ");
  }
  function showEstimate(r: SkillReport | null) {
    showCaster(r?.caster);
    if (!r?.statistics) {
      output.string = "暂无数值战报";
      return;
    }
    const stat = r.attribute,
      s = r.statistics;
    const enemies = s.rows.filter((row) => row.pos >= 10);
    if (enemies.length && enemies.every((row) => row.before === 0)) {
      output.string = "敌方已全部阵亡，可重置战场。";
      return;
    }
    output.string =
      (stat && stat.before !== stat.after
        ? attrs[stat.key] + " " + fmt(stat.before) + " → " + fmt(stat.after) + " · "
        : "") +
      "下次「" +
      r.name +
      "」预计伤害 " +
      fmt(s.totalDamage) +
      " · 预计扣血 " +
      fmt(s.totalHpLoss ?? s.totalDamage) +
      " · " +
      s.damagedTargets +
      " 个目标受伤";
  }
  function refresh() {
    const v = ++version;
    output.string = "正在试算…";
    void get(selected).then(
      (r) => {
        if (!disposed && v === version) showEstimate(r);
      },
      () => {
        if (!disposed && v === version) output.string = "试算失败，点技能可重试";
      },
    );
  }
  function setBusy(value: boolean) {
    busy = value;
    for (const control of editable) control.button.interactable = !value;
    for (const { control } of paletteButtons) control.button.interactable = !value;
  }
  function markSkills() {
    for (const { control, skill } of paletteButtons) {
      const active = skill.passive ? passives.includes(skill.id) : selected === skill.id;
      control.label.color = active ? canvasColors.accent : canvasColors.ink;
    }
  }
  const changes = (p: PassiveTrace) => {
    if (!p.statsWithout || !p.statsWith) return [];
    const rows: string[] = [];
    const line = (label: string, a: number, b: number, suffix = "") => {
      const delta = b - a;
      rows.push(
        label +
          " " +
          fmt(a) +
          suffix +
          " → " +
          fmt(b) +
          suffix +
          "（" +
          (delta >= 0 ? "+" : "") +
          fmt(delta) +
          suffix +
          "）",
      );
    };
    for (const [k, label, div, suffix] of [
      ["hp", "当前生命", 1, ""],
      ["maxHp", "生命上限", 1, ""],
      ["attack", "攻击力", 1, ""],
      ["speed", "速度", 1, ""],
      ["defense", "防御力", 1, ""],
      ["crit", "暴击率", 10, "%"],
      ["damageBonus", "伤害加成", 1, "%"],
      ["mitigation", "免伤", 1, "%"],
      ["dodge", "闪避", 1, "%"],
      ["critDamage", "暴击伤害", 10, "%"],
    ] as const) {
      const a = p.statsWithout[k],
        b = p.statsWith[k];
      if (a !== undefined && b !== undefined && a !== b) line(label, a / div, b / div, suffix);
    }
    if (p.damageWithout || p.damageWith || (!p.takenWithout && !p.takenWith))
      line("对敌伤害", p.damageWithout, p.damageWith);
    if (p.takenWithout || p.takenWith) {
      line("我方受伤", p.takenWithout, p.takenWith);
      line("我方扣血", p.hpLossWithout, p.hpLossWith);
    }
    return rows;
  };
  function record(r: SkillReport, action: string) {
    if (r.passives?.length) {
      history.unshift({
        round: r.roundNumber ?? round,
        action,
        passives: r.passives,
      });
      history.splice(8);
    }
    renderTrace(0);
  }
  function renderTrace(index: number) {
    pickHistory.node.active = history.length > 0;
    pickHistory.setChoices(history.map((item, i) => ({
      value: String(i), label: (i === 0 ? "最近 · " : "") + "第 " + item.round + " 回合 · " + item.action,
    })), String(index));
    const item = history[index];
    if (!item) {
      trace.clear();
      trace.resize(0);
      return;
    }
    const lines: { text: string; heading?: boolean }[] = [];
    for (const passive of item.passives) {
      lines.push({ heading: true, text: passive.name + " · " +
        (passive.events?.length ? "已触发" : passive.triggered ? "持续生效" : "未触发") });
      for (const event of [...(passive.events ?? []), ...(passive.checks ?? [])]) {
        lines.push({ text: event.event + " · " + event.pos + "号位 · " + event.detail });
      }
      if (!passive.triggered) lines.push({ text: passive.description });
      const delta = changes(passive);
      if (delta.length) lines.push({ text: "关闭 → 启用　" + delta.join(" · ") });
    }
    canvasRows(trace, lines);
  }
  function adopt(r: SkillReport) {
    snapshot = r.snapshot ?? "";
    round = r.roundNumber ?? round;
    if (r.stateHealth) health = { ...r.stateHealth };
    if (r.casterAfter) {
      casterMaxHp = r.casterAfter.maxHp;
      showCaster(r.casterAfter);
    }
    cached = undefined;
  }
  async function togglePassive(skill: TrainingSkill) {
    const previous = passives,
      enabled = !previous.includes(skill.id);
    passives = enabled ? [...previous, skill.id] : previous.filter((id) => id !== skill.id);
    try {
      const r = await get(selected, "equip");
      if (disposed) return;
      if (!r?.casterAfter) throw new Error("未取得被动结算，请重试");
      const played = !!(r.actions.skill_plays as unknown[])?.length;
      if (played) await actions.cast(selected, r);
      else await actions.reset(r);
      if (disposed) return;
      adopt(r);
      markSkills();
      settings.show(true);
      showResult(played ? r.statistics : undefined);
      note.string = (enabled ? "已启用" : "已关闭") + "「" + skill.name + "」";
      if (
        enabled &&
        hasActed &&
        /战斗开始|进入战斗|开局|开场/.test(
          skill.description ?? r.passives?.find((p) => p.bid === skill.id)?.description ?? "",
        )
      ) {
        note.string += " · 重置战场可测试开场效果";
      }
      record(r, "切换被动");
      refresh();
    } catch (e) {
      passives = previous;
      throw e;
    }
  }
  async function cast(id: number, eventName = "cast") {
    if (disposed || busy) return;
    ++version;
    setBusy(true);
    try {
      const skill = skills.find((s) => s.id === id);
      if (skill?.passive) {
        await togglePassive(skill);
        return;
      }
      selected = id;
      markSkills();
      const r = await get(id, eventName);
      if (disposed) return;
      showEstimate(r);
      if (eventName === "cast") {
        settings.show(false);
        showResult();
        summary.string = "释放中";
      }
      const next = await actions.cast(id, r, hits => {
        if (!disposed && eventName === "cast" && r?.statistics) summary.string = castTargetsLabel(r.statistics, hits);
      });
      if (disposed) return;
      if (next) health = { ...health, ...next };
      if (r?.casterAfter) {
        casterMaxHp = r.casterAfter.maxHp;
        showCaster(r.casterAfter);
      }
      if (r) {
        adopt(r);
        hasActed = true;
        record(r, r.name);
        note.string = "";
      }
      showResult(r?.statistics);
      cached = undefined;
      refresh();
    } catch (e) {
      if (!disposed) {
        settings.show(true);
        output.string = "释放失败：" + (e instanceof Error ? e.message : String(e));
      }
    } finally {
      if (!disposed) setBusy(false);
    }
  }
  if (palette && skills.length) {
    const rows = Math.ceil(skills.length / 4);
    const rowHeight = 66;
    const height = Math.min(250, rows * rowHeight) + 18;
    const bar = canvasPanel(root, "training_skills", 658, height, 0, -H / 2 + height / 2 + 20);
    const list = canvasScroll(bar, "skills", 0, 0, 638, height - 18);
    skills.forEach((skill, index) => {
      const control = canvasButton(list.content, "skill_" + skill.id, skill.name, 81 + (index % 4) * 159,
        -(Math.floor(index / 4) + 0.5) * rowHeight, 150, 60, () => { if (list.moved() < 12) void cast(skill.id); });
      const path = "icons/skill/" + skill.icon + ".webp";
      if (skill.icon && hasFile(path)) {
        void uiImage(control.node, "icon", "", path, -53, 0, 34, 34).then(icon => {
          if (!control.node.isValid) { icon.destroy(); return; }
          control.label.node.setPosition(17, 0, 0);
          control.label.node.getComponent(UITransform)!.setContentSize(102, 49);
        }).catch(() => {});
      }
      paletteButtons.push({ control, skill });
    });
    list.resize(rows * rowHeight);
    markSkills();
  }
  async function resetBattle() {
    if (busy) return;
    ++version;
    setBusy(true);
    health = {};
    cached = undefined;
    casterMaxHp = 0;
    snapshot = "";
    round = 1;
    history.length = 0;
    hasActed = false;
    renderTrace(0);
    note.string = "";
    showResult();
    markSkills();
    try {
      const r = await get(selected, "equip");
      if (!disposed) {
        const played = !!(r?.actions.skill_plays as unknown[])?.length;
        if (played) await actions.cast(selected, r);
        else await actions.reset(r);
        if (r) {
          adopt(r);
          record(r, "战斗开始");
        }
        showResult(played ? r?.statistics : undefined);
        refresh();
      }
    } catch {
      if (!disposed) output.string = "重置失败，请重试";
    } finally {
      if (!disposed) setBusy(false);
    }
  }
  const dispose = () => {
    disposed = true;
    version++;
  };
  root.once(Node.EventType.NODE_DESTROYED, dispose);
  refresh();
  return {
    cast,
    show(visible: boolean) {
      root.active = visible;
    },
    destroy() {
      dispose();
      root.destroy();
    },
  };
}

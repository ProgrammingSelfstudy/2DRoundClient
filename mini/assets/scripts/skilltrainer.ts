// The same training controls drive a draft sent by the admin and a published hero skill in the game.
import { fileUrl, hasFile } from "./cdn";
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

export function skillTrainer(skills: TrainingSkill[], initial: number, actions: Actions, palette: boolean) {
  const root = document.createElement("section");
  root.className = "skill-training" + (palette ? " standalone" : "");
  root.setAttribute("aria-label", "技能训练场");
  root.innerHTML = `<style>
.skill-training{position:fixed;z-index:5;top:20%;left:50%;transform:translateX(-50%);width:min(calc(100% - 16px),520px,55vh);font:14px/1.4 system-ui,sans-serif;color:#fff2de;pointer-events:none;font-variant-numeric:tabular-nums;text-align:left}
.skill-training.standalone{top:max(8px,env(safe-area-inset-top));}
.skill-training details,.skill-training .palette{pointer-events:auto;background:#34251df5;border:1px solid #bb965d;border-radius:6px;padding:7px 10px;box-sizing:border-box}
.skill-training summary{display:list-item;cursor:pointer;color:#ffe0a1;font-weight:650;min-height:26px;line-height:26px}
.skill-training .inputs{display:flex;flex-wrap:wrap;gap:8px;padding:6px 0;align-items:end}
.skill-training label{display:grid;gap:2px;font-size:12px}.skill-training select,.skill-training button{color:#fff2de;background:#50392a;border:1px solid #ad8c60;border-radius:4px;min-height:36px;padding:3px 6px;font:inherit;touch-action:manipulation}
.skill-training button:disabled,.skill-training select:disabled{opacity:.62}.skill-training output{display:block;color:#ffe6bb;font-size:13px;overflow-wrap:anywhere}
.skill-training .palette{position:fixed;top:calc(100dvh - 90px - env(safe-area-inset-bottom,0px));left:0;right:0;display:flex;gap:5px;overflow-x:auto;padding:6px}
.skill-training .palette button{flex:1 0 54px;max-width:130px;display:grid;justify-items:center;align-content:center;font-size:12px;line-height:1.2;min-height:59px}
.skill-training .palette button[aria-pressed=true]{border-color:#ffe0a1;background:#765132}.skill-training img{width:28px;height:28px;object-fit:contain}
.skill-training :focus-visible{outline:2px solid #ffe0a1;outline-offset:2px}
.skill-training .caster{display:flex;flex-wrap:wrap;gap:2px 14px;padding:7px 10px;background:#34251df5;border:1px solid #bb965d;border-radius:6px;color:#fff2de;font-size:13px;font-weight:600}
.skill-training .note{white-space:pre-line;max-height:15vh;overflow:auto;font-size:13px;color:#ffdb94;margin:4px 0 0}.skill-training .note:empty,.skill-training .caster:empty{display:none}
.skill-training .caster-line{display:flex;align-items:stretch}.skill-training .caster{flex:1}.skill-training .last-report{pointer-events:auto;white-space:nowrap;font-size:13px}
.skill-training details[open]{max-height:45dvh;overflow:auto;overscroll-behavior:contain}.skill-training .conditions{margin-top:5px}.skill-training .conditions[open]{max-height:none;overflow:visible}
.skill-training .trace{margin-top:5px;border-top:1px solid #796045;padding:5px 0 0}.skill-training .trace:empty{display:none}.skill-training .trace p{margin:3px 0;line-height:1.4;overflow-wrap:anywhere}.skill-training .trace b{color:#ffe0a1}.skill-training .trace .entry{display:block;padding-bottom:4px}
.skill-training .trace small{display:block;font-size:12px;color:#e0ccb1}.skill-training .trace .applied{color:#ffe8ab}.skill-training .trace .pending{color:#d8c9b9}.skill-training .trace .comparison{margin-top:4px;color:#ffe5b3}.skill-training select.history{width:100%;font-weight:600;min-height:32px}
</style><div class="caster-line"><div class="caster" aria-label="施法者属性" aria-live="polite"></div><button class="team-entry" type="button">组队试战</button><button class="last-report" type="button" hidden>伤害统计</button></div><details><summary>训练设置</summary><div class="inputs">
<label>攻击人数<select name="targetCount"></select></label><label>施法者属性<select name="attribute"></select></label>
<label>属性加成<select name="bonus"></select></label><button type="button" class="reset">重置战场</button></div>
<output aria-live="polite"></output><div class="note" role="status"></div>
<div class="trace" aria-label="被动结算记录" aria-live="polite"></div>
<details class="conditions"><summary>测试触发条件</summary><div class="inputs">
<label>战斗事件<select name="event"></select></label><label>减伤前伤害<select name="strength"></select></label>
<button type="button" class="simulate">执行事件</button></div><div class="inputs">
<label>敌方状态<select name="condition"></select></label><label>敌方职业<select name="career"></select></label>
<label>敌方防御<select name="armor"></select></label><label>队友阵营<select name="camp"></select></label></div></details></details>`;
  const details = root.querySelector("details")!,
    summary = root.querySelector("summary")!,
    output = root.querySelector("output")!;
  const target = root.querySelector<HTMLSelectElement>("[name=targetCount]")!,
    attr = root.querySelector<HTMLSelectElement>("[name=attribute]")!,
    bonus = root.querySelector<HTMLSelectElement>("[name=bonus]")!;
  const choose = (key: string, choices: [string, string][]) => {
    const el = root.querySelector<HTMLSelectElement>('[name="' + key + '"]')!;
    choices.forEach(([id, label]) => el.add(new Option(label, id)));
    return el;
  };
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
  ]);
  const strength = choose("strength", [
    ["30", "生命上限的 30%"],
    ["10", "10%"],
    ["50", "50%"],
    ["75", "75%"],
    ["100", "100%"],
    ["200", "200%"],
  ]);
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
  const trace = root.querySelector<HTMLElement>(".trace")!;
  const history: { round: number; action: string; passives: PassiveTrace[] }[] = [];
  let hasActed = false;
  let snapshot = "";
  let round = 1;
  target.add(new Option("技能默认", "0"));
  for (let i = 1; i <= 9; i++) target.add(new Option(i + " 人", String(i)));
  for (const [key, name] of Object.entries(attrs)) attr.add(new Option(name, key));
  for (const value of [0, 10, 25, 50, 100, 200, 500, 1000]) bonus.add(new Option("+" + value + "%", String(value)));
  document.body.appendChild(root);
  let selected =
    skills.find((s) => s.id === initial && !s.passive)?.id ?? skills.find((s) => !s.passive)?.id ?? initial;
  let busy = false,
    disposed = false,
    version = 0,
    casterMaxHp = 0;
  let passives: number[] = [];
  const caster = root.querySelector<HTMLElement>(".caster")!,
    note = root.querySelector<HTMLElement>(".note")!;
  const teamButton = root.querySelector<HTMLButtonElement>(".team-entry")!;
  teamButton.hidden = !actions.openTeam;
  teamButton.onclick = () => { if (!busy) actions.openTeam?.(); };
  const reportButton = root.querySelector<HTMLButtonElement>(".last-report")!;
  reportButton.onclick = actions.openReport;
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
    caster.replaceChildren(
      ...values.map((value) => {
        const el = document.createElement("span");
        el.textContent = value;
        return el;
      }),
    );
  }
  function showEstimate(r: SkillReport | null) {
    showCaster(r?.caster);
    if (!r?.statistics) {
      output.textContent = "暂无数值战报";
      return;
    }
    const stat = r.attribute,
      s = r.statistics;
    const enemies = s.rows.filter((row) => row.pos >= 10);
    if (enemies.length && enemies.every((row) => row.before === 0)) {
      output.textContent = "敌方已全部阵亡，可重置战场。";
      return;
    }
    output.textContent =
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
    output.textContent = "正在试算…";
    void get(selected).then(
      (r) => {
        if (!disposed && v === version) showEstimate(r);
      },
      () => {
        if (!disposed && v === version) output.textContent = "试算失败，点技能可重试";
      },
    );
  }
  function setBusy(value: boolean) {
    busy = value;
    for (const el of Array.from(root.querySelectorAll<HTMLButtonElement | HTMLSelectElement>("button,select")))
      el.disabled = value;
  }
  function markSkills() {
    for (const el of Array.from(root.querySelectorAll<HTMLButtonElement>("[data-skill]"))) {
      const id = Number(el.dataset.skill);
      el.setAttribute(
        "aria-pressed",
        String(skills.find((s) => s.id === id)?.passive ? passives.includes(id) : selected === id),
      );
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
    trace.replaceChildren();
    const item = history[index];
    if (!item) return;
    const title = document.createElement("b");
    if (history.length === 1) {
      title.textContent = "第 " + item.round + " 回合 · " + item.action;
      trace.appendChild(title);
    } else {
      const replay = document.createElement("select");
      replay.className = "history";
      replay.setAttribute("aria-label", "被动结算记录");
      history.forEach((h, i) =>
        replay.add(new Option((i === 0 ? "最近 · " : "") + "第 " + h.round + " 回合 · " + h.action, String(i))),
      );
      replay.value = String(index);
      replay.onchange = () => renderTrace(Number(replay.value));
      trace.appendChild(replay);
    }
    for (const p of item.passives) {
      const el = document.createElement("div");
      el.className = "entry";
      const title = document.createElement("p");
      title.className = p.triggered ? "applied" : "pending";
      title.textContent = p.name + " · " + (p.events?.length ? "已触发" : p.triggered ? "持续生效" : "未触发");
      el.appendChild(title);
      const events = [...(p.events ?? []), ...(p.checks ?? [])];
      for (const e of events) {
        const row = document.createElement("small");
        row.textContent = e.event + " · " + e.pos + "号位 · " + e.detail;
        el.appendChild(row);
      }
      if (!p.triggered) {
        const reason = document.createElement("small");
        reason.textContent = p.description;
        el.appendChild(reason);
      }
      const delta = document.createElement("small");
      delta.className = "comparison";
      delta.textContent = "关闭 → 启用　" + changes(p).join(" · ");
      el.appendChild(delta);
      trace.appendChild(el);
    }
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
      if ((r.actions.skill_plays as unknown[])?.length) await actions.cast(selected, r);
      else await actions.reset(r);
      if (disposed) return;
      adopt(r);
      markSkills();
      details.open = true;
      reportButton.hidden = true;
      note.textContent = (enabled ? "已启用" : "已关闭") + "「" + skill.name + "」";
      if (
        enabled &&
        hasActed &&
        /战斗开始|进入战斗|开局|开场/.test(
          skill.description ?? r.passives?.find((p) => p.bid === skill.id)?.description ?? "",
        )
      ) {
        note.textContent += " · 重置战场可测试开场效果";
      }
      summary.textContent = "训练设置";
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
        details.open = false;
        summary.textContent = "正在释放「" + (r?.name ?? skill?.name ?? "") + "」";
      }
      const next = await actions.cast(id, r, hits => {
        if (!disposed && eventName === "cast" && r?.statistics) summary.textContent = r.name + " · " + castTargetsLabel(r.statistics, hits);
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
        note.textContent = "";
      }
      const stats = r?.statistics;
      reportButton.hidden = !stats;
      summary.textContent = stats
        ? "训练设置 · " + (eventName === "cast" ? castTargetsLabel(stats) + " · " : "") + "本次伤害 " + fmt(stats.totalDamage) + " · 扣血 " + fmt(stats.totalHpLoss ?? stats.totalDamage)
        : "训练设置";
      cached = undefined;
      refresh();
    } catch (e) {
      if (!disposed) {
        details.open = true;
        output.textContent = "释放失败：" + (e instanceof Error ? e.message : String(e));
      }
    } finally {
      if (!disposed) setBusy(false);
    }
  }
  if (palette) {
    details.open = true;
    const bar = document.createElement("nav");
    bar.className = "palette";
    bar.setAttribute("aria-label", "点击释放技能");
    for (const skill of skills) {
      const b = document.createElement("button");
      b.type = "button";
      b.dataset.skill = String(skill.id);
      b.setAttribute("aria-label", (skill.passive ? "切换被动" : "释放") + skill.name);
      b.setAttribute("aria-pressed", String(skill.id === selected && !skill.passive));
      const path = "icons/skill/" + skill.icon + ".webp";
      if (skill.icon && hasFile(path)) {
        const img = document.createElement("img");
        img.alt = "";
        img.src = fileUrl(path);
        b.appendChild(img);
      }
      b.appendChild(document.createTextNode(skill.name));
      b.onclick = () => {
        void cast(skill.id);
      };
      bar.appendChild(b);
    }
    root.appendChild(bar);
  }
  for (const el of [target, attr, bonus, condition, career, camp, armor]) el.onchange = refresh;
  root.querySelector<HTMLButtonElement>(".simulate")!.onclick = () => {
    void cast(selected, event.value);
  };
  root.querySelector<HTMLButtonElement>(".reset")!.onclick = async () => {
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
    trace.replaceChildren();
    note.textContent = "";
    reportButton.hidden = true;
    markSkills();
    try {
      const r = await get(selected, "equip");
      if (!disposed) {
        if (r && (r.actions.skill_plays as unknown[])?.length) await actions.cast(selected, r);
        else await actions.reset(r);
        if (r) {
          adopt(r);
          record(r, "战斗开始");
        }
        summary.textContent = "训练设置";
        refresh();
      }
    } catch {
      if (!disposed) output.textContent = "重置失败，请重试";
    } finally {
      if (!disposed) setBusy(false);
    }
  };
  refresh();
  return {
    cast,
    show(visible: boolean) {
      root.hidden = !visible;
    },
    destroy() {
      disposed = true;
      version++;
      root.remove();
    },
  };
}

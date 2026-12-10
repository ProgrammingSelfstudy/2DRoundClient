import type { BattleScene } from "./battlescene";
import { castTargetsLabel, playSkillReport, type CasterStats, type SkillReport } from "./skillreport";
import { EditBox, Node } from "cc";
import { canvasButton, canvasChoice, canvasColors, canvasEdit, canvasPanel, canvasRows, canvasScroll, canvasText } from "./canvasui";
import { H, W } from "./design";
import { uiNode } from "./moduleui";

interface TeamSlot { pos: number; hero: number; star: number }
export interface TeamAction { action: "start" | "next" | "cast"; members?: TeamSlot[]; actor?: number; skill?: number }
interface Choice { hero: number; name: string; stars: number[] }
interface Member extends TeamSlot { name: string; level: number; before: CasterStats; after: CasterStats; acted: boolean; skills: {id:number; name:string; ready:boolean; reason?:string}[] }
interface Impact { pos: number; off: CasterStats; on: CasterStats; damageOff: number; damageOn: number; lossOff: number; lossOn: number }
interface Trace { owner: number; skill: number; name: string; events?: {event:string;pos:number;detail:string}[]; impacts?: Impact[] }
interface TeamReport { members: Member[]; traces: Trace[]; actor: number; next: number; result?: string }
export type TeamReplay = SkillReport & { team: TeamReport };
export type TeamRequest = (action:TeamAction,snapshot:string)=>Promise<TeamReplay>;
const number = (v:number)=>v.toLocaleString("zh-CN");
const attrs: [keyof CasterStats,string][] = [["hp","生命"],["maxHp","生命上限"],["attack","攻击"],["defense","防御"],["speed","速度"],["crit","暴击率"],["damageBonus","增伤"],["mitigation","免伤"],["critDamage","暴击伤害"],["dodge","闪避"]];
function change(name:string,before:number,after:number,suffix=""){
  const n=after-before;
  return name+" "+number(before)+suffix+" → "+number(after)+suffix+"（"+(n>0?"+":"")+number(n)+suffix+"）";
}
function statsChanged(a:CasterStats,b:CasterStats){
  return attrs.flatMap(([key,label])=>{
    const off=a[key]??0,on=b[key]??0;
    if(off===on) return [];
    const scaled=key==="crit"||key==="critDamage";
    return [change(label,scaled?off/10:off,scaled?on/10:on,scaled||["mitigation","dodge","damageBonus"].includes(key)?"%":"")];
  });
}
const loc=(pos:number)=>(pos<=9?"我方":"敌方")+pos+"号位";
export const publishedTeam:TeamRequest=async(q,snapshot)=>{
  const params=new URLSearchParams({bid:"545301",training:JSON.stringify({team:q,snapshot})});
  const r=await fetch("/loginapi/client/skills/preview?"+params,{cache:"no-store"});
  if(!r.ok)throw Error((await r.text()).trim()||"对战请求失败");
  return r.json();
};

export function teamPreview(scene: BattleScene, initial: { hero?: number; star?: number }, back: () => void,
  request: TeamRequest = publishedTeam) {
  const root = uiNode(scene.root.parent!, "team_preview", 0, 0, W, H);
  const header = canvasPanel(root, "header", 668, 72, 0, H / 2 - 52);
  canvasText(header, "title", "组队试战", -192, 0, 216, 58, 33);
  const edit = canvasButton(header, "edit", "阵容", -6, 0, 98, 54, () => {
    stopAuto();
    view("setup");
    lineup();
  });
  const log = canvasButton(header, "log", "战报", 109, 0, 98, 54, () => {
    stopAuto();
    renderLog(0);
    view("log");
    controls();
  });
  canvasButton(header, "exit", "返回", 242, 0, 144, 54, () => { destroy(); back(); });

  const setup = canvasPanel(root, "lineup", 668, 886, 0, -3);
  canvasText(setup, "heading", "选择对战阵容", 0, 394, 604, 56, 31);
  const search = canvasEdit(setup, "search", "搜索英雄姓名或编号", 0, 326, 612, 64);
  const sides = uiNode(setup, "sides", 0, 0, 628, 560);
  const error = canvasText(setup, "error", "", 0, -256, 612, 110, 25, canvasColors.error);
  const loadAgain = canvasButton(setup, "retry_roster", "重新加载英雄", 0, -327, 260, 54, () => { void load(); });
  loadAgain.node.active = false;
  const cancel = canvasButton(setup, "cancel", "返回战斗", -156, -380, 260, 62, () => view("battle"));
  const start = canvasButton(setup, "start", "开始对战", 156, -380, 260, 62,
    () => { void perform({ action: "start", members: formation.map(slot => ({ ...slot })) }); }, true);

  const tools = canvasPanel(root, "battle_tools", 668, 248, 0, -H / 2 + 151);
  const status = canvasText(tools, "message", "", 0, 79, 612, 69, 24, canvasColors.muted);
  const actor = canvasChoice(tools, root, "actor", "行动者", -157, 9, 300, 56, controls);
  const move = canvasChoice(tools, root, "move", "技能", 157, 9, 300, 56, controls);
  const cast = canvasButton(tools, "cast", "释放技能", -206, -66, 186, 63,
    () => { void perform({ action: "cast", actor: Number(actor.value), skill: Number(move.value) }); }, true);
  const next = canvasButton(tools, "next", "下一位行动", 0, -66, 198, 63, () => { void perform({ action: "next" }); });
  const auto = canvasButton(tools, "auto", "自动对战", 206, -66, 186, 63, () => {
    if (automatic) {
      stopAuto();
      controls();
      return;
    }
    automatic = true;
    auto.label.string = "暂停";
    controls();
    if (!busy) void perform({ action: "next" });
  });

  const results = canvasPanel(root, "fight_report", 668, 886, 0, -3);
  canvasText(results, "heading", "战报", -57, 392, 480, 50, 32);
  canvasButton(results, "close_log", "返回战斗", 220, 392, 176, 48, () => view("battle"));
  const historyChoice = canvasChoice(results, root, "history", "行动记录", 0, 322, 612, 56,
    value => renderLog(Number(value)));
  const entries = canvasScroll(results, "report_entries", 0, -53, 612, 664);

  let choices: Choice[] = [];
  let formation: TeamSlot[] = [];
  let history: TeamReplay[] = [];
  let battle: TeamReplay | null = null;
  let busy = false;
  let disposed = false;
  let automatic = false;
  let currentView: "setup" | "battle" | "log" = "setup";
  let timer: ReturnType<typeof setTimeout> | undefined;
  const cells = [4, 1, 7, 2, 8];
  const find = (id: number) => choices.find(hero => hero.hero === id);

  function lineup() {
    const term = search.string.trim().toLowerCase();
    for (const child of sides.children.slice()) {
      child.removeFromParent();
      child.destroy();
    }
    for (const enemy of [false, true]) {
      const x = enemy ? 160 : -160;
      const used = formation.filter(slot => (slot.pos > 9) === enemy);
      const group = uiNode(sides, enemy ? "enemy" : "allies", x, 0, 306, 502);
      canvasText(group, "heading", (enemy ? "敌方" : "我方") + "阵容   " + used.length + " / 5",
        0, 247, 300, 50, 28, canvasColors.accent);
      let blanks = 0;
      let index = 0;
      for (const cell of cells) {
        const pos = cell + (enemy ? 9 : 0);
        const slot = formation.find(item => item.pos === pos);
        if (!slot && ++blanks > 1) continue;
        const y = 188 - index++ * 75;
        canvasText(group, "pos_" + pos, pos + "号", -126, y, 51, 57, 21, canvasColors.muted);
        const menu = canvasChoice(group, root, "hero_" + pos, "英雄", -8, y, 174, 58, value => {
          formation = formation.filter(item => item.pos !== pos);
          const who = find(Number(value));
          if (who) formation.push({ pos, hero: who.hero, star: who.stars[0] });
          lineup();
        });
        const available = choices.filter(hero => hero.hero === slot?.hero || !term ||
          hero.name.toLowerCase().includes(term) || String(hero.hero).includes(term));
        menu.setChoices([{ value: "0", label: slot ? "移出阵容" : "添加英雄" },
          ...available.map(hero => ({ value: String(hero.hero), label: hero.name }))], String(slot?.hero ?? 0));
        menu.button.interactable = !busy;
        const star = canvasChoice(group, root, "star_" + pos, "星级", 119, y, 78, 58,
          value => { if (slot) slot.star = Number(value); });
        star.setChoices((find(slot?.hero ?? 0)?.stars ?? []).map(value => ({ value: String(value), label: String(value) })),
          String(slot?.star ?? 0));
        star.button.interactable = !busy && !!slot;
      }
    }
    start.button.interactable = !busy && formation.some(slot => slot.pos <= 9) && formation.some(slot => slot.pos > 9);
  }
  function view(which: typeof currentView) {
    currentView = which;
    setup.active = which === "setup";
    tools.active = which === "battle";
    results.active = which === "log";
    cancel.node.active = !!battle;
    log.button.interactable = !!battle;
    edit.button.interactable = which !== "setup" && !busy;
  }
  function stopAuto() {
    automatic = false;
    clearTimeout(timer);
    auto.label.string = "自动对战";
  }
  function controls() {
    if (!battle) return;
    const report = battle.team;
    const alive = report.members.filter(member => member.after.hp > 0 && !member.acted);
    const chosen = alive.find(member => member.pos === Number(actor.value))?.pos ?? report.next ?? 0;
    actor.setChoices(alive.map(member => ({ value: String(member.pos), label: loc(member.pos) + " " + member.name })), String(chosen));
    const who = alive.find(member => member.pos === Number(actor.value));
    move.setChoices((who?.skills ?? []).map(skill => ({
      value: String(skill.id), label: skill.name + (skill.reason ? " · " + skill.reason : ""), disabled: !skill.ready,
    })));
    const available = !busy && !automatic && !report.result;
    actor.button.interactable = move.button.interactable = available;
    cast.button.interactable = available && !!who && !!Number(move.value);
    next.button.interactable = available;
    next.label.string = report.next ? "下一位行动" : "进入下一回合";
    auto.button.interactable = !report.result;
    edit.button.interactable = !busy && currentView !== "setup";
  }
  function memberName(report: TeamReport, pos: number) {
    const member = report.members.find(item => item.pos === pos);
    return loc(pos) + (member ? " " + member.name : "");
  }
  function hitSummary(replay: TeamReplay, hits = replay.statistics?.hitPositions) {
    if (!hits?.length) return replay.statistics ? castTargetsLabel(replay.statistics) : "";
    return "命中对方 " + hits.length + " 人 · " + hits.map(pos => memberName(replay.team, pos)).join("、");
  }
  function actionName(replay: TeamReplay) {
    return "第 " + replay.roundNumber + " 回合 · " +
      (replay.team.actor ? memberName(replay.team, replay.team.actor) + " · " : "") + replay.name;
  }
  function renderLog(index: number) {
    const replay = history[index];
    if (!replay) return;
    historyChoice.setChoices(history.map((record, i) => ({ value: String(i), label: actionName(record) })), String(index));
    const lines: { text: string; heading?: boolean }[] = [];
    const report = replay.team;
    if (report.actor && replay.statistics) {
      const damaged = replay.statistics.rows.filter(row => (row.pos <= 9) !== (report.actor <= 9) && row.damage > 0);
      lines.push({ text: "技能" + hitSummary(replay) }, {
        text: "本次行动（含被动） · " + damaged.length + " 名对手受伤 · 总伤害 " + number(replay.statistics.totalDamage) +
          " · 扣血 " + number(replay.statistics.totalHpLoss ?? 0),
      });
    }
    for (const trace of report.traces) {
      lines.push({ text: memberName(report, trace.owner) + " · " + trace.name, heading: true });
      for (const event of trace.events ?? []) {
        lines.push({ text: event.event + " · " + memberName(report, event.pos) + " · " + event.detail });
      }
      for (const impact of trace.impacts ?? []) {
        const values = statsChanged(impact.off, impact.on);
        if (impact.damageOff !== impact.damageOn) values.push(change("所受伤害", impact.damageOff, impact.damageOn));
        if (impact.lossOff !== impact.lossOn) values.push(change("实际扣血", impact.lossOff, impact.lossOn));
        if (values.length) lines.push({ text: memberName(report, impact.pos) + " · 关闭 → 启用 · " + values.join("，") });
      }
    }
    if (!report.traces.length) lines.push({ text: "本次没有被动触发或改变本次伤害。" });
    lines.push({ text: "双方英雄属性", heading: true });
    for (const member of report.members) {
      const after = member.after;
      lines.push({ text: loc(member.pos) + " " + member.name + " · " + member.star + "星" + (after.hp === 0 ? " · 阵亡" : ""), heading: true });
      lines.push({ text: "生命 " + number(after.hp) + " / " + number(after.maxHp) + " · 攻击 " + number(after.attack) +
        " · 防御 " + number(after.defense) + " · 速度 " + number(after.speed) });
      const difference = statsChanged(member.before, after);
      if (difference.length) lines.push({ text: "本次变化 · " + difference.join("，") });
    }
    canvasRows(entries, lines);
  }
  async function perform(action: TeamAction) {
    if (busy || disposed) return;
    busy = true;
    error.string = "";
    start.button.interactable = false;
    controls();
    try {
      const replay = await request(action, action.action === "start" ? "" : battle?.snapshot ?? "");
      if (disposed) return;
      history = [replay, ...(action.action === "start" ? [] : history)].slice(0, 120);
      battle = replay;
      controls();
      if (currentView === "log" && action.action !== "start") renderLog(0);
      else view("battle");
      status.string = actionName(replay) + " · " + (replay.team.actor ? "释放中" : "双方就位");
      await playSkillReport(scene, replay, () => !disposed, hits => {
        status.string = actionName(replay) + " · " + hitSummary(replay, hits);
      });
      if (disposed) return;
      status.string = (replay.team.result ? replay.team.result + " · " : "") + actionName(replay) +
        (replay.team.actor ? " · " + hitSummary(replay) : "") + " · " + replay.team.traces.length + " 项被动生效";
      if (replay.team.result) stopAuto();
    } catch (cause) {
      if (!disposed) {
        error.string = status.string = cause instanceof Error ? cause.message : String(cause);
        stopAuto();
      }
    } finally {
      busy = false;
      if (!disposed) {
        controls();
        if (currentView === "setup") lineup();
        if (automatic && !battle?.team.result) timer = setTimeout(() => { void perform({ action: "next" }); }, 350);
      }
    }
  }
  function destroy() {
    if (disposed) return;
    disposed = true;
    stopAuto();
    root.destroy();
    scene.stop();
  }
  async function load() {
    loadAgain.node.active = false;
    error.string = "正在加载阵容名单…";
    try {
      const response = await fetch("/loginapi/client/skills/preview?roster=1");
      if (!response.ok) throw new Error("无法加载英雄列表");
      choices = await response.json();
      if (disposed) return;
      const ids = [initial.hero ?? 70502, 70514, 70522, 10505], positions = [4, 1, 13, 10];
      formation = ids.flatMap((id, index) => {
        const hero = find(id);
        if (!hero) return [];
        const star = index === 0 && initial.star && hero.stars.includes(initial.star) ? initial.star : hero.stars[0];
        return [{ hero: id, pos: positions[index], star }];
      });
      error.string = "";
      lineup();
    } catch (cause) {
      if (!disposed) {
        error.string = cause instanceof Error ? cause.message : String(cause);
        loadAgain.node.active = true;
      }
    }
  }
  search.node.on(EditBox.EventType.TEXT_CHANGED, lineup);
  root.once(Node.EventType.NODE_DESTROYED, () => { disposed = true; stopAuto(); });
  view("setup");
  start.button.interactable = false;
  void load();
  return { destroy };
}

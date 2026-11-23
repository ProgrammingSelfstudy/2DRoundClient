import type { Node, EventTouch } from "cc";
import { attempt, type App } from "./app";
import { hasFile, loadJson } from "./cdn";
import { buildDungeonRuleTip, buildDungeonSettlement } from "./dungeonresults";
import { dungeonRewards, dungeonRows } from "./dungeonrules";
import { explorationCombat, explorationTask, requireExplorationResult, type Current } from "./explorationtask";
import { h5Loot } from "./explorationui";
import { buildFormationPicker } from "./formdialogs";
import type { PartnerTable } from "./herocell";
import { loadInventoryArt } from "./inventorydialog";
import { CAMP_LEVEL } from "./polishnav";
import { CAMP_ART, CAMP_COMBAT, campUnlocked, type CampArt, type CampLesson } from "./trainingcampdata";
import { buildCampBoard, buildCampLesson, buildCampTips } from "./trainingcampview";

export function trainingCampFeature(app: App, visible: (show: boolean) => void) {
  const { session, store, windows } = app;
  const task = explorationTask(app), combat = explorationCombat(app);
  let art: CampArt, partners: PartnerTable, active: CampLesson | undefined;
  let done = new Set<number>(), basic = false, formationSeen = false;
  const work = (action: (current: Current) => Promise<unknown>) => task.run(action);
  const tap = (action: (current: Current) => Promise<unknown>) => attempt(app, () => work(action));
  const hide = <T extends { root: Node }>(view: T) => { view.root.active = false; };
  const board = windows.define("popup", parent => buildCampBoard(parent, art, {
    close, rules: (button, event) => tap(current => rules(current, button, event)),
    open: stage => tap(current => enter(current, stage)),
  }), hide);
  const lesson = windows.define("popup", parent => buildCampLesson(parent, art, partners, {
    close: () => { active = undefined; lesson.hide(); },
    tips: () => tap(current => active ? showTips(current, active.name, active.message) : Promise.resolve()),
    formation: () => tap(pickFormation), start: () => tap(start), notify: app.toast,
  }), hide);
  const explanation = windows.define("popup", buildDungeonRuleTip, hide);
  const tips = windows.define("popup", buildCampTips, hide);
  const formation = windows.define("popup", parent => buildFormationPicker(parent, app.toast), view => view.close());
  const win = windows.define("popup", parent => buildDungeonSettlement(parent, true), view => view.close());
  const loss = windows.define("popup", parent => buildDungeonSettlement(parent, false), view => view.close());

  function close() {
    task.close();
    active = undefined;
    [board, lesson, explanation, tips, formation, win, loss].forEach(window => window.hide());
    combat.close();
    visible(false);
  }

  async function progress(current: Current, reset = false) {
    const reply = await session.request(27600, {}, 27600);
    if (!current()) return;
    done = new Set(dungeonRows(reply.ids).map(row => Number(row.id)));
    basic = Number(reply.flag) === 1;
    board.ready()?.draw(done, basic, reset);
  }

  async function open() {
    if (!hasFile(CAMP_ART)) { app.toast("训练营暂未开放"); return; }
    if (store.role.lev < CAMP_LEVEL) { app.toast(`${CAMP_LEVEL}级开启训练营`); return; }
    close();
    task.open();
    try {
      await work(async current => {
        if (!art) art = await loadJson<CampArt>(CAMP_ART);
        if (!partners) partners = await loadJson<PartnerTable>("tables/partners.json");
        if (!current()) return;
        const view = await board.front();
        await progress(current, true);
        if (current()) { view.root.active = true; visible(true); }
      });
    } catch (err) { close(); throw err; }
  }

  async function rules(current: Current, node: Node, event: EventTouch) {
    const view = await explanation.front();
    if (current()) view.open(art.rules, node, event, 438);
  }

  async function showTips(current: Current, title: string, body: string) {
    const view = await tips.front();
    if (current()) await view.draw(title, body, current);
  }

  async function enter(current: Current, stage: CampLesson) {
    if (!campUnlocked(stage, done, basic)) return;
    const reply = await session.request(27602, { id: stage.id }, 27602);
    if (!current()) return;
    requireExplorationResult(reply, "flag", "该训练尚未开启");
    const view = await lesson.front();
    if (!current()) return;
    active = stage;
    formationSeen = Number(reply.is_formation) === 1;
    view.draw(stage, store.role.faceId, store.role.lev, done.has(stage.id));
    view.root.active = true;
    if (Number(reply.is_first) === 1) await showTips(current, stage.name, stage.message);
  }

  async function pickFormation(current: Current) {
    const stage = active, duel = lesson.ready();
    if (!stage || stage.flag !== 1 || !duel?.root.active) return;
    const view = await formation.front();
    if (!current() || active !== stage) return;
    if (!formationSeen) {
      session.send(27603, { id: stage.id });
      formationSeen = true;
    }
    view.open(duel.form(), 999, type => { if (current() && active === stage) duel.setForm(type); });
  }

  async function start(current: Current) {
    const stage = active, view = lesson.ready();
    if (!stage || !view?.root.active) return;
    const pos_info = view.team();
    if (!pos_info.length || stage.required.some(row => !pos_info.some(slot => slot.id === row.unit))) {
      app.toast("请选择关卡英雄并保留必上阵英雄");
      return;
    }
    const replay = done.has(stage.id);
    const result = await combat.play(27601, { id: stage.id, formation_type: view.form(), pos_info }, "flag", CAMP_COMBAT, 20006, art.map, current);
    if (!result || !current()) return;
    if (Number(result.combat_type) !== CAMP_COMBAT) throw new Error("收到的训练结算类型不匹配");
    const won = Number(result.result) === 1;
    if (won) { active = undefined; lesson.hide(); }
    await progress(current);
    if (!current()) return;
    const [panel, items] = await Promise.all([(won ? win : loss).front(), loadInventoryArt()]);
    if (!current()) return;
    await panel.open(stage.name, h5Loot(items, dungeonRewards(result.item_rewards)), current);
    if (current() && won && !replay && done.size === art.lessons.length) await showTips(current, art.completeTitle, art.completeText);
  }

  return { close, open, fighting: combat.playing };
}

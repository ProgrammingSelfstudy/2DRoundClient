import { Node, type EventTouch } from "cc";
import { attempt, type App } from "./app";
import { hasFile, loadJson } from "./cdn";
import { buildDungeonConfirm, buildDungeonRuleTip, buildDungeonSettlement } from "./dungeonresults";
import { dungeonRewards, dungeonRows, isDungeonHero } from "./dungeonrules";
import { ESCORT_ART, ESCORT_COMBAT, escortFinishCost, escortUsed, type EscortArt } from "./escortdata";
import { buildEscortHire, buildEscortLogs, buildEscortPage, buildEscortTarget } from "./escortpage";
import { explorationCombat, explorationTask, requireExplorationResult, type Current } from "./explorationtask";
import { h5Loot } from "./explorationui";
import { buildFormPanel, type Formation } from "./formpanel";
import type { PartnerTable } from "./herocell";
import { loadInventoryArt } from "./inventorydialog";
import { ESCORT_LEVEL } from "./polishnav";
import type { Msg } from "./shared/proto/codec";

export function escortFeature(app: App, visible: (show: boolean) => void) {
  const { session, store, windows } = app;
  const task = explorationTask(app);
  const battle = explorationCombat(app);
  let config: EscortArt, mine: Msg = {}, targets: Msg[] = [], doubled = false, offset = 0;
  let tab = 1, target: Msg = {}, log: Msg = {};
  let table: PartnerTable;
  const work = (action: (current: Current) => Promise<unknown>) => task.run(action);
  const tap = (action: (current: Current) => Promise<unknown>) => attempt(app, () => work(action));
  const now = () => Math.floor(Date.now() / 1000) + offset;
  const syncClock = (clock?: Msg) => {
    const time = Number(clock?.time);
    if (time > 0) offset = time - Math.floor(Date.now() / 1000);
  };
  syncClock(session.last.get(1169));
  const stopClock = session.on(1169, syncClock);
  windows.layer("page").once(Node.EventType.NODE_DESTROYED, () => { stopClock(); task.close(); });
  const identity = () => ({ rid: store.role.rid, srv_id: store.role.srvId, name: store.role.name,
    lev: store.role.lev, face: store.role.faceId, avatar_id: store.role.avatarFrameId,
    guild_name: store.role.guildName, power: store.role.power });
  const hide = <T extends { root: Node }>(view: T) => { view.root.active = false; };
  const confirm = windows.define("popup", buildDungeonConfirm, view => view.close());
  const rules = windows.define("popup", buildDungeonRuleTip, hide);
  const wins = windows.define("popup", parent => buildDungeonSettlement(parent, true), view => view.close());
  const losses = windows.define("popup", parent => buildDungeonSettlement(parent, false), view => view.close());
  const page = windows.define("popup", parent => buildEscortPage(parent, config, now, {
    close, primary: () => tap(primary), logs: () => tap(current => showLogs(current, 1, true)),
    look: (row, own) => tap(current => showTarget(current, row, own)),
    explain: (node, event) => tap(current => explain(current, node, event)),
  }), hide);
  const hire = windows.define("popup", parent => buildEscortHire(parent, config, () => hire.hide(),
    kind => tap(current => refresh(current, kind)), () => tap(startEscort)), hide);
  const own = windows.define("popup", parent => buildEscortTarget(parent, config, table, "my_info",
    () => own.hide(), () => tap(primary)), hide);
  const plunder = windows.define("popup", parent => buildEscortTarget(parent, config, table, "plunder",
    () => plunder.hide(), () => tap(current => deploy(current, 24011, target))), hide);
  const challenge = windows.define("popup", parent => buildEscortTarget(parent, config, table, "challenge",
    () => challenge.hide(), () => tap(current => deploy(current, 24015, log))), hide);
  const logs = windows.define("popup", parent => buildEscortLogs(parent, config, () => logs.hide(),
    kind => tap(current => showLogs(current, kind, true)), row => tap(current => showChallenge(current, row)),
    row => tap(current => askGuild(current, row))), hide);
  const form = windows.define("popup", parent => buildFormPanel(parent, app.toast, () => store.role.lev), view => view.close());

  function close() {
    task.close();
    [page, hire, own, plunder, challenge, logs, rules, confirm, form, wins, losses].forEach(window => window.hide());
    battle.close();
    visible(false);
  }

  async function loadMine() {
    mine = await session.request(24006, {}, 24006);
    doubled = Number(session.last.get(24020)?.code) === 1;
  }

  async function board(current: Current, reset = false) {
    const reply = await session.request(24000, identity(), 24000);
    if (!current()) return;
    mine = session.last.get(24006) ?? mine;
    doubled = Number(session.last.get(24020)?.code) === 1;
    targets = dungeonRows(reply.plunders);
    await page.ready()?.draw(mine, targets, identity(), doubled, reset);
    if (hire.ready()?.root.active) hire.ready()?.draw(mine, store.role.lev, doubled);
  }

  async function open() {
    if (!hasFile(ESCORT_ART)) { app.toast("护送暂未开放"); return; }
    if (store.role.lev < ESCORT_LEVEL) { app.toast(`${ESCORT_LEVEL}级开启护送`); return; }
    close();
    task.open();
    try {
      await work(async current => {
        if (!config) config = await loadJson<EscortArt>(ESCORT_ART);
        if (!table) table = await loadJson<PartnerTable>("tables/partners.json");
        if (!current()) return;
        const view = await page.front();
        await board(current, true);
        if (!current()) return;
        view.root.active = true;
        view.tick();
        visible(true);
      });
    } catch (err) { close(); throw err; }
  }

  async function explain(current: Current, node: Node, event: EventTouch) {
    const view = await rules.front();
    if (current() && node.activeInHierarchy) view.open("雇佣兽完成护送后可领取奖励。品质越高，奖励越多。可掠夺其他玩家，或在记录中发起复仇和公会求助。", node, event, 440);
  }

  async function confirmCost(current: Current, text: string) {
    const view = await confirm.front();
    return current() && await view.open(text) && current();
  }

  async function mutate(current: Current, command: number, payload: Msg = {}) {
    const reply = await session.request(command, payload, command);
    if (!current()) return false;
    await board(current);
    if (!current()) return false;
    if (Number(reply.result) !== 1) { app.toast(String(reply.msg || "操作失败")); return false; }
    if (reply.msg) app.toast(String(reply.msg));
    return true;
  }

  async function primary(current: Current) {
    await loadMine();
    if (!current()) return;
    if (Number(mine.status) === 0) {
      const view = await hire.front();
      if (!current()) return;
      view.draw(mine, store.role.lev, doubled);
      view.root.active = true;
      return;
    }
    const left = Number(mine.end_time) - now();
    if (left > 0) {
      const cost = escortFinishCost(config, left);
      if (!await confirmCost(current, `消耗${cost}钻石立即完成护送？`)) return;
      await loadMine();
      if (!current()) return;
      const next = Number(mine.end_time) - now();
      if (Number(mine.status) !== 1 || next <= 0 || escortFinishCost(config, next) !== cost) {
        await board(current);
        app.toast("护送状态已变化，请重新确认");
        return;
      }
    }
    if (await mutate(current, left > 0 ? 24003 : 24004)) own.hide();
  }

  async function refresh(current: Current, kind: number) {
    await loadMine();
    if (!current() || !hire.ready()?.root.active) return;
    const expense = () => kind === 2 ? config.const.steprefresh_cost[0][1]
      : escortUsed(mine, 6) >= config.const.free_refresh_time ? config.const.refresh_cost[0][1] : 0;
    const cost = expense();
    if (cost && !await confirmCost(current, kind === 2 ? `消耗${cost}钻石刷新为橙色雇佣兽？` : `消耗${cost}金币刷新雇佣兽？`)) return;
    await loadMine();
    if (!current() || !hire.ready()?.root.active) return;
    if (cost !== expense() || Number(mine.status) !== 0 || Number(mine.quality) >= config.const.quality_protect) {
      hire.ready()?.draw(mine, store.role.lev, doubled);
      app.toast("雇佣状态已变化，请重新确认");
      return;
    }
    await mutate(current, 24001, { type: kind });
  }

  async function startEscort(current: Current) {
    if (await mutate(current, 24002)) hire.hide();
  }

  function canPlunder(row: Msg) {
    const hits = dungeonRows(row.plunder_lists);
    return Number(row.quality) < config.const.quality_protect && Number(row.end_time) > now()
      && escortUsed(mine, 2) < config.const.plunder_time && hits.length < config.const.mon_plunder_limit
      && !hits.some(hit => Number(hit.rid) === store.role.rid && String(hit.srv_id) === store.role.srvId);
  }

  async function showTarget(current: Current, row: Msg, self: boolean) {
    if (self) {
      const [saved, view] = await Promise.all([session.request(11211, { type: 0 }, 11211), own.front(), store.refreshHeroes()]);
      if (!current()) return;
      const team = dungeonRows(saved.pos_info).flatMap(pos => {
        const hero = store.heroes.find(hero => hero.partner_id === Number(pos.id));
        return hero ? [{ bid: hero.bid, star: hero.star, lev: hero.lev, pos: Number(pos.pos) }] : [];
      });
      view.draw({ ...identity(), p_list: team }, mine, Number(mine.end_time) - now(), Number(mine.status) === 1);
      view.root.active = true;
      return;
    }
    const [detail, view] = await Promise.all([session.request(24010, { rid: row.rid, srv_id: row.srv_id }, 24010), plunder.front()]);
    if (!current()) return;
    target = row;
    view.draw(detail, mine, 0, canPlunder(row));
    view.root.active = true;
  }

  async function showLogs(current: Current, kind: number, reset: boolean) {
    const [reply, view] = await Promise.all([session.request(24013, { type: kind }, 24013), logs.front(), loadMine()]);
    if (!current()) return;
    tab = kind;
    view.draw(tab, dungeonRows(reply.logs), mine, reset);
    view.root.active = true;
  }

  async function showChallenge(current: Current, row: Msg) {
    const [detail, view] = await Promise.all([session.request(24014, { rid: row.rid, srv_id: row.srv_id, id: row.id, type: 1 }, 24014), challenge.front()]);
    if (!current()) return;
    log = row;
    const allowed = escortUsed(mine, 3) < config.const.revenge_time && Number(row.atk_count) < config.const.single_revenge_limit;
    view.draw({ ...detail, items: row.items }, mine, 0, allowed);
    view.root.active = true;
  }

  async function askGuild(current: Current, row: Msg) {
    const reply = await session.request(24017, { id: row.id }, 24017);
    if (!current()) return;
    requireExplorationResult(reply, "code", "无法求助");
    app.toast(String(reply.msg || "求助成功"));
    await showLogs(current, tab, false);
  }

  async function deploy(current: Current, command: number, row: Msg) {
    const [view, saved] = await Promise.all([form.front(), session.request(11211, { type: 0 }, 11211), store.refreshHeroes()]);
    if (!current() || !(command === 24011 ? plunder : challenge).ready()?.root.active) return;
    const heroes = store.heroes.filter(hero => isDungeonHero(table, hero));
    if (!heroes.length) { app.toast("没有可上阵的五星英雄"); return; }
    let draft: Formation;
    view.onInspect(() => {});
    view.onSave(async team => { draft = team; return current(); });
    view.open(saved, heroes, async () => { await work(active => fight(active, command, row, draft)); }, { hideHallows: true });
  }

  async function fight(current: Current, command: number, row: Msg, draft: Formation) {
    const saved = await session.request(11212, {
      type: 0, formation_type: draft.formation_type, hallows_id: draft.hallows_id,
      pos_info: draft.slots.flatMap((hero, index) => hero ? [{ pos: index + 1, id: hero.partner_id }] : []),
    }, 11212);
    requireExplorationResult(saved, "code", "保存阵容失败");
    if (!current()) return;
    const detail = command === 24011 ? plunder : challenge;
    const result = await battle.play(command, { rid: row.rid, srv_id: row.srv_id, id: row.id }, "result", ESCORT_COMBAT, 24012, config.map, current);
    if (!current() || !result) return;
    detail.hide();
    await board(current);
    if (logs.ready()?.root.active) await showLogs(current, tab, false);
    if (!current()) return;
    const won = Number(result.result) === 1;
    const [view, items] = await Promise.all([(won ? wins : losses).front(), loadInventoryArt()]);
    if (current()) await view.open(command === 24011 ? "护送 · 掠夺" : "护送 · 复仇", h5Loot(items, dungeonRewards(result.item_rewards)), current);
  }

  return { open, close, fighting: battle.playing };
}

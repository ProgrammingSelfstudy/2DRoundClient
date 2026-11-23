import { Node } from "cc";
import { attempt, type App } from "./app";
import { Feed, runFight } from "./battleflow";
import { buildBattleScene } from "./battlescene";
import { hasFile, loadJson } from "./cdn";
import { H, W } from "./design";
import { dungeonPartners } from "./dungeondata";
import { buildDungeonConfirm } from "./dungeonresults";
import { dungeonRows, isDungeonHero } from "./dungeonrules";
import { buildFormPanel } from "./formpanel";
import { buildInventoryDialog, loadInventoryArt } from "./inventorydialog";
import { buildRewardTip } from "./inventorytips";
import { buildPractiseEntry, buildPractisePage, type RewardPreview } from "./practisetowerpage";
import { buildPractiseRank } from "./practisetowerrank";
import { buildPractiseResult } from "./practisetowerresult";
import {
  PRACTISE_ART, PRACTISE_COMBAT, PRACTISE_FORM, practiseEnded, practisePurchaseBlock, readPractiseResult, readPractiseTower,
  type PractiseFloor, type PractiseState, type PractiseTowerArt,
} from "./practisetowerrules";
import type { Msg } from "./shared/proto/codec";
import { buildTowerStatistics } from "./startowerstatistics";
import { blockInput } from "./ui";

type Current = () => boolean;
type TowerTeam = { formation_type: number; hallows_id: number; pos_info: { pos: number; id: number }[] };

export function practiseTowerFeature(app: App) {
  const { windows, session, store } = app;
  const tap = (task: () => Promise<unknown>) => attempt(app, task);
  let art: Promise<PractiseTowerArt> | undefined;
  const data = () => art ??= loadJson<PractiseTowerArt>(PRACTISE_ART).catch(error => { art = undefined; throw error; });
  let generation = 0, busy = false, fighting = false;
  let state: PractiseState | undefined, settlement: Msg | undefined;
  const rewardTip = windows.define("popup", buildInventoryDialog, window => window.close());
  const preview: RewardPreview = (source, [bid, count]) => tap(async () => {
    const at = generation;
    const dialog = await rewardTip.front();
    if (generation !== at || !source.activeInHierarchy) return;
    const settlementView = result.ready()?.root === source ? result.ready() : null;
    const scope = dialog.open(source);
    settlementView?.pause(true);
    try {
      await scope.push(async parent => buildRewardTip(parent, () => {
        scope.back();
        settlementView?.pause(false);
      }, await loadInventoryArt(), bid, count));
    } catch (error) {
      scope.close();
      settlementView?.pause(false);
      throw error;
    }
  });

  const page = windows.define("popup", async parent => buildPractisePage(parent, await data(), {
    close: () => { if (!fighting) close(); }, rank: () => tap(openRank),
    buy: () => tap(() => work(current => purchase(current))),
    challenge: floor => tap(() => work(current => chooseFloor(floor, current))), preview,
  }), window => { window.root.active = false; });
  const rank = windows.define("popup", async parent => buildPractiseRank(parent, await data(), () => rank.hide(), preview), window => window.close());
  const confirm = windows.define("popup", buildDungeonConfirm, window => window.close());
  const form = windows.define("popup", parent => buildFormPanel(parent, app.toast, () => store.role.lev), window => window.close());
  const result = windows.define("popup", parent => buildPractiseResult(parent, {
    close: () => { if (!busy) dismissResult(); }, retry: () => tap(retryFight), statistics: () => tap(openStatistics), preview,
  }), window => window.close());
  const statistics = windows.define("popup", async parent => {
    const window = await buildTowerStatistics(parent, {}, () => result.ready()?.pause(false));
    window.root.name = "practise_tower_statistics";
    return window;
  }, window => window.close());
  const battle = windows.define("popup", async parent => {
    const scene = await buildBattleScene(parent, "battle", (await data()).units);
    blockInput(scene.root, W, H);
    return scene;
  }, scene => { scene.stop(); scene.show(false); });

  const visible = () => !!page.ready()?.root.activeInHierarchy;
  const stopInfo = session.on(29100, msg => {
    if (Number(msg.flag) !== 1) return;
    state = readPractiseTower(msg);
    if (visible()) page.ready()!.render(state);
  });
  const stopRank = session.on(29106, msg => {
    if (!state) return;
    state = { ...state, rank: Number(msg.role_rank) };
    if (visible()) page.ready()!.render(state);
  });
  windows.layer("popup").once(Node.EventType.NODE_DESTROYED, () => { ++generation; stopInfo(); stopRank(); });

  function dismissResult() {
    rewardTip.hide();
    statistics.hide();
    result.hide();
    battle.hide();
    settlement = undefined;
  }

  function close() {
    ++generation;
    page.hide();
    rank.hide();
    confirm.hide();
    form.hide();
    dismissResult();
  }

  async function open() {
    if (!hasFile(PRACTISE_ART)) { app.toast("兔丼监狱资源暂未开放"); return; }
    if (visible() || busy || fighting) return;
    const at = ++generation;
    busy = true;
    try {
      await app.ensureConnected();
      if (generation !== at) return;
      const [window, info] = await Promise.all([page.front(), refresh()]);
      if (generation === at && window.root.isValid) {
        window.render(info, true);
        window.root.active = true;
      }
    } finally { busy = false; }
  }

  async function refresh() {
    const reply = await session.request(29100, {}, 29100);
    if (Number(reply.flag) !== 1) throw new Error("无法读取兔丼监狱进度");
    return readPractiseTower(reply);
  }

  async function work(action: (current: Current) => Promise<void>) {
    if (busy || fighting || !visible()) return;
    const at = generation;
    const current = () => generation === at && visible();
    busy = true;
    try {
      await app.ensureConnected();
      if (current()) await action(current);
    } catch (error) {
      if (current()) throw error;
    } finally { busy = false; }
  }

  async function ask(message: string, current: Current) {
    const prompt = await confirm.front();
    return current() && await prompt.open(message) && current();
  }

  async function changeCount(command: number, current: Current) {
    const feed = new Feed(session, [29100]);
    try {
      const reply = await session.request(command, {}, command);
      if (current() && reply.msg) app.toast(String(reply.msg));
      if (Number(reply.flag) !== 1) return undefined;
      const pushed = await feed.take([29100], 4000).catch(() => undefined);
      if (!current()) return undefined;
      return pushed && Number(pushed.msg.flag) === 1 ? readPractiseTower(pushed.msg) : refresh();
    } finally { feed.close(); }
  }

  async function purchase(current: Current, floor?: PractiseFloor, before?: PractiseState) {
    const [rules, info] = await Promise.all([data(), before ?? refresh()]);
    if (!current()) return;
    const blocked = practisePurchaseBlock(info, rules, store.assets.gold);
    if (blocked) { app.toast(floor && info.buys <= 0 ? "挑战次数不足" : blocked); return; }
    if (!await ask(`是否花费${rules.buy[1]}钻石购买一次挑战次数？`, current)) return;
    await app.ensureConnected();
    if (!current()) return;
    const latest = await refresh();
    if (!current()) return;
    if (floor && !checkFloor(latest, floor)) return;
    if (floor && latest.attempts > 0) { await formation(floor, current); return; }
    const limited = practisePurchaseBlock(latest, rules, store.assets.gold);
    if (limited) { app.toast(limited); return; }
    const bought = await changeCount(29104, current);
    if (bought && floor && current() && bought.attempts > 0 && checkFloor(bought, floor)) await formation(floor, current);
  }

  function checkFloor(info: PractiseState, floor: PractiseFloor) {
    const problem = practiseEnded(info) ? "当前活动已结束" : floor.id !== info.cleared + 1 ? "请挑战当前楼层" : "";
    if (problem) app.toast(problem);
    return !problem;
  }

  async function chooseFloor(floor: PractiseFloor, current: Current) {
    const info = await refresh();
    if (!current() || !checkFloor(info, floor)) return;
    if (info.attempts > 0) await formation(floor, current);
    else await purchase(current, floor, info);
  }

  async function formation(floor: PractiseFloor, current: Current) {
    const [table, panel, saved] = await Promise.all([
      dungeonPartners(), form.front(), session.request(11211, { type: PRACTISE_FORM }, 11211), store.refreshHeroes(),
    ]);
    if (!current()) return;
    const owned = store.heroes.filter(hero => isDungeonHero(table, hero));
    if (!owned.length) { app.toast("没有可以出战的五星英雄"); return; }
    const ids = new Set(owned.map(hero => hero.partner_id));
    const preferred = dungeonRows(saved.pos_info).filter(row => ids.has(Number(row.id)));
    const initial = preferred.length ? preferred : owned.slice().sort((a, b) => b.power - a.power).slice(0, 6)
      .map((hero, index) => ({ pos: index + 1, id: hero.partner_id }));
    let team: TowerTeam;
    panel.onSave(async draft => {
      if (!current()) return false;
      const power = draft.slots.reduce((sum, hero) => sum + (hero?.power ?? 0), 0);
      const inForm = () => current() && panel.root.activeInHierarchy;
      if (power < floor.power && !await ask(`当前队伍战力未达推荐战力（${power}/${floor.power}），挑战难度较大，是否确认挑战？`, inForm)) return false;
      team = {
        formation_type: draft.formation_type, hallows_id: 0,
        pos_info: draft.slots.flatMap((hero, index) => hero ? [{ pos: index + 1, id: hero.partner_id }] : []),
      };
      return inForm();
    });
    panel.open({ ...saved, type: PRACTISE_FORM, hallows_id: 0, pos_info: initial }, owned, () => work(async stillHere => {
      const info = await refresh();
      if (!stillHere() || !checkFloor(info, floor)) return;
      if (!info.attempts) { await purchase(stillHere, floor, info); return; }
      const eligible = new Set(store.heroes.filter(hero => isDungeonHero(table, hero)).map(hero => hero.partner_id));
      if (!team.pos_info.length || !team.pos_info.every(slot => eligible.has(slot.id))) {
        app.toast("只能上阵五星及以上英雄，请重新布阵");
        return;
      }
      const reply = await session.request(11212, { ...team, type: PRACTISE_FORM }, 11212);
      if (Number(reply.code) !== 1) throw new Error(String(reply.msg || "保存阵容失败"));
      if (stillHere()) await fight(floor, team, stillHere);
    }), { onlyTab: "兔丼监狱", hideHallows: true, include: hero => isDungeonHero(table, hero) });
  }

  async function fight(floor: PractiseFloor, team: TowerTeam, current: Current) {
    fighting = true;
    let keepBattle = false;
    const feed = new Feed(session, [20027, 20002, 20004, 29102, 29100]);
    try {
      const [scene, rules] = await Promise.all([battle.front(), data()]);
      if (!current()) return;
      feed.ensureOpen();
      const answer = await session.request(29101, { ...team, id: floor.id }, 29101);
      if (Number(answer.flag) !== 1) throw new Error(String(answer.msg || "无法开始挑战"));
      const { msg: opening } = await feed.take([20027]);
      if (Number(opening.combat_type) !== PRACTISE_COMBAT || Number(dungeonRows(opening.extra_args)[0]?.param) !== floor.id) {
        throw new Error("兔丼监狱战斗数据有误");
      }
      let reply: Msg;
      try {
        reply = await runFight(feed, scene, opening, rules.map, 29102, false);
      } catch (error) {
        if (feed.closed || !current()) throw error;
        scene.stop();
        await session.request(20062, {}, 20062, 4000);
        reply = (await feed.take([29102], 4000)).msg;
      }
      const scored = readPractiseResult(reply);
      if (scored.floor !== floor.id) throw new Error("兔丼监狱结算楼层有误");
      if (!await feed.take([29100], 4000).catch(() => undefined) && current()) await refresh().catch(() => undefined);
      if (!current()) return;
      settlement = reply;
      const window = await result.front();
      const canRetry = !scored.won && !!state?.canRetry && scored.retries > 0;
      const hasStats = dungeonRows(reply.hurt_statistics).some(row => dungeonRows(row.partner_hurts).length > 0);
      if (current()) await window.open(scored, canRetry, hasStats, current);
      keepBattle = current() && window.root.activeInHierarchy;
    } finally {
      feed.close();
      fighting = false;
      if (!keepBattle) dismissResult();
    }
  }

  async function retryFight() {
    const previous = settlement;
    if (!previous || Number(previous.flag) === 1) return;
    await work(async current => {
      const scored = readPractiseResult(previous);
      const [info, rules] = await Promise.all([refresh(), data()]);
      if (!current() || settlement !== previous) return;
      if (!info.canRetry || practiseEnded(info) || scored.retries <= 0 || info.cleared + 1 !== scored.floor) {
        app.toast("没有可以重新挑战的战斗");
        return;
      }
      const restored = await changeCount(29103, current);
      if (!restored || !current() || settlement !== previous) return;
      dismissResult();
      const floor = rules.floors[scored.floor - 1];
      if (floor && checkFloor(restored, floor) && restored.attempts > 0) await formation(floor, current);
    });
  }

  async function openStatistics() {
    const previous = settlement;
    const source = result.ready();
    if (!previous || !source?.root.activeInHierarchy) return;
    source.pause(true);
    try {
      const window = await statistics.front();
      if (settlement === previous && source.root.activeInHierarchy) window.open({ ...previous, result: Number(previous.flag) }, store.role.name);
    } finally {
      if (!statistics.ready()?.root.activeInHierarchy) source.pause(false);
    }
  }

  async function openRank() {
    await work(async current => {
      const [window, reply] = await Promise.all([rank.front(), session.request(29105, {}, 29105)]);
      if (!current()) return;
      if (Number(reply.flag) !== 1) throw new Error("无法读取兔丼监狱排行榜");
      window.open(reply, store.role, state!.ends);
    });
  }

  return {
    open, close, fighting: () => fighting,
    async entry(parent: Node) {
      return hasFile(PRACTISE_ART) ? buildPractiseEntry(parent, await data(), () => tap(open), preview) : undefined;
    },
  };
}

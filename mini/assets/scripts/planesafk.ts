import { Node, type EventTouch } from "cc";
import { attempt, type App } from "./app";
import { Feed, runFight } from "./battleflow";
import { buildBattleScene } from "./battlescene";
import { hasFile } from "./cdn";
import { H, W } from "./design";
import { dungeonPartners } from "./dungeondata";
import { buildDungeonConfirm, buildDungeonGains, buildDungeonRuleTip, buildDungeonSettlement } from "./dungeonresults";
import { dungeonRewards, dungeonRows, type DungeonReward } from "./dungeonrules";
import { expeditionShopFeature } from "./expeditionshop";
import { buildFormPanel } from "./formpanel";
import { itemName, loadInventoryArt } from "./inventorydialog";
import {
  eligiblePlaneHero, PLANE_EVENT, PLANE_EXT, PLANES_AFK_UI, PLANES_COMBAT, PLANES_LEVEL, planeEventRewards, planeExt, planeFightExt,
  planeHero, planeHeroKey, planesArt, planesClock, pointKey, reachablePlaneTile, readPlaneBoard, readPlaneTeam, samePoint, updatePlaneBoard,
  type PlaneBoard, type PlaneHero, type PlaneTile, type PlaneTeam, type PlanesArt,
} from "./planesafkdata";
import { buildPlanesMap } from "./planesafkpage";
import { buildPlaneOrder, buildPlaneSummary, buildPlaneVictory } from "./planesafkrewards";
import {
  buildPlaneDifficulty, buildPlaneGuard, buildPlaneHire, buildPlaneMerchant, buildPlaneRecovery, buildPlaneRelics, buildPlaneRoster, planeHealth,
  planeItemEligible,
} from "./planesafkwindows";
import type { Msg } from "./shared/proto/codec";
import { buildTowerStatistics } from "./startowerstatistics";
import { blockInput } from "./ui";

type Current = () => boolean;
type TileVisit = { floor: number; tile: PlaneTile };
interface Visit {
  busy: boolean; stale: boolean; entered: boolean; revision: number; until: number;
  board?: PlaneBoard; roster: PlaneHero[]; loot: DungeonReward[]; settlement?: Msg;
  art: PlanesArt; partners: Awaited<ReturnType<typeof dungeonPartners>>;
}

class PlaneRejected extends Error {}

function accepted(reply: Msg, key = "flag") {
  if (Number(reply[key]) !== 1) throw new PlaneRejected(String(reply.msg || "无法进行该操作"));
}

export function planesAfkFeature(app: App, onClose: () => void) {
  const { windows, session, store } = app;
  const request = (command: number, body: Msg = {}) => session.request(command, body, command);
  const tap = (task: () => Promise<unknown>) => attempt(app, task);
  let visit: Visit | undefined, opening = 0;
  let dialog: Node | undefined, activeFeed: Feed | undefined;
  let clock: ReturnType<typeof setInterval> | undefined, timeOffset = 0;
  let fighting = false;
  const now = () => Math.floor(Date.now() / 1000) + timeOffset;
  function syncClock(msg?: Msg) {
    const time = Number(msg?.time);
    if (time > 0) timeOffset = time - Math.floor(Date.now() / 1000);
  }

  const page = windows.define("popup", async parent => buildPlanesMap(parent, await planesArt(), {
    back: () => { if (!visit?.busy && !fighting) onClose(); },
    tile: tile => tap(() => work((active, current) => inspectTile(active, { floor: active.board!.floor, tile }, current), true)),
    chest: () => tap(() => work(chest, true)),
    info: () => tap(() => work((active, current) => showLoot(active.loot, current))),
    heroes: () => tap(() => work((active, current) => showDialog(active, current,
      (parent, dismiss) => buildPlaneRoster(parent, active.roster, active.partners, dismiss)))),
    relics: () => tap(() => work(async (active, current) => {
      const buffs = dungeonRows((await request(28620)).buffs).map(row => Number(row.buff_id));
      if (current()) await showDialog(active, current, (parent, dismiss) => buildPlaneRelics(parent, active.art, buffs, dismiss));
    })),
    shop: () => tap(() => work(async () => medalShop.open())),
    bag: () => app.toast("生命金卡暂不可使用"),
    rules: (node, event) => tap(() => showRules(node, event)),
    order: () => tap(() => work(showOrder)),
  }), window => window.hide());
  const host = windows.define("popup", async parent => {
    const root = new Node("planesafk_dialogs");
    root.layer = parent.layer;
    parent.addChild(root);
    return { root };
  }, removeDialog);
  const rule = windows.define("popup", buildDungeonRuleTip, window => { window.root.active = false; });
  const confirm = windows.define("popup", buildDungeonConfirm, window => window.close());
  const form = windows.define("popup", parent => buildFormPanel(parent, app.toast, () => store.role.lev), window => window.close());
  const gains = windows.define("popup", buildDungeonGains, window => window.close());
  const medalShop = expeditionShopFeature(app);
  const loss = windows.define("popup", parent => buildDungeonSettlement(parent, false), window => window.close());
  const stats = windows.define("popup", async parent => {
    const window = await buildTowerStatistics(parent, {}, () => loss.ready()?.pause(false));
    window.root.name = "planesafk_statistics";
    return window;
  }, window => window.close());
  const battle = windows.define("popup", async parent => {
    const scene = await buildBattleScene(parent, "battle", undefined, true);
    blockInput(scene.root, W, H);
    return scene;
  }, scene => { scene.stop(); scene.show(false); });

  function paint(active: Visit) {
    const view = page.ready();
    if (!view?.root.activeInHierarchy || !active.board) return;
    view.draw(active.board);
    view.loot(active.loot);
  }

  syncClock(session.last.get(1169));
  const stops = [
    session.on(1169, syncClock),
    session.on(28603, msg => {
      if (!visit?.entered) return;
      visit.board = readPlaneBoard(msg);
      paint(visit);
    }),
    session.on(28606, msg => {
      if (!visit?.board) return;
      const board = updatePlaneBoard(visit.board, msg);
      if (board !== visit.board) { visit.board = board; paint(visit); }
    }),
    session.on(28609, msg => {
      if (!visit?.entered) return;
      const hp = new Map(dungeonRows(msg.partners).map(row => [planeHeroKey(Number(row.flag), Number(row.partner_id)), Number(row.hp_per)]));
      visit.roster = visit.roster.map(hero => hp.has(hero.partner_id) ? { ...hero, hp: Math.max(0, Math.min(100, hp.get(hero.partner_id)!)) } : hero);
    }),
    session.on(28613, msg => {
      if (visit?.entered) visit.roster = dungeonRows(msg.partners).map(row => planeHero(row)).filter(hero => eligiblePlaneHero(visit!.partners, hero));
    }),
    session.on(28624, msg => {
      if (!visit?.board) return;
      visit.board = { ...visit.board, cleared: Number(msg.is_can_reward) === 1, claimed: Number(msg.is_reward) === 1 };
      paint(visit);
    }),
    session.on(28625, msg => {
      if (!visit?.entered) return;
      visit.loot = dungeonRows(msg.item_list).map(row => [Number(row.base_id), Number(row.num)] as const).filter(([id, amount]) => id > 0 && amount > 0);
      page.ready()?.loot(visit.loot);
    }),
    session.onDisconnect(() => { if (visit) markStale(visit); }),
  ];
  windows.layer("popup").once(Node.EventType.NODE_DESTROYED, () => { stops.forEach(stop => stop()); close(false); });

  function removeDialog() {
    rule.hide();
    dialog?.removeFromParent();
    dialog?.destroy();
    dialog = undefined;
  }

  function clearFight(active: Visit) {
    active.settlement = undefined;
    stats.hide();
    loss.hide();
    battle.hide();
  }

  function dismissOverlays(active: Visit) {
    activeFeed?.close();
    removeDialog();
    clearFight(active);
    confirm.hide();
    form.hide();
    gains.hide();
    medalShop.close();
  }

  function markStale(active: Visit) {
    active.stale = true;
    ++active.revision;
    dismissOverlays(active);
  }

  function close(notify = true) {
    ++opening;
    const active = visit;
    visit = undefined;
    clearInterval(clock);
    clock = undefined;
    page.hide();
    if (!active) return;
    dismissOverlays(active);
    fighting = false;
    if (notify && active.entered && !active.stale) {
      try { session.send(28626, {}); } catch {}
    }
  }

  async function refresh(active: Visit) {
    const revision = active.revision;
    const current = () => visit === active && active.revision === revision;
    accepted(await request(28601));
    if (!current()) return;
    active.entered = true;
    const base = await request(28602);
    if (!current()) return;
    await Promise.all([request(28603), request(28613), request(28625)]);
    if (!current()) return;
    if (!active.board?.floor) throw new Error("未能载入长环岛地图");
    active.until = Number(base.update_time);
    active.stale = false;
    page.ready()?.clock(planesClock(active.until - now()));
  }

  async function work<T>(task: (active: Visit, current: Current) => Promise<T>, needsFreshTap = false): Promise<T | undefined> {
    const active = visit;
    if (!active || active.busy || fighting) return;
    active.busy = true;
    try {
      await app.ensureConnected();
      if (visit !== active) return;
      const expired = now() >= active.until;
      if (active.stale || expired) {
        markStale(active);
        if (expired) page.ready()?.resetFocus();
        await refresh(active);
        if (visit !== active || active.stale) return;
        if (needsFreshTap) { app.toast("冒险进度已同步，请重新选择"); return; }
      }
      const revision = active.revision;
      return await task(active, () => visit === active && active.revision === revision);
    } catch (error) {
      if (visit === active) {
        if (!(error instanceof PlaneRejected)) markStale(active);
        throw error;
      }
    } finally { active.busy = false; }
  }

  async function open() {
    if (!hasFile(PLANES_AFK_UI)) { app.toast("长环岛冒险素材暂未加载"); return false; }
    if (store.role.lev < PLANES_LEVEL) { app.toast(`${PLANES_LEVEL}级开启长环岛冒险`); return false; }
    close();
    const at = opening;
    const [art, partners, view] = await Promise.all([planesArt(), dungeonPartners(), page.front()]);
    if (at !== opening || !view.root.isValid) return false;
    const active: Visit = { busy: false, stale: true, entered: false, revision: 0, until: 0, roster: [], loot: [], art, partners };
    visit = active;
    try {
      await work(async () => {});
      if (visit !== active || !active.board || active.stale) return false;
      view.root.active = true;
      paint(active);
      clock = setInterval(() => {
        view.clock(planesClock(active.until - now()));
        if (visit === active && !active.busy && !active.stale && now() >= active.until) {
          tap(() => work(async () => {}));
        }
      }, 1000);
      return true;
    } finally { if (visit === active && !view.root.activeInHierarchy) close(); }
  }

  async function showRules(node: Node, event: EventTouch, description?: string) {
    const active = visit;
    const popup = await rule.front();
    if (active && visit === active && node.activeInHierarchy) popup.open(description || active.art.rules, node, event, 500);
  }

  async function showDialog(active: Visit, current: Current, build: (parent: Node, dismiss: () => void) => Promise<Node>,
    close = removeDialog) {
    if (!current()) return;
    const { root: parent } = await host.front();
    if (!current()) return;
    const root = await build(parent, () => { if (current() && dialog === root && !active.busy) close(); });
    if (!current()) { root.destroy(); return; }
    removeDialog();
    dialog = root;
    root.active = true;
  }

  function freshTile(active: Visit, target: TileVisit, current: Current) {
    if (!current()) return false;
    if (now() >= active.until) throw new Error("本轮冒险已重置，请重新选择");
    const board = active.board, tile = board?.tiles.get(pointKey(target.tile));
    if (!board || board.floor !== target.floor || !tile || tile.event !== target.tile.event || !reachablePlaneTile(board, tile)) {
      removeDialog();
      app.toast("无法到达该格子");
      return false;
    }
    return true;
  }

  async function eventAction({ tile }: TileVisit, action: number, ext_list: ReturnType<typeof planeExt>[] = []) {
    const { line, index } = tile;
    const { msg } = await session.requestAny(28600, { line, index, action, ext_list }, [28600],
      (_, reply) => samePoint(tile, reply) && Number(reply.action) === action);
    accepted(msg, "code");
  }

  async function eventInfo(target: TileVisit, command: number, ext?: ReturnType<typeof planeExt>) {
    const feed = new Feed(session, [command]);
    try {
      await eventAction(target, ext ? 1 : 0, ext ? [ext] : []);
      for (;;) {
        const { msg } = await feed.take([command], 4000);
        if (command === 28607 || samePoint(target.tile, msg) && (command !== 28614 || Number(msg.floor) === target.floor)) return msg;
      }
    } finally { feed.close(); }
  }

  function tileAction(target: TileVisit, task: (active: Visit, current: Current) => Promise<unknown>) {
    return () => tap(() => work(async (active, current) => {
      if (freshTile(active, target, current)) await task(active, current);
    }, true));
  }

  async function inspectTile(active: Visit, target: TileVisit, current: Current) {
    if (!freshTile(active, target, current)) return;
    const event = active.art.events[target.tile.event];
    if (!event || !event.type) { app.toast("该事件暂未开放"); return; }
    switch (event.type) {
      case PLANE_EVENT.monster:
      case PLANE_EVENT.guard: {
        const guard = await eventInfo(target, 28607);
        if (current()) await showGuard(active, target, current, guard);
        break;
      }
      case PLANE_EVENT.heal:
      case PLANE_EVENT.revive: {
        const revive = event.type === PLANE_EVENT.revive;
        await showDialog(active, current, (parent, dismiss) => buildPlaneRecovery(parent, event.name,
          revive ? active.art.revive : active.art.recover, revive, active.roster, active.partners, dismiss,
          tileAction(target, (next, valid) => recover(next, target, revive, valid))));
        break;
      }
      case PLANE_EVENT.relic: {
        const reply = await eventInfo(target, 28614);
        const options = dungeonRows(reply.ext_list).filter(row => Number(row.type) === 1).map(row => Number(row.val1));
        if (!options.some(id => active.art.buffs[id])) throw new PlaneRejected("没有可以选择的遗物");
        await showDialog(active, current, (parent, dismiss) => buildPlaneRelics(parent, active.art, options, dismiss,
          id => tileAction(target, (_visit, valid) => step(target, valid, planeExt(PLANE_EXT.relic, id)))()));
        break;
      }
      case PLANE_EVENT.hire: {
        const reply = await eventInfo(target, 28622);
        const offers = dungeonRows(reply.planes_load_partner).map(row => planeHero(row, Number(row.pos), 1))
          .filter(hero => hero.pid > 0 && eligiblePlaneHero(active.partners, hero));
        if (!offers.length) throw new PlaneRejected("暂无五星及以上的雇佣英雄");
        await showDialog(active, current, (parent, dismiss) => buildPlaneHire(parent, offers, active.partners, dismiss, pos => {
          if (offers.some(hero => hero.pid === pos)) tileAction(target, (_visit, valid) => step(target, valid, planeExt(PLANE_EXT.hire, pos)))();
          else app.toast("请选择一位雇佣英雄");
        }));
        break;
      }
      case PLANE_EVENT.shop:
        await showMerchant(active, target, current, await eventInfo(target, 28621));
        break;
      default: app.toast("该事件暂未开放");
    }
  }

  async function step(target: TileVisit, current: Current, ext?: ReturnType<typeof planeExt>) {
    await eventAction(target, 1, ext ? [ext] : []);
    if (current()) removeDialog();
  }

  async function recover(active: Visit, target: TileVisit, revive: boolean, current: Current) {
    const effective = active.roster.some(hero => hero.hp < 100 && (revive || hero.hp > 0));
    if (!effective) {
      const prompt = await confirm.front();
      const text = revive ? "当前无阵亡英雄且存活的英雄均满血，使用复活十字架将不会有效，是否继续？"
        : "当前所有非阵亡英雄均满血，使用回复泉水将不会有效，是否继续？";
      if (!current() || !await prompt.open(text) || !freshTile(active, target, current)) return;
    }
    await step(target, current);
  }

  async function showMerchant(active: Visit, target: TileVisit, current: Current, msg: Msg) {
    const enter = tileAction(target, async (next, valid) => showMerchant(next, target, valid, await eventInfo(target, 28621, planeExt(PLANE_EXT.enter))));
    const leave = tileAction(target, (_visit, valid) => step(target, valid, planeExt(PLANE_EXT.leave)));
    await showDialog(active, current, (parent, dismiss) => buildPlaneMerchant(parent, active.art, msg, dismiss, enter, leave, (pos, id) => {
      tileAction(target, async (next, valid) => {
        const good = next.art.shop[id], items = await loadInventoryArt();
        if (!valid() || !good || !planeItemEligible(items, good.base_id)) return;
        if (store.assets.gold < good.price) { app.toast("钻石不足"); return; }
        const prompt = await confirm.front();
        if (!valid() || !await prompt.open(`是否花费${good.price}钻石购买${itemName(items.items, good.base_id)}×${good.num}？`)) return;
        if (!freshTile(next, target, valid)) return;
        const updated = await eventInfo(target, 28621, planeExt(PLANE_EXT.buy, pos));
        if (valid()) await showMerchant(next, target, valid, updated);
      })();
    }));
  }

  async function showGuard(active: Visit, target: TileVisit, current: Current, guard: Msg, saved?: PlaneTeam) {
    const team = saved ?? readPlaneTeam(await request(28612), active.roster);
    if (!current()) return;
    const power = await request(28610, { partner_ids: team.pos_info.map(({ flag, id }) => ({ flag, id })) });
    if (!current()) return;
    const rewards = planeEventRewards(active.art, active.board!, target.tile, store.role.lev);
    await showDialog(active, current, (parent, dismiss) => buildPlaneGuard(parent, guard, active.art.events[target.tile.event].name,
      Number(power.power), team, active.roster, rewards, store.role.name, active.partners, dismiss,
      tileAction(target, (next, valid) => openForm(next, target, valid, guard, team)),
      tileAction(target, async (next, valid) => {
        const latest = readPlaneTeam(await request(28612), next.roster);
        if (!valid()) return;
        if (latest.pos_info.length) await fight(next, target, latest, valid);
        else await openForm(next, target, valid, guard, latest);
      })));
  }

  async function openForm(active: Visit, target: TileVisit, current: Current, guard: Msg, team: PlaneTeam) {
    const roster = active.roster.filter(hero => hero.hp > 0);
    if (!roster.length) { app.toast("没有可出战的五星英雄，请恢复生命后再试"); return; }
    const [panel, health] = await Promise.all([form.front(), planeHealth()]);
    if (!current()) return;
    panel.onSave(draft => work(async (next, valid) => {
      if (!freshTile(next, target, valid)) return false;
      const pos_info = draft.slots.flatMap((hero, index) => {
        const match = next.roster.find(row => row.partner_id === hero?.partner_id && row.hp > 0);
        return match ? [{ pos: index + 1, id: match.pid, flag: match.flag }] : [];
      });
      if (!pos_info.length || pos_info.length > 5 || pos_info.length !== draft.slots.filter(Boolean).length) {
        app.toast("请选择一至五位可出战的五星英雄");
        return false;
      }
      const saved = { formation_type: draft.formation_type, hallows_id: team.hallows_id, pos_info };
      accepted(await request(28611, saved));
      if (!valid()) return false;
      await showGuard(next, target, valid, guard, saved);
      if (valid() && panel.root.activeInHierarchy) await form.front();
      return valid();
    }, true).then(result => result === true));
    panel.open({ ...team, pos_info: team.pos_info.map(slot => ({ pos: slot.pos, id: planeHeroKey(slot.flag, slot.id) })) }, roster,
      undefined, { onlyTab: "长环岛冒险", maxHeroes: 5, hideHallows: true, decorate: (cell, hero) => {
        const member = roster.find(row => row.partner_id === hero.partner_id);
        if (member) health(cell, member);
      } });
  }

  async function fight(active: Visit, target: TileVisit, team: PlaneTeam, current: Current) {
    removeDialog();
    const feed = new Feed(session, [20027, 20002, 20004, 28608]);
    activeFeed = feed;
    fighting = true;
    try {
      const scene = await battle.front();
      if (!freshTile(active, target, current)) return;
      feed.ensureOpen();
      await eventAction(target, 1, planeFightExt(team));
      const { msg: intro } = await feed.take([20027]);
      const args = dungeonRows(intro.extra_args), { line, index } = target.tile;
      if (Number(intro.combat_type) !== PLANES_COMBAT || Number(args[0]?.param) !== line || Number(args[1]?.param) !== index) {
        throw new Error("长环岛冒险战斗数据有误");
      }
      let result: Msg;
      try {
        result = await runFight(feed, scene, intro, active.art.battleMap, 28608, false);
      } catch (error) {
        if (!current() || feed.closed) throw error;
        scene.stop();
        await request(20062);
        result = (await feed.take([28608], 4000)).msg;
      }
      if (!samePoint(target.tile, result)) throw new Error("长环岛冒险结算位置有误");
      if (!current()) return;
      await Promise.all([request(28603), request(28613), request(28625)]);
      if (!current()) return;
      if (!active.board?.floor) throw new Error("本轮冒险已重置，请重新进入");
      result = { ...result, hurt_statistics: dungeonRows(result.hurt_statistics).map(group => ({ ...group,
        partner_hurts: dungeonRows(group.partner_hurts).filter(row => eligiblePlaneHero(active.partners, planeHero(row))),
      })) };
      const finish = () => {
        if (!current() || active.settlement !== result) return;
        removeDialog();
        clearFight(active);
        const tile = active.board?.tiles.get(pointKey(target.tile));
        if (active.board?.floor === target.floor && tile && active.art.events[tile.event]?.type === PLANE_EVENT.relic) {
          tileAction({ floor: target.floor, tile }, (next, valid) => inspectTile(next, { floor: target.floor, tile }, valid))();
        }
      };
      const hasStats = dungeonRows(result.hurt_statistics).some(group => dungeonRows(group.partner_hurts).length > 0);
      const showStats = hasStats ? () => tap(async () => {
        loss.ready()?.pause(true);
        try {
          const popup = await stats.front();
          if (current() && active.settlement === result) popup.open(result, store.role.name);
        } finally { if (!stats.ready()?.root.activeInHierarchy) loss.ready()?.pause(false); }
      }) : undefined;
      active.settlement = result;
      if (Number(result.result) === 1) {
        await showDialog(active, current, (parent, dismiss) => buildPlaneVictory(parent, active.art, result,
          dungeonRewards(result.award_list), dismiss, showStats), finish);
      } else {
        const window = await loss.front();
        if (current()) void window.open("当前战斗：长环岛冒险", [], current, false, showStats).then(finish).catch(error => {
          if (current()) { finish(); app.toast((error as Error).message); }
        });
      }
    } finally {
      feed.close();
      if (activeFeed === feed) { activeFeed = undefined; fighting = false; }
      if (visit === active && !active.settlement) battle.hide();
    }
  }

  async function showLoot(loot: DungeonReward[], current: Current) {
    const items = await loadInventoryArt();
    const visible = loot.filter(([id]) => planeItemEligible(items, id));
    if (!current()) return;
    if (!visible.length) { app.toast("本轮暂无奖励"); return; }
    const window = await gains.front();
    if (current()) await window.open(visible, current);
  }

  async function chest(active: Visit, current: Current) {
    const board = active.board!;
    if (!board.cleared) { app.toast("击败本层首领后可领取奖励"); return; }
    if (!board.claimed) {
      const before = new Map(active.loot);
      accepted(await request(28605, { floor: board.floor }));
      if (!current()) return;
      const gains = active.loot.flatMap(([id, amount]) => amount > (before.get(id) ?? 0) ? [[id, amount - (before.get(id) ?? 0)] as const] : []);
      if (gains.length) await showLoot(gains, current);
      if (!current() || board.floor < active.art.floorLimit) return;
    }
    if (board.floor >= active.art.floorLimit) {
      await showDialog(active, current, buildPlaneSummary);
    } else if (board.floor === 2) {
      await showDialog(active, current, (parent, dismiss) => buildPlaneDifficulty(parent, active.art, dismiss, difficulty => {
        tap(() => work((next, valid) => advance(next, board.floor, difficulty, valid), true));
      }, (node, event) => tap(() => showRules(node, event))));
    } else await advance(active, board.floor, 1, current);
  }

  async function advance(active: Visit, floor: number, difficulty: number, current: Current) {
    if (active.board?.floor !== floor || !active.board.claimed) return;
    if (difficulty === 2) {
      const progress = await request(11320);
      if (!current()) return;
      if (Number(progress.result) !== 1 || !(Number(progress.max_tower) >= active.art.hardTower) || store.role.power < active.art.hardPower) {
        app.toast(`通关星辰塔${active.art.hardTower}层且战力达到${active.art.hardPower}后开启困难难度`);
        return;
      }
    }
    if (!current() || now() >= active.until) return;
    accepted(await request(28604, { floor: floor + 1, difficulty }));
    if (current() && active.board?.floor !== floor + 1) await request(28603);
    if (current()) removeDialog();
  }

  async function showOrder(active: Visit, current: Current, offset = 0) {
    const reply = await request(28616);
    await showDialog(active, current, async (parent, dismiss) => {
      const window = await buildPlaneOrder(parent, active.art, reply, now, dismiss, id => tap(() => work(async (next, valid) => {
        if (!current() || Number(reply.end_time) <= now()) { app.toast("本期征战之证已结束"); return; }
        const prior = window.offset();
        const result = await request(28617, { id });
        accepted(result);
        if (valid()) { app.toast(String(result.msg || "领取成功")); await showOrder(next, valid, prior); }
      }, true)), () => app.toast("高级征战之证暂未开放"), (node, event) => tap(() => showRules(node, event, active.art.orderRules)), offset);
      return window.root;
    });
  }

  return { open, close, fighting: () => fighting };
}

import { Node, type EventTouch } from "cc";
import { attempt, type App } from "./app";
import { Feed } from "./battleflow";
import { hasFile } from "./cdn";
import { dungeonBattle, EXPEDITION_COMBAT, STONE_COMBAT } from "./dungeonbattle";
import { dungeonArt, dungeonPartners, type ExpeditionPoint, type TrainingEntry } from "./dungeondata";
import { buildStonePage, buildTrainingPage } from "./dungeonpage";
import { buildDungeonConfirm, buildDungeonGains, buildDungeonRuleTip, buildDungeonSettlement } from "./dungeonresults";
import {
  dungeonHero, dungeonRewards, dungeonRows, expeditionHealth, expeditionTeam, isDungeonHero, readExpeditionState, readStoneState,
  stoneAttempts, stoneGate, supportKey, type DungeonReward, type StoneKind, type StoneStage,
} from "./dungeonrules";
import { expeditionBadge } from "./dungeonwidgets";
import { endlessAvailable, endlessFeature } from "./endless";
import { buildExpeditionBox, buildExpeditionGuard, buildExpeditionMap, buildExpeditionModes, buildExpeditionSupport } from "./expeditionpage";
import { expeditionShopFeature } from "./expeditionshop";
import { buildFormPanel, type Formation } from "./formpanel";
import { planesAfkFeature } from "./planesafk";
import { adventureFeature } from "./adventure";
import { PLANES_AFK_UI } from "./planesafkdata";
import { practiseTowerFeature } from "./practisetower";
import type { Msg } from "./shared/proto/codec";
import { smasheggFeature } from "./smashegg";
import { buildTowerStatistics } from "./startowerstatistics";

export type DungeonSection = "dungeons" | "stone" | "expedition" | "practisetower" | "planesafk" | "endless" | "smashegg";
type Current = () => boolean;

export function dailyDungeonFeature(app: App) {
  const { session, store, windows } = app;
  const battle = dungeonBattle(app);
  const practise = practiseTowerFeature(app);
  const planes = planesAfkFeature(app, resetToTraining);
  const sky = adventureFeature(app, resetToTraining);
  const endless = endlessFeature(app);
  const egg = smasheggFeature(app);
  const expeditionShop = expeditionShopFeature(app);
  const tap = (fn: () => Promise<unknown>) => attempt(app, fn);
  let generation = 0, pending: number | undefined;
  let section: DungeonSection | undefined, fighting = false;
  let stone: ReturnType<typeof readStoneState> | undefined;
  let expedition: ReturnType<typeof readExpeditionState> | undefined;
  let selectedKind = 0, supportShown = false, supportOwn = false;
  let lastTeam: Msg | undefined;
  const loanIds = new Map<string, number>();

  const page = windows.define("page", async parent => buildTrainingPage(parent, await dungeonArt(), entry => tap(() => openEntry(entry)), [practise.entry, egg.entry, sky.entry], endlessAvailable, hasFile(PLANES_AFK_UI)),
    w => { w.root.active = false; });
  const daily = windows.define("popup", async parent => buildStonePage(parent, await dungeonArt(), {
    back: resetToTraining,
    kind: index => tap(() => selectKind(index)),
    run: (kind, stage, sweep) => tap(() => sweep ? runStone(kind, stage) : openStoneFormation(kind, stage)),
    rules: (button, event) => tap(() => showRules(button, event, false)),
  }), w => { w.root.active = false; });
  const map = windows.define("popup", async parent => buildExpeditionMap(parent, await dungeonArt(), {
    back: resetToTraining,
    point: point => tap(() => openPoint(point)),
    help: () => tap(openSupport),
    shop: () => tap(() => work(async () => { if (section === "expedition") await expeditionShop.open(); })),
    rules: (button, event) => tap(() => showRules(button, event, true)),
  }), w => { w.root.active = false; });
  const modes = windows.define("popup", async parent => buildExpeditionModes(parent, await dungeonArt(), resetToTraining,
    id => tap(() => chooseMode(id))), w => { w.root.active = false; });
  const guard = windows.define("popup", parent => buildExpeditionGuard(parent, () => guard.hide(),
    id => tap(() => openExpeditionFormation(id)), () => app.toast("暂无录像，努力通关吧")), w => { w.root.active = false; });
  const box = windows.define("popup", parent => buildExpeditionBox(parent, () => box.hide()), w => { w.root.active = false; });
  const support = windows.define("popup", parent => buildExpeditionSupport(parent, () => {
    supportShown = false;
    support.hide();
  }, own => tap(() => work(async current => {
    if (supportShown) await drawSupport(own, current, own !== supportOwn);
  }))), w => { w.root.active = false; });
  const confirm = windows.define("popup", buildDungeonConfirm, w => w.close());
  const rule = windows.define("popup", buildDungeonRuleTip, w => { w.root.active = false; });
  const win = windows.define("popup", parent => buildDungeonSettlement(parent, true), w => w.close());
  const loss = windows.define("popup", parent => buildDungeonSettlement(parent, false), w => w.close());
  const statistics = windows.define("popup", async parent => {
    const view = await buildTowerStatistics(parent, {}, () => {
      win.ready()?.pause(false);
      loss.ready()?.pause(false);
    });
    view.root.name = "dungeon_statistics";
    return view;
  }, w => w.close());
  const gains = windows.define("popup", buildDungeonGains, w => w.close());
  const form = windows.define("popup", parent => buildFormPanel(parent, app.toast, () => store.role.lev), w => w.close());

  const unwatch = store.watch("role", () => {
    if (!section) return;
    page.ready()?.render(store.role.lev);
    if (section === "stone") daily.ready()?.render(store.role, stone);
  });
  windows.layer("page").once(Node.EventType.NODE_DESTROYED, unwatch);

  function resetToTraining() {
    ++generation;
    pending = undefined;
    supportShown = false;
    section = "dungeons";
    [daily, map, modes, guard, box, support, confirm, rule, win, loss, statistics, gains, form].forEach(w => w.hide());
    expeditionShop.close();
    practise.close();
    planes.close();
    endless.close();
    egg.close();
    sky.close(false);
    battle.close();
  }

  function close() {
    resetToTraining();
    section = undefined;
    stone = expedition = lastTeam = undefined;
    loanIds.clear();
    page.hide();
  }

  async function open(next: DungeonSection) {
    close();
    section = "dungeons";
    const at = generation;
    const [menu, art] = await Promise.all([page.get(), dungeonArt()]);
    if (at !== generation || !menu.root.isValid) return;
    menu.render(store.role.lev);
    menu.root.active = true;
    if (next === "practisetower") await practise.open();
    else if (next === "endless") await endless.open();
    else if (next === "smashegg") await egg.open();
    else if (next !== "dungeons") {
      const original = art.entries.find(entry => entry.target === (next === "stone" ? 2 : 3));
      if (original) await openEntry(original, next === "planesafk" || next === "expedition" ? next : undefined);
    }
  }

  async function work(action: (current: Current) => Promise<void>, recover = false) {
    if (!section || pending !== undefined) return;
    const at = generation;
    pending = at;
    const current = () => generation === at && (page.ready()?.root.activeInHierarchy ?? false);
    try {
      await app.ensureConnected();
      if (current()) await action(current);
    } catch (err) {
      if (!current()) return;
      app.toast((err as Error).message);
      if (!recover) return;
      try {
        await app.ensureConnected();
        if (!current()) return;
        if (section === "stone") await refreshStone(current);
        if (section === "expedition") await refreshExpedition(current);
      } catch {
        if (!current()) return;
        stone = expedition = undefined;
        resetToTraining();
      }
    } finally {
      if (pending === at) pending = undefined;
    }
  }

  async function openEntry(entry: TrainingEntry, third = hasFile(PLANES_AFK_UI) ? "planesafk" : "expedition") {
    if (section !== "dungeons" || pending !== undefined) return;
    if (entry.target === 1) { await endless.open(); return; }
    if (entry.target !== 2 && entry.target !== 3) { app.toast("暂未开放"); return; }
    if (store.role.lev < entry.level) { app.toast(entry.lock); return; }
    await work(async current => {
      if (entry.target === 2) {
        const modal = await daily.front();
        if (!current()) return;
        selectedKind = 0;
        await modal.select(selectedKind);
        await refreshStone(current, undefined, true);
        if (!current()) return;
        section = "stone";
        modal.root.active = true;
      } else if (third === "planesafk") {
        if (await planes.open() && current()) section = "planesafk";
      } else {
        const modal = await map.front();
        if (!current()) return;
        await refreshExpedition(current);
        if (!current()) return;
        section = "expedition";
        modal.root.active = true;
        if (!expedition?.mode) await showModes(current);
      }
    });
  }

  async function showRules(button: Node, event: EventTouch, exp: boolean) {
    const at = generation;
    const [tip, art] = await Promise.all([rule.front(), dungeonArt()]);
    if (at === generation && button.activeInHierarchy) tip.open(exp ? art.expeditionRule : art.stoneRule, button, event, exp ? 500 : 400);
  }

  async function refreshStone(current: Current, pushed?: Msg, focus = false) {
    const state = readStoneState(pushed ?? await session.request(13030, {}, 13030));
    if (!current()) return;
    stone = state;
    daily.ready()?.render(store.role, state, focus);
  }

  async function selectKind(index: number) {
    if (section !== "stone" || index === selectedKind) return;
    const kind = (await dungeonArt()).stone[index];
    if (store.role.lev < kind.level) { app.toast(`${kind.level}级开启`); return; }
    await work(async current => {
      await daily.ready()!.select(index);
      if (!current()) return;
      selectedKind = index;
      await refreshStone(current, undefined, true);
    }, true);
  }

  async function checkStone(kind: StoneKind, stage: StoneStage, sweep: boolean, current: Current) {
    const art = await dungeonArt();
    await refreshStone(current);
    if (!current() || !stone || art.stone[selectedKind].id !== kind.id) return;
    const gate = stoneGate(kind, stage, store.role.lev, store.role.power, stone.cleared);
    if (gate) { app.toast(gate); return; }
    if (sweep && !stone.cleared.has(stage.id)) { app.toast("通关后才能扫荡"); return; }
    const count = stoneAttempts(kind, stone.used.get(kind.id) ?? 0, store.role.vipLev, art.free);
    if (!count.remaining) {
      app.toast(count.nextVip === undefined ? "今日已无次数" : `今日剩余次数不足，需要VIP等级达${count.nextVip}级后可购买`);
      return;
    }
    if (count.cost > store.assets.gold) { app.toast("钻石不足"); return; }
    return count;
  }

  async function openStoneFormation(kind: StoneKind, stage: StoneStage) {
    if (section !== "stone") return;
    await work(async current => {
      if (!await checkStone(kind, stage, false, current)) return;
      const [panel, saved, table] = await Promise.all([
        form.front(), session.request(11211, { type: 0 }, 11211), dungeonPartners(), store.refreshHeroes(),
      ]);
      if (!current()) return;
      const eligible = store.heroes.filter(hero => isDungeonHero(table, hero));
      if (!eligible.length) { app.toast("没有可以出战的英雄"); return; }
      let draft: Formation;
      panel.onSave(async team => { draft = team; return true; });
      panel.onInspect(() => {});
      panel.open(saved, eligible, () => runStone(kind, stage, draft), {
        hideHallows: true, tip: "从列表选择英雄", include: hero => isDungeonHero(table, hero),
      });
    }, true);
  }

  async function ask(copy: string, current: Current) {
    const prompt = await confirm.front();
    return current() && await prompt.open(copy) && current();
  }

  async function runStone(kind: StoneKind, stage: StoneStage, draft?: Formation) {
    if (section !== "stone") return;
    const sweep = !draft, name = kind.name + " · " + stage.name;
    await work(async current => {
      const count = await checkStone(kind, stage, sweep, current);
      if (!count) return;
      if (count.cost) {
        if (!await ask(`消耗${count.cost}钻石${sweep ? "扫荡" : "挑战"}${name}？`, current)) return;
        const updated = await checkStone(kind, stage, sweep, current);
        if (!updated) return;
        if (updated.cost !== count.cost) { app.toast("消耗已变化，请重新确认"); return; }
      }
      if (draft) {
        const saved = await session.request(11212, {
          type: 0, formation_type: draft.formation_type, hallows_id: draft.hallows_id,
          pos_info: draft.slots.flatMap((hero, i) => hero ? [{ pos: i + 1, id: hero.partner_id }] : []),
        }, 11212);
        requireSuccess(saved, "保存阵容失败");
      }
      if (!current()) return;
      const feed = new Feed(session, [13030, 12742]);
      try {
        if (sweep) {
          const reply = await session.request(13032, { id: stage.id }, 13032);
          requireSuccess(reply, "扫荡失败");
          const { msg: rewards } = await feed.take([12742]);
          await refreshStone(current, (await feed.take([13030])).msg);
          await showGains(dungeonRewards(rewards.asset_list), current);
        } else {
          fighting = true;
          const result = await battle.play(13031, { id: stage.id }, STONE_COMBAT, current);
          await refreshStone(current, (await feed.take([13030])).msg);
          await showBattle(result, name, current);
        }
      } finally {
        feed.close();
        fighting = false;
        battle.close();
      }
    }, true);
  }

  async function refreshExpedition(current: Current, pushed?: Msg) {
    const state = readExpeditionState(pushed ?? await session.request(24400, {}, 24400));
    if (!current()) return;
    if (!state.mode || expedition?.mode !== state.mode) lastTeam = undefined;
    expedition = state;
    map.ready()?.render(state);
  }

  async function showModes(current: Current) {
    const view = await modes.front();
    if (current() && expedition && !expedition.mode) view.render(expedition.maxMode, store.role.power);
  }

  async function chooseMode(id: number) {
    if (section !== "expedition" || expedition?.mode) return;
    await work(async current => {
      const feed = new Feed(session, [24400, 24414]);
      try {
        const reply = await session.request(24412, { difficulty: id }, 24412);
        requireSuccess(reply, "无法选择该难度");
        const next = await feed.take([24400, 24414]);
        const info = next.cmd === 24400 ? next.msg : (await feed.take([24400])).msg;
        await refreshExpedition(current, info);
        if (!current()) return;
        modes.hide();
        if (next.cmd === 24414) {
          const view = await win.front();
          if (current()) await view.open(`根据昨日通关关卡数，已自动扫荡${next.msg.floor_id}关`, dungeonRewards(next.msg.rewards), current, true);
        }
      } finally { feed.close(); }
    }, true);
  }

  async function openPoint(point: ExpeditionPoint) {
    if (section !== "expedition") return;
    await work(async current => {
      await refreshExpedition(current);
      if (!current() || !expedition) return;
      if (!expedition.mode) { await showModes(current); return; }
      const reply = await session.request(24401, { id: point.id }, 24401);
      if (!current() || Number(reply.id) !== point.id) return;
      if (point.floor) {
        const view = await guard.front();
        if (!current()) return;
        await view.draw(point, reply, point.id === expedition.guard && Number(reply.status) !== 2);
        if (current()) view.root.active = true;
        return;
      }
      const loot = dungeonRewards(reply.rewards);
      if (point.id < expedition.guard && !expedition.taken.has(point.id)) {
        const claimed = await session.request(24402, { id: point.id }, 24402);
        requireSuccess(claimed, "无法领取宝箱");
        await refreshExpedition(current);
        await showGains(loot, current);
      } else {
        const view = await box.front();
        if (!current()) return;
        await view.draw(loot);
        if (current()) view.root.active = true;
      }
    }, true);
  }

  async function openExpeditionFormation(guardId: number) {
    if (section !== "expedition") return;
    await work(async current => {
      const [art, panel, saved, hp, table, decorate] = await Promise.all([
        dungeonArt(), form.front(), session.request(11211, { type: 0 }, 11211),
        session.request(24409, {}, 24409), dungeonPartners(), expeditionBadge(), store.refreshHeroes(),
      ]);
      if (!current() || !guard.ready()?.root.activeInHierarchy || expedition?.guard !== guardId) return;
      const floor = art.points.find(point => point.id === guardId)!.floor;
      const mode = expedition.mode;
      const health = expeditionHealth(hp);
      const owned = store.heroes.filter(hero => isDungeonHero(table, hero));
      const borrowed = new Map<number, Msg>();
      const hired = dungeonRows(hp.list).filter(row => isDungeonHero(table, dungeonHero(row))).map(row => {
        const key = supportKey(row);
        const id = loanIds.get(key) ?? -loanIds.size - 1;
        loanIds.set(key, id);
        borrowed.set(id, row);
        health.set(id, Number(row.is_used) ? 0 : Number(row.hp_per));
        return { ...dungeonHero(row), partner_id: id };
      });
      const available = owned.concat(hired);
      if (!available.some(hero => (health.get(hero.partner_id) ?? 100) > 0)) { app.toast("没有可以出战的英雄"); return; }
      const initial = expeditionTeam(lastTeam ?? saved, lastTeam ? available : owned, health);
      let team: Msg;
      panel.onInspect(hero => app.toast(`远征剩余血量 ${health.get(hero.partner_id) ?? 100}%`));
      panel.onSave(async formation => {
        lastTeam = { formation_type: formation.formation_type,
          pos_info: formation.slots.flatMap((hero, i) => hero ? [{ pos: i + 1, id: hero.partner_id }] : []),
        };
        team = {
          formation_type: formation.formation_type, hallows_id: 0,
          pos_info: formation.slots.flatMap((hero, i) => {
            if (!hero) return [];
            const helper = borrowed.get(hero.partner_id);
            return [{ pos: i + 1, id: Number(helper?.id ?? hero.partner_id),
              owner_id: Number(helper?.rid ?? store.role.rid), owner_srv_id: String(helper?.srv_id ?? store.role.srvId) }];
          }),
        };
        return true;
      });
      guard.hide();
      panel.open(initial, available, () => fightExpedition(guardId, mode, floor, team), {
        hideHallows: true,
        tip: "从列表选择英雄，长按可查看剩余血量",
        include: hero => isDungeonHero(table, hero),
        decorate: (cell, hero) => decorate(cell, health.get(hero.partner_id) ?? 100, borrowed.has(hero.partner_id)),
        priority: hero => Number(borrowed.has(hero.partner_id) && (health.get(hero.partner_id) ?? 0) > 0),
        blocked: (hero, slots) => {
          const helper = borrowed.get(hero.partner_id);
          if (Number(helper?.is_used)) return "雇佣的英雄只能使用一次哦";
          if ((health.get(hero.partner_id) ?? 100) <= 0) return "该英雄已阵亡";
          if (helper && slots.some(h => h && borrowed.has(h.partner_id))) return "每次只能上阵一个雇佣英雄";
          return "";
        },
      });
    }, true);
  }

  async function fightExpedition(id: number, mode: number, floor: number, team: Msg) {
    await work(async current => {
      await refreshExpedition(current);
      if (!current()) return;
      if (expedition?.guard !== id || expedition.mode !== mode) {
        app.toast("远征进度已更新，请重新布阵");
        if (!expedition?.mode) await showModes(current);
        return;
      }
      const feed = new Feed(session, [24400]);
      fighting = true;
      try {
        const result = await battle.play(24403, team, EXPEDITION_COMBAT, current);
        await refreshExpedition(current, Number(result.result) === 1 ? (await feed.take([24400])).msg : undefined);
        await showBattle(result, `英雄远征 · 第${floor}关`, current);
      } finally {
        feed.close();
        fighting = false;
        battle.close();
      }
    }, true);
  }

  async function openSupport() {
    if (section !== "expedition") return;
    await work(async current => {
      const view = await support.front();
      if (!current()) return;
      supportShown = true;
      supportOwn = false;
      view.status("正在读取好友助阵…");
      view.root.active = true;
      try {
        await drawSupport(false, current, true);
      } catch (error) {
        if (current() && supportShown) view.status("读取失败，点击页签重试");
        throw error;
      }
    });
  }

  async function drawSupport(own: boolean, current: Current, reset: boolean) {
    const [view, table, active, reply, art] = await Promise.all([
      support.front(), dungeonPartners(), own ? undefined : session.request(24409, {}, 24409),
      own ? session.request(24405, {}, 24405) : session.request(24406, {}, 24406), dungeonArt(),
      own ? store.refreshHeroes() : undefined,
    ]);
    if (!current() || !supportShown) return;
    const hired = dungeonRows(active?.list).filter(row => isDungeonHero(table, dungeonHero(row)));
    const mine = dungeonRows(reply.list)[0];
    const candidates = own ? store.heroes.filter(hero => isDungeonHero(table, hero) && !hero.resonating && !hero.temporary).map(hero => ({
      hero, chosen: Number(mine?.id) === hero.partner_id,
      select: () => tap(() => chooseSupport(true, { id: hero.partner_id })),
    })) : dungeonRows(reply.list).filter(row => isDungeonHero(table, dungeonHero(row))).map(row => ({
      hero: dungeonHero(row), player: String(row.name ?? ""),
      chosen: Number(row.is_employ) === 1 || hired.some(helper => supportKey(helper) === supportKey(row)),
      select: () => tap(() => chooseSupport(false, row)),
    }));
    candidates.sort((a, b) => Number(b.chosen) - Number(a.chosen) || b.hero.power - a.hero.power);
    await view.draw(candidates, own, hired.length, art.hireLimit, reset);
    if (!current() || !supportShown) return;
    supportOwn = own;
    view.root.active = true;
  }

  async function chooseSupport(own: boolean, row: Msg) {
    if (!supportShown || own !== supportOwn) return;
    await work(async current => {
      if (!await ask(own ? "是否确认派遣该英雄？" : "是否确认雇佣该英雄？", current)) return;
      if (!supportShown || own !== supportOwn) return;
      const cmd = own ? 24407 : 24408;
      const id = Number(row.id);
      const reply = await session.request(cmd, own ? { id } : { id, rid: Number(row.rid), srv_id: String(row.srv_id) }, cmd);
      if (!current()) return;
      app.toast(String(reply.msg || (Number(reply.code) === 1 ? "操作成功" : "操作未完成")));
      await drawSupport(own, current, false);
    });
  }

  async function showBattle(result: Msg, name: string, current: Current) {
    if (!current()) return;
    const code = Number(result.result);
    if (!code) { app.toast("远征进度已更新，本场未结算"); return; }
    const view = await (code === 1 ? win : loss).front();
    if (!current()) return;
    const showStatistics = dungeonRows(result.hurt_statistics).some(group => dungeonRows(group.partner_hurts).length) ? () => tap(async () => {
      if (!current() || !view.root.activeInHierarchy) return;
      view.pause(true);
      try {
        const report = await statistics.front();
        if (current() && view.root.activeInHierarchy) report.open(result, store.role.name);
      } catch (err) { view.pause(false); throw err; }
    }) : undefined;
    await view.open(`当前战斗：${name}`, dungeonRewards(result.item_rewards), current, false, showStatistics);
  }

  async function showGains(loot: DungeonReward[], current: Current) {
    if (!current()) return;
    const view = await gains.front();
    if (current()) await view.open(loot, current);
  }

  return { open, close, fighting: () => fighting || practise.fighting() || planes.fighting() || endless.fighting() || sky.fighting() };
}

function requireSuccess(reply: Msg, fallback: string) {
  if (Number(reply.code) !== 1) throw new Error(String(reply.msg || fallback));
}

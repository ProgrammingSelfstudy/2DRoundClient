import { Node } from "cc";
import { attempt, type App } from "./app";
import { Feed, runFight } from "./battleflow";
import { buildBattleScene } from "./battlescene";
import { hasFile, loadJson } from "./cdn";
import { H, W } from "./design";
import { dungeonPartners } from "./dungeondata";
import { buildDungeonConfirm, buildDungeonRuleTip, buildDungeonSettlement } from "./dungeonresults";
import { dungeonHero, dungeonRewards, dungeonRows, isDungeonHero, supportKey } from "./dungeonrules";
import { expeditionBadge } from "./dungeonwidgets";
import { ENDLESS_ART, ENDLESS_CLASSIC, ENDLESS_COMBAT, ENDLESS_FORM, type EndlessArt } from "./endlessdata";
import { buildEndlessPage } from "./endlesspage";
import { buildEndlessBuffs, buildEndlessRanks, buildEndlessRewards, buildEndlessSupport, type EndlessSupportRow } from "./endlesswindows";
import { h5Loot } from "./explorationui";
import { buildFormPanel, type Formation } from "./formpanel";
import type { Hero } from "./herocell";
import { loadInventoryArt } from "./inventorydialog";
import type { Msg } from "./shared/proto/codec";
import { blockInput } from "./ui";

type Current = () => boolean;
const TEAM_SLOTS = 6;
export const endlessAvailable = () => hasFile(ENDLESS_ART);

export function endlessFeature(app: App) {
  const { session, store, windows } = app;
  let art: Promise<EndlessArt> | undefined;
  const data = () => art ??= loadJson<EndlessArt>(ENDLESS_ART).catch(err => { art = undefined; throw err; });
  let pending: number | undefined, generation = 0, opened = false, fighting = false;
  let mode = ENDLESS_CLASSIC, info: Msg = {}, first: Msg = {}, state: Msg = {};
  let rotation = 0, ownSupport = false;
  const localTeams = new Map<number, Msg>();
  let resolveChoice: ((id: number) => void) | undefined;
  const tap = (fn: () => Promise<unknown>) => attempt(app, fn);
  const showPage = windows.define("popup", async parent => buildEndlessPage(parent, await data(), {
    back: close,
    tab: rotating => tap(() => work(async current => {
      const next = rotating ? Number(info.select_type) : ENDLESS_CLASSIC;
      if (!next || next === mode) return;
      await readFirst(next, current);
      draw();
    })),
    start: () => tap(() => work(openFormationOrResume)),
    support: () => tap(() => work(current => showSupport(false, current, true))),
    rank: () => tap(() => work(async current => {
      const [view, reply] = await Promise.all([ranks.front(), session.request(23913, { type: mode }, 23913)]);
      if (!current()) return;
      view.draw(reply, store.role, Number(info[prefix() + "max_round"]));
      view.root.active = true;
    })),
    rewards: () => tap(() => work(current => showRewards(current))),
    claim: () => tap(() => work(current => takeFirst(Number(first.id), current))),
    rules: (button, event) => tap(async () => (await rule.front()).open(
      "每天可选择一种试炼。使用同一队伍连续挑战；选择增益后开始，每过数关再次选择。<br/>首通奖励可领取，每日和排行奖励由服务器结算。",
      button, event, 465)),
  }), view => { view.root.active = false; });
  const confirm = windows.define("popup", buildDungeonConfirm, view => view.close());
  const rule = windows.define("tip", buildDungeonRuleTip, view => { view.root.active = false; });
  const form = windows.define("popup", parent => buildFormPanel(parent, app.toast, () => store.role.lev), view => view.close());
  const battle = windows.define("popup", async parent => {
    const scene = await buildBattleScene(parent, "battle", undefined, true);
    blockInput(scene.root, W, H);
    return scene;
  }, scene => { scene.stop(); scene.show(false); });
  const buffs = windows.define("popup", async parent => buildEndlessBuffs(parent, await data(), await dungeonPartners(),
    id => resolveChoice?.(id), () => tap(async () => {
      if (!resolveChoice) return;
      if (await (await confirm.front()).open("确定结束本次无尽试炼？")) resolveChoice?.(0);
    })), view => { view.root.active = false; });
  const rewards = windows.define("popup", parent => buildEndlessRewards(parent, () => rewards.hide(),
    id => tap(() => work(current => takeFirst(id, current)))), view => { view.root.active = false; });
  const ranks = windows.define("popup", parent => buildEndlessRanks(parent, () => ranks.hide(),
    () => tap(() => work(current => showRewards(current, 1)))), view => { view.root.active = false; });
  const support = windows.define("popup", async parent => buildEndlessSupport(parent, await dungeonPartners(), () => support.hide(),
    own => tap(() => work(current => showSupport(own, current, true))),
    (own, row) => tap(() => work(current => setSupport(own, row, current)))), view => { view.root.active = false; });
  const loss = windows.define("popup", parent => buildDungeonSettlement(parent, false), view => view.close());
  const win = windows.define("popup", parent => buildDungeonSettlement(parent, true), view => view.close());
  const stopRole = store.watch("role", draw);
  windows.layer("popup").once(Node.EventType.NODE_DESTROYED, () => { stopRole(); close(); });

  function close() {
    ++generation;
    opened = false;
    pending = undefined;
    resolveChoice?.(0);
    [showPage, confirm, rule, form, battle, buffs, rewards, ranks, support, loss, win].forEach(window => window.hide());
  }

  async function work(action: (current: Current) => Promise<unknown>) {
    if (!opened || pending !== undefined) return;
    const at = generation;
    const current = () => at === generation && opened;
    pending = at;
    try {
      await app.ensureConnected();
      if (current()) await action(current);
    } catch (err) {
      if (current()) throw err;
    } finally {
      if (pending === at) pending = undefined;
    }
  }

  async function open() {
    if (store.role.lev < 25) { app.toast("冒险家25级开启"); return; }
    if (!endlessAvailable()) { app.toast("无尽试炼资源暂未开放"); return; }
    if (opened) return;
    opened = true;
    mode = ENDLESS_CLASSIC;
    try {
      await work(async current => {
        const view = await showPage.front();
        if (!current()) return;
        await refresh(current, true);
        if (current()) view.root.active = true;
      });
    } catch (err) { close(); throw err; }
  }

  const prefix = () => mode === ENDLESS_CLASSIC ? "" : "new_";
  function draw() {
    if (!opened) return;
    showPage.ready()?.draw(info, first, mode, store.role.lev, Number(state.round) > 0 && Number(state.type) === mode, rotation);
  }

  async function readFirst(next: number, current: Current) {
    const reward = await session.request(23903, { type: next }, 23903);
    if (!current()) return;
    mode = next;
    first = reward;
  }

  async function refresh(current: Current, initial = false) {
    const [base, progress] = await Promise.all([session.request(23900, {}, 23900), session.request(23902, {}, 23902)]);
    if (!current()) return;
    info = base;
    state = progress;
    rotation = Date.now() + Number(base.next_time) * 1000;
    const next = Number(base.select_type);
    const resumeMode = Number(progress.round) > 0 ? Number(progress.type) : Number(base.type);
    await readFirst((initial ? resumeMode === next : mode !== ENDLESS_CLASSIC) && next > 0 ? next : ENDLESS_CLASSIC, current);
    if (current()) draw();
  }

  async function showRewards(current: Current, tab = 2) {
    const [view, art] = await Promise.all([rewards.front(), data()]);
    if (!current()) return;
    view.draw(art, mode, Number(info[prefix() + "current_round"]) || 1, first, true, tab);
    view.root.active = true;
  }

  async function takeFirst(id: number, current: Current) {
    if (!id || Number(first.status) !== 1) return;
    requireSuccess(await session.request(23904, { id, type: mode }, 23904), "奖励未领取");
    if (!current()) return;
    app.toast("领取成功");
    await readFirst(mode, current);
    if (!current()) return;
    draw();
    if (rewards.ready()?.root.activeInHierarchy) rewards.ready()!.draw(await data(), mode, Number(info[prefix() + "current_round"]), first, false);
  }

  async function showSupport(own: boolean, current: Current, reset: boolean) {
    const [team, view, hired, list] = await Promise.all([dungeonPartners(), support.front(),
      session.request(23906, {}, 23906), session.request(own ? 23905 : 23907, {}, own ? 23905 : 23907),
      own ? store.refreshHeroes() : undefined,
    ]);
    if (!current()) return;
    const selected = new Set(dungeonRows(own ? list.list : hired.list).map(row => own ? String(row.id) : supportKey(row)));
    const rows: EndlessSupportRow[] = own ? store.heroes.map(hero => ({ hero, selected: selected.has(String(hero.partner_id)) }))
      : dungeonRows(list.list).map(row => ({ row, hero: dungeonHero(row), name: String(row.name ?? ""), selected: selected.has(supportKey(row)) }));
    view.draw(own, rows.filter(row => isDungeonHero(team, row.hero)).sort((left, right) =>
      Number(right.selected) - Number(left.selected) || right.hero.power - left.hero.power), reset);
    ownSupport = own;
    view.root.active = true;
  }

  async function setSupport(own: boolean, item: EndlessSupportRow, current: Current) {
    if (own !== ownSupport || !support.ready()?.root.activeInHierarchy) return;
    const command = own ? 23908 : 23909;
    const { row, hero, selected } = item;
    const body = own ? { id: hero.partner_id } : { id: hero.partner_id, rid: row?.rid, srv_id: row?.srv_id, flag: Number(selected) };
    const reply = await session.request(command, body, command);
    requireSuccess(reply, "支援操作未完成");
    if (current() && support.ready()?.root.activeInHierarchy) await showSupport(own, current, false);
  }

  async function openFormationOrResume(current: Current) {
    await refresh(current);
    if (!current()) return;
    if (Number(state.round) > 0) {
      if (Number(state.type) !== mode) { app.toast("请切换到未结束的试炼继续挑战"); return; }
      await run(current);
      return;
    }
    const config = await data();
    if (Number(info.type) > 0 && Number(info.type) !== mode) { app.toast("今天已经选择了其他试炼"); return; }
    if (mode !== ENDLESS_CLASSIC && (store.role.lev < config.rotateLevel || Number(info.max_round) < config.rotateFloor)) {
      app.toast(`${config.rotateLevel}级且综合试炼通关${config.rotateFloor}关后开启`);
      return;
    }
    const target = mode, formKind = target === ENDLESS_CLASSIC ? ENDLESS_FORM : 33 + target;
    if (config.dailyCount > 0 && Number(info[prefix() + "day_pass_round"]) >= config.dailyCount) {
      const dialog = await confirm.front();
      if (!current() || !await dialog.open("今日常规通关奖励已达上限。仍可挑战首通奖励和排行榜，是否继续？") || !current()) return;
    }
    const [table, view, saved, hires, badge] = await Promise.all([dungeonPartners(), form.front(),
      session.request(11211, { type: formKind }, 11211), session.request(23906, {}, 23906), expeditionBadge(), store.refreshHeroes(),
    ]);
    if (!current()) return;
    const include = (hero: Hero) => {
      const camp = table.base[hero.bid]?.[1];
      return isDungeonHero(table, hero) && (target === ENDLESS_CLASSIC || camp === target || target === 4 && camp === 5);
    };
    const mine = store.heroes.filter(include);
    const maxPower = mine.reduce((highest, hero) => Math.max(highest, hero.power), 0);
    const loans = new Map<number, Msg>();
    const hired = dungeonRows(hires.list).flatMap(row => {
      const hero = dungeonHero(row), partner_id = 2000000 + hero.partner_id;
      if (!include(hero) || target !== ENDLESS_CLASSIC && hero.power > maxPower * 1.2) return [];
      loans.set(partner_id, row);
      return [{ ...hero, partner_id }];
    });
    const roster = mine.concat(hired);
    if (!roster.length) { app.toast("没有符合条件的五星英雄"); return; }
    const available = new Set(roster.map(hero => hero.partner_id));
    const base = localTeams.get(target) ?? saved;
    const prior = dungeonRows(base.pos_info).filter(row => available.has(Number(row.id))).slice(0, TEAM_SLOTS);
    const used = new Set<number>();
    const preferred = mine.slice().sort((left, right) => right.power - left.power).filter(hero => {
      if (used.has(hero.bid)) return false;
      used.add(hero.bid);
      return true;
    }).slice(0, TEAM_SLOTS).map((hero, index) => ({ id: hero.partner_id, pos: index + 1 }));
    let body: Msg | undefined;
    view.onSave(async (formation: Formation) => {
      if (!current()) return false;
      const slots = formation.slots.flatMap((hero, index) => hero ? [{ id: hero.partner_id, pos: index + 1 }] : []);
      const wire = slots.map(slot => {
        const loan = loans.get(slot.id);
        return loan ? { id: Number(loan.id), pos: slot.pos, owner_id: Number(loan.rid), owner_srv_id: String(loan.srv_id) }
          : { ...slot, owner_id: store.role.rid, owner_srv_id: store.role.srvId };
      });
      if (new Set(wire.map(slot => slot.id)).size !== wire.length) { app.toast("支援英雄和出战英雄编号冲突，请调整阵容"); return false; }
      localTeams.set(target, { formation_type: formation.formation_type, pos_info: slots.filter(slot => !loans.has(slot.id)) });
      body = { type: target, formation_type: formation.formation_type, pos_info: wire, hallows_id: 0 };
      return true;
    });
    view.open({ ...base, type: formKind, hallows_id: 0, pos_info: prior.length ? prior : preferred }, roster,
      async () => { if (body) await work(active => run(active, body)); }, {
        onlyTab: "无尽试炼", hideHallows: true,
        decorate: (cell, hero) => { if (loans.has(hero.partner_id)) badge(cell, 100, true); },
      });
  }

  async function run(current: Current, start?: Msg) {
    const config = await data();
    if (!current()) return;
    const frames = new Feed(session, [23900, 23910, 20027, 20002, 20004, 20006]);
    const disconnect = session.onDisconnect(() => { resolveChoice?.(-1); confirm.hide(); });
    const destroyed = () => frames.close();
    windows.layer("popup").once(Node.EventType.NODE_DESTROYED, destroyed);
    fighting = true;
    const leave = async () => {
      requireSuccess(await session.request(20008, {}, 20008), "未能结束试炼");
      const { msg: result } = await frames.take([20006]);
      await frames.take([23900]);
      return result;
    };
    try {
      if (start) requireSuccess(await session.request(23901, start, 23901), "无法开始试炼");
      else frames.send(23910);
      let final: Msg | undefined, wave = Number(state.round) || Number(info[prefix() + "current_round"]) || 1;
      while (current() && !final) {
        const next = await frames.take([23910, 20027, 20006]);
        if (next.cmd === 23910) {
          wave = Number(next.msg.round) || wave;
          battle.hide();
          if (Number(next.msg.is_select) !== 1) {
            const view = await confirm.front();
            if (!current() || !await view.open("上一场战斗不能继续播放，是否结束本次试炼并结算？")) break;
            final = await leave();
            continue;
          }
          const view = await buffs.front();
          await view.draw(next.msg);
          if (!current()) break;
          while (current()) {
            frames.ensureOpen();
            const id = await new Promise<number>(resolve => { resolveChoice = resolve; view.root.active = true; });
            resolveChoice = undefined;
            if (!current()) break;
            frames.ensureOpen();
            view.root.active = false;
            if (!id) { final = await leave(); break; }
            const reply = await session.request(23911, { buff_id: id }, 23911);
            if (Number(reply.code) === 1) break;
            app.toast(String(reply.msg || "选择增益失败"));
          }
        } else if (next.cmd === 20027) {
          if (Number(next.msg.combat_type) !== ENDLESS_COMBAT) throw new Error("收到的战斗类型不匹配");
          wave = Number(dungeonRows(next.msg.extra_args)[0]?.param) || wave;
          const scene = await battle.front();
          if (!current()) break;
          const result = await runFight(frames, scene, next.msg, config.map, 20006, false);
          if (Number(result.combat_type) !== ENDLESS_COMBAT) throw new Error("收到的结算类型不匹配");
          if (Number(result.result) !== 1) final = result;
        } else if (Number(next.msg.combat_type) === ENDLESS_COMBAT) {
          final = next.msg;
        }
      }
      battle.hide();
      if (!current()) return;
      await refresh(current);
      if (final && current()) {
        const [view, items] = await Promise.all([(Number(final.result) === 1 ? win : loss).front(), loadInventoryArt()]);
        if (current()) await view.open(`无尽试炼 · 第${wave}关`, h5Loot(items, dungeonRewards(final.item_rewards)), current);
      }
    } finally {
      disconnect();
      windows.layer("popup")?.off(Node.EventType.NODE_DESTROYED, destroyed);
      frames.close();
      resolveChoice = undefined;
      buffs.hide();
      battle.hide();
      fighting = false;
    }
  }

  return { open, close, fighting: () => fighting };
}

function requireSuccess(reply: Msg, fallback: string) {
  if (Number(reply.code) !== 1) throw new Error(String(reply.msg || fallback));
}

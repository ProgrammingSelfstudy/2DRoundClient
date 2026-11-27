// 水晶秘境 (the crystal mine, the original's AdventureMine*): the mines of a floor (20640), one mine (20641), the attack
// (11212 type 23, 20643, the fight to 20649), occupying with defenders (20646 type 96 heroes) or letting go (20660),
// giving a mine up (20651), the role's mines and miners (20652, 20654), the challenge boxes (20647, 20648), buying
// challenges (20655), the defence log and striking back (20644, 20656) and the floors (20653). Opened by the sky island:
// on a mine floor instead of the rooms, or from the map's mine button once floor 10 is passed.
import { Node, type EventTouch } from "cc";
import type { AdventureArt, AdventureBase } from "./adventuredata";
import { battleMap } from "./adventuredata";
import { attempt, type App } from "./app";
import { Feed, runFight } from "./battleflow";
import { buildBattleScene } from "./battlescene";
import { H, W } from "./design";
import { isDungeonHero } from "./dungeonrules";
import { buildDungeonConfirm, buildDungeonRuleTip, buildDungeonSettlement } from "./dungeonresults";
import { buildFormPanel } from "./formpanel";
import type { PartnerTable } from "./herocell";
import {
  isMineFloor, MINE_COMBAT, MINE_DEF_FORM, MINE_FORM, mineArt, mineConst, mineLockCount, mineRate, mineRow, mineSlots, readPlaces,
  reachedMineFloors, rows, type MineArt, type MinePlace,
} from "./minedata";
import {
  buildMineFight, buildMineLayers, buildMineRecord, buildMineResult, buildMineWindow, buildMyMines, readLogs, readMyMines,
  showMineBoxTip, type MineLog, type MineShow, type MyMine,
} from "./minewindows";
import type { Msg } from "./shared/proto/codec";
import { blockInput } from "./ui";

export interface MineHost {
  art(): AdventureArt | undefined;
  partners(): PartnerTable | undefined;
  base(): AdventureBase | undefined;
  now(): number;
  // 继续冒险 on the floor the role stands on: 20620 {room 13, action 1}; true when the next floor is shown
  goOn(): Promise<boolean>;
  // the mine window was the floor itself: leaving it leaves the sky island
  leave(): void;
}

type Current = () => boolean;

export function mineFeature(app: App, host: MineHost) {
  const { windows, session, store } = app;
  const request = (command: number, body: Msg = {}) => session.request(command, body, command);
  const tap = (task: () => Promise<unknown>) => attempt(app, task);
  let floor = 0, asFloor = false, serial = 0, fighting = false, last: Msg | undefined;
  let places: MinePlace[] = [], fought = 0, taken = new Set<number>(), refreshIn = 5;
  let clock: ReturnType<typeof setInterval> | undefined;

  const page = windows.define("popup", async parent => {
    const art = host.art()!, mine = mineArt(art)!;
    return buildMineWindow(parent, mine, { rid: store.role.rid, srvId: store.role.srvId }, {
      back: () => { if (!fighting) leave(); },
      rules: (node: Node, event: EventTouch) => tap(async () => (await rule.front()).open(mine.explain.join("\n"), node, event, 600)),
      record: () => tap(openRecord),
      layers: () => tap(openLayers),
      goOn: () => tap(goOn),
      mine: () => tap(() => openMyMines()),
      buy: () => tap(() => buy(false)),
      place: spot => tap(() => openPlace(spot)),
      box: (num, node) => tap(() => takeBox(num, node)),
    });
  }, window => { window.root.active = false; });
  const dialog = windows.define("popup", async parent => {
    const root = new Node("mine_dialogs");
    root.layer = parent.layer;
    parent.addChild(root);
    return { root };
  }, window => window.root.removeAllChildren());
  const top = windows.define("popup", async parent => {
    const root = new Node("mine_result_host");
    root.layer = parent.layer;
    parent.addChild(root);
    return { root };
  }, window => window.root.removeAllChildren());
  const rule = windows.define("popup", buildDungeonRuleTip, window => { window.root.active = false; });
  const confirm = windows.define("popup", buildDungeonConfirm, window => window.close());
  const lost = windows.define("popup", parent => buildDungeonSettlement(parent, false), window => window.close());
  const form = windows.define("popup", parent => buildFormPanel(parent, app.toast, () => store.role.lev), window => window.close());
  const battle = windows.define("popup", async parent => {
    const scene = await buildBattleScene(parent, "battle", undefined, true);
    blockInput(scene.root, W, H);
    return scene;
  }, scene => { scene.stop(); scene.show(false); });

  const mine = (): MineArt => mineArt(host.art()!)!;
  const passId = () => host.base()?.passId ?? 0;
  const ask = async (text: string) => (await confirm.front()).open(text);
  const maxFree = () => mineConst(mine(), "free_attack", 10), maxBuy = () => mineConst(mine(), "diamond_attack", 3);
  const lockCount = () => mineLockCount(mine(), store.role.lev, store.role.vipLev);

  // openAdventureMineWindow: asFloor when the sky island stands on this mine floor (the window replaces the rooms)
  async function open(target: number, options: { asFloor?: boolean; effect?: boolean; room?: number } = {}) {
    const art = host.art(), m = art && mineArt(art);
    if (!m || !isMineFloor(m, target)) return;
    if (passId() < target) { app.toast("冒险第十层可进入水晶秘境，采集珍贵晶石精炼神技"); return; }
    const mine = ++serial;
    floor = target;
    asFloor = !!options.asFloor;
    dialog.hide();
    const view = await page.front();
    if (mine !== serial) return;
    view.root.active = true;
    await Promise.all([refresh(1), boxes()]);
    if (mine !== serial) return;
    if (options.effect && art) view.enterEffect(art.enterEffect);
    startClock();
    if (options.room) await gotoRoom(options.room);
  }

  function startClock() {
    stopClock();
    refreshIn = 5;
    const tick = () => {
      const view = page.ready();
      if (!view?.root.activeInHierarchy) { stopClock(); return; }
      view.clock((host.base()?.end ?? 0) - host.now());
      if (--refreshIn <= 0) { refreshIn = 5; void refresh(0).catch(() => {}); } // update_all_mine_time
    };
    tick();
    clock = setInterval(tick, 1000);
  }
  function stopClock() { if (clock) clearInterval(clock); clock = undefined; }

  async function refresh(notice = 0) {
    const msg = await request(20640, { floor, is_notice: notice });
    if (Number(msg.floor) !== floor) return;
    last = msg;
    places = readPlaces(msg);
    const view = page.ready();
    if (view?.root.activeInHierarchy) await view.places(msg, places, lockCount(), maxFree(), maxBuy());
  }

  async function boxes() {
    const msg = await request(20647);
    fought = Number(msg.had_combat_num);
    taken = new Set(rows(msg.num_list).map(row => Number(row.num)));
    page.ready()?.boxes(fought, taken);
  }

  function leave() {
    serial++;
    stopClock();
    dialog.hide();
    top.hide();
    page.hide();
    if (asFloor) host.leave();
  }

  function close() { serial++; stopClock(); dialog.hide(); top.hide(); form.hide(); page.hide(); }

  // onGotoAdventure: on the floor the role stands on, 继续冒险 goes to the next floor; elsewhere back to the sky island
  async function goOn() {
    const base = host.base();
    if (base && base.floor === floor && isMineFloor(mine(), base.floor)) {
      if (await host.goOn()) close();
      return;
    }
    close();
    if (asFloor) host.leave();
  }

  // gotoAdventureFloorRoom / AdventureMineItem: 0 a guard's mine, 1 another role's, 2 the role's own
  const showOf = (spot: MinePlace): MineShow =>
    spot.rid === 0 ? 0 : spot.rid === store.role.rid && spot.srvId === store.role.srvId ? 2 : 1;
  async function gotoRoom(room: number) {
    const spot = places.find(p => p.room === room);
    if (spot) await openPlace(spot);
  }

  let panel: Awaited<ReturnType<typeof buildMineFight>> | undefined, panelRoom = 0, panelMsg: Msg | undefined;
  async function openPlace(spot: MinePlace) {
    const holder = await dialog.front();
    holder.root.removeAllChildren();
    const show = showOf(spot), at = floor, current = serial;
    panelRoom = spot.room;
    panel = await buildMineFight(holder.root, mine(), host.partners() ?? { base: {} } as never, {
      challenge: () => tap(() => challenge(at, spot.room)),
      giveUp: () => tap(() => giveUp(at, spot.room)),
      defend: () => tap(() => defend(at, spot.room)),
      close: () => { panel = undefined; dialog.hide(); },
    });
    const msg = await request(20641, { floor: at, room_id: spot.room });
    if (current !== serial || !panel || panelRoom !== spot.room) return;
    panelMsg = msg;
    await panel.set(msg, show, passId(), at, host.now);
  }

  // onClickBtnChallenge: protection, challenges left (or buy one), the occupy limit, the low floor decay, then the team
  async function challenge(at: number, room: number, skip: { occupy?: boolean; bought?: boolean } = {}) {
    const msg = panelMsg;
    if (!msg || !last) return;
    const protect = mineConst(mine(), "protect_time", 30) * 60 - (host.now() - Number(msg.occupy_time));
    if (Number(msg.rid) !== 0 && protect > 0) {
      const minutes = Math.floor(protect / 60);
      app.toast(minutes > 0 ? `该灵矿现在还不能进攻哦，${minutes}分钟后再来吧！` : `该灵矿现在还不能进攻哦，${Math.floor(protect % 60)}秒后再来吧！`);
      return;
    }
    const count = Number(last.count), bought = Number(last.buy_count);
    if (count === 0 && bought >= maxBuy()) { app.toast("已达到今日挑战次数上限"); return; }
    if (!skip.occupy && Number(last.occupy_count) >= lockCount()) {
      if (await ask("当前灵矿占领数量已达上限,确定进攻吗?")) await challenge(at, room, { ...skip, occupy: true });
      return;
    }
    if (!skip.bought && count === 0) { await buy(true); return; }
    const row = mineRow(mine(), Number(msg.mine_id));
    const hook = row?.hook_items[0];
    if (hook) {
      const [amount, dec] = mineRate(mine(), passId(), at, hook[1]);
      if (hook[1] - amount > 0 && !await ask(`确定进攻该层灵矿吗？\n(因层数过低, 该层灵矿收益将会减少${dec / 10}%)`)) return;
    }
    await attackTeam(at, room);
  }

  // the five-star heroes H5 lets fight (the server filters the same way)
  function fighters() {
    const table = host.partners();
    return store.heroes.filter(hero => !table || isDungeonHero(table, hero));
  }

  // openFormGoFightPanel(Fun_Form.Adventure_Mine): the saved type 23 team, 开战 saves it and attacks
  async function attackTeam(at: number, room: number) {
    const heroes = fighters();
    if (!heroes.length) { app.toast("没有可以出战的五星英雄"); return; }
    const [panelView, saved] = await Promise.all([form.front(), request(11211, { type: MINE_FORM })]);
    const ids = new Set(heroes.map(hero => hero.partner_id));
    const kept = rows(saved.pos_info).filter(row => ids.has(Number(row.id)));
    const initial = kept.length ? kept : heroes.slice().sort((a, b) => b.power - a.power).slice(0, 6).map((hero, i) => ({ pos: i + 1, id: hero.partner_id }));
    let team: Msg = {};
    panelView.onSave(async draft => {
      team = {
        formation_type: draft.formation_type, hallows_id: 0,
        pos_info: draft.slots.flatMap((hero, i) => hero ? [{ pos: i + 1, id: hero.partner_id }] : []),
      };
      const reply = await request(11212, { ...team, type: MINE_FORM });
      if (Number(reply.code) !== 1) throw new Error(String(reply.msg || "保存阵容失败"));
      return true;
    });
    panelView.open({ ...saved, type: MINE_FORM, hallows_id: 0, pos_info: initial }, heroes, () => attack(at, room),
      { onlyTab: "水晶秘境", hideHallows: true, include: hero => ids.has(hero.partner_id) });
  }

  async function attack(at: number, room: number) {
    if (fighting) return;
    const current = serial, still: Current = () => current === serial;
    const feed = new Feed(session, [20027, 20002, 20004, 20649]);
    fighting = true;
    let result: Msg | undefined;
    try {
      const scene = await battle.front();
      feed.ensureOpen();
      const reply = await request(20643, { floor: at, room_id: room, is_skip: 0 });
      if (reply.msg) app.toast(String(reply.msg));
      if (Number(reply.code) !== 1) return;
      panel = undefined;
      dialog.hide();
      const { msg: intro } = await feed.take([20027]);
      if (Number(intro.combat_type) !== MINE_COMBAT) throw new Error("水晶秘境战斗数据有误");
      const art = host.art()!;
      try {
        result = await runFight(feed, scene, intro, battleMap(art, at), 20649, false);
      } catch (error) {
        if (!still() || feed.closed) throw error;
        scene.stop();
        await request(20062);
        result = (await feed.take([20649], 4000)).msg;
      }
    } finally {
      feed.close();
      fighting = false;
      battle.hide();
    }
    if (!result || !still()) return;
    await Promise.all([refresh(0), boxes()]);
    if (Number(result.result) === 1) await openResult(result);
    else { const window = await lost.front(); if (still()) await window.open("当前战斗：水晶秘境", [], still); }
  }

  // AdventureMineFightResultPanel: 占领 opens the defenders' team, 放弃占领 tells the server (20660), the time runs out alone
  async function openResult(msg: Msg) {
    const holder = await top.front();
    holder.root.removeAllChildren();
    const at = Number(msg.floor), room = Number(msg.room_id);
    const view = await buildMineResult(holder.root, mine(), msg, host.now, {
      occupy: () => tap(async () => { view.stop(); top.hide(); await defenders(at, room, true, Number(msg.end_time)); }),
      giveUp: () => tap(async () => { view.stop(); top.hide(); await request(20660, { floor: at, room_id: room }); }),
      timeout: () => top.hide(),
    });
  }

  // openAdventureMineFormGoFightPanel(Fun_Form.Adventure_Mine_Def): the heroes left in the mine; heroes guarding another
  // mine are not offered (20642)
  async function defenders(at: number, room: number, occupying: boolean, endTime = 0, formation?: Msg) {
    const [guarding] = await Promise.all([request(20642), store.refreshHeroes()]);
    const mineIds = new Set(rows(formation?.defense).map(row => Number(row.id)));
    const busy = new Set(rows(guarding.defense).map(row => Number(row.id)).filter(id => !mineIds.has(id)));
    const heroes = fighters().filter(hero => !busy.has(hero.partner_id));
    if (!heroes.length) { app.toast("没有可以驻守的五星英雄"); return; }
    const panelView = await form.front();
    const initial = mineIds.size ? rows(formation?.defense).map(row => ({ pos: Number(row.pos), id: Number(row.id) }))
      : heroes.slice().sort((a, b) => b.power - a.power).slice(0, 6).map((hero, i) => ({ pos: i + 1, id: hero.partner_id }));
    panelView.onSave(async draft => {
      if (occupying && endTime && host.now() > endTime) { app.toast("占领时间已过"); form.hide(); return false; }
      const reply = await request(20646, {
        floor: at, room_id: room, id: draft.formation_type, hallows_id: 0,
        pos_info: draft.slots.flatMap((hero, i) => hero ? [{ pos: i + 1, id: hero.partner_id }] : []),
      });
      if (reply.msg) app.toast(String(reply.msg));
      if (Number(reply.flag) !== 1) return false;
      form.hide();
      void request(20642);
      await refresh(0);
      if (!occupying && panel && panelRoom === room) {
        panelMsg = await request(20641, { floor: at, room_id: room });
        await panel.set(panelMsg, 2, passId(), at, host.now);
      }
      return false;
    });
    panelView.open({ type: MINE_DEF_FORM, formation_type: Number(formation?.id) || 1, hallows_id: 0, pos_info: initial }, heroes, undefined,
      { onlyTab: "灵矿防守", hideHallows: true, include: hero => !busy.has(hero.partner_id) });
  }

  async function defend(at: number, room: number) {
    if (panelMsg) await defenders(at, room, false, 0, panelMsg);
  }

  async function giveUp(at: number, room: number) {
    if (!await ask("确定要放弃占领吗？\n(放弃后只能获得当前累积收益)")) return;
    const reply = await request(20651, { floor: at, room_id: room });
    if (reply.msg) app.toast(String(reply.msg));
    if (Number(reply.code) !== 1) return;
    panel = undefined;
    dialog.hide();
    void request(20642);
    await refresh(0);
  }

  // onBuyBtn: diamond_cost diamonds for one more challenge, at most diamond_attack a day
  async function buy(forFight: boolean) {
    if (!last) return;
    if (Number(last.buy_count) >= maxBuy()) { app.toast(forFight ? "已达到今日挑战次数上限" : "购买次数已达上限"); return; }
    const cost = mineConst(mine(), "diamond_cost", 50);
    if (!await ask(`${forFight ? "挑战次数不足, " : ""}是否花费 钻石${cost} 购买一次挑战次数？`)) return;
    const reply = await request(20655);
    if (reply.msg) app.toast(String(reply.msg));
    if (Number(reply.code) !== 1) return;
    last = { ...last, count: reply.count, buy_count: reply.buy_count };
    page.ready()?.counts(Number(reply.count), Number(reply.buy_count), maxFree(), maxBuy());
  }

  // onClickBoxBtn: a reached box is taken (20648), any other shows what it holds
  async function takeBox(num: number, node: Node) {
    const box = mine().boxes.find(b => b.num === num);
    if (!box) return;
    if (!taken.has(num) && num <= fought) {
      const reply = await request(20648, { num });
      if (reply.msg) app.toast(String(reply.msg));
      if (Number(reply.code) === 1) { taken.add(num); page.ready()?.boxes(fought, taken); }
      return;
    }
    const view = page.ready();
    if (view) await showMineBoxTip(view.root, box.items, node);
  }

  // the defence log: 反击 finds a mine of the attacker (20656), 前往查看 goes to the mine
  async function openRecord() {
    const msg = await request(20644);
    const holder = await dialog.front();
    holder.root.removeAllChildren();
    await buildMineRecord(holder.root, mine(), readLogs(msg), {
      strike: log => tap(() => strike(log)),
      look: log => tap(async () => { dialog.hide(); await goTo(log.floor, log.room); }),
      replay: () => app.toast("暂无战斗录像"),
    }, () => dialog.hide());
  }
  async function strike(log: MineLog) {
    const reply = await request(20656, { rid: log.rid, srvid: log.srvId });
    if (!Number(reply.floor) || !Number(reply.room_id)) { app.toast("对方已经没有可以攻占的灵矿了"); return; }
    dialog.hide();
    await goTo(Number(reply.floor), Number(reply.room_id));
  }

  async function goTo(target: number, room: number) {
    if (target !== floor) { await open(target, { asFloor: asFloor && host.base()?.floor === target, room }); return; }
    await gotoRoom(room);
  }

  async function openLayers() {
    const msg = await request(20653);
    const held = new Set(rows(msg.floor_list).map(row => Number(row.floor)));
    const holder = await dialog.front();
    holder.root.removeAllChildren();
    await buildMineLayers(holder.root, mine(), reachedMineFloors(mine(), passId()), passId(), held, target => tap(async () => {
      dialog.hide();
      if (target !== floor) await open(target, { asFloor: host.base()?.floor === target });
    }), () => dialog.hide());
  }

  async function openMyMines(keep?: { floor: number; room: number }) {
    const msg = await request(20652);
    const holder = await dialog.front();
    holder.root.removeAllChildren();
    const list = readMyMines(msg);
    await buildMyMines(holder.root, mine(), list, mineSlots(mine(), store.role.lev, store.role.vipLev), passId(), host.now, {
      go: m => tap(async () => { dialog.hide(); await goTo(m.floor, m.room); }),
      employ: (m: MyMine, type: number) => tap(async () => {
        const reply = await request(20654, { floor: m.floor, room_id: m.room, type });
        if (reply.msg) app.toast(String(reply.msg));
        if (Number(reply.code) === 1) await openMyMines({ floor: m.floor, room: m.room });
      }),
      record: () => tap(openRecord),
      notify: app.toast,
    }, () => dialog.hide(), keep);
  }

  return {
    open: (target: number, options?: { asFloor?: boolean; effect?: boolean; room?: number }) => open(target, options),
    close,
    fighting: () => fighting,
    floorOpen: () => !!page.ready()?.root.activeInHierarchy,
  };
}

// 空岛冒险 (the original's AdventureController): the round's heroes (20604/20605), the floor (20600/20602/20603), the potions
// (20609), the round boxes (20634) and what a room does (20620). The server reveals the rooms by itself (no 20608).
import { Node, type EventTouch } from "cc";
import {
  ADVENTURE_UI, adventureArt, battleMap, DOOR_ROOM, EVT, eventOf, isMonster, mergeRooms, readBase, readHeroes, readRooms, readSkills, ROOM,
  ADVENTURE_COMBAT, type AdventureArt, type AdventureBase, type AdventureHero, type AdventureRoom, type AdventureSkill,
} from "./adventuredata";
import { buildAdventureMap } from "./adventurepage";
import { buildAdventureChallenge, buildAdventureEntry, buildAdventureForm } from "./adventurewindows";
import { hasFile } from "./cdn";
import { attempt, type App } from "./app";
import { Feed, runFight } from "./battleflow";
import { buildBattleScene } from "./battlescene";
import { H, W } from "./design";
import { dungeonPartners } from "./dungeondata";
import { buildDungeonConfirm, buildDungeonRuleTip, buildDungeonSettlement } from "./dungeonresults";
import type { PartnerTable } from "./herocell";
import type { Msg } from "./shared/proto/codec";
import { blockInput } from "./ui";

export const ADVENTURE_LEVEL = 50; // data_adventure_const open_lev, city_data "冒险" 50级解锁

type Current = () => boolean;
interface Visit {
  art: AdventureArt; partners: PartnerTable; base?: AdventureBase; rooms: Map<number, AdventureRoom>;
  heroes: AdventureHero[]; selected: number; skills: AdventureSkill[]; boxes?: Msg; revision: number;
}

export function adventureFeature(app: App, onClose: () => void) {
  const { windows, session, store } = app;
  const request = (command: number, body: Msg = {}) => session.request(command, body, command);
  const tap = (task: () => Promise<unknown>) => attempt(app, task);
  let visit: Visit | undefined, opening = 0, fighting = false, timeOffset = 0;
  let clock: ReturnType<typeof setInterval> | undefined;
  const now = () => Math.floor(Date.now() / 1000) + timeOffset;
  const syncClock = (msg?: Msg) => { const time = Number(msg?.time); if (time > 0) timeOffset = time - Math.floor(Date.now() / 1000); };

  const page = windows.define("popup", async parent => {
    const art = await adventureArt();
    return buildAdventureMap(parent, art, await dungeonPartners(), {
      back: () => { if (!fighting) close(); },
      room: room => tap(() => openRoom(room)),
      hero: hero => tap(() => choose(hero)),
      skill: () => app.toast("药剂暂未开放"),
      box: () => app.toast("回合宝箱暂未开放"),
      shop: () => app.toast("冒险商城暂未开放"),
      buffs: () => app.toast(visit?.boxes ? "暂无属性加成" : "暂无属性加成"),
      rules: (node: Node, event: EventTouch) => tap(async () => (await rule.front()).open(art.explain.join("\n"), node, event, 560)),
      rank: () => app.toast("排行暂未开放"),
    });
  }, window => window.root.active = false);
  const form = windows.define("popup", async parent => {
    const root = new Node("adventure_form_host");
    root.layer = parent.layer;
    parent.addChild(root);
    return { root };
  }, window => window.root.removeAllChildren());
  const dialog = windows.define("popup", async parent => {
    const root = new Node("adventure_dialogs");
    root.layer = parent.layer;
    parent.addChild(root);
    return { root };
  }, window => window.root.removeAllChildren());
  const rule = windows.define("popup", buildDungeonRuleTip, window => { window.root.active = false; });
  const confirm = windows.define("popup", buildDungeonConfirm, window => window.close());
  const won = windows.define("popup", parent => buildDungeonSettlement(parent, true), window => window.close());
  const lost = windows.define("popup", parent => buildDungeonSettlement(parent, false), window => window.close());
  const battle = windows.define("popup", async parent => {
    const scene = await buildBattleScene(parent, "battle", undefined, true);
    blockInput(scene.root, W, H);
    return scene;
  }, scene => { scene.stop(); scene.show(false); });
  let challenge: Awaited<ReturnType<typeof buildAdventureChallenge>> | undefined;

  function paint() {
    const view = page.ready();
    if (!visit || !view?.root.activeInHierarchy) return;
    if (visit.base) view.draw(visit.base, visit.rooms);
    view.heroes(visit.heroes, visit.selected);
    view.skills(visit.skills);
    view.boxes(visit.boxes);
    if (visit.base) view.clock(visit.base.end, now());
  }

  syncClock(session.last.get(1169));
  const stops = [
    session.on(1169, syncClock),
    session.on(20600, msg => { if (visit) { visit.base = readBase(msg); paint(); } }),
    session.on(20602, msg => { if (visit) { visit.rooms = readRooms(msg); visit.revision++; paint(); } }),
    session.on(20603, msg => { if (visit) { visit.rooms = mergeRooms(visit.rooms, msg); visit.revision++; paint(); } }),
    session.on(20604, msg => {
      if (!visit) return;
      visit.heroes = readHeroes(msg).filter(hero => !!visit!.partners.base[hero.bid]);
      visit.selected = Number(msg.id) || visit.selected;
      paint();
    }),
    session.on(20609, msg => { if (visit) { visit.skills = readSkills(msg); paint(); } }),
    session.on(20634, msg => { if (visit) { visit.boxes = msg; paint(); } }),
    session.on(20624, msg => challenge?.hp(Number(msg.hp_per))),
    session.on(20606, msg => { if (visit) app.toast(`本层收获 ${(msg.items_list as Msg[] | undefined)?.length ?? 0} 种奖励`); }),
  ];
  windows.layer("popup").once(Node.EventType.NODE_DESTROYED, () => { stops.forEach(stop => stop()); stopClock(); });

  function stopClock() { if (clock) clearInterval(clock); clock = undefined; }

  async function open() {
    if (store.role.lev < ADVENTURE_LEVEL) { app.toast(`${ADVENTURE_LEVEL}级开启空岛冒险`); return; }
    const serial = ++opening;
    const [art, partners] = await Promise.all([adventureArt(), dungeonPartners(), store.refreshHeroes()]);
    if (serial !== opening) return;
    visit = { art, partners, rooms: new Map(), heroes: [], selected: 0, skills: [], revision: 0 };
    await Promise.all([request(20600), request(20604)]);
    if (serial !== opening || !visit) return;
    if (!visit.heroes.length) { await openForm(serial); return; }
    await showMap(serial);
  }

  async function openForm(serial: number) {
    const host = await form.front();
    if (serial !== opening || !visit) return;
    host.root.removeAllChildren();
    await buildAdventureForm(host.root, visit.partners, store.heroes, ids => tap(async () => {
      if (!ids.length) { app.toast("请选择出战英雄"); return; }
      const reply = await request(20605, { plist: ids.map(id => ({ id })) });
      if (Number(reply.code) !== 1) { app.toast(String(reply.msg || "无法出战")); return; }
      form.hide();
      await request(20604);
      await showMap(serial);
    }), () => { form.hide(); if (!visit?.heroes.length) close(); });
  }

  async function showMap(serial: number) {
    const view = await page.front();
    if (serial !== opening || !visit) return;
    view.root.active = true;
    await Promise.all([request(20602), request(20609), request(20634)]);
    paint();
    stopClock();
    clock = setInterval(() => {
      const view = page.ready();
      if (visit?.base && view?.root.activeInHierarchy) view.clock(visit.base.end, now());
    }, 1000);
  }

  function close(notify = true) {
    opening++;
    stopClock();
    page.hide();
    form.hide();
    dialog.hide();
    challenge = undefined;
    const active = visit;
    visit = undefined;
    if (active && notify) onClose();
  }

  async function choose(hero: AdventureHero) {
    if (hero.nowHp <= 0) { app.toast("死亡英雄无法选择"); return; }
    const reply = await request(20610, { id: hero.partner_id });
    if (Number(reply.code) !== 1) { app.toast(String(reply.msg || "该英雄无法出战")); return; }
    if (visit) { visit.selected = hero.partner_id; paint(); }
  }

  // AdventureMainWindow.clickCellItem
  async function openRoom(room: AdventureRoom) {
    if (!visit || fighting) return;
    const event = eventOf(visit.art, room.evt);
    if (room.status === ROOM.lock) { app.toast("击败附近守卫后可探索该区域"); return; }
    if (room.status === ROOM.canOpen || !event) return;
    if (room.status === ROOM.over) {
      if (event.evt_type === EVT.next) await nextFloor(room);
      return;
    }
    if (isMonster(event.evt_type)) { await openChallenge(room); return; }
    if (event.evt_type === EVT.effect || event.evt_type === EVT.buff || event.evt_type === EVT.skill) {
      await act(room, 1, [{ type: 4, val: 1 }]);
      return;
    }
    app.toast("该事件暂未开放");
  }

  async function act(room: AdventureRoom, action: number, ext: Msg[] = []) {
    const reply = await request(20620, { room_id: room.id, action, ext_list: ext });
    if (Number(reply.code) === 0 && reply.msg) app.toast(String(reply.msg));
    return reply;
  }

  async function nextFloor(room: AdventureRoom) {
    if (!visit) return;
    const unexplored = [...visit.rooms.values()].some(r => r.status === ROOM.canOpen || r.status === ROOM.open);
    const sure = await (await confirm.front()).open(unexplored ? "本层还有未探索区域，此时进入下一层可能会错过事件奖励，是否继续？"
      : "进入下一层后，将无法返回该层，是否进入？");
    if (sure) await act(room, 1);
  }

  async function openChallenge(room: AdventureRoom) {
    if (!visit) return;
    if (visit.heroes.every(hero => hero.nowHp <= 0)) { app.toast("英雄全部阵亡,本轮冒险已结束!"); return; }
    const host = await dialog.front();
    if (!visit) return;
    host.root.removeAllChildren();
    const current = visit;
    challenge = await buildAdventureChallenge(host.root, current.art, current.partners, room, current.heroes, current.selected, {
      select: hero => tap(() => choose(hero)),
      fight: () => tap(() => fight(room)),
      close: () => { challenge = undefined; dialog.hide(); },
    });
    await act(room, 0);
  }

  async function fight(room: AdventureRoom) {
    if (!visit || fighting) return;
    const current = visit;
    const still: Current = () => visit === current;
    const feed = new Feed(session, [20027, 20002, 20004, 20006]);
    fighting = true;
    try {
      const scene = await battle.front();
      feed.ensureOpen();
      const reply = await act(room, 1);
      if (Number(reply.code) !== 2) return;
      challenge = undefined;
      dialog.hide();
      const { msg: intro } = await feed.take([20027]);
      if (Number(intro.combat_type) !== ADVENTURE_COMBAT) throw new Error("空岛冒险战斗数据有误");
      let result: Msg;
      try {
        result = await runFight(feed, scene, intro, battleMap(current.art, current.base?.floor ?? 1), 20006, false);
      } catch (error) {
        if (!still() || feed.closed) throw error;
        scene.stop();
        await request(20062);
        result = (await feed.take([20006], 4000)).msg;
      }
      battle.hide();
      if (!still()) return;
      void request(20634); // the kills toward the round boxes (the original pushes 20634 after a fight)
      const window = await (Number(result.result) === 1 ? won : lost).front();
      if (still()) await window.open("当前战斗：空岛冒险", [], still);
    } finally {
      feed.close();
      fighting = false;
      battle.hide();
      paint();
    }
  }

  return {
    open, close, fighting: () => fighting, doorRoom: DOOR_ROOM,
    async entry(parent: Node) {
      if (!hasFile(ADVENTURE_UI)) return undefined;
      return buildAdventureEntry(parent, await adventureArt(), store.role.lev, () => tap(open));
    },
  };
}

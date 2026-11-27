// 空岛冒险 (the original's AdventureController): the round's heroes (20604/20605), the floor (20600/20602/20603), the potions
// (20609), the round boxes (20634) and what a room does (20620). The server reveals the rooms by itself (no 20608).
import { Node, type EventTouch } from "cc";
import {
  ADVENTURE_UI, adventureArt, battleMap, DOOR_ROOM, EVT, eventOf, isMonster, mergeRooms, readBase, readHeroes, readRooms, readSkills, ROOM,
  ADVENTURE_COMBAT, type AdventureArt, type AdventureBase, type AdventureHero, type AdventureRoom, type AdventureSkill,
} from "./adventuredata";
import { buildAdventureMap } from "./adventurepage";
import {
  buildAnswer, buildAnswerStart, buildFloorResult, buildGuess, GUESS_CLOSE_DELAY, buildMerchant, buildNpc, buildOtherNpc, buildTreasure,
} from "./adventureevents";
import { buildAdventureChallenge, buildAdventureEntry, buildAdventureForm } from "./adventurewindows";
import { buildBoxRewards, buildIslandShop, buildShotKill, buildUseHp, potionHolding } from "./adventurepotions";
import { mineFeature } from "./mine";
import { isMineFloor, maxMineFloor, mineArt } from "./minedata";
import { hasFile, loadJson } from "./cdn";
import { attempt, type App } from "./app";
import { Feed, runFight } from "./battleflow";
import { buildBattleScene } from "./battlescene";
import { H, W } from "./design";
import { dungeonPartners } from "./dungeondata";
import { buildDungeonConfirm, buildDungeonGains, buildDungeonRuleTip, buildDungeonSettlement } from "./dungeonresults";
import type { PartnerTable } from "./herocell";
import { itemName } from "./inventorydialog";
import type { ItemTable } from "./inventorymodel";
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
      skill: index => tap(() => useSkill(index)),
      box: (status: number) => tap(() => roundBox(status)),
      shop: () => tap(openShop),
      buffs: (node: Node, event: EventTouch) => tap(() => showBuffs(node, event)),
      rules: (node: Node, event: EventTouch) => tap(async () => (await rule.front()).open(art.explain.join("\n"), node, event, 560)),
      rank: () => app.toast("排行暂未开放"),
      mine: () => tap(async () => {
        const floor = visit?.base ? maxMineFloor(mineArt(art), visit.base.passId) : 0;
        if (floor) await crystal.open(floor, { effect: true });
      }),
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
  // 水晶秘境: on a mine floor the mine window stands in for the rooms; 继续冒险 there takes the door (20620 {13, 1})
  const crystal = mineFeature(app, {
    art: () => visit?.art,
    partners: () => visit?.partners,
    base: () => visit?.base,
    now,
    goOn: async () => {
      if (!visit) return false;
      const reply = await request(20620, { room_id: DOOR_ROOM, action: 1, ext_list: [] });
      if (Number(reply.code) !== 2) { if (reply.msg) app.toast(String(reply.msg)); return false; }
      await showMap(opening);
      return true;
    },
    leave: () => close(),
  });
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
  // the event window open now and what it does with the server's answers (controller handle20621/20623/20627/20628/20630/20631)
  let eventView: { room: number; on: Partial<Record<number, (msg: Msg) => void>> } | undefined;
  const gains = windows.define("popup", buildDungeonGains, window => window.close());
  async function showGains(items: unknown) {
    const loot = ((items as Msg[] | undefined) ?? []).map(row => [Number(row.bid), Number(row.num)] as const).filter(([bid, num]) => bid > 0 && num > 0);
    if (!loot.length || !visit) return;
    const current = visit;
    await (await gains.front()).open(loot as [number, number][], () => visit === current);
  }
  // the room lines name assets as <assets=bid/>; the item table is in a lazily loaded group, so the line never waits for it
  let itemTable: ItemTable | undefined, itemLoad: Promise<void> | undefined;
  const ASSET_NAMES: Record<number, string> = { 1: "贝里", 3: "钻石", 5: "船长经验", 22: "英雄经验" };
  function gainLine(markup: string) {
    itemLoad ??= loadJson<ItemTable>("tables/items.json").then(table => { itemTable = table; }, () => { itemLoad = undefined; });
    return markup.replace(/<assets=(\d+)\s*\/>/g, (_, bid) => itemTable ? itemName(itemTable, Number(bid)) : ASSET_NAMES[Number(bid)] ?? "")
      .replace(/<[^>]*>/g, "");
  }
  function closeEvent() { eventView = undefined; challenge = undefined; dialog.hide(); }
  async function eventHost() {
    const host = await dialog.front();
    host.root.removeAllChildren();
    return host.root;
  }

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
    session.on(20600, msg => {
      if (!visit) return;
      visit.base = readBase(msg);
      if (isMineFloor(mineArt(visit.art), visit.base.floor) && page.ready()?.root.activeInHierarchy) {
        page.ready()!.root.active = false; // the door led to a mine floor: the mine window takes its place
        void tap(() => crystal.open(visit!.base!.floor, { asFloor: true, effect: true }));
        return;
      }
      paint();
    }),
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
    // what a room paid (12741 获得<assets=1/>32000 or 获得<div…>name</div>…), shown as a plain line like the original's tip
    session.on(12741, msg => { const text = visit ? gainLine(String(msg.msg ?? "")) : ""; if (text) app.toast(text); }),
    session.on(20606, msg => { if (visit) void tap(async () => { closeEvent(); await buildFloorResult(await eventHost(), msg, closeEvent); }); }),
    ...[20621, 20623, 20627, 20628, 20630, 20631].map(cmd => session.on(cmd, msg => eventView?.on[cmd]?.(msg))),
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
    if (visit?.base && isMineFloor(mineArt(visit.art), visit.base.floor)) {
      page.hide();
      await crystal.open(visit.base.floor, { asFloor: true, effect: true });
      return;
    }
    const view = await page.front();
    if (serial !== opening || !visit) return;
    view.root.active = true;
    await Promise.all([request(20602), request(20609), request(20634), request(20601)]);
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
    crystal.close();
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
      else if (event.evt_type === EVT.shop) await openEvent(room, event);
      return;
    }
    if (isMonster(event.evt_type)) { await openChallenge(room); return; }
    if (event.evt_type === EVT.effect || event.evt_type === EVT.buff || event.evt_type === EVT.skill) {
      await act(room, 1, [{ type: 4, val: 1 }]);
      return;
    }
    await openEvent(room, event);
  }

  // AdventureController.openWindowByConfig for the events with a window of their own
  async function openEvent(room: AdventureRoom, event: NonNullable<ReturnType<typeof eventOf>>) {
    if (!visit) return;
    const art = visit.art;
    const finish = (msg: Msg, text = String(msg.msg ?? "")) => {
      closeEvent();
      if (text) app.toast(text);
      void showGains(msg.items);
    };
    switch (event.evt_type) {
      case EVT.answer: {
        await buildAnswerStart(await eventHost(), event, () => tap(async () => {
          const view = await buildAnswer(await eventHost(), art, index => tap(() => act(room, 1, [{ type: 1, val: index }])), closeEvent);
          eventView = { room: room.id, on: { 20623: msg => void view.update(msg).then(() => {
            if (Number(msg.ret) !== 0 && Number(msg.bid) === 0 && eventView?.room === room.id) {
              closeEvent();
              if (msg.ret_msg) app.toast(String(msg.ret_msg));
              void showGains(msg.ret_items);
            }
          }) } };
          await act(room, 0);
        }), closeEvent);
        return;
      }
      case EVT.npc: case EVT.npcTalk: {
        const pick = (index: number) => tap(() => act(room, 1, [{ type: 1, val: index }]));
        const view = event.evt_type === EVT.npc ? await buildNpc(await eventHost(), art, pick, closeEvent)
          : await buildOtherNpc(await eventHost(), art, event, pick, closeEvent);
        eventView = { room: room.id, on: { 20627: msg => view.update(msg), 20628: msg => finish(msg) } };
        await act(room, 0);
        return;
      }
      case EVT.guess: {
        const view = await buildGuess(await eventHost(), art, event, (bet, finger) => tap(() => act(room, 1, [{ type: 2, val: bet }, { type: 1, val: finger }])), closeEvent);
        eventView = { room: room.id, on: { 20621: msg => { view.result(msg); setTimeout(() => { if (eventView?.room === room.id) finish(msg, ""); }, GUESS_CLOSE_DELAY); } } };
        return;
      }
      case EVT.box: {
        await buildTreasure(await eventHost(), event, () => tap(() => act(room, 1, [{ type: 1, val: 0 }])), closeEvent);
        eventView = { room: room.id, on: { 20630: msg => finish(msg, "") } };
        return;
      }
      case EVT.shop: {
        const view = await buildMerchant(await eventHost(), id => tap(() => act(room, 1, [{ type: 1, val: id }])), closeEvent);
        eventView = { room: room.id, on: { 20631: msg => { if (Number(msg.type) === 1) void view.update(msg); } } };
        await act(room, 0);
        return;
      }
    }
    app.toast("该事件暂未开放");
  }

  // AdventureMainWindow.handleSkillChoose: 1 生命药剂 on a hero, 2 驱魂药剂 on a guard, 3 召唤商人 at once (20607)
  async function useSkill(index: number) {
    if (!visit) return;
    const current = visit, skill = potionHolding(current.skills, index);
    const use = async (val: number) => {
      const reply = await request(20607, { skill_id: index, val });
      if (reply.msg) app.toast(String(reply.msg));
      if (Number(reply.code) === 1 && index !== 3) closeEvent(); // the summoned merchant's window stays open
      else if (Number(reply.code) !== 1 && index === 3) closeEvent();
    };
    if (index === 1) {
      if (current.heroes.every(hero => hero.nowHp <= 0)) { app.toast("没有可使用英雄"); return; }
      await buildUseHp(await eventHost(), current.art, current.partners, current.heroes, skill, id => tap(() => use(id)), closeEvent);
      eventView = { room: 0, on: {} };
    } else if (index === 2) {
      const guards = (await request(20611)).room_list as Msg[] | undefined ?? [];
      await buildShotKill(await eventHost(), current.art, current.partners, guards, skill, {
        use: room => tap(() => use(room)),
        buy: () => tap(async () => { const reply = await request(20636, { num: 1 }); if (reply.msg) app.toast(String(reply.msg)); }),
        close: closeEvent,
      });
      eventView = { room: 0, on: {} };
    } else {
      const merchant = await buildMerchant(await eventHost(), id => tap(async () => {
        const reply = await request(20633, { id });
        if (reply.msg) app.toast(String(reply.msg));
        if (Number(reply.code) === 1) await merchant.mark(id);
      }), closeEvent);
      eventView = { room: 0, on: { 20631: msg => { if (Number(msg.type) === 2) void merchant.update(msg); } } };
      await use(0);
    }
  }

  // the round box button: take what the kills opened (20635 {id 0}) or look at the boxes
  async function roundBox(status: number) {
    if (!visit) return;
    if (status === 1) {
      const reply = await request(20635, { id: 0 });
      if (reply.msg) app.toast(String(reply.msg));
      return;
    }
    const current = visit;
    await buildBoxRewards(await eventHost(), current.art, current.boxes, id => tap(async () => {
      const reply = await request(20635, { id });
      if (reply.msg) app.toast(String(reply.msg));
      closeEvent();
    }), closeEvent);
    eventView = { room: 0, on: {} };
  }

  async function openShop() {
    const shop = await buildIslandShop(await eventHost(), (id, question) => tap(async () => {
      if (!question) { app.toast("该物品已被购买"); return; }
      if (!await (await confirm.front()).open(question)) return;
      const reply = await request(20633, { id });
      if (reply.msg) app.toast(String(reply.msg));
      await shop.update(((await request(20632)).list as Msg[] | undefined) ?? []);
    }), closeEvent);
    eventView = { room: 0, on: {} };
    await shop.update(((await request(20632)).list as Msg[] | undefined) ?? []);
  }

  // 属性加成: the buffs of the round (20601), described by the round-start buff they come from
  async function showBuffs(node: Node, event: EventTouch) {
    if (!visit) return;
    const list = (session.last.get(20601)?.buff_list as Msg[] | undefined) ?? [];
    if (!list.length) { app.toast("暂无属性加成"); return; }
    const bids = new Set(list.map(row => Number(row.bid)));
    const words = Object.values(visit.art.buffs).filter(b => b.buffs.some(([bid]) => bids.has(bid))).map(b => b.desc.replace(/<[^>]+>/g, "").replace(/\s+/g, " "));
    (await rule.front()).open(words.length ? words.join("\n") : `属性加成 ${list.length} 项`, node, event, 520);
  }

  async function act(room: AdventureRoom, action: number, ext: Msg[] = []) {
    const reply = await request(20620, { room_id: room.id, action, ext_list: ext });
    if (Number(reply.code) === 0 && reply.msg) app.toast(String(reply.msg));
    return reply;
  }

  async function nextFloor(room: AdventureRoom) {
    if (!visit) return;
    // gotoNextFloor: a room seen but not yet opened (status can_open) may hold a reward. Array.from: the release build turns a spread
    // of an iterator into [].concat(iterator)
    const unexplored = Array.from(visit.rooms.values()).some(r => r.status === ROOM.canOpen);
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
      close: closeEvent,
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
    open, close, fighting: () => fighting || crystal.fighting(), doorRoom: DOOR_ROOM,
    async entry(parent: Node) {
      if (!hasFile(ADVENTURE_UI)) return undefined;
      return buildAdventureEntry(parent, await adventureArt(), store.role.lev, () => tap(open));
    },
  };
}

import { Node, UITransform, instantiate } from "cc";
import { attempt, type App } from "./app";
import type { ArenaCombat } from "./arenacombat";
import { buildArenaStats } from "./arenapanels";
import { LADDER_COMBAT, clockText, countdown, ladderApi, ladderCalendar, number, recordingsApi, rows, text,
  type ArenaPlusArt, type LadderLobby, type LadderOpponent } from "./arenaplusdata";
import { arenaPlusVisit, child, chinaDate, lookModel, plusConfirm, plusFrame, plusHeroes, plusImage, plusList, plusModal, plusModelSlot,
  plusPlayerPortrait, rankLabel, sessionClock, title } from "./arenapluswidgets";
import { COMMON, arenaLayout, arenaLine, arenaTap, arenaText, arenaWindow, clearChildren } from "./arenawidgets";
import { dungeonRewardGrid, dungeonScroll } from "./dungeonwidgets";
import { hasFile } from "./cdn";
import { LADDER_SHOP_TABLE, ladderShopFeature } from "./exchangeshop";
import type { FormationFeature } from "./formation";
import { place, sizeOf } from "./inventorydialog";
import type { Msg } from "./shared/proto/codec";

const layout = (name: string) => `ladder/ladder_${name}`;
const tabSkins = ["common_2021.png", "common_2023.png"];

export function ladderFeature(app: App, formation: FormationFeature, combat: ArenaCombat, art: () => Promise<ArenaPlusArt>) {
  const { session, store, windows } = app;
  const api = ladderApi(session), records = recordingsApi(session), visit = arenaPlusVisit(app);
  const layer = windows.layer("popup"), now = sessionClock(session, layer);
  const shop = ladderShopFeature(app, now);
  let opened = false, generation = 0, config: ArenaPlusArt | undefined, lobby: LadderLobby | undefined, season = false;
  let tick: ReturnType<typeof setInterval>, pending: ((current: () => boolean) => Promise<void>) | undefined;
  let resultData: Msg | undefined, reportVisit = 0;

  const act = (work: (current: () => boolean) => Promise<void>) => {
    if (opened) attempt(app, () => visit.run(generation, work));
  };
  const replay = (id: number, srv: string, current: () => boolean) =>
    combat.replay(id, srv || store.role.srvId, config!.maps[LADDER_COMBAT] ?? 0, current, LADDER_COMBAT);

  const main = windows.define("popup", async parent => {
    const view = await arenaWindow(parent, layout("main_window"), "ladder", close);
    const { node } = view;
    node("btn_shop").active = hasFile(LADDER_SHOP_TABLE);
    arenaTap(node("btn_shop"), () => act(() => shop.open()));
    await plusImage(node("background"), "bg/bigbg_58.webp");
    arenaText(node("win_title"), "天梯争霸", 174);
    const template = await arenaLayout(view.root, layout("role_item"));
    template.root.active = false;
    const slots = Array.from({ length: 5 }, (_, index) => node(`role_pos_${index + 1}`));
    arenaTap(node("refresh_btn"), refresh);
    arenaTap(node("challenge_btn"), quick);
    arenaTap(node("add_btn"), buy);
    arenaTap(node("btn_rule"), rules);
    arenaTap(node("btn_log"), () => openReports(true, true));
    arenaTap(node("btn_rank"), ranking);
    arenaTap(node("btn_role"), podium);
    arenaTap(node("btn_award"), rewards);
    const hint = arenaLine(node("main_container"), "ladder_status", "", 360, 303, 488, 24);
    return {
      ...view,
      set(state?: LadderLobby) {
        slots.forEach(slot => clearChildren(slot));
        state?.foes.forEach(foe => {
          const slot = slots[foe.slot - 1];
          if (!slot) return;
          const item = instantiate(template.root), body = child(item, "container");
          slot.addChild(item);
          place(item, (sizeOf(slot).width - sizeOf(item).width) / 2, sizeOf(slot).height - 140);
          item.active = true;
          arenaText(child(body, "rank_label"), foe.rank, 43);
          arenaText(child(body, "name_label"), foe.name, 219);
          arenaText(child(body, "attk_label"), foe.power, 105);
          place(child(body, "atk_icon"), 60, 14);
          plusModelSlot(child(body, "pos_role"), 0, 80, .4)(lookModel(config!.looks, foe.look));
          arenaTap(child(body, "touch_layer"), () => inspect(foe));
          arenaTap(child(body, "info_bg"), () => inspect(foe));
          arenaTap(child(body, "attk_image"), () => inspect(foe));
        });
        hint.string = !state ? "正在读取天梯资料…" : !state.open ? "天梯争霸尚未开启" : !state.rank ?
          `竞技场前 ${config!.ladder.arena_rank} 名可参加` : state.foes.length ? "" : "暂无对手";
        arenaText(node("rank_label"), state ? rankLabel(state.rank) : "", 85);
        arenaText(node("count_label"), state?.attempts ?? "", 69);
        node("add_btn").active = !!(state?.open && state.rank);
        node("challenge_btn").active = node("tips_label").active = !!(state?.open && state.rank);
      },
      update() {
        const clock = now(), calendar = ladderCalendar(clock), state = lobby;
        const deadline = state?.open && calendar.inSeason ? calendar.close : state?.open ? 0 : calendar.next;
        arenaText(node("time_title"), state?.open ? "距离结束:" : "下次开启:", 115);
        arenaText(node("time_label"), deadline ? clockText(countdown(deadline, clock)) : "", 130);
        const wait = countdown(state?.refreshAt ?? 0, clock);
        title(node("refresh_btn"), wait ? clockText(wait) : "刷新");
        arenaText(node("score_label"), session.last.has(10302) ? store.assets.ladderPoints : "", 91);
      },
      error() { hint.string = "读取失败，请刷新"; },
    };
  }, view => view.show(false));

  let selected: LadderOpponent | undefined;
  const detail = windows.define("popup", async parent => {
    const [view, hero] = await Promise.all([plusModal(parent, layout("role_info"), () => detail.hide(), ["vip", "Image_2"]), plusHeroes(parent.layer)]);
    const info = view.node("info_con"), viewport = view.node("scrollCon"), scroll = dungeonScroll(viewport, "x");
    const power = arenaLine(view.node("main_container"), "power", "", 472, 170, 131, 22);
    let portrait: Node | undefined;
    arenaTap(view.node("black_btn"), () => detail.hide());
    arenaTap(view.node("challenge_btn"), () => { if (selected) prepare(selected); });
    return { ...view, set(foe: LadderOpponent) {
      portrait?.destroy();
      portrait = new Node("portrait_slot");
      portrait.layer = parent.layer;
      portrait.addComponent(UITransform);
      info.addChild(portrait);
      plusPlayerPortrait(portrait, foe.face, 87);
      place(portrait, 55, 52);
      arenaText(child(info, "name"), foe.name, 332);
      arenaText(child(info, "rank"), rankLabel(foe.rank), 180);
      arenaText(child(info, "guild"), "", 250);
      child(info, "guild_title").active = false;
      power.string = String(foe.power);
      clearChildren(scroll.content);
      foe.heroes.forEach((entry, index) => hero(scroll.content, entry, 51 + 100 * index, -74, .84));
      scroll.resize(Math.max(sizeOf(viewport).width, foe.heroes.length * 100));
      scroll.scrollTo(0);
    } };
  }, view => { selected = undefined; view.show(false); });

  const reports = windows.define("popup", async parent => {
    const view = await plusModal(parent, layout("log_window"), () => reports.hide(), ["share_panel", "tips"]);
    const [mine, top] = await Promise.all([arenaLayout(view.root, layout("my_log_item")), arenaLayout(view.root, layout("god_log_item"))]);
    const panes = [view.node("god_log_panel"), view.node("my_log_panel")];
    const lists = [plusList(panes[0], top.root, 0), plusList(panes[1], mine.root, 0)];
    const tabs = [view.node("tab_btn_1"), view.node("tab_btn_2")];
    tabs.forEach((tab, index) => {
      sizeOf(tab).setAnchorPoint(index ? 0 : 1, .5);
      place(child(tab, "title"), 64.5, 25);
      arenaText(child(tab, "title"), index ? "我的日志" : "战场日志", 118);
      arenaTap(tab, () => openReports(!index));
    });
    return { ...view, set(global: boolean, msg?: Msg) {
      const list = rows(msg?.log_list), index = global ? 0 : 1;
      tabs.forEach((tab, tabIndex) => { void plusFrame(tab, COMMON, tabSkins[Number(index !== tabIndex)]); });
      panes.forEach((pane, paneIndex) => { pane.active = index === paneIndex; });
      view.node("title_nd").active = !global;
      view.node("no_log_image").active = view.node("no_log_label").active = !list.length;
      arenaText(view.node("no_log_label"), msg ? "暂无挑战记录" : "正在读取战报…", 210);
      lists[index].draw(list, (row, entry) => {
        const body = child(row, "container"), id = number(entry.replay_id), srv = text(msg?.replay_srv_id);
        if (global) {
          arenaText(child(body, "name_label_1"), text(entry.atk_name), 204);
          arenaText(child(body, "name_label_2"), text(entry.def_name), 204);
          arenaText(child(body, "rank_label_1"), `排名:${rankLabel(number(entry.atk_rank))}`, 139);
          arenaText(child(body, "rank_label_2"), `排名:${rankLabel(number(entry.def_rank))}`, 139);
        } else {
          arenaText(child(body, "name_label"), text(entry.name), 199);
          arenaText(child(body, "attk_label"), number(entry.power), 103);
          arenaText(child(body, "defend_label"), `${number(entry.type) === 1 ? "进攻" : "防守"}${number(entry.ret) === 1 ? "胜利" : "失败"}`, 191);
          const share = child(body, "btn_share");
          share.active = id > 0;
          arenaTap(share, () => ask("将这场战斗公开到录像馆？", async current => {
            const message = await records.publish(id, srv || store.role.srvId, LADDER_COMBAT);
            if (current()) app.toast(message || "分享成功");
          }));
        }
        arenaText(child(body, "time_label"), chinaDate(number(entry.time), true), global ? 201 : 188);
        const watch = child(body, "btn_watch");
        watch.active = id > 0;
        arenaTap(watch, () => act(async current => { await replay(id, srv, current); }));
      });
    } };
  }, view => { ++reportVisit; view.show(false); });

  const rank = windows.define("popup", async parent => {
    const view = await plusModal(parent, layout("rank_window"), () => rank.hide());
    const template = await arenaLayout(view.root, layout("rank_item"));
    const list = plusList(view.node("rank_panel"), template.root, 2);
    arenaText(view.node("title_label"), "天梯排行", 229);
    return { ...view, set(msg: Msg) {
      const entries = rows(msg.rank_list), my = view.node("my_rank"), position = number(msg.rank);
      view.node("no_log_image").active = !entries.length;
      child(my, "rank_id").active = position > 0;
      child(my, "no_rank_label").active = position === 0;
      arenaText(child(my, "rank_id"), position, 75);
      arenaText(child(my, "my_name_label"), store.role.name, 241);
      arenaText(child(my, "my_attk_label"), store.role.power, 108);
      arenaText(child(my, "my_guild_label"), store.role.guildName, 201);
      arenaText(child(my, "best_rank_label"), `历史最高:${rankLabel(number(msg.best_rank))}`, 180);
      list.draw(entries, (row, entry) => {
        const body = child(row, "main_panel"), placeRank = number(entry.rank);
        const badge = child(body, "rank_image");
        badge.active = placeRank > 0 && placeRank <= 3;
        if (badge.active) void plusFrame(badge, COMMON, `common_300${placeRank}.png`);
        child(body, "rank_id").active = !badge.active;
        arenaText(child(body, "rank_id"), placeRank, 68);
        arenaText(child(body, "my_name_label"), text(entry.name), 234);
        arenaText(child(body, "my_attk_label"), number(entry.power), 108);
        arenaText(child(body, "my_guild_label"), text(entry.gname), 201);
        const faceHolder = child(body, "rank_image");
        const portrait = new Node("portrait_slot");
        portrait.layer = parent.layer;
        portrait.addComponent(UITransform);
        body.addChild(portrait);
        place(portrait, faceHolder.position.x + 107, 56);
        plusPlayerPortrait(portrait, number(entry.face), 62);
      });
    } };
  }, view => view.show(false));

  const statues = windows.define("popup", async parent => {
    const view = await plusModal(parent, layout("top_three_window"), () => statues.hide(), ["tips_label", "worship_btn", "btn_check"]);
    arenaText(view.node("title_label"), "天梯前三", 223);
    const modelSlots = [1, 2, 3].map(placeRank => plusModelSlot(child(view.node(`statue_${placeRank}`), "model"), 50, 0, .6));
    return { ...view, set(entries: Msg[]) {
      [1, 2, 3].forEach(placeRank => {
        const slot = view.node(`statue_${placeRank}`), standing = entries.find(entry => number(entry.rank) === placeRank);
        ["role_name", "guild_name", "honor"].forEach(name => { child(slot, name).active = !!standing; });
        child(slot, "desc").active = !standing;
        arenaText(child(slot, "role_name"), text(standing?.name), 190);
        arenaText(child(slot, "guild_name"), text(standing?.gname), 190);
        modelSlots[placeRank - 1](lookModel(config!.looks, number(standing?.lookid)));
      });
    } };
  }, view => view.show(false));

  const awards = windows.define("popup", async parent => {
    const view = await plusModal(parent, layout("award_window"), () => awards.hide(), ["tips_label"]);
    const template = await arenaLayout(view.root, layout("award_item"));
    const list = plusList(view.node("item_list"), template.root, 0);
    arenaText(view.node("win_title"), "段位奖励", 201);
    return { ...view, set() {
      const currentRank = lobby?.rank ?? 0, choices = config!.ladder.awards;
      list.draw(choices, (row, entry) => {
        const body = child(row, "main_container");
        child(body, "image").active = false;
        arenaText(child(body, "rank_label"), entry.min === entry.max ? entry.min : `${entry.min}~${entry.max}`, 173);
        void dungeonRewardGrid(child(body, "good_con"), entry.items, 4, 82, .68).catch(() => {});
      });
      const my = view.node("my_rank"), reward = choices.find(entry => currentRank >= entry.min && currentRank <= entry.max);
      arenaText(child(my, "rank_label"), rankLabel(currentRank), 94);
      const goods = child(my, "good_con");
      clearChildren(goods);
      if (reward) void dungeonRewardGrid(goods, reward.items, 4, 82, .68).catch(() => {});
    } };
  }, view => view.show(false));

  const result = windows.define("popup", async parent => {
    const view = await plusModal(parent, layout("battle_result_window"), () => result.hide(), ["time_label"]);
    const titleLabel = arenaLine(view.node("title_container"), "result_title", "", 100, 35, 196, 32);
    const body = view.node("container");
    const gained = arenaLine(body, "attacker_rank", "", 550, 377, 231, 25);
    const enemy = arenaLine(body, "defender_rank", "", 550, 275, 231, 25);
    const loot = new Node("reward_slot");
    loot.layer = parent.layer;
    body.addChild(loot);
    loot.addComponent(UITransform).setContentSize(456, 104);
    place(loot, 421, 167);
    arenaTap(view.node("confirm_btn"), () => result.hide());
    arenaTap(view.node("harm_btn"), () => act(async current => {
      if (!resultData) return;
      const window = await stats.front();
      if (!current()) return;
      await window.set(resultData, store.role.name);
      if (current() && resultData) window.show(true);
    }));
    return { ...view, set(msg: Msg) {
      const win = number(msg.result) === 1;
      titleLabel.string = win ? "挑战成功" : "挑战失败";
      view.node("success_bg").active = win;
      view.node("fail_bg").active = !win;
      arenaText(view.node("top_name"), store.role.name, 271);
      arenaText(view.node("bottom_name"), text(msg.def_name), 271);
      gained.string = `排名: ${rankLabel(number(msg.atk_rank))}`;
      enemy.string = `排名: ${rankLabel(number(msg.def_rank))}`;
      view.node("harm_btn").active = rows(msg.hurt_statistics).some(entry => rows(entry.partner_hurts).length > 0);
      clearChildren(loot);
      const lootRows = rows(msg.reward).map(entry => [number(entry.bid), number(entry.num)] as [number, number]);
      if (lootRows.length) void dungeonRewardGrid(loot, lootRows, 5, 81, .75).catch(() => {});
    } };
  }, view => { resultData = undefined; stats.hide(); view.show(false); });
  const stats = windows.define("popup", parent => buildArenaStats(parent, () => stats.hide()), view => view.show(false));
  const confirm = windows.define("popup", parent => plusConfirm(parent, () => confirm.hide(), () => {
    const action = pending;
    confirm.hide();
    if (action) act(action);
  }), view => { pending = undefined; view.show(false); });

  function ask(message: string, action?: (current: () => boolean) => Promise<void>) {
    act(async current => {
      const view = await confirm.front();
      if (!current()) return;
      pending = action;
      view.set(message);
      view.show(true);
    });
  }
  function rules() {
    ask(`天梯争霸每周六 00:00 至周日 23:00 开放（北京时间）。竞技场前 ${config!.ladder.arena_rank} 名可参加。快速挑战消耗次数，不改变排名。`);
  }
  function ranking() { act(async current => { const [view, msg] = await Promise.all([rank.front(), api.ranking()]); if (current()) { view.set(msg); view.show(true); } }); }
  function podium() { act(async current => { const [view, list] = await Promise.all([statues.front(), api.statues()]); if (current()) { view.set(list); view.show(true); } }); }
  function rewards() { act(async current => { const view = await awards.front(); if (current()) { view.set(); view.show(true); } }); }
  function openReports(top: boolean, front = false) {
    act(async current => {
      const view = await reports.front(), serial = ++reportVisit;
      if (!current() || (!front && !view.root.active)) return;
      view.set(top);
      view.show(true);
      const data = await api.reports(top);
      if (current() && serial === reportVisit) view.set(top, data);
    });
  }
  async function sync(current: () => boolean) {
    const view = main.ready()!;
    try {
      const state = await api.lobby();
      if (current()) { lobby = state; view.set(state); view.update(); }
    } catch (error) {
      if (current() && !lobby) view.error();
      throw error;
    }
  }
  function joined(attemptRequired = false) {
    if (!lobby?.open) { app.toast("天梯争霸尚未开启"); return false; }
    if (!lobby.rank) { app.toast(`竞技场前 ${config!.ladder.arena_rank} 名可参加`); return false; }
    if (attemptRequired && !lobby.attempts) { app.toast("挑战次数不足"); return false; }
    return true;
  }
  function refresh() {
    act(async current => {
      if (lobby?.open && lobby.rank) {
        const wait = countdown(lobby.refreshAt, now());
        if (wait) { app.toast(`请在 ${wait} 秒后刷新`); return; }
        await api.refresh();
      }
      if (current()) await sync(current);
    });
  }
  function buy() {
    if (!joined()) return;
    const offer = config!.ladder.buy[lobby!.bought];
    if (!offer) { app.toast("购买次数已用完"); return; }
    if (store.role.vipLev < offer.vip) { app.toast(`需要 VIP${offer.vip}`); return; }
    ask(`消耗 ${offer.cost} 钻石购买 1 次挑战？`, async current => {
      if (!joined() || !(await syncOpen(current))) return;
      if (offer !== config!.ladder.buy[lobby!.bought]) { app.toast("购买次数已更新，请重新确认"); return; }
      if (store.role.vipLev < offer.vip) { app.toast(`需要 VIP${offer.vip}`); return; }
      if (store.assets.gold < offer.cost) { app.toast("钻石不足"); return; }
      const message = await api.buy();
      if (current()) { app.toast(message || "购买成功"); await sync(current); }
    });
  }
  async function syncOpen(current: () => boolean) {
    await sync(current);
    return current() && joined();
  }
  function quick() {
    if (joined(true)) ask("消耗 1 次挑战次数快速挑战？排名不变。", async current => {
      if (!joined(true)) return;
      const message = await api.quick();
      if (current()) { app.toast(message || "已完成快速挑战"); await sync(current); }
    });
  }
  function inspect(foe: LadderOpponent) {
    act(async current => {
      const other = await api.detail(foe), view = await detail.front();
      if (current()) { selected = other; view.set(other); view.show(true); }
    });
  }
  function prepare(foe: LadderOpponent) {
    if (!joined(true)) return;
    act(async current => {
      detail.hide();
      await formation.open(() => visit.run(generation, guard => fight(foe, () => current() && guard())), {
        kind: 0, onlyTab: "队伍", arenaAttack: true, isOpen: current,
      });
    });
  }
  async function fight(foe: LadderOpponent, current: () => boolean) {
    if (!current() || !joined(true)) return;
    const reply = await combat.play({ request: () => api.challenge(foe), expected: LADDER_COMBAT, map: config!.maps[LADDER_COMBAT] ?? 0,
      end: 24307, isCurrent: current, originalOnly: true, skip: () => true });
    if (!current()) return;
    if (reply) {
      const view = await result.front();
      if (current()) { resultData = reply; view.set(reply); view.show(true); }
    }
    if (current()) await sync(current);
  }
  const stopAssets = session.on(10302, () => { if (opened) main.ready()?.update(); });
  layer.once(Node.EventType.NODE_DESTROYED, () => { stopAssets(); close(); });

  function close() {
    opened = false;
    visit.advance();
    clearInterval(tick);
    lobby = undefined;
    shop.close();
    for (const window of [main, detail, reports, rank, statues, awards, result, stats, confirm]) window.hide();
  }
  return { close, async open() {
    if (opened) return;
    opened = true;
    const at = generation = visit.advance();
    try {
      const next = await art();
      if (!visit.current(at)) return;
      if (store.role.lev < next.ladder.join_min_lev) { close(); app.toast(`天梯争霸需达到 ${next.ladder.join_min_lev} 级`); return; }
      config = next;
      const view = await main.front();
      if (!visit.current(at)) return;
      view.set();
      view.update();
      view.show(true);
      season = ladderCalendar(now()).inSeason;
      tick = setInterval(() => {
        view.update();
        shop.tick();
        const currentSeason = ladderCalendar(now()).inSeason;
        if (season !== currentSeason && !visit.busy()) { season = currentSeason; act(sync); }
      }, 1000);
      await visit.idle();
      await visit.run(at, sync);
    } catch (error) {
      if (visit.current(at)) { if (!main.ready()?.root.active) close(); throw error; }
    }
  } };
}

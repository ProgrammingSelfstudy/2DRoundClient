import { Node, instantiate, type EventTouch } from "cc";
import { arenaHead } from "./arenawidgets";
import { hasFile } from "./cdn";
import { dungeonRewards, dungeonRows, isDungeonHero } from "./dungeonrules";
import { dungeonImage, dungeonLayout, dungeonScroll, dungeonTap, dungeonText, dungeonWindow, fitDungeonBackground } from "./dungeonwidgets";
import { ESCORT_LAYOUT, escortLoot, escortTime, escortUsed, type EscortArt } from "./escortdata";
import { buttonText, h5Loot, insetViewport, labelIn, nodeAt } from "./explorationui";
import { heroCellMaker, type PartnerTable } from "./herocell";
import { loadInventoryArt, place, sizeOf } from "./inventorydialog";
import { uiNode, WHITE } from "./moduleui";
import { practiseList, practiseLoot } from "./practisetowerpage";
import type { Msg } from "./shared/proto/codec";
import { spineNode } from "./spine";

async function showBeast(parent: Node, resource: string | undefined, x: number, y: number, scale = 1) {
  const path = `spine/fx/${resource}/action`;
  if (!resource || !hasFile(`${path}.json`)) return;
  const beast = await spineNode(path, "action", parent);
  place(beast.node, x, y);
  beast.node.setScale(scale, scale, 1);
}

export async function buildEscortPage(parent: Node, art: EscortArt, now: () => number, actions: {
  close(): void; primary(): void; logs(): void; look(target: Msg, own: boolean): void; explain(node: Node, event: EventTouch): void;
}) {
  const { root, byName } = await dungeonWindow(parent, ESCORT_LAYOUT + "main_window", true, undefined, ["tips"]);
  const at = nodeAt(byName), background = at("background");
  await dungeonImage(background, "bg/bigbg_53.webp");
  place(background, 360, 98);
  fitDungeonBackground(root, background);
  const scrollHost = at("container");
  const lanes = dungeonScroll(scrollHost, "x");
  scrollHost.on(Node.EventType.MOUSE_WHEEL, (e: { getScrollY(): number; propagationStopped: boolean }) => {
    e.propagationStopped = true;
    lanes.scrollTo(lanes.offset() - e.getScrollY());
  });
  dungeonText(at("title_container").getChildByName("label")!, "萌兽寻宝", 310);
  dungeonText(at("escort_title"), "雇佣次数:", 121);
  dungeonText(at("atk_title"), "掠夺次数:", 121);
  dungeonText(at("in_escort_title"), "护送中:", 98);
  buttonText(at("close_btn"), "返回", 86);
  buttonText(at("log_btn"), "掠夺记录", 115);
  dungeonTap(at("close_btn"), actions.close);
  dungeonTap(at("finish_btn"), actions.primary);
  dungeonTap(at("log_btn"), actions.logs);
  dungeonTap(at("explain_btn"), event => actions.explain(at("explain_btn"), event));
  const empty = labelIn(scrollHost, "escort_empty", 360, 300, 385, "暂无护送目标", 25, WHITE);
  const double = labelIn(at("bottom"), "escort_double", 115, 57, 185, "双倍奖励时段", 23, WHITE);
  let mine: Msg = {}, last = "", version = 0;
  let visible: { root: Node; target: Msg; mine: boolean; timer: Node }[] = [];
  function tick() {
    if (!root.activeInHierarchy) return;
    const left = Number(mine.end_time ?? 0) - now(), active = Number(mine.status) === 1;
    const caption = active ? left > 0 ? "立即完成" : "领取奖励" : "我要雇佣";
    if (last !== caption) { buttonText(at("finish_btn"), caption); last = caption; }
    at("in_escort_time").active = at("in_escort_title").active = active && left > 0;
    if (active && left > 0) dungeonText(at("in_escort_time"), escortTime(left), 110);
    visible.forEach(row => {
      const seconds = Number(row.target.end_time ?? 0) - now();
      if (row.mine) dungeonText(row.timer, escortTime(seconds), 157);
      else row.root.active = seconds > 0;
    });
  }
  const timer = setInterval(tick, 1000);
  root.once(Node.EventType.NODE_DESTROYED, () => { clearInterval(timer); version++; });
  return {
    root, tick,
    async draw(state: Msg, plunders: Msg[], identity: Msg, doubled: boolean, reset: boolean) {
      const revision = ++version;
      mine = state;
      last = "";
      double.node.active = doubled;
      const active = Number(mine.status) === 1;
      const offset = reset ? 0 : lanes.offset();
      dungeonText(at("escort_times"), `${Math.max(0, art.const.escort_time - escortUsed(mine, 1))}/${art.const.escort_time}`, 100);
      dungeonText(at("atk_times"), `${Math.max(0, art.const.plunder_time - escortUsed(mine, 2))}/${art.const.plunder_time}`, 100);
      const ownTarget: Msg = { ...identity, quality: mine.quality, end_time: mine.end_time };
      const targets = active ? [ownTarget].concat(plunders) : plunders;
      lanes.content.children.slice().forEach(node => { node.removeFromParent(); node.destroy(); });
      visible = [];
      lanes.resize(Math.ceil(targets.length / 3) * 180);
      lanes.scrollTo(offset);
      empty.node.active = !targets.length;
      visible = await Promise.all(targets.map(async (target, i) => {
        const row = await dungeonLayout(lanes.content, ESCORT_LAYOUT + "play");
        const get = nodeAt(row.byName), own = active && i === 0;
        row.root.name = `escort_player_${target.rid}`;
        row.root.setScale(.94, .94, 1);
        row.root.setPosition(8 + Math.floor(i / 3) * 180, -220 - (i % 3) * 218);
        get("my_icon").active = own;
        get("be_plunder").active = !own && dungeonRows(target.plunder_lists).some(who => Number(who.rid) === Number(identity.rid));
        place(get("my_icon"), 25, 63);
        place(get("be_plunder"), 30, 60);
        dungeonText(get("role_name"), String(target.name), 158);
        dungeonText(get("time_label"), own ? escortTime(Number(target.end_time) - now()) : String(target.gname || "暂无公会"), 152);
        dungeonTap(get("touch"), () => actions.look(target, own));
        await showBeast(get("model"), art.beasts[Number(target.quality)]?.res, 88, 0);
        return { root: row.root, target, mine: own, timer: get("time_label") };
      })).then(rows => {
        if (revision === version) return rows;
        rows.forEach(row => row.root.destroy());
        return [];
      });
      tick();
    },
  };
}

export async function buildEscortHire(parent: Node, art: EscortArt, close: () => void, refresh: (kind: number) => void, hire: () => void) {
  const [{ root, byName }, items] = await Promise.all([
    dungeonWindow(parent, ESCORT_LAYOUT + "employ_window", true, close), loadInventoryArt(),
  ]);
  const at = nodeAt(byName);
  dungeonText(at("win_title"), "雇佣信息", 290);
  dungeonText(at("notice_label"), "刷新不会降低雇佣兽品质", 337);
  dungeonText(at("employ_times_title"), "今日雇佣次数:", 180);
  dungeonTap(at("close_btn"), close);
  dungeonTap(at("refresh_btn"), () => refresh(1));
  dungeonTap(at("auto_refresh_btn"), () => refresh(2));
  dungeonTap(at("confirm_btn"), hire);
  buttonText(at("confirm_btn"), "我要雇佣");
  const refreshCost = labelIn(at("refresh_btn"), "escort_refresh_cost", 88, 32, 166, "", 24, WHITE);
  const orangeCost = labelIn(at("auto_refresh_btn"), "escort_orange_cost", 88, 32, 166, "", 24, WHITE);
  const slots = await Promise.all(Object.values(art.beasts).map(async beast => {
    const row = at(`item_${beast.quality + 1}`), node = (name: string) => row.getChildByName(name)!;
    await showBeast(row, beast.res, 100, 15, .9);
    dungeonText(node("item_name"), beast.title, 140);
    dungeonText(node("awards_title"), "奖励:", 62);
    const host = uiNode(row, "escort_hire_rewards", 0, 0, 310, 95);
    place(host, 364, 54);
    const loot = await practiseLoot(host, 3, .7, () => {});
    return (state: Msg, level: number, doubled: boolean) => {
      const selected = beast.quality === Number(state.quality);
      node("normal").active = !selected;
      node("select").active = selected;
      dungeonText(node("item_status"), selected ? "当前品质" : "", 105);
      const awards = h5Loot(items, escortLoot(art, beast.quality, level)[0]);
      loot(awards.map(([bid, count]) => [bid, doubled ? count * 2 : count]));
    };
  }));
  return {
    root,
    draw(state: Msg, level: number, doubled: boolean) {
      slots.forEach(slot => slot(state, level, doubled));
      const left = Math.max(0, art.const.free_refresh_time - escortUsed(state, 6));
      refreshCost.string = left ? `免费刷新(${left})` : `刷新 ${art.const.refresh_cost[0][1]}金币`;
      orangeCost.string = `刷橙 ${art.const.steprefresh_cost[0][1]}钻`;
      const max = art.const.escort_time;
      dungeonText(at("employ_times_value"), `${Math.max(0, max - escortUsed(state, 1))}/${max}`, 75);
      const idle = Number(state.status) === 0;
      at("confirm_btn").active = idle && escortUsed(state, 1) < max;
      at("refresh_btn").active = at("auto_refresh_btn").active = idle && Number(state.quality) < art.const.quality_protect;
    },
  };
}

export async function buildEscortTarget(parent: Node, art: EscortArt, teamTable: PartnerTable, mode: "my_info" | "plunder" | "challenge",
  dismiss: () => void, act: () => void) {
  const [{ root, byName }, items] = await Promise.all([
    dungeonWindow(parent, ESCORT_LAYOUT + mode + "_window", true, dismiss), loadInventoryArt(),
  ]);
  const at = nodeAt(byName), body = at("main_panel"), y = mode === "challenge" ? 380 : 410;
  const button = at(mode === "my_info" ? "finish_btn" : mode === "plunder" ? "plunder_btn" : "challenge");
  let captions = mode === "my_info" ? "立即完成" : mode === "plunder" ? "掠夺" : "挑战";
  const actionLabel = mode === "my_info" ? labelIn(button, "escort_finish_label", 115, 32, 209, captions, 28, WHITE) : undefined;
  const portrait = await arenaHead(body, 146, mode === "challenge" ? 606 : 634, 1);
  dungeonTap(at("close_btn"), dismiss);
  dungeonTap(button, act);
  dungeonText(at("name_title"), "玩家名字:", 106);
  dungeonText(at("guild_title"), "公会:", 91);
  dungeonText(at("power_title"), "战斗力:", 96);
  dungeonText(at("form_title"), mode === "my_info" ? "我的阵容" : "对方阵容", 152);
  if (mode !== "my_info") dungeonText(at("server_title"), "服务器:", 98);
  const rewardHost = uiNode(body, "escort_target_rewards", 0, 0, 598, 118);
  place(rewardHost, 338, y - 183);
  const loot = await practiseLoot(rewardHost, 4, .9, () => {});
  const makeHero = heroCellMaker(teamTable, root.layer, undefined, true);
  let pets: Node[] = [];
  return {
    root,
    draw(target: Msg, state: Msg, left: number, allowed: boolean) {
      const quality = Number(target.quality ?? state.quality), lv = Number(target.lev);
      dungeonText(at("win_title"), mode === "my_info" ? "我的护送" : mode === "plunder" ? "雇佣兽详情" : "复仇挑战", 285);
      if (mode !== "challenge") dungeonText(at("item_name"), art.beasts[quality]?.title ?? "", 186);
      dungeonText(at("name_value"), String(target.name ?? ""), 220);
      dungeonText(at("guild_value"), String(target.guild_name || "暂无公会"), 220);
      dungeonText(at("power_value"), Number(target.power ?? 0), 167);
      dungeonText(at("form_value"), `阵法 Lv.${target.formation_lev || 1}`, 150);
      if (mode !== "my_info") dungeonText(at("server_value"), String(target.srv_id), 190);
      portrait.set(Number(target.face), lv);
      const team = dungeonRows(target.p_list).map(row => ({ partner_id: Number(row.pos), bid: Number(row.bid),
        star: Number(row.star), lev: Number(row.lev), power: 0 })).filter(hero => isDungeonHero(teamTable, hero)).slice(0, 6);
      pets.forEach(node => { node.removeFromParent(); node.destroy(); });
      pets = team.map((hero, index) => {
        const cell = makeHero(hero);
        body.addChild(cell);
        cell.setScale(.82, .82, 1);
        place(cell, 338 + (index - (team.length - 1) / 2) * 105, y);
        return cell;
      });
      dungeonText(at("title"), mode === "plunder" ? "掠夺奖励" : mode === "challenge" ? "复仇奖励" : "护送奖励预览", 228);
      const rewards = mode === "challenge" ? dungeonRewards(target.items) : escortLoot(art, quality, lv)[mode === "my_info" ? 0 : 1];
      loot(h5Loot(items, rewards));
      button.active = allowed;
      if (mode === "my_info") {
        dungeonText(at("time"), left > 0 ? `剩余时间 ${escortTime(left)}` : "护送完成", 260);
        captions = left > 0 ? "立即完成" : "领取奖励";
        actionLabel!.string = captions;
      } else {
        const max = mode === "plunder" ? art.const.plunder_time : art.const.revenge_time;
        dungeonText(at("times_title"), mode === "plunder" ? "剩余掠夺次数:" : "剩余复仇次数:", 155);
        dungeonText(at("times_value"), Math.max(0, max - escortUsed(state, mode === "plunder" ? 2 : 3)), 78);
        buttonText(button, captions);
      }
    },
  };

}

export async function buildEscortLogs(parent: Node, art: EscortArt, close: () => void, tab: (kind: number) => void,
  challenge: (row: Msg) => void, help: (row: Msg) => void) {
  const [{ root, byName }, items] = await Promise.all([
    dungeonWindow(parent, ESCORT_LAYOUT + "log_window", true, close, ["tips"]), loadInventoryArt(),
  ]);
  const at = nodeAt(byName);
  dungeonText(at("win_title"), "掠夺记录", 278);
  dungeonTap(at("close_btn"), close);
  const tabs = [at("tab_btn_1"), at("tab_btn_2")];
  tabs.forEach((button, index) => dungeonTap(button, () => tab(index + 1)));
  const panels = await Promise.all([true, false].map(async defense => {
    const pane = await dungeonLayout(at("container"), ESCORT_LAYOUT + (defense ? "log_def_panel" : "log_atk_panel"));
    const get = nodeAt(pane.byName), host = get("main_panel"), template = get("item");
    place(pane.root, 0, 0);
    const view = insetViewport(host, 0, 0, 608, sizeOf(host).height);
    template.active = false;
    dungeonText(get("desc"), "暂无掠夺记录", 245);
    const list = await practiseList<Msg>(view, 156, async content => {
      const row = instantiate(template);
      content.addChild(row);
      const child = (name: string) => row.getChildByName(name)!;
      const box = defense ? child("btn_container") : undefined;
      const attack = box?.getChildByName("atk_btn"), ask = box?.getChildByName("help_btn");
      let entry: Msg = {};
      if (attack && ask) {
        buttonText(attack, "复仇");
        buttonText(ask, "求助");
        dungeonTap(attack, () => challenge(entry));
        dungeonTap(ask, () => help(entry));
        child("vedio_btn").active = false;
      }
      const head = defense ? await arenaHead(row, 72, 78, .83) : undefined;
      const rewardHost = defense ? undefined : uiNode(row, "escort_log_rewards", 0, 0, 270, 95);
      if (rewardHost) place(rewardHost, 455, 62);
      const loot = rewardHost && await practiseLoot(rewardHost, 3, .69, () => {});
      return {
        root: row,
        draw(log, index) {
          entry = log;
          row.name = `escort_log_${log.id}`;
          row.setPosition(304, -85 - index * 156, 0);
          dungeonText(child("role_name"), String(log.name), 168);
          dungeonText(child("item_title"), "雇佣兽:", 105);
          dungeonText(child("item_name"), art.beasts[Number(log.quality)]?.title ?? "", 151);
          dungeonText(child("time_label"), new Date(Number(log.time) * 1000).toLocaleString("zh-CN"), 232);
          if (attack && ask) {
            head?.set(Number(log.face), Number(log.lev));
            dungeonText(child("guild_title"), "公会:", 80);
            dungeonText(child("guild_value"), String(log.guild_name ?? ""), 185);
            dungeonText(child("fight_container").getChildByName("role_power")!, Number(log.power), 119);
            const available = !Number(log.atk_ret) && !Number(log.help_count);
            box!.active = attack.active = ask.active = available;
            child("cool_time").active = !available;
            dungeonText(child("cool_time"), Number(log.help_count) ? "已求助" : "已处理", 130);
          } else {
            dungeonText(child("role_title"), "对手:", 110);
            dungeonText(child("server_title"), "服务器:", 97);
            dungeonText(child("server_value"), String(log.srv_id), 174);
            dungeonText(child("get_title"), Number(log.ret) === 1 ? "获得:" : "掠夺失败", 155);
            loot?.(h5Loot(items, dungeonRewards(log.items)));
          }
        },
      };
    }, 7);
    return { pane, list, get };
  }));
  return {
    root,
    draw(kind: number, rows: Msg[], state: Msg, reset: boolean) {
      tabs.forEach((button, i) => { buttonText(button, i === 0 ? "被掠夺" : "我的掠夺", 115); });
      panels.forEach(({ pane }, i) => { pane.root.active = i + 1 === kind; });
      const { list, get } = panels[kind - 1];
      get("empty_tips").active = rows.length === 0;
      if (kind === 1) {
        dungeonText(get("desc_label"), "被掠夺后可复仇或求助", 330);
        dungeonText(get("atk_label"), "剩余复仇次数:", 147);
        dungeonText(get("atk_value"), Math.max(0, art.const.revenge_time - escortUsed(state, 3)), 80);
        dungeonText(get("help_label"), "剩余求助次数:", 147);
        dungeonText(get("help_value"), Math.max(0, art.const.request_time - escortUsed(state, 4)), 80);
      }
      list.fill(rows, reset ? 0 : undefined);
    },
  };
}

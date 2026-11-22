import { Color, Node, Sprite } from "cc";
import {
  ARENA_MIN_HERO_STAR, ARENA_TICKET, ARENA_TICKET_PRICE, type ArenaArt, type ArenaOpponent, type ArenaReport, type ArenaResult,
} from "./arenadata";
import {
  COMMON, arenaGoods, arenaHead, arenaImage, arenaLayout, arenaLine, arenaRows, arenaScoreLine, arenaTap, arenaText,
  arenaWindow, clearChildren,
} from "./arenawidgets";
import { atlasFrame, loadJson } from "./cdn";
import { dungeonScroll } from "./dungeonwidgets";
import { heroCellMaker, type PartnerTable } from "./herocell";
import { place, sizeOf } from "./inventorydialog";
import { WHITE, uiNode } from "./moduleui";
import type { Msg } from "./shared/proto/codec";
import { playSpine, spineNode } from "./spine";
import type { Role } from "./store";

export async function buildArenaOpponent(parent: Node, close: () => void, fight: (o: ArenaOpponent) => void) {
  const [w, heroes] = await Promise.all([
    arenaWindow(parent, "arena/arena_loop_challenge_check_window", "arena_opponent", close),
    loadJson<PartnerTable>("tables/partners.json"),
  ]);
  const makeHero = heroCellMaker(heroes, parent.layer, undefined, true);
  const body = w.node("container");
  const viewport = w.node("scroll_view"), { width, height } = sizeOf(viewport);
  const lineup = dungeonScroll(viewport, "x");
  const head = await arenaHead(body, 94, 323, .95);
  const power = arenaLine(body, "opponent_power", "", 518, 280, 118, 24, WHITE);
  const button = w.node("challenge_btn");
  arenaText(button.getChildByName("label")!, "挑 战", 146);
  arenaText(w.node("score_title"), "竞技场积分：", 144);
  let selected: ArenaOpponent | undefined;
  arenaTap(button, () => { if (selected) fight(selected); });
  return {
    ...w,
    set(o: ArenaOpponent) {
      selected = o;
      button.active = !o.fought;
      arenaText(w.node("role_name"), o.name, 330);
      arenaText(w.node("role_score"), o.score, 175);
      power.string = String(o.power || "???");
      head.set(o.face, o.level);
      clearChildren(lineup.content);
      const entries = o.heroes.filter(hero => !!heroes.base[hero.bid] && !heroes.removed?.includes(hero.bid));
      const span = entries.length * 110 - 6;
      const first = Math.max(0, (width - span) / 2) + 52;
      entries.forEach((h, i) => {
        const cell = makeHero({ ...h, partner_id: h.pos, power: 0 });
        cell.setScale(.8, .8, 1);
        cell.setPosition(first + i * 110, -height / 2, 0);
        lineup.content.addChild(cell);
      });
      lineup.resize(Math.max(0, span));
      lineup.scrollTo(0);
    },
  };
}

export async function buildArenaPurchase(parent: Node, close: () => void, buy: (count: number) => void) {
  const w = await arenaWindow(parent, "arena/arean_loop_challenge_buy", "arena_purchase", close);
  const body = w.node("main_container");
  await Promise.all([
    arenaImage(w.node("icon"), "icons/item/3.webp", .35),
    arenaGoods(body, ARENA_TICKET, 0, 340, 307, .9),
  ]);
  const count = arenaText(w.node("buy_num"), "1", 94);
  const maxLabel = arenaText(w.node("buy_tips"), "", 163);
  const cost = arenaLine(w.node("gold_change"), "ticket_cost", "", 127.5, 16.5, 170, 26, WHITE);
  const confirm = w.node("btn_buy");
  arenaText(confirm.getChildByName("Text_3")!, "确定", 123);
  let value = 1, max = 0, busy = false;
  const paint = () => {
    count.string = String(value);
    maxLabel.string = `(可购买${max}个)`;
    cost.string = String(value * ARENA_TICKET_PRICE);
    confirm.getComponent(Sprite)!.grayscale = !value || busy;
  };
  arenaTap(w.node("btn_redu"), () => { if (!busy && value > 1) { value--; paint(); } });
  arenaTap(w.node("btn_add"), () => { if (!busy && value < max) { value++; paint(); } });
  arenaTap(confirm, () => { if (!busy) buy(value); });
  return {
    ...w,
    open(gold: number) { value = 1; this.set(gold, false); w.show(true); },
    set(gold: number, pending: boolean) {
      max = Math.min(99, Math.floor(gold / ARENA_TICKET_PRICE));
      value = max ? Math.min(max, Math.max(1, value)) : 0;
      busy = pending;
      paint();
    },
  };
}

const twoDigits = (n: number) => String(n).padStart(2, "0");
function reportTime(seconds: number) {
  const d = new Date(seconds * 1000);
  return `${d.getFullYear()}.${twoDigits(d.getMonth() + 1)}.${twoDigits(d.getDate())} ${twoDigits(d.getHours())}:${twoDigits(d.getMinutes())}:${twoDigits(d.getSeconds())}`;
}

export async function buildArenaReports(parent: Node, close: () => void, replay: (id: number) => void) {
  const w = await arenaWindow(parent, "arena/arena_loop_my_log_window", "arena_reports", close);
  const rows = arenaRows(w.node("good_cons"), w.node("item"), 5.5, 5);
  const empty = w.node("empty_tips");
  arenaText(w.node("win_title"), "比赛记录", 235);
  arenaText(empty.getChildByName("desc")!, "暂无比赛记录", 210);
  const resultFrames = await Promise.all([12, 13].map(id => atlasFrame(COMMON, `txt_cn_common_900${id}.png`)));
  return {
    ...w,
    async set(entries: ArenaReport[], role: Role) {
      empty.active = !entries.length;
      await rows.fill(entries, async (row, entry, i) => {
        row.name = `arena_report_${i + 1}`;
        const watch = row.getChildByName("check_fight_btn")!;
        watch.getComponent(Sprite)!.grayscale = entry.replay <= 0;
        arenaTap(watch, () => replay(entry.replay));
        arenaText(row.getChildByName("left_name")!, role.name, 126);
        arenaText(row.getChildByName("right_name")!, entry.name, 136);
        arenaText(row.getChildByName("fight_type")!, `${entry.defense ? "防守" : "进攻"}${entry.won ? "成功" : "失败"}`, 189);
        arenaText(row.getChildByName("time")!, reportTime(entry.time), 235);
        row.getChildByName("success_img")!.getComponent(Sprite)!.spriteFrame = resultFrames[entry.won ? 0 : 1];
        const [mine, foe, score] = await Promise.all([
          arenaHead(row.getChildByName("left_role")!, 60, 60, 1, false),
          arenaHead(row.getChildByName("right_role")!, 60, 60, 1, false),
          arenaScoreLine(row, "report_score", 295, 34, new Color(90, 58, 38), false),
        ]);
        mine.set(role.faceId);
        foe.set(entry.face);
        score(0, entry.change);
        // Lua keeps the result badge above the avatar.
        row.getChildByName("success_img")!.setSiblingIndex(row.children.length - 1);
      });
    },
  };
}

export async function buildArenaResult(parent: Node, art: ArenaArt, close: () => void, stats: () => void) {
  const w = await arenaWindow(parent, "arena/arena_loop_result_window", "arena_result", close);
  const body = w.node("container"), title = w.node("title_container");
  const [mine, foe, mineScore, foeScore, win, lose] = await Promise.all([
    arenaHead(body, 153, 317, .8),
    arenaHead(body, 153, 215, .8),
    arenaScoreLine(body, "settlement_score", 380, 317, new Color(255, 204, 0), true),
    arenaScoreLine(body, "settlement_foe_score", 380, 215, Color.WHITE, true),
    spineNode(`spine/fx/${art.winEffect}/action`, "action2", title),
    spineNode(`spine/fx/${art.loseEffect}/action`, "action", title),
  ]);
  const rewardLayer = uiNode(body, "arena_result_rewards", 0, 0, 720, 432);
  sizeOf(rewardLayer).setAnchorPoint(0, 0);
  place(rewardLayer, 0, 0);
  arenaLine(body, "current_battle", "当前战斗：竞技场", 360, 378, 420, 24, new Color(255, 238, 172));
  arenaText(w.node("get_title"), "获\n得\n奖\n励");
  const confirm = w.node("confirm_btn"), back = w.node("cancel_btn"), harm = w.node("harm_btn");
  arenaText(confirm.getChildByName("label")!, "确定", 145);
  arenaText(back.getChildByName("label")!, "回到竞技场", 153);
  arenaText(harm.getChildByName("harm_lab")!, "数据统计", 94);
  arenaTap(confirm, close);
  arenaTap(back, close);
  arenaTap(harm, stats);
  place(win.node, 100, 20);
  place(lose.node, 100, 20);
  let won = false;
  return {
    ...w,
    async set(result: ArenaResult, role: Role, withStats: boolean) {
      won = result.won;
      w.node("success_bg").active = won;
      w.node("fail_bg").active = !won;
      harm.active = withStats;
      place(title, 360, won ? 874 : 912);
      win.node.active = won;
      lose.node.active = !won;
      arenaText(w.node("top_name"), role.name, 169);
      arenaText(w.node("bottom_name"), result.opponent, 169);
      mine.set(role.faceId, role.lev);
      foe.set(result.opponentFace, result.opponentLevel);
      mineScore(result.score, result.change);
      foeScore(result.opponentScore, result.opponentChange);
      clearChildren(rewardLayer);
      await Promise.all(result.rewards.map(({ bid, quantity }, i) => arenaGoods(rewardLayer, bid, quantity, 359.6 + i * 135.2, 104, .8)));
    },
    show(on: boolean) {
      w.show(on);
      if (on) playSpine(won ? win : lose, won ? "action2" : "action");
    },
  };
}

export async function buildArenaStats(parent: Node, close: () => void) {
  const [w, heroes] = await Promise.all([
    arenaWindow(parent, "battle/battle_harm_info_view", "arena_statistics", close, ["tab_btn"]),
    loadJson<PartnerTable>("tables/partners.json"),
  ]);
  const template = await arenaLayout(w.root, "battle/battle_harm_info_item");
  const teamPanels = [w.node("left_role_panel"), w.node("right_role_panel")];
  const lists = teamPanels.map(node => arenaRows(node, template.root, 0, 0));
  const tabs = w.node("tab_container").children.filter(node => node.name.startsWith("tab_btn_"));
  sizeOf(tabs[1]).setAnchorPoint(0, .5);
  // Both button positions share the middle edge. Keep the second title centred in its new anchor.
  place(tabs[1].getChildByName("title")!, 64.5, 25);
  const skins = await Promise.all([3, 4].map(i => atlasFrame("ui/battleharm/battleharm.json", `battleharm_100${i}.png`, [12, 16, 1, 18])));
  const makeHero = heroCellMaker(heroes, parent.layer, undefined, true);
  const values: { msg: Msg; bar: Sprite; text: Node; mvp: Node }[] = [];

  function display(key: "dps" | "cure") {
    const read = (m: Msg) => Number(m[key] ?? 0);
    const max = Math.max(0, ...values.map(entry => read(entry.msg)));
    const best = values.find(entry => max > 0 && read(entry.msg) === max);
    for (const entry of values) {
      const value = read(entry.msg);
      entry.bar.fillRange = max ? value / max : 0;
      arenaText(entry.text, value, 184);
      entry.mvp.active = best === entry;
    }
    tabs.forEach((tab, i) => {
      tab.getComponent(Sprite)!.spriteFrame = skins[i === Number(key === "cure") ? 0 : 1];
    });
  }
  tabs.forEach((tab, i) => arenaTap(tab, () => display(i === 0 ? "dps" : "cure")));
  return {
    ...w,
    async set(result: Msg, playerName: string) {
      arenaText(w.node("left_name_label"), playerName, 267);
      arenaText(w.node("right_name_label"), String(result.tar_name || result.target_role_name || ""), 267);
      values.length = 0;
      const groups = result.hurt_statistics as Msg[] | undefined;
      await Promise.all(lists.map((list, i) => {
        const group = groups?.find(g => Number(g.type) === i + 1);
        const fighters = (group?.partner_hurts as Msg[] | undefined) ?? [];
        return list.fill(fighters.filter(hero => Number(hero.star) >= ARENA_MIN_HERO_STAR && !!heroes.base[Number(hero.bid)]), (row, hero) => {
          const box = row.getChildByName("container")!, progress = box.getChildByName("progress_bg")!;
          const bar = progress.getChildByName("progress")!, label = progress.getChildByName("progress_value")!;
          const mvp = box.getChildByName("image_mvp")!;
          const cell = makeHero({ bid: Number(hero.bid), star: Number(hero.star), lev: Number(hero.lev), partner_id: Number(hero.id), power: 0 });
          box.addChild(cell);
          cell.setScale(.7, .7, 1);
          place(cell, i === 0 ? 50 : 250, 49.5);
          if (i === 1) {
            place(progress, 16, 40);
            place(mvp, 46, 72);
            sizeOf(label).setAnchorPoint(1, .5);
            place(label, 184, 35);
            place(bar, 184, 9.5);
            bar.setScale(-1, 1, 1);
          }
          values.push({ msg: hero, bar: bar.getComponent(Sprite)!, text: label, mvp });
        });
      }));
      display("dps");
    },
  };
}

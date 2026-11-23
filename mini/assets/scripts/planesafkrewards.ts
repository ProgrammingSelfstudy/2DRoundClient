import { Color, Node, type EventTouch } from "cc";
import { dungeonRows, type DungeonReward } from "./dungeonrules";
import { dungeonLayout, dungeonScroll, dungeonTap, dungeonText, dungeonWindow, fitDungeonBackground, rewardCell } from "./dungeonwidgets";
import { loadInventoryArt, place, sizeOf, type InventoryArt } from "./inventorydialog";
import { uiLabel, uiNode } from "./moduleui";
import { PLANES_BG, planeFrame, planeImage, planeSpine } from "./planesafkpage";
import { planesClock, type PlanesArt } from "./planesafkdata";
import { planeButton, planeItemEligible } from "./planesafkwindows";
import type { Msg } from "./shared/proto/codec";

const ORDER = "ui/planesafkorderaction/planesafkorderaction.json";
const GOLD = new Color(255, 238, 172);

export async function buildPlaneOrder(parent: Node, art: PlanesArt, msg: Msg, now: () => number, dismiss: () => void,
  claim: (id: number) => void, premium: () => void, rules: (node: Node, event: EventTouch) => void, offset = 0) {
  const [{ root, byName }, items] = await Promise.all([
    dungeonWindow(parent, "planesafk/planesafk_orderaction_window", true, undefined, ["btn_rule_2"]), loadInventoryArt(),
  ]);
  const get = (name: string) => byName.get(name)!;
  const background = get("background");
  void planeImage(background, PLANES_BG);
  fitDungeonBackground(root, background);
  void planeFrame(get("icon_img"), ORDER, "planesafkaction_14");
  dungeonTap(get("btn_close"), dismiss);
  planeButton(get("btn_go"), "前往", dismiss);
  planeButton(get("btn_open_lock"), "解锁征战之证", premium);
  dungeonTap(get("btn_rule"), event => rules(get("btn_rule"), event));
  dungeonText(get("time_title"), "重置时间：", 120);
  dungeonText(get("level_title"), "通关积分：", 120);
  dungeonText(get("level_num"), Number(msg.win_count), 128);
  dungeonText(get("Text_33"), "长环岛冒险击败每层BOSS即可获得通关积分", 510);
  const time = () => dungeonText(get("time_text"), planesClock(Number(msg.end_time) - now()), 145);
  time();
  const timer = setInterval(time, 1000);
  root.once(Node.EventType.NODE_DESTROYED, () => clearInterval(timer));
  const scroll = dungeonScroll(get("goods_item"));
  const levels = art.order[Number(msg.period)] ?? [];
  const byLevel = new Map(dungeonRows(msg.list).map(row => [Number(row.id), row]));
  await Promise.all(levels.map(async (level, index) => {
    const { root: row, byName: nodes } = await dungeonLayout(scroll.content, "planesafk/planesafk_orderaction_reward_item");
    row.name = `planes_order_${level.lev}`;
    row.setPosition(0, -(index + 1) * 139, 0);
    const main = nodes.get("main_container")!;
    const current = Number(msg.win_count) >= level.win_count;
    const point = uiNode(main, "planes_order_marker", 50, 75.5, 0, 0);
    void planeFrame(point, ORDER, current ? "planesafkaction_1" : "planesafkaction_2");
    void planeFrame(uiNode(main, "planes_order_point_bg", 50, 38.8, 0, 0), ORDER, "planesafkaction_11");
    uiLabel(main, "planes_order_points", String(level.win_count), 50, 38.8, 88, 25, 20, GOLD);
    const status = byLevel.get(level.lev), claimed = Number(status?.award_status) === 1;
    const button = nodes.get("btn_get")!, finished = nodes.get("finish_img")!;
    finished.active = claimed;
    button.active = !!status && current && !claimed && Number(msg.end_time) > now();
    planeButton(button, "领 取", () => claim(level.lev));
    const free = level.reward.filter(([id]) => planeItemEligible(items, id));
    await Promise.all(free.map((item, at) => rewardCell(main, items, item, 170 + (at - (free.length - 1) / 2) * 102, 69.5, .85)));
    const paid = level.rmb_reward.filter(([id]) => planeItemEligible(items, id)), view = nodes.get("goods_item")!;
    const strip = dungeonScroll(view, "x");
    await Promise.all(paid.map((item, at) => rewardCell(strip.content, items, item, 57.6 + at * 100, -52, .8)));
    strip.resize(10 + paid.length * 100);
  }));
  scroll.resize(levels.length * 139);
  scroll.scrollTo(offset);
  return { root, offset: scroll.offset };
}

async function awardStrip(body: Node, loot: DungeonReward[], height: number, centerY: number, items: InventoryArt) {
  const viewport = uiNode(body, "planes_award_viewport", 0, 0, 720, height);
  place(viewport, sizeOf(body).width / 2, centerY);
  const scroll = dungeonScroll(viewport);
  const awards = loot.filter(([id]) => planeItemEligible(items, id));
  const rows = Math.ceil(awards.length / 4), count = Math.min(4, awards.length);
  const firstY = rows > 1 ? 72 : height / 2 - 20;
  scroll.resize(rows > 1 ? 30 + rows * 149 : height);
  await Promise.all(awards.map((item, index) => rewardCell(scroll.content, items, item,
    360 + (index % 4 - (count - 1) / 2) * 149, -firstY - Math.floor(index / 4) * 149, 1, true)));
}

export async function buildPlaneVictory(parent: Node, art: PlanesArt, msg: Msg, loot: DungeonReward[], dismiss: () => void,
  stats?: () => void) {
  const [{ root, byName }, items] = await Promise.all([
    dungeonWindow(parent, "guildboss/guildboss_result_window", true, dismiss, ["Sprite_7", "dps_list_btn"]), loadInventoryArt(),
  ]);
  const body = byName.get("container")!, title = byName.get("title_container")!, background = byName.get("background")!;
  fitDungeonBackground(root, background);
  const effect = uiNode(title, "planes_victory_title", 0, 0, 0, 0);
  place(effect, sizeOf(title).width / 2, sizeOf(title).height / 2);
  planeSpine(effect, art.victoryEffect, "action2", false, false, false);
  dungeonText(byName.get("dps_value")!, `总伤害：${Number(msg.all_dps)}`, 570);
  const source = uiLabel(body, "planes_fight_source", "当前战斗：长环岛冒险", 0, 0, 430, 35, 24, GOLD);
  place(source.node, 360, 400);
  const harm = byName.get("harm_btn")!;
  harm.active = !!stats;
  if (stats) {
    dungeonText(harm.getChildByName("harm_lab")!, "数据统计", 84);
    dungeonTap(harm, stats);
  }
  dungeonTap(body, dismiss);
  if (loot.length) await awardStrip(body, loot, 210, 64 + 105, items);
  return root;
}

export async function buildPlaneSummary(parent: Node, dismiss: () => void) {
  const { root, byName } = await dungeonWindow(parent, "planesafk/planesafk_result_panel", true, dismiss, ["pass_bg"]);
  const title = byName.get("title_container")!, body = byName.get("container")!;
  fitDungeonBackground(root, byName.get("background")!);
  const effect = uiNode(title, "planes_summary_title", 0, 0, 0, 0);
  place(effect, sizeOf(title).width / 2, sizeOf(title).height / 2);
  planeSpine(effect, "E51026", "action2");
  planeButton(byName.get("comfirm_btn")!, "结束探索", dismiss);
  const tips = byName.get("tips")!;
  place(tips, sizeOf(body).width / 2, 210);
  dungeonText(tips, "恭喜完成本次副本探险", 450);
  return root;
}

import { Color, Node, Sprite, type EventTouch } from "cc";
import { atlasFrame } from "./cdn";
import { COMMON, dungeonLayout, dungeonScroll, dungeonTap, dungeonText, dungeonWindow, rewardCell } from "./dungeonwidgets";
import { FORMATIONS } from "./formdialogs";
import { heroCellMaker, type PartnerTable } from "./herocell";
import { addRichText, itemIcon, loadInventoryArt, place, sizeOf, type InventoryArt } from "./inventorydialog";
import { uiLabel, uiNode } from "./moduleui";
import { dungeonRows, type DungeonReward } from "./dungeonrules";
import { planeFrame, planeImage, planeSpine } from "./planesafkpage";
import { eligiblePlaneHero, planeHero, planeHeroKey, type PlaneHero, type PlaneRelic, type PlanesArt, type PlaneTeam } from "./planesafkdata";
import type { Msg } from "./shared/proto/codec";
import { setRawSprite } from "./ui";

const BUFF = "ui/planes/planes_buff.json";
const QUALITY = ["planes_buff_10", "planes_buff_12", "planes_buff_8"];
const PALE = new Color(215, 226, 227);
const richCopy = (text: string) => text.replace(/fontcolor=([a-f\d]{6})/gi, "fontcolor=#$1");
const byStrength = (first: PlaneHero, second: PlaneHero) => second.star - first.star || second.power - first.power || first.pid - second.pid;

export function planeButton(node: Node, text: string, click?: (event: EventTouch) => void) {
  const label = node.getChildByName("label") ?? node.getChildByName("name");
  if (label) dungeonText(label, text, sizeOf(node).width - 12);
  if (click) dungeonTap(node, click);
}

async function planePopup(parent: Node, layout: string, dismiss: () => void, hide: string[] = []) {
  const result = await dungeonWindow(parent, layout, true, dismiss, hide);
  const close = result.byName.get("close_btn");
  if (close) dungeonTap(close, dismiss);
  return result;
}

export async function planeHealth() {
  const [track, value, loan] = await Promise.all([atlasFrame(COMMON, "common_90005.png"), atlasFrame(COMMON, "common_90006.png"),
    atlasFrame("ui/heroexpedit/heroexpedit.json", "txt_cn_heroexpedit_1.png")]);
  return (cell: Node, hero: PlaneHero) => {
    const y = -sizeOf(cell).height / 2 - 9;
    setRawSprite(uiNode(cell, "planes_hp_bg", 0, y, 0, 0), track);
    const fill = setRawSprite(uiNode(cell, "planes_hp_fill", 0, y, 0, 0), value);
    fill.type = Sprite.Type.FILLED;
    fill.fillType = Sprite.FillType.HORIZONTAL;
    fill.fillRange = hero.hp / 100;
    if (hero.flag === 1) setRawSprite(uiNode(cell, "planes_hired", 27, 37, 0, 0), loan);
    if (hero.hp === 0) {
      const label = uiLabel(cell, "planes_dead", "已阵亡", 0, 0, 119, 36, 26, Color.WHITE);
      label.enableOutline = true;
      label.outlineColor = new Color(132, 0, 0);
      label.outlineWidth = 2;
    }
  };
}

function planeHeroGrid(view: Node, heroes: PlaneHero[], table: PartnerTable, health: Awaited<ReturnType<typeof planeHealth>>,
  columns: number, width: number, height: number, scale: number, startY = 0) {
  const make = heroCellMaker(table, view.layer, undefined, true);
  const scroll = dungeonScroll(view);
  const startX = Math.min(2, (sizeOf(view).width - width * columns) / 2);
  heroes.slice().sort(byStrength).forEach((hero, index) => {
    const cell = make(hero);
    scroll.content.addChild(cell);
    cell.setScale(scale, scale, 1);
    cell.setPosition(startX + (index % columns + .5) * width, -startY - (Math.floor(index / columns) + .5) * height + 15, 0);
    health(cell, hero);
  });
  scroll.resize(startY + Math.ceil(heroes.length / columns) * height);
}

export async function buildPlaneRoster(parent: Node, heroes: PlaneHero[], table: PartnerTable, dismiss: () => void) {
  const [{ root, byName }, health] = await Promise.all([planePopup(parent, "planes/planes_hero_list_panel", dismiss), planeHealth()]);
  dungeonText(byName.get("win_title")!, "英雄列表", 290);
  dungeonText(byName.get("bg_tips")!, "仅限五星及以上英雄参战", 590);
  dungeonText(byName.get("bg_tips_0")!, "雇佣的英雄只可在该玩法中被使用，副本重置后将清空所有雇佣英雄", 600);
  planeHeroGrid(byName.get("scroll_container")!, heroes, table, health, 5, 119, 142, .9);
  return root;
}

export async function buildPlaneRecovery(parent: Node, name: string, text: string, revive: boolean, heroes: PlaneHero[],
  table: PartnerTable, dismiss: () => void, confirm: () => void) {
  const [{ root, byName }, health] = await Promise.all([planePopup(parent, "planes/planes_board_window", dismiss), planeHealth()]);
  const body = byName.get("main_container")!, list = byName.get("scroll_container")!;
  ["win_title", "title_txt"].forEach(key => dungeonText(byName.get(key)!, name, 294));
  void planeImage(byName.get("board_sp")!, `ui/planes/board_img/board_img_${revive ? 7 : 4}.webp`);
  const copy = addRichText(body, richCopy(text), 50, 568, 580, 24, PALE);
  planeHeroGrid(list, heroes, table, health, 4, 140, 150, 1, Math.max(0, sizeOf(copy).height - 74));
  planeButton(byName.get("btn_comfirm")!, revive ? "复 活" : "恢 复", confirm);
  return root;
}

export async function buildPlaneGuard(parent: Node, msg: Msg, name: string, ownPower: number, team: PlaneTeam, roster: PlaneHero[],
  rewards: DungeonReward[], roleName: string, table: PartnerTable, dismiss: () => void, form: () => void, fight: () => void) {
  const [{ root, byName }, items] = await Promise.all([
    planePopup(parent, "planes/planes_master_info", dismiss,
      ["add_atk_txt_1", "add_atk_txt_2", "tree_lv_left", "tree_lv_right", "left_elfin_panel", "right_elfin_panel", "award_tips_txt"]),
    loadInventoryArt(),
  ]);
  dungeonText(byName.get("win_title")!, name, 268);
  dungeonText(byName.get("name_txt_1")!, roleName, 180);
  dungeonText(byName.get("name_txt_2")!, String(msg.name || name), 180);
  dungeonText(byName.get("atk_txt_1")!, ownPower, 136);
  dungeonText(byName.get("atk_txt_2")!, Number(msg.guards_power), 136);
  void planeImage(byName.get("left_bg_1")!, "ui/planes/big_bg_3.webp");
  void planeImage(byName.get("right_bg_1")!, "ui/planes/big_bg_2.webp");
  const make = heroCellMaker(table, root.layer, undefined, true);
  function placeHero(side: string, type: number, pos: number, hero: PlaneHero) {
    const panel = byName.get(`panel_role_${side}`)!;
    const marker = panel.getChildByName(`pos_bg_${(FORMATIONS[type - 1] ?? FORMATIONS[0]).cells[pos - 1]}`);
    if (!marker) return;
    const cell = make(hero);
    panel.addChild(cell);
    cell.setPosition(marker.position);
    cell.setScale(.65, .65, 1);
  }
  team.pos_info.forEach(slot => {
    const hero = roster.find(member => member.partner_id === planeHeroKey(slot.flag, slot.id));
    if (hero) placeHero("left", team.formation_type, slot.pos, hero);
  });
  dungeonRows(msg.guards).forEach(row => {
    const hero = planeHero(row);
    if (eligiblePlaneHero(table, hero)) placeHero("right", Number(msg.formation_type), Number(row.pos), hero);
  });
  const buffs = dungeonRows(msg.buffs);
  QUALITY.forEach((frame, index) => {
    const icon = byName.get(`left_buff_icon_${index + 1}`)!;
    void planeFrame(icon, BUFF, frame, false);
    dungeonText(byName.get(`left_buff_txt_${index + 1}`)!, Number(buffs.find(row => Number(row.quality) === index + 1)?.num ?? 0), 30);
  });
  const rewardPanel = byName.get("reward_panel")!, width = sizeOf(rewardPanel).width, height = sizeOf(rewardPanel).height + 10;
  const view = uiNode(rewardPanel, "planes_guard_rewards", width / 2, height / 2, width, height), scroll = dungeonScroll(view, "x");
  const shown = rewards.filter(([id]) => planeItemEligible(items, id));
  await Promise.all(shown.map((item, index) => rewardCell(scroll.content, items, item, 47.6 + index * 110.2, -57.6, .8)));
  scroll.resize(shown.length * 110.2);
  planeButton(byName.get("btn_embattle")!, "布 阵", form);
  planeButton(byName.get("btn_fight")!, "挑 战", fight);
  return root;
}

async function buildRelic(parent: Node, relic: PlaneRelic, id: number, effect?: string) {
  const { root, byName } = await dungeonLayout(parent, "planes/planes_buff_item", ["effect_sp"]);
  root.name = `planes_relic_${id}`;
  dungeonText(byName.get("name_txt")!, relic.name, 180);
  const container = byName.get("container")!;
  addRichText(container, richCopy(relic.desc), 10, 150, 175, 16, new Color(251, 228, 185));
  void planeImage(byName.get("icon_sp")!, `ui/planes/buff_icon/${relic.res_id}.webp`);
  void planeFrame(byName.get("quality_sp")!, BUFF, QUALITY[relic.quality - 1] ?? QUALITY[0]);
  if (effect) planeSpine(byName.get("pos_node")!, effect, `action${10 - relic.quality}`);
  return root;
}

export async function buildPlaneRelics(parent: Node, art: PlanesArt, ids: number[], dismiss: () => void, pick?: (id: number) => void) {
  const { root, byName } = await planePopup(parent, pick ? "planes/planes_buff_chose" : "planes/planes_buff_list", dismiss);
  const known = ids.filter(id => !!art.buffs[id]);
  if (pick) {
    const body = byName.get("main_container")!, button = byName.get("btn_chose")!;
    const cards = await Promise.all(known.slice(0, 3).map(id => buildRelic(body, art.buffs[id], id, art.relicEffect)));
    let selected = -1;
    const xAt = (index: number) => 337 + (index - (cards.length - 1) / 2) * 220;
    cards.forEach((card, index) => {
      place(card, xAt(index) - 97.5, 109);
      dungeonTap(card, () => {
        selected = index;
        cards.forEach((item, at) => place(item, xAt(at) - 97.5, at === index ? 139 : 109));
        button.active = true;
        place(button, xAt(index), 35);
      });
    });
    button.active = false;
    planeButton(button, "确认选择", () => { if (selected >= 0) pick(known[selected]); });
  } else {
    const scroll = dungeonScroll(byName.get("item_list")!);
    const cards = await Promise.all(known.map(id => buildRelic(scroll.content, art.buffs[id], id)));
    cards.forEach((card, index) => card.setPosition(index % 3 * 200, -362 - Math.floor(index / 3) * 367, 0));
    scroll.resize(Math.max(0, Math.ceil(cards.length / 3) * 367 - 5));
    dungeonText(byName.get("tips_txt")!, "遗物仅在本轮长环岛冒险中生效", 580);
  }
  return root;
}

export async function buildPlaneHire(parent: Node, offers: PlaneHero[], table: PartnerTable, dismiss: () => void, hire: (pos: number) => void) {
  const { root, byName } = await planePopup(parent, "planes/planes_hire_hero_window", dismiss);
  const scroll = dungeonScroll(byName.get("item_list")!);
  const rows = await Promise.all(offers.map(() => dungeonLayout(scroll.content, "planes/planes_hire_hero_item", ["check_btn"])));
  const make = heroCellMaker(table, root.layer, undefined, true);
  const marks: Node[] = [];
  let selected = 0;
  rows.forEach(({ root: row, byName: nodes }, index) => {
    const hero = offers[index], body = nodes.get("container")!, check = nodes.get("chose_btn")!;
    row.name = `planes_hire_${hero.pid}`;
    row.setPosition(0, -141 - index * 146, 0);
    const cell = make(hero);
    body.addChild(cell);
    place(cell, 160, 70.5);
    cell.setScale(.9, .9, 1);
    dungeonText(nodes.get("name_txt")!, table.base[hero.bid]?.[0] ?? "", 260);
    dungeonText(nodes.get("atk_txt")!, hero.power, 200);
    void planeFrame(check, COMMON, "common_1044");
    const mark = uiNode(check, "planes_hire_check", 0, 0, 0, 0);
    void planeFrame(mark, COMMON, "common_1043");
    mark.active = false;
    marks.push(mark);
    dungeonTap(body, () => { selected = hero.pid; marks.forEach((node, at) => { node.active = index === at; }); });
  });
  scroll.resize(Math.max(0, rows.length * 146 - 5));
  dungeonText(byName.get("tips_txt")!, "请选择一位雇佣英雄", 570);
  planeButton(byName.get("btn_sure")!, "确认选择", () => hire(selected));
  return root;
}

export function planeItemEligible(items: InventoryArt, id: number) {
  const grade = items.art.items[id]?.[3] ?? 0;
  return !(items.items[id]?.[4] === 3 && grade > 0 && grade < 5);
}

export async function buildPlaneMerchant(parent: Node, art: PlanesArt, msg: Msg, dismiss: () => void,
  enter: () => void, leave: () => void, buy: (pos: number, id: number) => void) {
  const [{ root, byName }, items] = await Promise.all([planePopup(parent, "planesafk/planesafk_evt_shop_panel", dismiss), loadInventoryArt()]);
  const selected = Number(msg.is_select) === 1, view = byName.get("scroll_container")!, next = byName.get("left_btn")!;
  void planeImage(byName.get("shop_icon")!, "ui/planes/shop_icon.webp");
  dungeonText(byName.get("bg_tips")!, selected ? "商店货物" : "发现了旅行商人，是否前往？", 550);
  planeButton(next, selected ? "放 弃" : "前 往", selected ? leave : enter);
  if (selected) void planeFrame(next, COMMON, "common_1017", false);
  view.active = selected;
  if (!selected) return root;
  const goods = dungeonRows(msg.item_list).flatMap(row => {
    const id = Number(row.id), good = art.shop[id];
    return good && planeItemEligible(items, good.base_id) ? [{ good, id, pos: Number(row.pos), sold: Number(row.is_flag) === 1 }] : [];
  }).sort((first, second) => first.pos - second.pos);
  const scroll = dungeonScroll(view, "x"), pitch = goods.length <= 4 ? 150 : 135;
  await Promise.all(goods.map(async ({ good, id, pos, sold }, index) => {
    const { root: row, byName: nodes } = await dungeonLayout(scroll.content, "planesafk/planesafk_evt_shop_item");
    row.name = `planes_shop_good_${pos}`;
    row.setPosition(2 + index * pitch + (pitch - 125) / 2, -197, 0);
    await rewardCell(nodes.get("main_container")!, items, [good.base_id, good.num], 62.5, 126.43, 1);
    const discount = nodes.get("discount")!;
    discount.active = good.discount > 0;
    dungeonText(nodes.get("discount_num")!, `${good.discount}折`, 48);
    const button = nodes.get("comfirm_btn")!;
    if (sold) uiLabel(button, "planes_price", "已售完", 0, 0, 109, 30, 24, Color.WHITE);
    else {
      void planeImage(uiNode(button, "planes_price_currency", -32, 0, 27, 27), itemIcon(items.items, 3), false);
      uiLabel(button, "planes_price", String(good.price), 16, 0, 69, 30, 24, Color.WHITE);
      dungeonTap(button, () => buy(pos, id));
    }
  }));
  scroll.resize(goods.length ? 4 + (goods.length - 1) * pitch + (pitch + 125) / 2 : 0);
  return root;
}

export async function buildPlaneDifficulty(parent: Node, art: PlanesArt, dismiss: () => void,
  choose: (difficulty: number) => void, rules: (node: Node, event: EventTouch) => void) {
  const { root, byName } = await planePopup(parent, "planesafk/planesafk_choose_difficulty_panel", dismiss);
  dungeonText(byName.get("bg_tips")!, "困难难度的奖励更丰富，但战斗难度会更大，请勇士谨慎选择", 655);
  ["left", "right"].forEach((side, index) => {
    planeButton(byName.get(`${side}_btn`)!, "确认选择", () => choose(index + 1));
    dungeonText(byName.get(`${side}_reward_key`)!, "奖励系数:", 144);
    dungeonText(byName.get(`${side}_hark_key`)!, "难度系数:", 144);
    dungeonText(byName.get(`${side}_reward_value`)!, `${(art.rewardRates[index] ?? 1000) / 10}%`, 93);
    dungeonText(byName.get(`${side}_hard_value`)!, `${(art.challengeRates[index] ?? 1000) / 10}%`, 93);
  });
  const rule = byName.get("btn_rule")!;
  dungeonTap(rule, event => rules(rule, event));
  return root;
}

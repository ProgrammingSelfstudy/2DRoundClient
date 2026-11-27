// The sky island's potions and shops: AdventureUseHPWindow (生命药剂 on a hero), AdventureShotKillWindow (驱魂药剂 on a guard,
// 20611/20636), AdventureBoxRewardWindow (the round boxes, 20634/20635) and AdventureShopWindow (冒险商城, 20632/20633).
import { Color, Label, Node } from "cc";
import { ADVENTURE_LAYOUT, rows, type AdventureArt, type AdventureHero, type AdventureSkill, eventOf } from "./adventuredata";
import { adventureFrame, adventureHpBar } from "./adventurepage";
import { atlasFrame, hasFile } from "./cdn";
import { COMMON, dungeonLayout, dungeonScroll, dungeonTap, dungeonText, dungeonWindow, rewardCell } from "./dungeonwidgets";
import { heroCellMaker, type PartnerTable } from "./herocell";
import { itemName, loadInventoryArt, place } from "./inventorydialog";
import { moneyText } from "./money";
import { INK, uiLabel, uiNode } from "./moduleui";
import type { Msg } from "./shared/proto/codec";

type Close = () => void;

async function popup(parent: Node, layout: string, close: Close) {
  const built = await dungeonWindow(parent, ADVENTURE_LAYOUT + layout, true, close);
  built.root.active = true;
  return built;
}

function buttonLabel(button: Node, text: string) {
  const label = button.getComponentInChildren(Label);
  if (label) label.string = text;
}

function skillTexts(byName: Map<string, Node>, art: AdventureArt, id: number, skill: AdventureSkill | undefined, holding: string) {
  const config = art.skills.find(s => s.id === id);
  dungeonText(byName.get("skill_name")!, config?.name ?? "", 200);
  dungeonText(byName.get("skill_desc")!, `效果: ${config?.desc ?? ""}`, 360);
  const left = Math.max(0, (config?.max_num ?? 0) - (skill?.useCount ?? 0));
  dungeonText(byName.get("skill_num")!, `本轮剩余使用次数：${left}`, 260);
  dungeonText(byName.get("skill_num2")!, `${holding}剩余：${skill?.num ?? 0}`, 220);
}

function choice(parent: Node, cells: Node[], picked: (index: number) => void) {
  let mark: Node | undefined;
  cells.forEach((cell, i) => dungeonTap(cell, () => {
    mark?.destroy();
    mark = uiNode(cell, "picked", 0, 0, 0, 0);
    void adventureFrame(mark, atlasFrame(COMMON, "common_90019.png"));
    picked(i);
  }));
  return parent;
}

// AdventureUseHPWindow: pick a living hero for the life potion
export async function buildUseHp(parent: Node, art: AdventureArt, partners: PartnerTable, heroes: AdventureHero[], skill: AdventureSkill | undefined,
  use: (partnerId: number) => void, close: Close) {
  const { root, byName } = await popup(parent, "use_hp_window", close);
  skillTexts(byName, art, 1, skill, "生命药剂");
  const box = byName.get("choose_container")!;
  dungeonText(byName.get("choose_title")!, "请选择使用目标:", 200);
  buttonLabel(byName.get("cancen_btn")!, "取消");
  buttonLabel(byName.get("confirm_btn")!, "确定");
  const make = heroCellMaker(partners, root.layer, undefined, true);
  const living = heroes.filter(h => h.nowHp > 0);
  const cells = living.map((hero, i) => {
    const cell = make(hero);
    cell.name = `use_hp_hero_${hero.partner_id}`;
    box.addChild(cell);
    cell.setScale(0.75, 0.75, 1);
    place(cell, 75 + i * 100, 150);
    adventureHpBar(cell, hero.nowHp / hero.hp);
    return cell;
  });
  let chosen = -1;
  choice(box, cells, i => { chosen = i; });
  dungeonTap(byName.get("cancen_btn")!, close);
  dungeonTap(byName.get("confirm_btn")!, () => { if (chosen >= 0) use(living[chosen].partner_id); });
  return { root };
}

// AdventureShotKillWindow: the guards a soul potion may fell (20611), 购买 for 30 gems each (20636)
export async function buildShotKill(parent: Node, art: AdventureArt, partners: PartnerTable, guards: Msg[], skill: AdventureSkill | undefined,
  actions: { use(roomId: number): void; buy(): void; close: Close }) {
  const { root, byName } = await popup(parent, "shot_kill_window", actions.close);
  skillTexts(byName, art, 2, skill, "驱魂药剂");
  const box = byName.get("choose_container")!;
  byName.get("empty_desc")!.active = guards.length === 0;
  dungeonText(byName.get("empty_desc")!, "暂无可击杀守卫", 220);
  box.active = guards.length > 0;
  dungeonText(byName.get("choose_title")!, "请选择使用目标:", 200);
  buttonLabel(byName.get("cancen_btn")!, "取消");
  buttonLabel(byName.get("confirm_btn")!, "确定");
  dungeonText(byName.get("buy_btn")!.getChildByName("label")!, "购买", 60);
  const make = heroCellMaker(partners, root.layer, undefined, true);
  const cells = guards.map((row, i) => {
    const unit = art.units[String(eventOf(art, Number(row.evt_id))?.unit_id)];
    const cell = make({ partner_id: 0, bid: unit?.head ?? 0, lev: unit?.lev ?? 1, star: 5, power: 0 },
      { headId: unit?.head && hasFile(`icons/head/${unit.head}.webp`) ? unit.head : undefined, camp: unit?.camp });
    cell.name = `shot_kill_guard_${row.id}`;
    box.addChild(cell);
    cell.setScale(0.75, 0.75, 1);
    place(cell, 75 + i * 100, 150);
    return cell;
  });
  let chosen = -1;
  choice(box, cells, i => { chosen = i; });
  dungeonTap(byName.get("cancen_btn")!, actions.close);
  dungeonTap(byName.get("confirm_btn")!, () => { if (chosen >= 0) actions.use(Number(guards[chosen].id)); });
  dungeonTap(byName.get("buy_btn")!, actions.buy);
  return { root };
}

// AdventureBoxRewardWindow: one row per round box (击杀N个守卫), 领取 when the kills reach it, 已领取 after
export async function buildBoxRewards(parent: Node, art: AdventureArt, msg: Msg | undefined, take: (id: number) => void, close: Close) {
  const { root, byName } = await popup(parent, "box_reward_window", close);
  dungeonText(byName.get("title")!, "目标奖励", 200);
  dungeonTap(byName.get("btn_close")!, close);
  const host = byName.get("good_cons")!, scroll = dungeonScroll(host);
  const status = new Map(rows(msg?.list).map(row => [Number(row.id), Number(row.status)]));
  const kills = Number(msg?.kill_mon ?? 0), items = await loadInventoryArt();
  for (let i = 0; i < art.roundRewards.length; i++) {
    const box = art.roundRewards[i];
    const built = await dungeonLayout(scroll.content, ADVENTURE_LAYOUT + "box_reward_item");
    built.root.name = `round_box_${box.id}`;
    built.root.setPosition(10, -(i + 1) * 176, 0);
    const at = (name: string) => built.byName.get(name)!;
    dungeonText(at("name_text"), `击杀${box.count}个守卫（${Math.min(kills, box.count)}/${box.count}）`, 360);
    const state = status.get(box.id) ?? 0;
    at("btn_get").active = state === 1;
    at("spr_has").active = state === 2;
    at("btn_goto").active = state === 0;
    dungeonText(at("btn_goto").getChildByName("Text_2")!, "前往", 80);
    dungeonText(at("btn_get").getChildByName("Text_2")!, "领取", 80);
    dungeonTap(at("btn_get"), () => take(box.id));
    dungeonTap(at("btn_goto"), close);
    const goods = at("good_cons");
    await Promise.all(box.items.map(([bid, num], k) => rewardCell(goods, items, [bid, num], 50 + k * 100, 50, 0.75)));
  }
  scroll.resize(art.roundRewards.length * 176 + 10);
  return { root };
}

// AdventureShopWindow: 冒险商城, two goods a row with their price, discount and sold mark. A tap asks first
// (selectItemHandle: 是否消耗<price>购买<name>x<num>); a sold good only says so (question is empty)
export async function buildIslandShop(parent: Node, buy: (id: number, question: string) => void, close: Close) {
  const { root, byName } = await popup(parent, "shop_window", close);
  dungeonText(byName.get("win_title")!, "冒险商城", 200);
  dungeonTap(byName.get("close_btn")!, close);
  byName.get("time_title")!.active = byName.get("time_value")!.active = false; // the island shop has no reset of its own here
  const template = byName.get("item")!;
  template.active = false;
  const host = byName.get("list_panel")!, scroll = dungeonScroll(host);
  const items = await loadInventoryArt();
  return {
    root,
    async update(list: Msg[]) {
      scroll.content.removeAllChildren();
      byName.get("empty_tips")!.active = list.length === 0;
      await Promise.all(list.map(async (good, i) => {
        const row = Math.floor(i / 2), col = i % 2;
        const card = uiNode(scroll.content, `shop_good_${good.id}`, 153 + col * 306 + 0, -(row * 150 + 75), 306, 143);
        void adventureFrame(card, atlasFrame(COMMON, "common_1029.png"), false);
        const bid = Number(good.bid), sold = Number(good.is_buy) === 1;
        await rewardCell(card, items, [bid, Number(good.num)], 70, 71.5, 0.85);
        uiLabel(card, "name", itemName(items.items, bid), 0, 0, 160, 30, 24, INK).node.setPosition(60, 95 - 71.5, 0);
        const price = uiLabel(card, "price", `${Number(good.pay_type) === 3 ? "钻石" : "贝里"} ${moneyText(Number(good.pay_val))}`, 0, 0, 160, 30, 22, INK);
        price.node.setPosition(60, 47 - 71.5, 0);
        const off = Number(good.discount);
        if (off > 0 && off < 10) uiLabel(card, "discount", `${off}折`, -130, 38, 60, 30, 22, new Color(214, 60, 60));
        if (sold) uiLabel(card, "sold", "已售罄", 0, 0, 120, 40, 28, new Color(150, 150, 150));
        const ask = `是否消耗${price.string}购买${itemName(items.items, bid)}x${Number(good.num)}`;
        dungeonTap(card, () => buy(Number(good.id), sold ? "" : ask));
      }));
      scroll.resize(Math.ceil(list.length / 2) * 150 + 10);
    },
  };
}

export const potionHolding = (skills: AdventureSkill[], id: number) => skills.find(skill => skill.bid === id);

import { Color, HorizontalTextAlignment, Label, Node, RichText, Sprite, SpriteAtlas, SpriteFrame, UITransform } from "cc";
import { atlasFrame, hasFile, spriteFrame } from "./cdn";
import { CELL, heroCellMaker, type Hero, type PartnerTable } from "./herocell";
import { STAR_RECIPES } from "./herogrowthdata";
import { matchesMaterial, materialSlots, materialSoul, starRequest, type MaterialPicks, type MaterialSlot, type StarRequest } from "./herogrowthrules";
import { REFUND_NOTE, starPreview, type GrowthViewData } from "./herogrowthview";
import { uiLabel, uiNode } from "./moduleui";
import type { SkillInfo } from "./skillcatalog";
import { buildLayout, type LNode } from "./ui";

export const GROWTH_COMMON = "ui/common/common.json";
const IVORY = new Color(255, 246, 228);
const CARD_NAME = new Color(238, 237, 233);
export const COST_RED = new Color(255, 89, 67);
export type GrowthItems = Record<number, [string, number, number?, number?]>;
export type Available = (id: number) => number;
export interface GrowthStock { heroes(): Hero[]; available: Available }
export interface StarPicker {
  slot: MaterialSlot;
  initial: MaterialPicks;
  soul: number;
  hasSource: boolean;
  heroes(): Hero[];
  soulCount(): number;
  commit(pick: MaterialPicks): void;
}
export interface StarActions {
  stock: GrowthStock;
  openAltar?(bid: number): void;
  select(hero: Hero, picker: StarPicker): void;
  submit(hero: Hero, request: () => StarRequest | null): void;
}
type SkillTap = (id: number, info: SkillInfo, locked: boolean, source: Node) => void;

export function clearGrowthNodes(parent: Node) {
  for (const child of parent.children.slice()) {
    child.removeFromParent();
    child.destroy();
  }
}

export function growthImage(parent: Node, name: string, asset: string, centerX: number, centerY: number, scale = 1, atlas = "") {
  const node = uiNode(parent, name, centerX, centerY, 0, 0);
  node.setScale(scale, scale, 1);
  const sprite = node.addComponent(Sprite);
  sprite.sizeMode = Sprite.SizeMode.RAW;
  if (atlas || hasFile(asset)) {
    (atlas ? atlasFrame(atlas, asset) : spriteFrame(asset)).then(frame => {
      if (sprite.isValid) sprite.spriteFrame = frame;
    }, err => console.warn("hero growth art:", (err as Error).message));
  }
  return node;
}

export const growthFrame = (parent: Node, frame: string, centerX: number, centerY: number, scale = 1) =>
  growthImage(parent, frame, frame + ".png", centerX, centerY, scale, GROWTH_COMMON);

function skillIcon(info: SkillInfo | null, id: number): string | undefined {
  const icon = info?.k[id]?.[2];
  const path = `icons/skill/${icon}.webp`;
  return icon && hasFile(path) ? path : undefined;
}

export function growthSkill(parent: Node, id: number, info: SkillInfo | null, onSkill: SkillTap) {
  const icon = skillIcon(info, id);
  if (!icon || !info) return;
  const node = uiNode(parent, "skill", 0, 0, CELL, CELL);
  node.setScale(0.8, 0.8, 1);
  growthFrame(node, "common_1005", 0, 0);
  growthImage(node, "icon", icon, 0, 0);
  growthFrame(node, "common_2018", 10 - CELL / 2, 108 - CELL / 2);
  uiLabel(node, "level", String(info.t?.[id]?.level ?? (id % 100 || 1)), 8 - CELL / 2, 107 - CELL / 2,
    30, 28, 20, new Color(100, 50, 35));
  node.on(Node.EventType.TOUCH_END, () => onSkill(id, info, false, node));
  return node;
}

export function growthItem(parent: Node, items: GrowthItems, id: number, value: string, centerX: number, centerY: number, scale = 1) {
  const node = uiNode(parent, `item_${id}`, centerX, centerY, CELL, CELL);
  node.setScale(scale, scale, 1);
  const item = items[id];
  growthFrame(node, `common_${1005 + Math.min(5, item?.[3] ?? 0)}`, 0, 0);
  if (item) growthImage(node, "icon", `icons/item/${item[1]}.webp`, 0, 0);
  const count = uiLabel(node, "count", value, 0, -36, 100, 34, 24, IVORY);
  count.horizontalAlign = HorizontalTextAlignment.RIGHT;
  count.enableOutline = true;
  count.outlineWidth = 2;
  count.outlineColor = new Color(40, 20, 10);
  return { node, count };
}

export function drawGrowthStars(parent: Node, star: number, spacing = 32) {
  clearGrowthNodes(parent);
  if (star >= 10) {
    const emblem = growthFrame(parent, "common_90073", 0, 0, 1.2);
    if (star > 10) {
      const number = uiLabel(emblem, "rank", String(star - 10), -2, 0, 27, 20, 12, IVORY);
      number.enableOutline = true;
      number.outlineWidth = 1;
      number.outlineColor = new Color(40, 20, 10);
    }
    return;
  }
  const count = star > 5 ? star - 5 : star;
  for (let index = 0; index < count; index++) {
    growthFrame(parent, star > 5 ? "common_90075" : "common_90074", (index - (count - 1) / 2) * spacing, 0);
  }
}

function costLabel(parent: Node, name: string, fontSize: number) {
  const text = uiNode(parent, name, 0, 0, 0, 0).addComponent(RichText);
  text.handleTouchEvent = false;
  text.fontSize = text.lineHeight = fontSize;
  text.horizontalAlign = HorizontalTextAlignment.CENTER;
  return text;
}

function iconTag(frame: SpriteFrame | undefined, scale: number) {
  if (!frame) return "";
  const { width, height } = frame.originalSize;
  return `<img src="growth_cost" width=${Math.round(width * scale)} height=${Math.round(height * scale)} />`;
}

export async function buildHeroStarPanel(
  parent: Node, tree: LNode, data: GrowthViewData, partners: PartnerTable, items: GrowthItems, skills: SkillInfo | null,
  onSkill: SkillTap, notice: (message: string) => void,
) {
  const { root, byName } = await buildLayout(tree, parent);
  root.active = false;
  const node = (name: string) => byName.get(name)!;
  const tab = node("tab_panel"), materialNode = node("item_node"), up = node("up_btn");
  const band = node("common_9005"), buttonArt = up.getComponent(Sprite)!;
  const buttonLabel = costLabel(up, "label", 26);
  const balance = costLabel(band, "balance", 20);
  const costAtlas = new SpriteAtlas();
  buttonLabel.imageAtlas = balance.imageAtlas = costAtlas;
  const altar = uiLabel(tab, "fuse_link", "前往祭坛", up.position.x, up.position.y + 60, 150, 32, 22, new Color(15, 247, 85));
  altar.node.on(Node.EventType.TOUCH_END, () => {
    if (hero && actions?.openAltar) actions.openAltar(hero.bid);
    else notice("祭坛暂未开放");
  });
  node("label_tip").getComponent(Label)!.string = REFUND_NOTE;
  const redPoint = growthFrame(up, "common_1014", 91, 27);
  const makeHero = heroCellMaker(partners, parent.layer, undefined, true);
  const leftSkill = node("left_skill_item_node"), rightSkill = node("right_skill_item_node"), skillArrow = node("arrow_2019");
  const rowNodes = [node("param1"), node("param2"), node("param3")];
  let actions: StarActions | undefined;
  let hero: Hero | null = null;
  let pending = false;
  let picks: MaterialPicks[] = [], slots: MaterialSlot[] = [];
  let updateStock = () => {};
  let request: () => StarRequest | null = () => null;

  function picker(target: Hero, slot: MaterialSlot, index: number): StarPicker {
    const soul = materialSoul(slot), initial = picks[index];
    return {
      slot, initial, soul,
      hasSource: slot.kind === "camp" ? slot.star < 7 : data.stars[`${slot.id}_${slot.star}`]?.[2] ?? false,
      heroes: () => {
        const elsewhere = new Set(picks.flatMap((pick, group) => group === index ? [] : pick.heroes));
        return (actions?.stock.heroes() ?? []).filter(candidate =>
          !elsewhere.has(candidate.partner_id) && matchesMaterial(slot, candidate, target.partner_id, partners))
          .sort((first, second) => (partners.base[first.bid]?.[1] ?? 0) - (partners.base[second.bid]?.[1] ?? 0) ||
            first.lev - second.lev || first.partner_id - second.partner_id);
      },
      soulCount: () => {
        const elsewhere = picks.reduce((sum, pick, group) => group !== index && materialSoul(slots[group]) === soul ? sum + pick.souls : sum, 0);
        return soul ? Math.min(slot.count, Math.max(0, Math.floor((actions?.stock.available(soul) ?? 0) - elsewhere))) : 0;
      },
      commit(pick) {
        if (hero !== target || !root.activeInHierarchy || pending) return;
        picks[index] = pick;
        updateStock();
      },
    };
  }

  function show(target: Hero) {
    hero = target;
    const recipe = STAR_RECIPES[target.bid]?.[target.star + 1];
    slots = recipe ? materialSlots(recipe) : [];
    picks = slots.map(() => ({ heroes: [], souls: 0 }));
    const { rows, skills: preview, rowX } = starPreview(data.stars, target.bid, target.star, !!recipe);
    drawGrowthStars(node("left_star_node"), target.star);
    drawGrowthStars(node("right_star_node"), target.star + 1);
    node("right_star_node").active = node("star_arrow").active = !!recipe;
    [leftSkill, rightSkill, skillArrow, materialNode].forEach(clearGrowthNodes);
    skillArrow.active = preview.length > 0 && preview.every(id => skillIcon(skills, id));
    if (skillArrow.active && preview.length === 2) {
      growthSkill(leftSkill, preview[0], skills, onSkill);
      growthSkill(rightSkill, preview[1], skills, onSkill);
    } else if (skillArrow.active) growthSkill(skillArrow, preview[0], skills, onSkill);
    rowNodes.forEach((row, index) => {
      const values = rows[index];
      row.active = !!values;
      if (!values) return;
      row.setPosition(rowX - 340, 302 - (index + 0.5) * 96 / rows.length - 180, 0);
      row.getChildByName("key")!.getComponent(Label)!.string = values[0];
      row.getChildByName("arrow_icon")!.active = values[1] != null;
      for (const [name, value] of [["left", values[1]], ["right", values[2]]] as const) {
        const cell = row.getChildByName(name)!;
        cell.active = value != null;
        cell.getComponent(Label)!.string = value ?? "";
      }
    });

    const cardScale = 0.8, spacing = CELL * cardScale + 10;
    const nameWidth = 128, nameHeight = 30, nameOffset = CELL / 2 + 20;
    const hitHeight = CELL / 2 + nameOffset + nameHeight / 2;
    const groups = slots.map((slot, index) => {
      const specific = slot.kind === "specific";
      const name = specific ? partners.base[slot.id]?.[0] ?? String(slot.id) : `${slot.star}星英雄`;
      const itemIcon = specific ? undefined : data.randomHeads[Math.min(5, slot.star)];
      const portrait = makeHero({ partner_id: 0, bid: specific ? slot.id : 0, star: slot.star, lev: 0, power: 0 },
        { itemIcon, camp: specific ? undefined : slot.id });
      portrait.setPosition(30 + index * spacing, 0, 0);
      portrait.setScale(cardScale, cardScale, 1);
      materialNode.addChild(portrait);
      portrait.getChildByName("lev")!.active = false;
      uiLabel(portrait, "name", name, 0, -nameOffset, nameWidth, nameHeight, 22, CARD_NAME);
      const hit = portrait.getComponent(UITransform)!;
      hit.setContentSize(nameWidth, hitHeight);
      hit.setAnchorPoint(0.5, 1 - CELL / (2 * hitHeight));
      const count = uiLabel(portrait, "count", "", 7.5, 35, 80, 32, 24, IVORY);
      count.horizontalAlign = HorizontalTextAlignment.RIGHT;
      count.enableOutline = true;
      count.outlineColor = new Color(40, 20, 10);
      count.outlineWidth = 2;
      const dot = growthFrame(portrait, "common_1014", 108 + 8 - CELL / 2, 108 + 8 - CELL / 2);
      const choice = picker(target, slot, index);
      portrait.on(Node.EventType.TOUCH_END, () => { if (!pending) actions?.select(target, picker(target, slot, index)); });
      return { portrait, count, dot, choice };
    });
    const costs = recipe?.[2] ?? [];
    const main = target.star >= 6 ? costs.find(([id]) => id === 10001) : undefined;
    const other = costs.filter(cost => cost !== main).map(([id, amount], index) => ({
      id, amount, view: growthItem(materialNode, items, id, "", 40 + (slots.length + index) * spacing, 0, cardScale),
    }));
    band.active = !!recipe && target.star >= 6;
    balance.node.active = !!main;
    altar.node.active = !!recipe && target.star < 6;
    const title = main ? `${main[1]}升星` : recipe ? "升星" : "已满级";
    let costFrame: SpriteFrame | undefined;
    if (main && items[main[0]]) {
      const path = `icons/item/${items[main[0]][1]}.webp`;
      if (hasFile(path)) void spriteFrame(path).then(frame => {
        if (!root.isValid || hero !== target) return;
        costFrame = costAtlas.spriteFrames.growth_cost = frame;
        updateStock();
      }, err => console.warn("hero growth cost:", (err as Error).message));
    }

    request = () => {
      const stock = actions?.stock;
      return !recipe || !stock || !costs.every(([id, qty]) => stock.available(id) >= qty) ? null :
        starRequest(target.partner_id, slots, picks, stock.heroes(), partners, stock.available);
    };
    updateStock = () => {
      const available = actions?.stock.available ?? (() => 0);
      groups.forEach(({ portrait, count, dot, choice }, index) => {
        const chosen = picks[index].heroes.length + picks[index].souls;
        count.string = `${chosen}/${choice.slot.count}`;
        const head = portrait.getChildByName("head")?.getComponent(Sprite);
        if (head) head.grayscale = chosen === 0;
        dot.active = chosen < choice.slot.count && choice.heroes().filter(candidate => !candidate.locked).length + choice.soulCount() >= choice.slot.count;
      });
      for (const { id, amount, view } of other) {
        const owned = available(id);
        view.count.string = `${owned}/${amount}`;
        view.count.color = owned < amount ? COST_RED : IVORY;
      }
      buttonLabel.string = `${iconTag(costFrame, 0.45)}<outline color=#294a15 width=2>${title}</outline>`;
      if (main) {
        const owned = available(main[0]);
        const color = owned < main[1] ? "#ff5943" : "#fff6e4";
        balance.string = `${iconTag(costFrame, 0.25)} <color=${color}>${owned}/${main[1]}</color>`;
      }
      buttonArt.grayscale = pending;
      redPoint.active = !pending && !!request();
    };
    updateStock();
  }

  up.on(Node.EventType.TOUCH_END, () => {
    if (!hero || !actions || pending || !STAR_RECIPES[hero.bid]?.[hero.star + 1]) return;
    if (!request()) { notice("所需材料不足"); return; }
    actions.submit(hero, request);
  });

  return {
    root, show,
    bind(value: StarActions) { actions = value; },
    refresh() { if (root.activeInHierarchy) updateStock(); },
    setPending(value: boolean) { pending = value; this.refresh(); },
  };
}

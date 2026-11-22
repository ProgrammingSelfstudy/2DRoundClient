// The bag uses BackpackTips, BackpackCompTips and EquipTips from the original client.
import { Color, HorizontalTextAlignment, Label, Node, Sprite } from "cc";
import {
  addRichText, buildGoodsCell, caption, COMMON, inventoryWindow, itemName, leftLabel, picture, place,
  qualityColor, quantityLabel, setArt, sizeOf, TIPS, touch, type InventoryArt,
} from "./inventorydialog";
import { attributeArt, equipmentScore, type ItemDetail, type Slot } from "./inventorymodel";
import { plainText, uiLabel, uiScroll, WHITE } from "./moduleui";

interface TipButton { label: string; tap(): void }
const MUTED = new Color(161, 151, 139);
const PALE = new Color(255, 238, 221);

function descriptionHeight(text: string, min: number) {
  const lines = plainText(text).split("\n").reduce((sum, line) => sum + Math.max(1, Math.ceil(Array.from(line).length / 17)), 0);
  return Math.max(min, lines * 30 + 12);
}

function scrollDescription(view: Node, text: string, min: number) {
  const height = descriptionHeight(text, min);
  const viewport = Math.min(320, height);
  sizeOf(view).setContentSize(sizeOf(view).width, viewport);
  const scroller = uiScroll(view);
  addRichText(scroller.content, text, 20, -2, 380, 22, MUTED);
  scroller.resize(height);
  view.on(Node.EventType.MOUSE_WHEEL, (event: { getScrollY(): number }) => {
    const content = scroller.content;
    const y = Math.min(height - viewport / 2, Math.max(viewport / 2, content.position.y - event.getScrollY()));
    content.setPosition(content.position.x, y, 0);
  });
}

function updateSections(container: Node, sections: Node[], atTop: number, edge: number) {
  const height = sections.reduce((n, region) => n + (region.active ? sizeOf(region).height : 0), atTop);
  sizeOf(container).setContentSize(sizeOf(container).width, height);
  let y = height - edge;
  for (const region of sections) {
    if (!region.active) continue;
    place(region, sizeOf(container).width / 2, y);
    y -= sizeOf(region).height;
  }
  return height;
}

async function header(base: Node, assets: InventoryArt, slot: Slot, meta?: ItemDetail) {
  const { base_id: bid } = slot;
  const item = assets.items[bid], art = assets.art.items[bid];
  const cell = await buildGoodsCell(base, assets);
  cell.move(72, 68);
  cell.show({ base_id: bid, quantity: 1 });
  leftLabel(base.getChildByName("name")!, item?.[0] ?? meta?.name ?? String(bid), 251).color = qualityColor(item?.[3] ?? 0);
  leftLabel(base.getChildByName("equip_type")!, art?.[0] ? `类型：${art[0]}` : "", 251);
}

export async function buildGoodsTip(parent: Node, back: () => void, assets: InventoryArt, slot: Slot,
  meta: ItemDetail | undefined, buttons: TipButton[], quantityText = `拥有：${slot.quantity} 个`) {
  const built = await inventoryWindow(parent, "tips/backpack_tips", back);
  const node = (name: string) => built.byName.get(name)!;
  const { base_id: bid } = slot;
  const art = assets.art.items[bid];
  const base = node("base_panel");
  await header(base, assets, slot, meta);
  const owned = quantityLabel(base, quantityText, 146, 22, 251, 22, PALE);
  sizeOf(owned.node).setAnchorPoint(0, .5);
  owned.horizontalAlign = HorizontalTextAlignment.LEFT;

  const use = meta?.use_name ? `使用后获得 ${meta.use_name}` : art?.[1] ?? "";
  const usePanel = node("usedesc_panel");
  usePanel.active = !!use;
  leftLabel(usePanel.getChildByName("desc")!, use, 380);

  const rewards = meta?.rewards ?? [];
  const rewardList = rewards.map(({ bid, num }) => `${itemName(assets.items, bid)} ×${num}`).join("\n");
  const copy = meta?.description ?? "";
  const hasRewardNames = rewards.every(({ bid }) => copy.includes(itemName(assets.items, bid)));
  const random = meta?.gift_rand ? `每份随机获得 ${meta.gift_rand} 项` : "";
  const description = [copy, random, hasRewardNames ? "" : rewardList].filter(Boolean).join("\n");
  const desc = node("desc_panel");
  const viewport = node("scroll_view");
  scrollDescription(viewport, description, 110);
  const descHeight = sizeOf(viewport).height + 32;
  sizeOf(desc).setContentSize(422, descHeight);
  place(viewport, 211, descHeight - 16);

  const tab = node("tab_panel");
  tab.active = buttons.length > 0;
  for (const [i, buttonNode] of [node("tab_btn_1"), node("tab_btn_2"), node("tab_btn_3")].entries()) {
    const action = buttons.length === 1 ? (i === 2 ? buttons[0] : undefined) : buttons[i];
    buttonNode.active = !!action;
    if (action) { caption(buttonNode, action.label); touch(buttonNode, action.tap); }
  }
  const container = node("container");
  const height = updateSections(container, [base, usePanel, desc, tab], 4, 4);
  const panel = node("main_panel");
  sizeOf(panel).setContentSize(422, height);
  place(container, 211, height);
  place(node("close_btn"), 415, height - 22);
}

export function buildRewardTip(parent: Node, back: () => void, assets: InventoryArt, bid: number, count: number) {
  return buildGoodsTip(parent, back, assets, { base_id: bid, quantity: count }, undefined, [],
    `奖励：${count.toLocaleString("zh-CN")}`);
}

export async function buildEquipTip(parent: Node, back: () => void, assets: InventoryArt, slot: Slot,
  meta: ItemDetail | undefined, left?: TipButton, right?: TipButton) {
  const built = await inventoryWindow(parent, "hero/equip_tips", back);
  const node = (name: string) => built.byName.get(name)!;
  const base = node("base_panel");
  await header(base, assets, slot, meta);
  const quality = assets.items[slot.base_id]?.[3] ?? 0;
  await setArt(base.getComponent(Sprite)!, TIPS, `tips_${quality === 6 ? "0_1" : Math.min(5, quality)}`);
  for (const name of ["look_btn", "suit_icon", "suit_name", "randomattr_panel", "suitattr_panel", "skill_panel", "tab_btn_2"]) node(name).active = false;
  const attrs = slot.main_attr?.length ? slot.main_attr : meta?.main_attr ?? [];
  leftLabel(node("score_title"), "评分：", 68);
  const score = quantityLabel(base, String(equipmentScore(assets.art, attrs)), 210, 32, 120, 26, PALE);
  sizeOf(score.node).setAnchorPoint(0, .5);
  score.horizontalAlign = HorizontalTextAlignment.LEFT;

  const baseAttrs = node("baseattr_panel");
  baseAttrs.active = attrs.length > 0;
  const attrHeight = Math.max(90, Math.ceil(attrs.length / 2) * 35 + 54);
  sizeOf(baseAttrs).setContentSize(422, attrHeight);
  place(baseAttrs.getChildByName("label")!, 14, attrHeight - 24);
  leftLabel(baseAttrs.getChildByName("label")!, "基础属性");
  await Promise.all(attrs.map(async (attr, i) => {
    const [name, image] = attributeArt(attr.attr_id);
    const x = 22 + (i % 2) * 190, y = attrHeight - 61 - Math.floor(i / 2) * 35;
    if (image) await setArt(picture(baseAttrs, `attr_icon_${i}`, x + 11, y), COMMON, image);
    const l = quantityLabel(baseAttrs, `${name}：${attr.attr_val}`, x + 30, y, 156, 22, PALE);
    sizeOf(l.node).setAnchorPoint(0, .5);
    l.horizontalAlign = HorizontalTextAlignment.LEFT;
  }));

  const desc = node("desc_panel"), viewport = node("scroll_view");
  scrollDescription(viewport, meta?.description ?? "", 70);
  const descHeight = sizeOf(viewport).height + 30;
  sizeOf(desc).setContentSize(422, descHeight);
  place(viewport, 211, descHeight - 20);
  const line = desc.getChildByName("line")!;
  place(line, 211, descHeight - 4);
  const tab = node("tab_panel");
  tab.active = !!(left || right);
  for (const [name, action] of [["tab_btn_1", left], ["tab_btn_3", right]] as const) {
    const btn = node(name);
    btn.active = !!action;
    if (action) { caption(btn, action.label); touch(btn, action.tap); }
  }
  const container = node("container");
  const height = updateSections(container, [base, baseAttrs, desc, tab], 4, 4);
  place(node("close_btn"), 418, height - 13);
}

export async function buildShardTip(parent: Node, back: () => void, assets: InventoryArt, slot: Slot,
  meta: ItemDetail, compose: () => void, detail?: () => void) {
  const built = await inventoryWindow(parent, "tips/backpack_comp_tips", back);
  const node = (name: string) => built.byName.get(name)!;
  const panel = node("main_panel");
  const cell = await buildGoodsCell(panel, assets);
  cell.move(113, 258);
  cell.show(slot);
  node("get_path").active = false;
  const name = leftLabel(node("text_name"), itemName(assets.items, slot.base_id), 364);
  name.color = qualityColor(assets.items[slot.base_id]?.[3] ?? 0);
  node("text_desc").active = false;
  const need = meta.cost.find(c => c.bid === slot.base_id)?.num;
  const desc = need ? `拥有：${slot.quantity}/${need}\n合成获得 ${meta.compose_name}` : meta.description;
  addRichText(panel, desc, 53.5, 182, 491, 24, PALE);
  const actions = detail ? [{ label: "详情", x: 179, tap: detail }, { label: "合成", x: 419, tap: compose }]
    : [{ label: "合成", x: 299, tap: compose }];
  await Promise.all(actions.map(async ({ label, x, tap }) => {
    const button = picture(panel, label === "合成" ? "com_btn" : "detail_btn", x, 60, 129, 64);
    button.type = Sprite.Type.SLICED;
    await setArt(button, COMMON, "common_1017", [17, 20, 24, 11]);
    const text = uiLabel(button.node, "label", label, 0, 0, 129, 38, 24, WHITE);
    text.enableOutline = true;
    text.outlineColor = new Color(2, 0, 25);
    text.outlineWidth = 2;
    touch(button.node, tap);
  }));
}

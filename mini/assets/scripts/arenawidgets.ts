import { BlockInputEvents, Color, Label, Node, Sprite, instantiate, type EventTouch } from "cc";
import { atlasFrame, loadJson, spriteFrame } from "./cdn";
import { H, W } from "./design";
import { fitDungeonBackground, dungeonScroll } from "./dungeonwidgets";
import { isTap } from "./formdialogs";
import { buildGoodsCell, loadInventoryArt, place, sizeOf } from "./inventorydialog";
import { buildPlayerHead } from "./mainpage";
import { INK, WHITE, uiImage, uiLabel, uiNode } from "./moduleui";
import { blockInput, buildLayout, setRawSprite, type LNode } from "./ui";

export const COMMON = "ui/common/common.json";
export const BATTLE = "ui/battle/battle.json";
export const TICKET = "icons/item/10103.webp";
export const ARENA_SCORE = "icons/item/9999.webp";

export async function arenaLayout(parent: Node, path: string, hide: string[] = []) {
  const built = await buildLayout(await loadJson<LNode>(`layouts/${path}.json`), parent, { panelImages: true, hide });
  return { ...built, node: (name: string) => built.byName.get(name)! };
}

export async function arenaWindow(parent: Node, path: string, name: string, close: () => void, hide?: string[]) {
  const w = await arenaLayout(parent, path, hide);
  w.root.name = name;
  w.root.setPosition(-W / 2, -H / 2, 0);
  w.root.active = false;
  blockInput(w.root, W, H);
  const bg = w.root.getChildByName("background")!;
  fitDungeonBackground(w.root, bg);
  arenaTap(bg, close);
  // Even the empty areas within the original panels absorb clicks before the background.
  for (const child of w.root.children) {
    if (child.name === "container" || child.name === "main_container") child.addComponent(BlockInputEvents);
  }
  const button = w.node("close_btn") ?? w.node("btn_close");
  if (button) arenaTap(button, close);
  return { ...w, show(on: boolean) { w.root.active = on; } };
}

export async function arenaTabWindow(parent: Node, name: string, title: string, background: string, close: () => void) {
  const w = await arenaWindow(parent, "common/common_window_tab", name, close, ["tab_tips", "red_num"]);
  await arenaImage(w.node("background"), background);
  arenaText(w.node("win_title"), title, 288);
  // Cocos Studio mirrors the second half of the ribbon.
  w.node("Image_2_0").setScale(-1, 1, 1);
  const tabs = w.node("tab_container");
  function configureTabs(names: string[], select: (index: number) => void) {
    tabs.children.forEach((tab, index) => {
      tab.active = index < names.length;
      if (!tab.active) return;
      arenaText(tab.getChildByName("title")!, names[index], sizeOf(tab).width - 24);
      arenaTap(tab, () => select(index));
    });
  }
  function markTab(index: number) {
    tabs.children.forEach((tab, i) => {
      tab.getChildByName("select_bg")!.active = i === index;
      tab.getChildByName("unselect_bg")!.active = i !== index;
    });
  }
  return { ...w, container: w.node("container"), configureTabs, markTab };
}

export function arenaTap(node: Node, callback: () => void) {
  node.on(Node.EventType.TOUCH_END, (event: EventTouch) => {
    event.propagationStopped = true;
    if (isTap(event)) callback();
  });
}

export function arenaText(node: Node, text: string | number, width?: number) {
  const label = node.getComponent(Label)!;
  const box = sizeOf(node);
  label.string = String(text);
  label.horizontalAlign = box.anchorX === 0 ? Label.HorizontalAlign.LEFT
    : box.anchorX === 1 ? Label.HorizontalAlign.RIGHT : Label.HorizontalAlign.CENTER;
  if (width !== undefined) {
    box.setContentSize(width, Math.max(box.height, label.lineHeight));
    label.overflow = Label.Overflow.SHRINK;
    label.enableWrapText = false;
  }
  return label;
}

export function arenaLine(parent: Node, name: string, text: string, x: number, y: number, width: number, font: number, color = INK) {
  const label = uiLabel(parent, name, text, 0, 0, width, font + 8, font, color);
  label.enableWrapText = false;
  place(label.node, x, y);
  return label;
}

export async function arenaImage(node: Node, path: string, scale?: number) {
  setRawSprite(node, await spriteFrame(path));
  if (scale !== undefined) node.setScale(scale, scale, 1);
}

export async function arenaHead(parent: Node, x: number, y: number, scale: number, withLevel = true, withBorder = false) {
  const node = uiNode(parent, "arena_player_head", 0, 0, 108, 108);
  place(node, x, y);
  node.setScale(scale, scale, 1);
  const face = await buildPlayerHead(node, withBorder);
  const level = withLevel ? arenaLine(node, "role_level", "", 54, 11, 62, 21, WHITE) : null;
  if (level) {
    level.enableOutline = true;
    level.outlineColor = INK;
  }
  return { node, set(id: number, lev = 0) { face(id); if (level) level.string = String(lev || "??"); } };
}

export function clearChildren(node: Node) {
  for (const child of node.children.slice()) { child.removeFromParent(); child.destroy(); }
}

export async function arenaGoods(parent: Node, bid: number, quantity: number, x: number, y: number, scale: number) {
  const cell = await buildGoodsCell(parent, await loadInventoryArt(), scale);
  cell.root.name = `arena_item_${bid}`;
  cell.move(x, y);
  cell.show({ id: 0, base_id: bid, quantity, bind: 0 }, { count: quantity > 0 });
  return cell.root;
}

// CommonScrollViewLayout lines up the first cell at the top of the clipped rectangle.
export function arenaRows(view: Node, template: Node, left: number, gap: number, insetY = 0, top = 0) {
  const height = sizeOf(view).height, width = sizeOf(view).width;
  const viewport = uiNode(view, "arena_list_viewport", 0, 0, width, height - 2 * insetY);
  place(viewport, width / 2, height / 2);
  const { height: rowHeight, width: rowWidth, anchorX, anchorY } = sizeOf(template);
  const scroll = dungeonScroll(viewport);
  template.active = false;
  return {
    async fill<T>(values: T[], draw: (row: Node, value: T, index: number) => void | Promise<void>) {
      clearChildren(scroll.content);
      scroll.scrollTo(0);
      await Promise.all(values.map((value, i) => {
        const row = instantiate(template);
        scroll.content.addChild(row);
        row.setPosition(left + rowWidth * anchorX, -top - i * (rowHeight + gap) - rowHeight * (1 - anchorY), 0);
        row.active = true;
        return draw(row, value, i);
      }));
      scroll.resize(top + values.length * (rowHeight + gap));
    },
  };
}

export async function arenaScoreLine(parent: Node, name: string, x: number, y: number, color: Color, showTotal: boolean) {
  const icon = await uiImage(parent, `${name}_icon`, "", ARENA_SCORE, 0, 0, 31.5, 31.5);
  place(icon, x + 16, y);
  const label = arenaLine(parent, name, "", x + 37, y, 114, 24, color);
  sizeOf(label.node).setAnchorPoint(0, .5);
  label.horizontalAlign = Label.HorizontalAlign.LEFT;
  const arrow = await uiImage(parent, `${name}_arrow`, COMMON, "common_1086.png", 0, 0);
  place(arrow, x + (showTotal ? 125 : 113), y);
  const [up, down] = await Promise.all([atlasFrame(COMMON, "common_1086.png"), atlasFrame(COMMON, "common_1087.png")]);
  const change = showTotal ? arenaLine(parent, `${name}_change`, "", x + 173, y, 65, 24, color) : label;
  return (score: number, delta: number) => {
    const signed = delta > 0 ? `+${delta}` : String(delta);
    label.string = showTotal ? String(score) : delta ? signed : "不变";
    if (showTotal) change.string = delta ? signed : "";
    change.color = delta < 0 ? new Color(225, 71, 55) : delta > 0 && !showTotal ? new Color(36, 144, 3) : color;
    arrow.active = delta !== 0;
    arrow.getComponent(Sprite)!.spriteFrame = delta < 0 ? down : up;
  };
}

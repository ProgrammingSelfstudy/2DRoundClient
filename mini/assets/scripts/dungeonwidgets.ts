import { BlockInputEvents, Color, Label, Node, Sprite, UITransform, view, type EventTouch } from "cc";
import { atlasFrame, loadJson, spriteFrame } from "./cdn";
import { H, W } from "./design";
import type { DungeonReward } from "./dungeonrules";
import { isTap } from "./formdialogs";
import { buildGoodsCell, itemName, loadInventoryArt, place, sizeOf, type InventoryArt } from "./inventorydialog";
import { uiLabel, uiNode, uiScroll } from "./moduleui";
import { spineNode } from "./spine";
import { blockInput, buildLayout, setRawSprite, type LNode } from "./ui";

export const COMMON = "ui/common/common.json";
export const ACTIVITY = "ui/activity/activity.json";
export const EXPEDITION = "ui/heroexpedit/heroexpedit.json";

const layouts = new Map<string, Promise<LNode>>();
export function dungeonLayout(parent: Node, layout: string, hide: string[] = []) {
  let tree = layouts.get(layout);
  if (!tree) {
    tree = loadJson<LNode>(`layouts/${layout}.json`).catch(err => { layouts.delete(layout); throw err; });
    layouts.set(layout, tree);
  }
  return tree.then(data => buildLayout(data, parent, { panelImages: true, hide }));
}

export async function dungeonWindow(parent: Node, layout: string, popup: boolean, dismiss?: () => void, hide?: string[]) {
  const built = await dungeonLayout(parent, layout, hide);
  const { root } = built;
  root.name = layout.slice(layout.lastIndexOf("/") + 1);
  root.setPosition(-W / 2, -sizeOf(root).height / 2, 0);
  root.active = false;
  if (popup) blockInput(root, W, H);
  if (dismiss) {
    const shade = root.getChildByName("background_panel") ?? root.getChildByName("background") ?? root.getChildByName("bg");
    if (shade) {
      sizeOf(shade).setContentSize(W * 3, H * 3);
      dungeonTap(shade, dismiss);
    }
    const body = root.getChildByName("main_panel") ?? root.getChildByName("main_container") ?? root.getChildByName("container");
    body?.addComponent(BlockInputEvents);
  }
  return built;
}

export function fitDungeonBackground(root: Node, image: Node, resized?: (scale: number) => void) {
  const fit = () => {
    const { width, height } = view.getVisibleSize();
    const scale = Math.max(1, width / W, height / H);
    image.setScale(scale, scale, 1);
    resized?.(scale);
  };
  fit();
  view.on("design-resolution-changed", fit);
  root.once(Node.EventType.NODE_DESTROYED, () => view.off("design-resolution-changed", fit));
}

export async function dungeonImage(node: Node, file: string) {
  setRawSprite(node, await spriteFrame(file));
}

export function dungeonText(node: Node, value: number | string, width?: number) {
  const label = node.getComponent(Label)!;
  const box = sizeOf(node);
  label.string = String(value);
  label.horizontalAlign = box.anchorX === 0 ? Label.HorizontalAlign.LEFT
    : box.anchorX === 1 ? Label.HorizontalAlign.RIGHT : Label.HorizontalAlign.CENTER;
  if (width) {
    box.setContentSize(width, Math.max(box.height, label.fontSize + 6));
    label.overflow = Label.Overflow.SHRINK;
    label.enableWrapText = false;
  }
  return label;
}

export function dungeonTap(node: Node, fn: (event: EventTouch) => void) {
  node.on(Node.EventType.TOUCH_END, (event: EventTouch) => {
    event.propagationStopped = true;
    if (isTap(event, 16)) fn(event);
  });
}

export function dungeonScroll(view: Node, axis: "x" | "y" = "y") {
  const scroll = uiScroll(view, axis);
  view.on(Node.EventType.MOUSE_WHEEL, (event: { getScrollY(): number; propagationStopped: boolean }) => {
    if (axis === "y") {
      event.propagationStopped = true;
      scroll.scrollTo(scroll.offset() - event.getScrollY());
    }
  });
  return scroll;
}

export async function rewardCell(parent: Node, art: InventoryArt, [id, quantity]: DungeonReward,
  x: number, y: number, scale: number, name = false) {
  const cell = await buildGoodsCell(parent, art, scale);
  cell.root.name = `reward_${id}`;
  cell.move(x, y);
  cell.show({ id: 0, base_id: id, quantity, bind: 1 }, { count: quantity > 0 });
  if (name) {
    const label = uiLabel(cell.root, "reward_name", itemName(art.items, id), 59.5, -14, 139, 30, 22, Color.WHITE);
    label.enableOutline = true;
    label.outlineColor = new Color(2, 0, 25);
    label.outlineWidth = 2;
  }
  return cell.root;
}

export async function expeditionBadge() {
  const [back, fill, hired] = await Promise.all([
    atlasFrame(COMMON, "common_90005.png"), atlasFrame(COMMON, "common_90006.png"),
    atlasFrame(EXPEDITION, "txt_cn_heroexpedit_1.png"),
  ]);
  return (cell: Node, hp: number, loaned: boolean) => {
    const add = (name: string, frame: typeof back, x: number, y: number) => {
      const node = new Node(name);
      node.layer = cell.layer;
      cell.addChild(node);
      node.addComponent(UITransform);
      setRawSprite(node, frame);
      place(node, x, y);
      return node.getComponent(Sprite)!;
    };
    add("expedition_hp_bg", back, 59, -10);
    const bar = add("expedition_hp_fill", fill, 59, -10);
    bar.type = Sprite.Type.FILLED;
    bar.fillType = Sprite.FillType.HORIZONTAL;
    bar.fillRange = hp / 100;
    if (loaned) add("expedition_hired", hired, 99, 7);
  };
}

export async function dungeonRewardGrid(view: Node, rewards: DungeonReward[], columns: number, pitch: number, scale: number,
  preview?: (item: DungeonReward) => void) {
  const { width, height } = sizeOf(view);
  const viewport = uiNode(view, "reward_viewport", 0, 0, width, height);
  place(viewport, width / 2, height / 2);
  const scroll = dungeonScroll(viewport);
  const art = await loadInventoryArt();
  const count = Math.min(columns, rewards.length);
  const rows = Math.ceil(rewards.length / columns);
  const halfCell = 59.5 * scale, nameDepth = 29 * scale;
  const rowPitch = Math.max(pitch, halfCell * 2 + nameDepth);
  const top = Math.max(halfCell, rows === 1 ? height / 2 : pitch / 2);
  await Promise.all(rewards.map(async (reward, index) => {
    const cell = await rewardCell(scroll.content, art, reward,
      width / 2 + (index % columns - (count - 1) / 2) * pitch, -top - Math.floor(index / columns) * rowPitch, scale, true);
    if (preview) dungeonTap(cell, () => preview(reward));
  }));
  scroll.resize(rows ? Math.max(top + (rows - 1) * rowPitch + halfCell + nameDepth, height) : height);
}

export async function dungeonEffect(parent: Node, model: string, action: string, x: number, y: number, loop = false) {
  const effect = await spineNode(`spine/fx/${model}/action`, action, parent);
  effect.setAnimation(0, action, loop);
  place(effect.node, x, y);
  return effect;
}


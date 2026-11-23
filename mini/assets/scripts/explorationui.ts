import { Color, Label, Node, Sprite } from "cc";
import { hasFile } from "./cdn";
import { dungeonImage, dungeonText } from "./dungeonwidgets";
import type { DungeonReward } from "./dungeonrules";
import { place, sizeOf, type InventoryArt } from "./inventorydialog";
import { INK, uiLabel, uiNode } from "./moduleui";

export const nodeAt = (nodes: Map<string, Node>) => (name: string) => nodes.get(name)!;

export function labelIn(parent: Node, name: string, x: number, y: number, width: number, value: string | number,
  font = 24, color = INK) {
  const label = uiLabel(parent, name, String(value), 0, 0, width, font + 8, font, color);
  place(label.node, x, y);
  return label;
}

export function buttonText(button: Node, value: string, width = sizeOf(button).width - 6) {
  const label = button.getChildByName("label") ?? button.getChildByName("title") ?? button.getChildByName("text");
  dungeonText(label!, value, width);
}

export function insetViewport(parent: Node, x: number, y: number, width: number, height: number) {
  const viewport = uiNode(parent, "viewport", 0, 0, width, height);
  place(viewport, x + width / 2, y + height / 2);
  return viewport;
}

export function atScrollTop(row: Node, x: number, top: number) {
  const box = sizeOf(row);
  row.setPosition(x + box.anchorX * box.width, -top - (1 - box.anchorY) * box.height, 0);
}

export async function originalImage(node: Node, path: string) {
  if (hasFile(path)) await dungeonImage(node, path);
  else {
    const sprite = node.getComponent(Sprite);
    if (sprite) sprite.spriteFrame = null;
  }
}

export function wrapped(label: Label, height: number) {
  sizeOf(label.node).height = height;
  label.enableWrapText = true;
  label.overflow = Label.Overflow.SHRINK;
}

export function h5Reward(art: InventoryArt, bid: number) {
  return art.items[bid]?.[4] !== 3 || (art.art.items[bid]?.[3] ?? 0) >= 5;
}

export const h5Loot = (art: InventoryArt, items: DungeonReward[]) => items.filter(([bid]) => h5Reward(art, bid));

import { Color, Label, Node, Sprite } from "cc";
import { atlasFrame, hasFile } from "./cdn";
import { W, H } from "./design";
import { dungeonImage, dungeonLayout, dungeonScroll, dungeonTap, dungeonText, rewardCell } from "./dungeonwidgets";
import { itemName, loadInventoryArt, place, sizeOf } from "./inventorydialog";
import { INK, uiLabel, uiNode } from "./moduleui";
import type { Msg } from "./shared/proto/codec";
import type { PayEntry, PayTables, Reward } from "./paydata";
import { blockInput, setRawSprite } from "./ui";

export interface PayView {
  tables: PayTables;
  entry: PayEntry;
  selected: number;
  level: number;
  vip: number;
  exp: number;
  now: number;
  balance: (item: number) => number;
  state: (command: number) => Msg | undefined;
  fund: (id: number) => Msg | undefined;
  close: () => void;
  open: (entry: PayEntry) => void;
  select: (index: number) => void;
  /** known: name and price of a product the pay tables lack (the diamond tiers come from 16700) */
  order: (product: number, known?: { name: string; cents: number }) => void;
  reopenOrder?: () => void;
  claim: (command: number, payload?: Msg) => void;
  spend: (command: number, payload: Msg, prompt: string) => void;
  message: (title: string, text: string, next?: { label: string; action: () => void }) => void;
  fundAwards: (id: number) => void;
  hero: (bid: number, source: Node) => void;
  toast: (text: string) => void;
}

export const VIP_ART = "ui/vip/vip.json";

export async function payLayout(parent: Node, path: string, hide?: string[]) {
  const built = await dungeonLayout(parent, path, hide);
  built.root.name = path.slice(path.lastIndexOf("/") + 1);
  return built;
}

export async function payWindow(parent: Node, path: string, close?: () => void) {
  const built = await payLayout(parent, path);
  built.root.setPosition(-W / 2, -H / 2, 0);
  blockInput(built.root, W, H);
  if (close) {
    const button = built.byName.get("close_btn") ?? built.byName.get("btn_close");
    if (button) dungeonTap(button, close);
  }
  return built;
}

export function payNote(parent: Node, name: string, text: string, centerX: number, centerY: number, width: number, height: number,
  font = 22, color = INK) {
  const label = uiLabel(parent, name, text, 0, 0, width, height, font, color);
  place(label.node, centerX, centerY);
  if (color === Color.WHITE) {
    label.enableOutline = true;
    label.outlineColor = INK;
    label.outlineWidth = 2;
  }
  return label;
}

export function payButton(node: Node, text: string, action?: () => void, name = "label") {
  const { width, height } = sizeOf(node);
  const label = node.getChildByName(name);
  if (label) dungeonText(label, text, width - 12);
  else payNote(node, name, text, width / 2, height / 2, width - 12, height - 8, 24, Color.WHITE);
  if (action) dungeonTap(node, action);
}

export async function payImage(node: Node, file: string) {
  if (hasFile(file)) await dungeonImage(node, file);
  else node.active = false;
}

export async function payFrame(node: Node, atlas: string, name: string) {
  try {
    const sprite = node.getComponent(Sprite) ?? node.addComponent(Sprite);
    sprite.spriteFrame = await atlasFrame(atlas, name);
    if (sprite.sizeMode === Sprite.SizeMode.RAW || !sizeOf(node).width || !sizeOf(node).height) setRawSprite(node, sprite.spriteFrame);
  } catch { node.active = false; }
}

export async function payList<T>(viewport: Node, items: readonly T[], pitch: number, layout: string,
  render: (row: Awaited<ReturnType<typeof dungeonLayout>>, data: T, index: number) => Promise<void> | void, offset?: number) {
  const { width } = sizeOf(viewport);
  const scroll = dungeonScroll(viewport);
  await Promise.all(items.map(async (item, index) => {
    const row = await payLayout(scroll.content, layout);
    place(row.root, (width - sizeOf(row.root).width) / 2, -index * pitch - sizeOf(row.root).height);
    await render(row, item, index);
  }));
  scroll.resize(items.length * pitch);
  if (offset) scroll.scrollTo(offset);
  return scroll;
}

export async function payRewards(viewport: Node, rewards: Reward[], scale: number, toast?: PayView["toast"]) {
  for (const child of viewport.children.slice()) child.active = false;
  if (!rewards.length) return;
  const { height } = sizeOf(viewport);
  const scroll = dungeonScroll(viewport, "x");
  const pitch = 119 * scale + 5;
  const art = await loadInventoryArt();
  await Promise.all(rewards.map(async (reward, index) => {
    const cell = await rewardCell(scroll.content, art, reward, pitch / 2 + index * pitch, -height / 2, scale);
    if (toast) dungeonTap(cell, () => toast(`${itemName(art.items, reward[0])} × ${reward[1]}`));
  }));
  scroll.resize(rewards.length * pitch);
}

export function payCountdown(end: number, now: number) {
  const left = Math.max(0, end - now);
  const days = Math.floor(left / 86400);
  const hours = String(Math.floor(left / 3600) % 24).padStart(2, "0");
  const minutes = String(Math.floor(left / 60) % 60).padStart(2, "0");
  return `${days ? `${days}天 ` : ""}${hours}:${minutes}`;
}

export async function payDigits(parent: Node, name: string, number: number, kind: 5 | 21 | 22, startX: number, posY: number, centered = false) {
  const file = `ui/num/type${kind}.json`;
  const frames = await Promise.all(String(Math.max(0, Math.floor(number))).split("").map(digit => atlasFrame(file, `type${kind}_${digit}.png`)));
  const width = frames.reduce((sum, frame) => sum + frame.originalSize.width - 2, 2);
  let left = startX - (centered ? width / 2 : 0);
  frames.forEach((frame, index) => {
    const digit = uiNode(parent, `${name}_${index}`, 0, 0, frame.originalSize.width, frame.originalSize.height);
    setRawSprite(digit, frame);
    place(digit, left + frame.originalSize.width / 2, posY);
    left += frame.originalSize.width - 2;
  });
  return width;
}

export async function payAlert(parent: Node) {
  const { root, byName } = await payWindow(parent, "common/common_alert");
  const title = byName.get("title_label")!;
  const text = payNote(byName.get("main_container")!, "message", "", 290, 90, 544, 155, 24);
  const ok = byName.get("ok_btn")!, cancel = byName.get("cancel_btn")!, close = byName.get("close_btn")!;
  let accept: (() => void) | undefined, dismiss: (() => void) | undefined;
  dungeonTap(ok, () => accept?.());
  [cancel, close].forEach(button => dungeonTap(button, () => dismiss?.()));
  return {
    root,
    set(heading: string, message: string, onDismiss: (() => void) | undefined, label?: string, action?: () => void) {
      dungeonText(title, heading, 270);
      text.string = message;
      accept = action;
      dismiss = onDismiss;
      ok.active = Boolean(label);
      cancel.active = close.active = Boolean(dismiss);
      if (label) payButton(ok, label);
      if (dismiss) payButton(cancel, "返回");
    },
  };
}

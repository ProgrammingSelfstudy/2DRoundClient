import { BlockInputEvents, Color, EditBox, Label, Node, Sprite, view } from "cc";
import { atlasFrame, hasFile, loadJson, spriteFrame } from "./cdn";
import { H, W } from "./design";
import { caption, itemIcon, itemName, place, sizeOf, touch } from "./inventorydialog";
import type { ItemTable } from "./inventorymodel";
import { uiNode } from "./moduleui";
import { at, CHAT_INK, outline, socialScroll, textAt } from "./socialstyle";
import { blockInput, buildLayout, type Built, type LNode } from "./ui";
import { type Amount, type GuildAction } from "./guildmodel";
import { numberText } from "./money";

export const COMMON = "ui/common/common.json";
export const GUILD = "ui/guild/guild.json";
export const SKILL = "ui/guildskill/guildskill.json";
export const BOSS = "ui/guildboss/guildboss.json";
export const PAPER_INK = new Color(104, 69, 42);

export function part(scene: Built, name: string): Node {
  const node = scene.byName.get(name);
  if (!node) throw new Error("公会布局缺少节点 " + name);
  return node;
}

export function text(node: Node, value: string | number, width?: number, height?: number) {
  const label = node.getComponent(Label)!;
  const box = sizeOf(node);
  if (width !== undefined) {
    box.setContentSize(width, height ?? Math.max(label.fontSize + 6, box.height));
    label.horizontalAlign = box.anchorX === 0 ? Label.HorizontalAlign.LEFT
      : box.anchorX === 1 ? Label.HorizontalAlign.RIGHT : Label.HorizontalAlign.CENTER;
    label.overflow = height === undefined ? Label.Overflow.SHRINK : Label.Overflow.CLAMP;
    label.enableWrapText = height !== undefined;
    label.verticalAlign = box.anchorY === 1 ? Label.VerticalAlign.TOP : Label.VerticalAlign.CENTER;
  }
  label.string = String(value);
  return label;
}

export function button(node: Node, label: string | undefined, onClick: () => void) {
  if (label !== undefined) caption(node, label);
  touch(node, onClick);
}

export function gauge(node: Node, value: number, max: number) {
  const fill = node.getComponent(Sprite);
  if (fill) fill.fillRange = max > 0 ? Math.max(0, Math.min(value / max, 1)) : 0;
}

export async function image(node: Node, frame: string, atlas = "", naturalSize = false) {
  if (!atlas && !hasFile(frame)) return;
  const sprite = node.getComponent(Sprite) ?? node.addComponent(Sprite);
  sprite.sizeMode = naturalSize ? Sprite.SizeMode.RAW : Sprite.SizeMode.CUSTOM;
  sprite.spriteFrame = await (atlas ? atlasFrame(atlas, frame + ".png") : spriteFrame(frame));
}

export async function looseArt(parent: Node, name: string, frame: string, x: number, y: number, w?: number, h?: number) {
  const node = at(parent, name, x, y, w ?? 0, h ?? 0);
  await image(node, frame, "", w === undefined);
  return node;
}

export async function guildLayout(parent: Node, layout: string, hide: string[] = []) {
  const tree = await loadJson<LNode>("layouts/" + layout + ".json");
  const built = await buildLayout(tree, parent, { panelImages: true, hide });
  built.root.name = layout.slice(layout.lastIndexOf("/") + 1);
  // Lua attaches these CSB roots at (0, 0) from the parent's lower left.
  place(built.root, 0, 0);
  return built;
}

export async function guildWindow(parent: Node, layout: string, close: () => void, hide: string[] = [], full = false) {
  const built = await guildLayout(parent, layout, hide);
  const { root } = built;
  blockInput(root, W, H);
  const shade = root.getChildByName("background_panel") ?? root.getChildByName("background");
  if (shade && !full) {
    sizeOf(shade).setContentSize(W * 3, H * 3);
    touch(shade, close);
  }
  if (!full) {
    const panel = root.getChildByName("main_container") ?? root.getChildByName("container");
    panel?.addComponent(BlockInputEvents);
  }
  built.byName.get("close_btn")?.on(Node.EventType.TOUCH_END, close);
  return built;
}

export function fitGuildBackdrop(root: Node, bg: Node, resize?: (scale: number, extraY: number) => void) {
  const fit = () => {
    const visible = view.getVisibleSize();
    const scale = Math.max(1, visible.width / W, visible.height / H);
    bg.setScale(scale, scale, 1);
    resize?.(scale, (visible.height - H) / 2);
  };
  fit();
  view.on("design-resolution-changed", fit);
  root.once(Node.EventType.NODE_DESTROYED, () => view.off("design-resolution-changed", fit));
}

export async function guildShell(parent: Node, title: string, layout: string, close: () => void) {
  const shell = await guildWindow(parent, "common/common_window_2", close);
  text(part(shell, "win_title"), title, 270, 40);
  return guildLayout(part(shell, "container"), "guild/" + layout);
}

// CommonScrollViewLayout measures from the viewport's top left. CSB rows have a bottom-left origin.
export async function guildRows<T>(viewport: Node, layout: string, items: readonly T[], stride: number, inset: [number, number],
  render: (row: Built, item: T, index: number, tapped: (f: () => void) => () => void) => Promise<void>) {
  const scroll = socialScroll(viewport);
  const tapped = (f: () => void) => () => { if (scroll.moved() < 12) f(); };
  const body = await Promise.all(items.map(async (item, index) => {
    const row = await guildLayout(scroll.content, layout);
    row.root.setPosition(inset[0], -inset[1] - index * stride - sizeOf(row.root).height, 0);
    await render(row, item, index, tapped);
    return row.root;
  }));
  body.forEach((node, index) => node.setSiblingIndex(index));
  const height = body.length ? sizeOf(body[0]).height + (body.length - 1) * stride + inset[1] : 0;
  scroll.resize(height);
  return scroll;
}

export function viewport(node: Node, bottom: number, height = sizeOf(node).height - bottom * 2) {
  return at(node, "list_viewport", 0, bottom, sizeOf(node).width, height, 0, 0);
}

export async function guildInput(parent: Node, name: string, x: number, y: number, w: number, h: number, max: number,
  placeholder: string, value = "", multiline = false) {
  const tree: LNode = {
    class: "TextField", name, pos: null, scale: null, anchor: [0, multiline ? 1 : .5], size: [w, h],
    strings: [{ slot: 0, text: placeholder }], res: [], s9: null, children: [],
  };
  const { root } = await buildLayout(tree, parent, { inputFontSize: 22 });
  place(root, x, y);
  const input = root.getComponent(EditBox)!;
  input.inputMode = multiline ? EditBox.InputMode.ANY : EditBox.InputMode.SINGLE_LINE;
  input.maxLength = max;
  input.string = value;
  input.textLabel!.lineHeight = input.placeholderLabel!.lineHeight = 28;
  input.textLabel!.color = input.placeholderLabel!.color = CHAT_INK;
  input.textLabel!.verticalAlign = input.placeholderLabel!.verticalAlign = multiline ? Label.VerticalAlign.TOP : Label.VerticalAlign.CENTER;
  return input;
}

export function captionAt(parent: Node, name: string, value: string, x: number, y: number, w: number, h: number, font = 22,
  color = PAPER_INK, anchor = .5) {
  return textAt(parent, name, value, x, y, w, h, font, color, anchor);
}

export const listItems = () => loadJson<ItemTable>("tables/items.json");
export const rewardText = (items: ItemTable, amounts: Amount[]) => amounts.map(([id, count]) =>
  itemName(items, id) + " × " + numberText(count)).join("、");

export async function amountAt(parent: Node, name: string, items: ItemTable, [id, count]: Amount, x: number, y: number,
  iconSize: number, color = PAPER_INK, font = 24) {
  const icon = itemIcon(items, id);
  if (hasFile(icon)) await looseArt(parent, name + "_icon", icon, x, y, iconSize, iconSize);
  captionAt(parent, name, numberText(count), x + iconSize / 2 + 5, y, 140, 30, font, color, 0);
}

export type GuildDialog = (parent: Node, close: () => void) => Promise<unknown>;
export interface GuildDialogs {
  dialog(draw: GuildDialog): void;
  confirm(title: string, message: string, action?: GuildAction, ok?: string): void;
}

export async function guildConfirm(parent: Node, close: () => void, title: string, detail: string, confirm?: () => void, ok = "确定") {
  const scene = await guildWindow(parent, "common/common_alert", close, ["line", "close_btn"]);
  const panel = part(scene, "main_panel");
  panel.addComponent(BlockInputEvents);
  text(part(scene, "title_label"), title, 250, 38);
  const label = textAt(panel, "alert_message", detail, 311, 215, 528, 145, 24, PAPER_INK);
  label.enableWrapText = true;
  const cancel = part(scene, "cancel_btn"), yes = part(scene, "ok_btn");
  cancel.active = !!confirm;
  if (!confirm) place(yes, 311, 62);
  button(cancel, "取消", close);
  button(yes, ok, () => { close(); confirm?.(); });
}

export function guildHost(parent: Node, name: string) {
  const root = uiNode(parent, name, 0, 0, W, H);
  root.active = false;
  let revision = 0, current: Node | undefined;
  const close = () => {
    revision++;
    root.active = false;
    current = undefined;
    for (const stage of root.children.slice()) { stage.active = false; stage.destroy(); }
  };
  return {
    root, close,
    async draw(build: (stage: Node) => Promise<unknown>, valid = () => true) {
      const turn = ++revision;
      const stage = uiNode(root, "guild_view", 0, 0, W, H);
      stage.active = false;
      try {
        await build(stage);
        if (turn !== revision || !root.isValid || !valid()) { stage.destroy(); return; }
        if (current) { current.active = false; current.destroy(); }
        current = stage;
        stage.active = root.active = true;
      } catch (e) {
        if (stage.isValid) stage.destroy();
        if (turn === revision) throw e;
      }
    },
  };
}

export function buttonOutline(label: Label) {
  outline(label, new Color(51, 29, 15));
}

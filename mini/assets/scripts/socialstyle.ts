import { Color, EditBox, HorizontalTextAlignment, Label, Node, Sprite, VerticalTextAlignment } from "cc";
import { COMMON, picture, place, setArt, sizeOf } from "./inventorydialog";
import { buildPlayerHead } from "./mainpage";
import { uiLabel, uiNode, uiScroll } from "./moduleui";
import { buildLayout, type LNode } from "./ui";
import type { SocialPlayer } from "./shared/social";

export const MAINUI = "ui/mainui/mainui.json";
export const FRIEND = "ui/friend/friend.json";
export const TAB_YELLOW = new Color(248, 194, 60);
export const TAB_OUTLINE = new Color(2, 0, 25);
export const FRIEND_INK = new Color(144, 93, 56);
export const CHAT_INK = new Color(104, 69, 42);
export const EMPTY_MARK = "bg/bigbg_3.webp";

export function at(parent: Node, name: string, x: number, y: number, w: number, h: number, ax = .5, ay = .5) {
  const n = uiNode(parent, name, 0, 0, w, h);
  sizeOf(n).setAnchorPoint(ax, ay);
  place(n, x, y);
  return n;
}

export async function art(parent: Node, name: string, atlas: string, frame: string,
  x: number, y: number, w = 0, h = 0, cap?: number[]) {
  const sprite = picture(parent, name, x, y, w, h);
  if (cap) sprite.type = Sprite.Type.SLICED;
  await setArt(sprite, atlas, frame, cap);
  return sprite.node;
}

export function textAt(parent: Node, name: string, text: string, x: number, y: number, w: number, h: number,
  font: number, color: Color, ax = .5, ay = .5) {
  const label = uiLabel(parent, name, "", 0, 0, w, h, font, color);
  label.string = text;
  label.enableWrapText = false;
  label.horizontalAlign = ax === 0 ? HorizontalTextAlignment.LEFT : ax === 1 ? HorizontalTextAlignment.RIGHT : HorizontalTextAlignment.CENTER;
  sizeOf(label.node).setAnchorPoint(ax, ay);
  place(label.node, x, y);
  return label;
}

export function outline(label: Label, color: Color) {
  label.enableOutline = true;
  label.outlineColor = color;
  label.outlineWidth = 2;
}

export async function socialButton(parent: Node, name: string, title: string, frame: string,
  x: number, y: number, w: number, h: number, font = 24, cap = [17, 17, 16, 17]) {
  const button = await art(parent, name, COMMON, frame, x, y, w, h, cap);
  outline(textAt(button, "label", title, w / 2, h / 2, w - 8, h - 6, font, Color.WHITE),
    frame === "common_1027" ? new Color(118, 69, 25) : TAB_OUTLINE);
  return button;
}

export function socialScroll(viewport: Node, axis: "x" | "y" = "y") {
  const scroll = uiScroll(viewport, axis);
  viewport.on(Node.EventType.MOUSE_WHEEL, (event: { getScrollY(): number }) => scroll.scrollTo(scroll.offset() - event.getScrollY()));
  return scroll;
}

export async function playerHead(parent: Node, name: string, x: number, y: number, scale: number,
  level?: [number, number], sex?: [number, number]) {
  const holder = at(parent, name, x, y, 108, 108);
  holder.setScale(scale, scale, 1);
  const showFace = await buildPlayerHead(holder, false);
  let levelLabel: Label | undefined;
  if (level) {
    const banner = await art(holder, "level_bg", COMMON, "common_1030", level[0], level[1]);
    sizeOf(banner).setAnchorPoint(0, 0);
    const { width, height } = sizeOf(banner);
    levelLabel = textAt(banner, "level", "", width / 2 - 2, height / 2 + 1, width, height, 18, Color.WHITE);
    outline(levelLabel, new Color(59, 47, 39));
  }
  const gender = sex ? picture(holder, "sex", sex[0], sex[1]) : undefined;
  if (gender) sizeOf(gender.node).setAnchorPoint(0, 0);
  return {
    holder,
    show(player: SocialPlayer) {
      showFace(player.faceId ?? 0);
      if (levelLabel) {
        levelLabel.node.parent!.active = player.level > 0;
        levelLabel.string = String(player.level);
      }
      if (gender) {
        gender.node.active = player.sex === 0 || player.sex === 1;
        if (gender.node.active) void setArt(gender, COMMON, `common_sex${player.sex}`);
      }
    },
  };
}

export async function socialInput(parent: Node, name: string, placeholder: string, atlas: string, frame: string,
  x: number, y: number, width: number, height: number, font: number, maxLength: number) {
  const bg = await art(parent, name + "_bg", atlas, frame, x, y, width, height, [15, 15, 5, 5]);
  const field: LNode = {
    class: "TextField", name, pos: null, scale: null, anchor: [.5, .5], size: [width - 16, height],
    strings: [{ slot: 0, text: placeholder }], res: [], s9: null, children: [],
  };
  const { root } = await buildLayout(field, bg, { inputFontSize: font });
  const input = root.getComponent(EditBox)!;
  input.maxLength = maxLength;
  input.textLabel!.color = new Color(96, 56, 32);
  input.placeholderLabel!.color = new Color(122, 96, 65);
  input.placeholderLabel!.verticalAlign = VerticalTextAlignment.CENTER;
  return input;
}

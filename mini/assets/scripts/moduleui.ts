// Shared controls for the recovered campaign modules. Images and window shells remain the original CSB/atlas assets.
import { Color, HorizontalTextAlignment, Label, Mask, Node, Sprite, UITransform, VerticalTextAlignment } from "cc";
import { atlasFrame, loadJson, spriteFrame } from "./cdn";
import { buildLayout, blockInput, solidSprite, LNode } from "./ui";
import { dragScroll } from "./widgets";
import { W, H } from "./design";

export const INK = new Color(81, 55, 39, 255);
export const GREEN = new Color(36, 144, 3, 255);
export const WHITE = new Color(255, 246, 220, 255);
export const plainText = (s: unknown) => String(s ?? "").replace(/<br\s*\/?\s*>/gi, "\n").replace(/<[^>]*>/g, "");

export function uiNode(parent: Node, name: string, x: number, y: number, w: number, h: number): Node {
  const n = new Node(name);
  n.layer = parent.layer;
  n.addComponent(UITransform).setContentSize(w, h);
  n.setPosition(x, y, 0);
  parent.addChild(n);
  return n;
}

export function uiLabel(parent: Node, name: string, text: string, x: number, y: number, w: number, h: number, size = 22, color = INK): Label {
  const n = uiNode(parent, name, x, y, w, h);
  const l = n.addComponent(Label);
  l.string = plainText(text);
  l.fontSize = size;
  l.lineHeight = size + 6;
  l.color = color;
  l.horizontalAlign = HorizontalTextAlignment.CENTER;
  l.verticalAlign = VerticalTextAlignment.CENTER;
  l.overflow = Label.Overflow.SHRINK;
  l.enableWrapText = true;
  return l;
}

export async function uiImage(parent: Node, name: string, atlas: string, frame: string, x: number, y: number, w?: number, h?: number, cap?: number[]): Promise<Node> {
  const sf = atlas ? await atlasFrame(atlas, frame, cap) : await spriteFrame(frame);
  const n = uiNode(parent, name, x, y, w ?? sf.originalSize.width, h ?? sf.originalSize.height);
  const s = n.addComponent(Sprite);
  s.sizeMode = Sprite.SizeMode.CUSTOM;
  if (cap) s.type = Sprite.Type.SLICED;
  s.spriteFrame = sf;
  return n;
}

export async function uiButton(parent: Node, name: string, text: string, x: number, y: number, w: number, h: number, callback: () => unknown): Promise<Node> {
  const n = uiNode(parent, name, x, y, w, h);
  const s = n.addComponent(Sprite);
  s.sizeMode = Sprite.SizeMode.CUSTOM;
  s.type = Sprite.Type.SLICED;
  s.spriteFrame = await atlasFrame("ui/common/common.json", "common_1017.png", [17, 17, 24, 17]);
  const l = uiLabel(n, "label", text, 0, 0, w - 12, h - 6, 24, WHITE);
  l.enableOutline = true;
  l.outlineColor = new Color(118, 69, 25, 255);
  l.outlineWidth = 2;
  n.on(Node.EventType.TOUCH_END, callback);
  return n;
}

let items: Promise<Record<string, [string, number, number, number]>> | undefined;
export async function uiItem(parent: Node, id: number, count: number, x: number, y: number, scale = 0.5): Promise<Node> {
  const data = await (items ??= loadJson<Record<string, [string, number, number, number]>>("tables/items.json").catch(e => {
    items = undefined;
    throw e;
  }));
  const row = data[String(id)];
  const n = await uiImage(parent, `item_${id}`, "ui/common/common.json", `common_${1005 + Math.min(5, row?.[3] ?? 0)}.png`, x, y, 119, 119);
  n.setScale(scale, scale, 1);
  if (row) await uiImage(n, "icon", "", `icons/item/${row[1]}.webp`, 0, 0, 100, 100);
  if (count > 1) {
    const l = uiLabel(n, "count", String(count), 0, -36, 104, 30, 25, WHITE);
    l.horizontalAlign = HorizontalTextAlignment.RIGHT;
    l.enableOutline = true;
    l.outlineColor = new Color(32, 20, 12, 255);
    l.outlineWidth = 2;
  }
  return n;
}

export function uiScroll(view: Node, axis: "x" | "y" = "y", capture = false) {
  const ut = view.getComponent(UITransform)!;
  // A Mask owns a render component in Creator. Original CSB viewports can already have a Sprite,
  // so put clipping on a separate child, preserving the CSB viewport's world rectangle.
  const clip = uiNode(view, "scroll_clip", (.5 - ut.anchorX) * ut.width, (.5 - ut.anchorY) * ut.height, ut.width, ut.height);
  clip.addComponent(Mask).type = Mask.Type.GRAPHICS_RECT;
  let x = -ut.width / 2, y = ut.height / 2, maxOffset = 0;
  const content = uiNode(clip, "content", x, y, ut.width, 0);
  // The content's origin is already at the viewport's top left. Keep layout placement on that same origin.
  content.getComponent(UITransform)!.setAnchorPoint(0, 1);
  const scroll = dragScroll(view, content, axis, capture);
  const offset = () => axis === "y" ? content.position.y - y : x - content.position.x;
  const scrollTo = (value: number) => {
    const moved = Math.min(maxOffset, Math.max(0, value));
    content.setPosition(axis === "x" ? x - moved : x, axis === "y" ? y + moved : y, 0);
  };
  return {
    content,
    clear() { for (const c of content.children.slice()) c.destroy(); content.setPosition(x, y, 0); },
    resize(length: number) {
      const previous = offset();
      clip.setPosition((.5 - ut.anchorX) * ut.width, (.5 - ut.anchorY) * ut.height, 0);
      clip.getComponent(UITransform)!.setContentSize(ut.width, ut.height);
      content.getComponent(UITransform)!.setContentSize(ut.width, 0);
      x = -ut.width / 2;
      y = ut.height / 2;
      maxOffset = Math.max(0, length - (axis === "y" ? ut.height : ut.width));
      if (axis === "y") scroll.range(y, y + maxOffset);
      else scroll.range(x - maxOffset, x);
      scrollTo(previous);
    },
    offset,
    scrollTo,
    moved: scroll.moved,
  };
}

export async function uiWindow(parent: Node, layout: string, hide: string[] = []) {
  const path = layout.startsWith("layouts/") ? layout : `layouts/${layout}.json`;
  const built = await buildLayout(await loadJson<LNode>(path), parent, { hide, panelImages: true });
  const { root, byName } = built;
  root.setPosition(-W / 2, -H / 2, 0);
  blockInput(root, W, H);
  solidSprite(root.getChildByName("block")!, new Color(0, 0, 0, 180));
  root.active = false;
  const close = () => { root.active = false; };
  byName.get("close_btn")?.on(Node.EventType.TOUCH_END, close);
  byName.get("background")?.on(Node.EventType.TOUCH_END, close);
  return { root, byName, show(on: boolean) { root.active = on; }, close };
}

// BaseView uses this shell when a module has no layout_name of its own.
export async function uiPanel(parent: Node, title: string) {
  const w = await uiWindow(parent, "common/common_window");
  const titleNode = w.byName.get("win_title")!;
  titleNode.getComponent(UITransform)!.setContentSize(420, 46);
  const l = titleNode.getComponent(Label)!;
  l.string = title; l.fontSize = 28; l.lineHeight = 34;
  const bg = w.byName.get("background")!;
  let sp = bg.getComponent(Sprite);
  if (!sp) sp = bg.addComponent(Sprite);
  sp.sizeMode = Sprite.SizeMode.CUSTOM;
  sp.spriteFrame = await spriteFrame("bg/bigbg_2.webp");
  // Give dynamically built module content a centred origin while retaining the original world rectangle.
  const c = w.byName.get("container")!, ut = c.getComponent(UITransform)!;
  const dy = (0.5 - ut.anchorY) * ut.height;
  c.setPosition(c.position.x, c.position.y + dy, 0);
  ut.setAnchorPoint(0.5, 0.5);
  return w;
}

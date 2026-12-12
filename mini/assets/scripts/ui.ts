// Builds a UI from a layout tree shipped in the release (layouts/**.json, made from the original .csb by pipeline/csb_tree.py).
// Positions are the original's: in the parent's space with its bottom-left as origin. A Creator child is placed relative to the parent's
// anchor point, so each position is moved by anchor * size of the parent. Every image comes from an atlas of the release.
import { BlockInputEvents, Color, EditBox, Graphics, HorizontalTextAlignment, ImageAsset, Label, Node, Sprite, SpriteFrame, Texture2D, UITransform, VerticalTextAlignment, builtinResMgr } from "cc";
import { atlasFrame, spriteFrame, warmAtlas } from "./cdn";

export interface LRes { slot: number; path: string; plist: string; atlas: string; image?: string }
export interface LNode {
  class: string;
  name: string;
  pos: number[] | null;
  scale: number[] | null;
  anchor: number[] | null;
  size: number[] | null;
  res: LRes[];
  strings: { slot: number; text: string }[];
  s9: { cap: number[]; size: number[] | null; on: boolean } | null;
  angle?: number;
  fill?: number[];
  textStyle?: { size: number; color: number[]; outline?: [number[], number] };
  visible?: boolean; // only present as false: a node the layout hides until the Lua shows it
  flip?: number[]; // [x, y] 0/1, only present when the original mirrors the node's picture
  children: LNode[];
}
export interface Built { root: Node; byName: Map<string, Node> }
export interface BuildOptions { hide?: string[]; noText?: boolean; panelImages?: boolean; fontSize?: number; inputFontSize?: number }

export function setRawSprite(node: Node, frame: SpriteFrame): Sprite {
  const sprite = node.getComponent(Sprite) ?? node.addComponent(Sprite);
  sprite.sizeMode = Sprite.SizeMode.RAW;
  sprite.spriteFrame = frame;
  return sprite;
}

export async function buildLayout(tree: LNode, parent: Node, opts: BuildOptions = {}): Promise<Built> {
  const byName = new Map<string, Node>();
  // Discover independent images before constructing the nodes in their original
  // order. The shared texture caches coalesce these requests with addImage below.
  const warm = (n: LNode) => {
    const r = n.res[0];
    if (r && (["ImageView", "Sprite", "Button", "LoadingBar"].includes(n.class) || (n.class === "Panel" && opts.panelImages))) {
      if (r.atlas) void warmAtlas(r.atlas).catch(() => {});
      else if (r.image) void spriteFrame(r.image).catch(() => {});
    }
    n.children.forEach(warm);
  };
  warm(tree);
  const root = await make(tree, null, parent.layer, byName, opts);
  parent.addChild(root);
  return { root, byName };
}

async function make(n: LNode, p: LNode | null, layer: number, byName: Map<string, Node>, opts: BuildOptions): Promise<Node> {
  const node = new Node(n.name || n.class);
  node.layer = layer;
  const size = n.size ?? [0, 0];
  const anchor = n.anchor ?? [0.5, 0.5];
  const ut = node.addComponent(UITransform);
  ut.setContentSize(size[0], size[1]);
  ut.setAnchorPoint(anchor[0], anchor[1]);
  const pos = n.pos ?? [0, 0];
  const pa = p?.anchor ?? [0.5, 0.5];
  const ps = p?.size ?? [0, 0];
  node.setPosition(pos[0] - pa[0] * ps[0], pos[1] - pa[1] * ps[1], 0);
  if (n.scale) node.setScale(n.scale[0], n.scale[1], 1);
  if (n.angle) node.angle = n.angle;
  if (n.name) byName.set(n.name, node);
  if (n.visible === false || (opts.hide?.indexOf(n.name) !== undefined && opts.hide.indexOf(n.name) >= 0)) node.active = false; // visible=false: the layout's own flag

  switch (n.class) {
    case "ImageView":
    case "Sprite":
      await addImage(node, n);
      break;
    case "LoadingBar":
      await addImage(node, n);
      if (node.getComponent(Sprite)) {
        // the bar fills from the left as its percent goes up; nothing is filled until the owner sets it
        const bar = node.getComponent(Sprite)!;
        bar.type = Sprite.Type.FILLED;
        bar.fillType = Sprite.FillType.HORIZONTAL;
        bar.fillStart = 0;
        bar.fillRange = 0;
      }
      break;
    case "Text":
      if (!opts.noText) {
        const style = n.textStyle;
        const label = addText(node, n.strings[0]?.text ?? "", style?.size ?? Math.max(14, Math.round(size[1] * 0.8)), size, true);
        if (style) {
          label.color = rgba(style.color);
          label.enableOutline = !!style.outline;
          if (style.outline) {
            label.outlineColor = rgba(style.outline[0]);
            label.outlineWidth = style.outline[1];
          }
          label.overflow = Label.Overflow.NONE;
          label.enableWrapText = false;
        }
      }
      break;
    case "Button":
      await addImage(node, n);
      addText(node, n.strings[0]?.text ?? "", opts.fontSize ?? 28, size);
      break;
    case "TextField":
      addInput(node, n, size, opts.inputFontSize ?? 26);
      break;
    case "Panel":
      if (opts.panelImages) await addImage(node, n); // a Panel may carry a background picture
      if (n.fill && !node.getComponent(Sprite)) solidSprite(node, rgba(n.fill));
      break;
    default:
      break; // Node: a container
  }
  for (const c of n.children) node.addChild(await make(c, n, layer, byName, opts));
  if (n.flip) mirror(node, n.flip);
  return node;
}

// The original's flipX/flipY (csb_tree "flip") mirror only the node's own picture. A negative scale in Creator also mirrors the
// children, so each child is mirrored back: its position about the parent's anchor and its own scale. Module code written before
// flips were exported sets the same negative scale again (setScale(-1, ...) or -Math.abs), which changes nothing.
function mirror(node: Node, [flipX, flipY]: number[]) {
  const x = flipX ? -1 : 1, y = flipY ? -1 : 1;
  node.setScale(node.scale.x * x, node.scale.y * y, 1);
  node.children.forEach(child => {
    child.setPosition(child.position.x * x, child.position.y * y, child.position.z);
    child.setScale(child.scale.x * x, child.scale.y * y, child.scale.z);
  });
}

const rgba = ([red, green, blue, alpha]: number[]) => new Color(red, green, blue, alpha);
let solidFrame: SpriteFrame | undefined;

export function solidSprite(node: Node, color: Color): Sprite {
  if (!solidFrame) {
    let texture = builtinResMgr.get<Texture2D>("white-texture");
    const image = texture.image, pixels = image?.data;
    if (image && pixels instanceof Uint8Array) {
      const canvas = document.createElement("canvas");
      canvas.width = image.width;
      canvas.height = image.height;
      const context = canvas.getContext("2d")!;
      const data = context.createImageData(canvas.width, canvas.height);
      data.data.set(pixels);
      context.putImageData(data, 0, 0);
      texture = new Texture2D();
      texture.image = new ImageAsset(canvas);
    }
    solidFrame = new SpriteFrame();
    solidFrame.texture = texture;
  }
  const sprite = node.addComponent(Sprite);
  sprite.sizeMode = Sprite.SizeMode.CUSTOM;
  sprite.spriteFrame = solidFrame;
  sprite.color = color;
  return sprite;
}

async function addImage(node: Node, n: LNode) {
  const r = n.res[0];
  if (!r || !(r.atlas || r.image)) { return; } // a container that only carries a background it does not need
  const s = node.addComponent(Sprite);
  s.sizeMode = Sprite.SizeMode.CUSTOM;
  s.type = n.s9?.on ? Sprite.Type.SLICED : Sprite.Type.SIMPLE;
  try {
    s.spriteFrame = r.atlas ? await atlasFrame(r.atlas, r.path, n.s9?.on ? n.s9.cap : undefined) : await spriteFrame(r.image!);
  } catch (e) {
    console.warn(`ui: ${n.name}: ${(e as Error).message}`); // one missing picture must not stop the whole page
  }
  node.getComponent(UITransform)!.setContentSize(n.size![0], n.size![1]); // setting the frame may reset the size
}

function addText(node: Node, text: string, fontSize: number, size: number[], inPlace = false): Label {
  if (inPlace) { // a Text node of the layout is the label itself
    const l = node.addComponent(Label);
    l.string = text;
    l.fontSize = fontSize;
    l.lineHeight = Math.round(fontSize * 1.2);
    l.color = new Color(255, 255, 255, 255);
    l.horizontalAlign = HorizontalTextAlignment.CENTER;
    l.verticalAlign = VerticalTextAlignment.CENTER;
    l.overflow = Label.Overflow.SHRINK;
    l.enableOutline = true;
    l.outlineColor = new Color(40, 20, 10, 255);
    l.outlineWidth = 2;
    return l;
  }
  const t = new Node("text");
  t.layer = node.layer;
  t.addComponent(UITransform).setContentSize(size[0], size[1]);
  const l = t.addComponent(Label);
  l.string = text;
  l.fontSize = fontSize;
  l.lineHeight = Math.round(fontSize * 1.3);
  l.color = new Color(255, 255, 255, 255);
  l.horizontalAlign = HorizontalTextAlignment.CENTER;
  l.verticalAlign = VerticalTextAlignment.CENTER;
  l.overflow = Label.Overflow.CLAMP;
  l.enableOutline = true; // LabelOutline is deprecated in 3.8
  l.outlineColor = new Color(90, 50, 10, 255);
  l.outlineWidth = 2;
  node.addChild(t);
  return l;
}

// the original TextField: strings[0] is the placeholder, a node named *password* hides what is typed
function addInput(node: Node, n: LNode, size: number[], fontSize: number) {
  const w = size[0], h = size[1];
  const mk = (name: string, color: Color) => {
    const c = new Node(name);
    c.layer = node.layer;
    const ut = c.addComponent(UITransform);
    ut.setContentSize(w - 8, h);
    ut.setAnchorPoint(0, 1); // EditBox places its labels as if their anchor were the top-left corner
    const l = c.addComponent(Label);
    l.fontSize = fontSize;
    l.lineHeight = h;
    l.color = color;
    l.horizontalAlign = HorizontalTextAlignment.LEFT;
    l.verticalAlign = VerticalTextAlignment.CENTER;
    l.overflow = Label.Overflow.CLAMP;
    node.addChild(c);
    return l;
  };
  const text = mk("TEXT_LABEL", new Color(40, 30, 20, 255));
  const hint = mk("PLACEHOLDER_LABEL", new Color(150, 130, 110, 255));
  hint.string = n.strings[0]?.text ?? "";
  const eb = node.addComponent(EditBox);
  eb.textLabel = text;
  eb.placeholderLabel = hint;
  eb.maxLength = 32;
  eb.inputMode = EditBox.InputMode.SINGLE_LINE; // the default is multi-line
  eb.returnType = EditBox.KeyboardReturnType.DONE;
  eb.inputFlag = /password/i.test(n.name) ? EditBox.InputFlag.PASSWORD : EditBox.InputFlag.DEFAULT;
  text.verticalAlign = VerticalTextAlignment.CENTER; // EditBox sets the text label to top alignment while it initialises
}

// Swallows the touches that fall on a window or page, so they do not reach what is drawn behind it (the city scene's buildings, the stage page's buttons).
// The node covers three times the design size around the root's origin corner, so a taller or wider screen is covered too. It goes first among the
// root's children, so the window's own buttons stay on top of it.
export function blockInput(root: Node, w: number, h: number): void {
  const n = new Node("block");
  n.layer = root.layer;
  n.addComponent(UITransform).setContentSize(w * 3, h * 3);
  n.addComponent(BlockInputEvents);
  n.setPosition(w / 2, h / 2, 0);
  root.insertChild(n, 0);
}

// A full-screen page sits over the city picture; the original's window background is partly transparent, so the page gets an opaque dark
// base under it (the base is larger than the design so it also covers the bars of a taller window).
export function opaqueBase(root: Node, w: number, h: number): void {
  const n = new Node("base");
  n.layer = root.layer;
  n.addComponent(UITransform).setContentSize(w, h);
  const g = n.addComponent(Graphics);
  g.fillColor = new Color(24, 18, 14, 255);
  g.rect(-w, -h, w * 2, h * 2);
  g.fill();
  n.setPosition(w / 2, h / 2, 0); // the page root's origin is its bottom-left corner
  root.insertChild(n, 0);
  blockInput(root, w, h);
}

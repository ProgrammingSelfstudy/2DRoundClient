import { BlockInputEvents, Color, HorizontalTextAlignment, Label, Node, RichText, Sprite, UITransform, type SpriteFrame } from "cc";
import { atlasFrame, hasFile, loadJson, spriteFrame } from "./cdn";
import { H, W } from "./design";
import type { BackpackArt, ItemTable, Slot } from "./inventorymodel";
import { ordinaryEquipment } from "./inventorymodel";
import { moneyText } from "./money";
import { uiLabel, uiNode, WHITE } from "./moduleui";
import { blockInput, buildLayout, type Built, type LNode } from "./ui";

export const COMMON = "ui/common/common.json";
export const HERO = "ui/hero/hero.json";
export const TIPS = "ui/tips/tips.json";

export const loadInventoryLayout = (name: string) => loadJson<LNode>(`layouts/${name}.json`);

const QUALITY_COLORS = ["#fef3dc", "#67fe60", "#41d0ff", "#dd41ff", "#ffaf03", "#ff3636", "#ffff33"];
const CAMP_FRAMES: Record<number, string> = {
  1: "common_90067", 2: "common_90068", 3: "common_90069", 4: "common_90070",
  5: "common_90079", 6: "common_90071", 7: "common_900072",
};
export const qualityColor = (quality: number) => new Color().fromHEX(QUALITY_COLORS[quality] ?? QUALITY_COLORS[0]);

async function readInventoryArt() {
  const [items, art, cell, frames] = await Promise.all([
    loadJson<ItemTable>("tables/items.json"),
    loadJson<BackpackArt>("tables/backpack_ui.json"),
    loadInventoryLayout("backpack/goods_item"),
    Promise.all(Array.from({ length: 6 }, (_, i) => atlasFrame(COMMON, `common_${1005 + i}.png`))),
  ]);
  return { items, art, cell, frames };
}

export type InventoryArt = Awaited<ReturnType<typeof readInventoryArt>>;
let inventoryArt: Promise<InventoryArt> | undefined;
export function loadInventoryArt() {
  return inventoryArt ??= readInventoryArt().catch(err => { inventoryArt = undefined; throw err; });
}
export const itemIcon = (items: ItemTable, bid: number) => `icons/item/${items[bid]?.[1] ?? bid}.webp`;
export const itemName = (items: ItemTable, bid: number) => items[bid]?.[0] ?? String(bid);
export const sizeOf = (node: Node) => node.getComponent(UITransform)!;

// Lua measures from the lower-left corner of its parent.
export function place(node: Node, x: number, y: number) {
  const p = sizeOf(node.parent!);
  node.setPosition(x - p.width * p.anchorX, y - p.height * p.anchorY, 0);
}

export function leftLabel(node: Node, value: string, width?: number) {
  const label = node.getComponent(Label)!;
  if (width) sizeOf(node).setContentSize(width, sizeOf(node).height);
  label.horizontalAlign = HorizontalTextAlignment.LEFT;
  label.enableWrapText = false;
  label.string = value;
  return label;
}

export function caption(node: Node, value: string) {
  const label = ["label", "text", "Text_1"].map(name => node.getChildByName(name)?.getComponent(Label)).find(Boolean);
  if (label) label.string = value;
}

export function touch(node: Node, tap: () => void) {
  node.on(Node.EventType.TOUCH_END, (event: { propagationStopped: boolean }) => {
    event.propagationStopped = true;
    tap();
  });
}

export function replaceSprite(node: Node, logical: string): Promise<void> {
  if (!hasFile(logical)) return Promise.resolve();
  const sprite = node.getComponent(Sprite) ?? node.addComponent(Sprite);
  sprite.sizeMode = Sprite.SizeMode.CUSTOM;
  return spriteFrame(logical).then(frame => { if (sprite.isValid) sprite.spriteFrame = frame; });
}

export async function inventoryWindow(parent: Node, layout: string, back: () => void): Promise<Built> {
  const built = await buildLayout(await loadInventoryLayout(layout), parent, { panelImages: true });
  built.root.setPosition(-W / 2, -H / 2, 0);
  blockInput(built.root, W, H);
  const bg = built.root.getChildByName("background");
  if (bg) {
    sizeOf(bg).setContentSize(W * 3, H * 3);
    touch(bg, back);
  }
  const panel = built.root.getChildByName("main_panel") ?? built.root.getChildByName("main_container")
    ?? built.root.getChildByName("container");
  panel?.addComponent(BlockInputEvents);
  const close = built.byName.get("close_btn");
  if (close) touch(close, back);
  return built;
}

export interface InventoryDialogScope {
  active(): boolean;
  push(draw: (parent: Node) => Promise<void>): Promise<void>;
  back(): void;
  close(): void;
}

// Keep each CSB scene intact under the next one so Cancel restores its selection or quantity.
export async function buildInventoryDialog(parent: Node) {
  const root = uiNode(parent, "inventory_dialog", 0, 0, W, H);
  root.active = false;
  let revision = 0;
  const close = () => {
    revision++;
    root.active = false;
    for (const child of root.children.slice()) { child.active = false; child.destroy(); }
  };
  return {
    root, close,
    open(source: Node): InventoryDialogScope {
      close();
      const mine = revision;
      root.active = true;
      const pages: Node[] = [];
      let loading = false;
      const active = () => mine === revision && root.isValid && root.activeInHierarchy && source.isValid && source.activeInHierarchy;
      const dismiss = () => { if (mine === revision) close(); };
      return {
        active, close: dismiss,
        async push(draw) {
          if (loading || !active()) return;
          loading = true;
          const previous = pages[pages.length - 1];
          const stage = uiNode(root, "inventory_view", 0, 0, W, H);
          stage.active = false;
          const input = uiNode(root, "loading_input", 0, 0, W * 3, H * 3);
          input.addComponent(BlockInputEvents);
          try {
            await draw(stage);
            if (!active()) { stage.destroy(); return; }
            if (previous) previous.active = false;
            pages.push(stage);
            stage.active = true;
          } catch (err) {
            stage.destroy();
            throw err;
          } finally {
            input.active = false;
            input.destroy();
            loading = false;
          }
        },
        back() {
          if (loading || !active()) return;
          if (pages.length < 2) { dismiss(); return; }
          const top = pages.pop()!;
          top.active = false;
          top.destroy();
          pages[pages.length - 1].active = true;
        },
      };
    },
  };
}

export function picture(parent: Node, name: string, x: number, y: number, w = 0, h = 0) {
  const node = uiNode(parent, name, 0, 0, w, h);
  place(node, x, y);
  const sprite = node.addComponent(Sprite);
  sprite.sizeMode = w ? Sprite.SizeMode.CUSTOM : Sprite.SizeMode.RAW;
  return sprite;
}

const artFrames = new Map<string, Promise<SpriteFrame>>();
function inventoryFrame(atlas: string, frame: string, cap?: number[]) {
  const key = `${atlas}/${frame}/${cap?.join(",") ?? ""}`;
  let promise = artFrames.get(key);
  if (!promise) {
    promise = atlasFrame(atlas, `${frame}.png`, cap).catch(err => { artFrames.delete(key); throw err; });
    artFrames.set(key, promise);
  }
  return promise;
}

export function setArt(sprite: Sprite, atlas: string, frame: string, cap?: number[]) {
  return inventoryFrame(atlas, frame, cap).then(value => { if (sprite.isValid) sprite.spriteFrame = value; });
}

export function addRichText(parent: Node, text: string, x: number, y: number, width: number, fontSize: number, color: Color) {
  const n = uiNode(parent, "description", 0, 0, width, 0);
  sizeOf(n).setAnchorPoint(0, 1);
  place(n, x, y);
  const label = n.addComponent(RichText);
  label.handleTouchEvent = false;
  label.fontSize = fontSize;
  label.lineHeight = fontSize + 8;
  label.maxWidth = width;
  label.fontColor = color;
  // The protocol returns the original Lua rich-text string. Cocos Creator uses different colour tags.
  label.string = text.replace(/<div\b[^>]*fontcolor\s*=\s*['"]?\s*(#[a-f\d]{6})[^>]*>/gi, "<color=$1>")
    .replace(/<\/div>/gi, "</color>")
    .replace(/<(?!\/?color(?:[=>])|br\s*\/?>)[^>]*>/gi, "");
  return n;
}

export async function buildGoodsCell(parent: Node, assets: InventoryArt, scale = 1) {
  const { root, byName } = await buildLayout(assets.cell, parent);
  root.setScale(scale, scale, 1);
  const main = byName.get("main_container")!;
  const frame = byName.get("background")!.getComponent(Sprite)!;
  const icon = byName.get("icon")!.addComponent(Sprite);
  icon.sizeMode = Sprite.SizeMode.RAW;
  const num = byName.get("num")!.getComponent(Label)!;
  const numBg = byName.get("num_bg")!;
  num.overflow = Label.Overflow.NONE;
  num.horizontalAlign = HorizontalTextAlignment.RIGHT;
  num.enableWrapText = false;
  const silhouette = picture(root, "empty_equipment", 60, 60);
  const stars = Array.from({ length: 6 }, (_, i) => picture(main, `item_star_${i + 1}`, 60, 15));
  const camp = picture(main, "camp", 21, 97);
  camp.node.setScale(.7, .7, 1);
  const shard = picture(main, "shard", 97, 97);
  const dot = picture(main, "red_point", 112, 112);
  const progress = picture(main, "progress_bg", 58.5, -14.5, 107, 19);
  const fill = picture(progress.node, "progress_fill", 53.5, 9.5, 107, 19);
  fill.type = Sprite.Type.FILLED;
  fill.fillType = Sprite.FillType.HORIZONTAL;
  const progressText = uiLabel(progress.node, "progress", "", 0, 0, 107, 19, 18, Color.WHITE);
  numBg.setSiblingIndex(main.children.length - 1);
  num.node.setSiblingIndex(main.children.length - 1);
  await Promise.all([
    inventoryFrame(COMMON, "common_90074").then(sf => stars.forEach(s => { s.spriteFrame = sf; })),
    setArt(shard, COMMON, "common_90055"), setArt(dot, COMMON, "common_1014"),
    setArt(progress, COMMON, "common_90005"), setArt(fill, COMMON, "common_90006"),
  ]);
  let version = 0;
  let lastSlot: Slot | undefined, lastNeed = -1, lastCount = false;

  function show(slot?: Slot, { count = false, need = 0 } = {}) {
    if (slot === lastSlot && need === lastNeed && count === lastCount) return;
    lastSlot = slot;
    lastNeed = need;
    lastCount = count;
    const next = ++version;
    const bid = slot?.base_id ?? 0;
    const data = assets.items[bid], info = assets.art.items[bid];
    frame.spriteFrame = assets.frames[0]; // The original empty slot (common_1005), also used when an icon is missing.
    silhouette.node.active = !slot;
    icon.spriteFrame = null;
    shard.node.active = camp.node.active = false;
    stars.forEach(s => { s.node.active = false; });
    const path = itemIcon(assets.items, bid);
    if (slot && hasFile(path)) void spriteFrame(path).then(sf => {
      if (!icon.isValid || next !== version) return;
      icon.spriteFrame = sf;
      frame.spriteFrame = assets.frames[Math.min(5, data?.[3] ?? 0)] ?? assets.frames[0];
      shard.node.active = data?.[2] === 102;
      const campFrame = data?.[4] === 3 && CAMP_FRAMES[info?.[5] ?? 0];
      if (campFrame) void inventoryFrame(COMMON, campFrame).then(sf => {
        if (!camp.isValid || next !== version) return;
        camp.spriteFrame = sf;
        camp.node.active = true;
      }, () => {});
      const starCount = Math.min(stars.length, ordinaryEquipment(assets.items, bid) ? info?.[4] ?? 0
        : data?.[4] === 3 || data?.[2] === 100 ? info?.[3] ?? 0 : 0);
      stars.forEach((s, i) => {
        s.node.active = i < starCount;
        if (s.node.active) place(s.node, 59.5 + (i - (starCount - 1) / 2) * 12, 15);
      });
    }, () => {});
    const quantity = slot?.quantity ?? 0;
    numBg.active = num.node.active = !!slot && !need && (count || quantity > 1);
    num.string = moneyText(quantity); // BackPackItem: MoneyTool.GetMoneyString
    sizeOf(numBg).setContentSize(Math.max(27, num.string.length * 13 + 6), sizeOf(numBg).height);
    progress.node.active = need > 0;
    dot.node.active = need > 0 && quantity >= need;
    if (need) {
      progressText.string = `${quantity}/${need}`;
      fill.fillRange = Math.min(1, quantity / need);
    }
  }

  show();
  return {
    root, frame, silhouette, show,
    move(x: number, y: number) { place(root, x - 59.5 * scale, y - 59.5 * scale); },
  };
}

export function quantityLabel(parent: Node, value: string, x: number, y: number, width: number, fontSize = 24, color = WHITE) {
  const l = uiLabel(parent, "quantity", value, 0, 0, width, fontSize + 8, fontSize, color);
  place(l.node, x, y);
  return l;
}

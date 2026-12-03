import { Color, Label, Node, Sprite, view } from "cc";
import { atlasFrame, hasFile, spriteFrame } from "./cdn";
import { H, W } from "./design";
import { dungeonScroll, dungeonTap, dungeonText, rewardCell } from "./dungeonwidgets";
import type { ActivityTab } from "./festivalactivitydata";
import { growthRewardAllowed, type GrowthReward } from "./growthactivitydata";
import { loadInventoryArt, loadInventoryLayout, place, sizeOf } from "./inventorydialog";
import { INK, plainText, uiLabel } from "./moduleui";
import { blockInput, buildLayout, setRawSprite, type Built } from "./ui";

export const part = (built: Built, name: string) => built.byName.get(name)!;
export const text = (node: Node, value: unknown, width?: number) => dungeonText(node, plainText(value), width);
export const button = (node: Node, value: string, label = "label") =>
  text((node.getChildByName(label) ?? node.getChildByName("text"))!, value, sizeOf(node).width - 12);
export function note(parent: Node, name: string, value: string, x: number, y: number, width: number, height: number,
  font = 24, ink = INK) {
  const label = uiLabel(parent, name, value, 0, 0, width, height, font, ink);
  place(label.node, x, y);
  return label;
}

export async function image(node: Node, path: string) {
  const frame = hasFile(path) ? await spriteFrame(path) : null;
  if (!node.isValid) return;
  if (frame) setRawSprite(node, frame);
  else if (node.getComponent(Sprite)) node.getComponent(Sprite)!.spriteFrame = null;
}

export async function frame(node: Node, atlas: string, name: string) {
  if (!hasFile(atlas)) return;
  const original = await atlasFrame(atlas, name).catch(() => null);
  if (original && node.isValid) setRawSprite(node, original);
}

export async function panel(parent: Node, file: string, x = 0, y = 0) {
  const built = await buildLayout(await loadInventoryLayout(file), parent, { panelImages: true });
  built.root.name = file.slice(file.lastIndexOf("/") + 1);
  place(built.root, x, y);
  return built;
}

export async function activityWindow(parent: Node, file: string, close: () => void) {
  const built = await panel(parent, file);
  blockInput(built.root, W, H);
  const back = built.byName.get("close_btn") ?? part(built, "btn_close");
  dungeonTap(back, close);
  return built;
}

export function rowBottom(index: number, height: number, pitch: number, top: number) {
  return -top - index * pitch - height;
}

export function list<T>(viewport: Node, pitch: number, file: string, draw: (row: Built, value: T) => Promise<void> | void,
  left: number, top = 0, header?: Node) {
  const scroll = dungeonScroll(viewport);
  const headerHeight = header ? sizeOf(header).height : 0;
  if (header) {
    header.setParent(scroll.content);
    const { width, anchorX, anchorY } = sizeOf(header);
    header.setPosition((sizeOf(viewport).width - width) / 2 + width * anchorX, -top - headerHeight * (1 - anchorY), 0);
  }
  let visibleRows: Node | undefined;
  let rendered: string | undefined;
  let revision = 0;
  return (items: readonly T[], reset = false) => {
    const key = JSON.stringify(items);
    if (key === rendered) { if (reset) scroll.scrollTo(0); return; }
    rendered = key;
    const request = ++revision;
    const batch = new Node("activity_rows");
    batch.layer = viewport.layer;
    const tree = loadInventoryLayout(file);
    void tree.then(layout => Promise.all(items.map(async (item, index) => {
      const row = await buildLayout(layout, batch, { panelImages: true });
      row.root.setPosition(left, rowBottom(index, sizeOf(row.root).height, pitch, top + headerHeight), 0);
      await draw(row, item);
    }))).then(() => {
      if (request !== revision || !viewport.isValid) { batch.destroy(); return; }
      const offset = reset ? 0 : scroll.offset();
      visibleRows?.destroy();
      scroll.content.addChild(batch);
      visibleRows = batch;
      scroll.resize(top * 2 + headerHeight + items.length * pitch);
      scroll.scrollTo(offset);
    }).catch(error => { if (request === revision) rendered = undefined; batch.destroy(); console.warn(file, error); });
  };
}

export async function rewards(viewport: Node, items: readonly GrowthReward[], scale: number, gap: number, inset = 0,
  inspect?: (text: string) => void, align: "left" | "center" = "center") {
  if (!items.length) return;
  const art = await loadInventoryArt();
  if (!viewport.isValid) return;
  const scroll = dungeonScroll(viewport, "x");
  const { width, height } = sizeOf(viewport);
  const side = (art.cell.size?.[0] ?? 119) * scale;
  const length = side * items.length + gap * (items.length - 1);
  scroll.resize(length + inset * 2);
  const left = align === "left" ? inset : Math.max(inset, (width - length) / 2);
  await Promise.all(items.map(async (reward, index) => {
    const [bid, quantity] = reward;
    const visible = growthRewardAllowed(art.items[bid]?.[4] ?? 0, art.art.items[bid]?.[3] ?? 0);
    const cell = await rewardCell(scroll.content, art, visible ? reward : [0, 0],
      left + side / 2 + index * (side + gap), -height / 2, scale);
    if (visible && inspect) dungeonTap(cell, () => inspect(`${art.items[bid]?.[0] ?? bid} × ${quantity}`));
  }));
}

export async function tabbedWindow(parent: Node, file: string, close: () => void, select: (id: number) => void) {
  const [built, tree] = await Promise.all([activityWindow(parent, file, close), loadInventoryLayout("welfare/welfare_tab")]);
  const body = part(built, "main_container"), strip = part(built, "scroll_container"), back = part(built, "close_btn");
  const background = part(built, "background");
  await Promise.all([
    image(background, "bg/welfare/welfare_bg.webp"), image(part(built, "tab_sprite_bg"), "bg/welfare/welfare_bg_1.webp"),
    built.byName.has("sprite_tab") && image(part(built, "sprite_tab"), "bg/welfare/welfare_tab.webp"),
  ]);
  const fit = () => {
    const height = view.getVisibleSize().height, extra = (height - H) / 2;
    place(strip, W / 2, H + extra);
    place(body, W / 2, H + extra - 196);
    place(back, 89, 153 - extra);
    background.setScale(Math.max(1, height / H), Math.max(1, height / H), 1);
  };
  fit();
  view.on("design-resolution-changed", fit);
  built.root.once(Node.EventType.NODE_DESTROYED, () => view.off("design-resolution-changed", fit));
  const scroll = dungeonScroll(strip, "x"), height = sizeOf(strip).height;
  [part(built, "top_sprite1"), part(built, "top_sprite2")].forEach(node => node.setSiblingIndex(strip.children.length - 1));
  let signature: string | undefined;
  let revision = 0;
  let current: { id: number; selected: Node; red: Node }[] = [];
  let active = 0, attention: ReadonlyMap<number, number>;
  const drawSelection = () => current.forEach(tab => {
    tab.selected.active = tab.id === active;
    tab.red.active = (attention.get(tab.id) ?? 0) > 0;
  });
  return {
    root: built.root, body: part(built, "container"),
    paint(tabs: readonly ActivityTab[], selected: number, red: ReadonlyMap<number, number>) {
      active = selected;
      attention = red;
      const key = JSON.stringify(tabs);
      if (key === signature) { drawSelection(); return; }
      signature = key;
      const request = ++revision;
      const batch = new Node("activity_tabs");
      batch.layer = strip.layer;
      void Promise.all(tabs.map(async (tab, index) => {
        const cell = await buildLayout(tree, batch, { panelImages: true });
        cell.root.name = `activity_tab_${tab.id}`;
        cell.root.setPosition(50 + index * 128, 79 - height - sizeOf(cell.root).height / 2, 0);
        text(part(cell, "name"), tab.title, 112);
        if (/^\d+$/.test(tab.icon)) await image(part(cell, "icon"), `ui/welfare/action_icon/welfare_icon_${tab.icon}.webp`);
        else await image(part(cell, "icon"), "");
        const glow = part(cell, "select");
        await frame(glow, "ui/welfaretab/welfaretab.json", "welfaretab_1.png");
        const topEdge = 79 - sizeOf(cell.root).height / 2 + 78 + sizeOf(glow).height;
        if (topEdge > height) glow.setPosition(glow.position.x, glow.position.y - (topEdge - height), 0);
        dungeonTap(cell.root, () => select(tab.id));
        return { id: tab.id, selected: glow, red: part(cell, "red_point") };
      })).then(result => {
        if (request !== revision || !built.root.isValid) { batch.destroy(); return; }
        const offset = scroll.offset();
        scroll.clear();
        scroll.content.addChild(batch);
        scroll.resize(tabs.length * 128 + 100);
        scroll.scrollTo(offset);
        current = result;
        drawSelection();
      }).catch(error => { if (request === revision) signature = undefined; batch.destroy(); console.warn(file, error); });
    },
  };
}

export const centeredNote = (parent: Node, value: string) => {
  const { width, height } = sizeOf(parent);
  return note(parent, "activity_status", value, width / 2, height / 2, width - 36, 52, 24, Color.WHITE);
};

export function resizeLabel(node: Node, width: number, height: number) {
  const label = node.getComponent(Label)!;
  sizeOf(node).setContentSize(width, height);
  label.overflow = Label.Overflow.SHRINK;
  label.enableWrapText = true;
  return label;
}

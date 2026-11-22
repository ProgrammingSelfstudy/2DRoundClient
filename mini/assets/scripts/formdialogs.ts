import { BlockInputEvents, Color, Graphics, Label, Mask, Node, Sprite, UITransform, type EventTouch } from "cc";
import { hasFile, loadJson, spriteFrame } from "./cdn";
import { H, W } from "./design";
import { INK, WHITE, uiButton, uiImage, uiItem, uiLabel, uiNode, uiPanel, uiScroll } from "./moduleui";
import { blockInput, buildLayout, type LNode } from "./ui";
import { dragScroll } from "./widgets";

export const FORM_ATLAS = "ui/form/form.json";
export const COMMON_ATLAS = "ui/common/common.json";

// data_form_data indexed by wire type. The picker displays them in unlock order.
export const FORMATIONS = [
  { name: "坚守阵", level: 1, cells: [9, 7, 6, 4, 5, 2] },
  { name: "狂暴阵", level: 20, cells: [1, 3, 4, 6, 8, 5] },
  { name: "激战阵", level: 30, cells: [1, 2, 3, 5, 8, 9] },
  { name: "对决阵", level: 60, cells: [2, 4, 5, 6, 8, 7] },
  { name: "战魂阵", level: 40, cells: [2, 5, 7, 8, 9, 4] },
  { name: "核心阵", level: 50, cells: [1, 3, 5, 7, 8, 9] },
];

export async function formDialog(parent: Node, layout: string, alpha: number, hide: string[] = [], body = "imgbox_1039") {
  const { root, byName } = await buildLayout(await loadJson<LNode>(layout), parent, { hide });
  root.setPosition(-W / 2, -H / 2, 0);
  root.active = false;
  blockInput(root, W, H);
  const shade = root.getChildByName("block")!;
  const g = shade.addComponent(Graphics);
  g.fillColor = new Color(0, 0, 0, alpha);
  g.rect(-W * 1.5, -H * 1.5, W * 3, H * 3);
  g.fill();
  byName.get(body)!.addComponent(BlockInputEvents);
  return { root, byName, shade };
}

export function formText(node: Node, text: string, width: number, size: number, color = WHITE, outline = 0): Label {
  node.getComponent(UITransform)!.setContentSize(width, size + 10);
  const label = node.getComponent(Label)!;
  label.string = text;
  label.fontSize = size;
  label.lineHeight = size + 5;
  label.color = color;
  label.enableWrapText = false;
  label.enableOutline = outline > 0;
  label.outlineColor = new Color(37, 27, 23);
  label.outlineWidth = outline;
  return label;
}

export function isTap(event: EventTouch, threshold = 12): boolean {
  const a = event.getUILocation(), b = event.getUIStartLocation();
  return Math.hypot(a.x - b.x, a.y - b.y) < threshold;
}

export async function buildFormationPicker(parent: Node, notify: (text: string) => void) {
  const layout = "layouts/hero/formation_select_panel.json";
  const dialog = hasFile(layout) ? await formDialog(parent, layout, 115) : undefined;
  const fallback = dialog ? undefined : await uiPanel(parent, "阵法更换");
  const root = dialog?.root ?? fallback!.root;
  root.name = "formation_picker";
  const close = () => { root.active = false; };
  dialog?.shade.on(Node.EventType.TOUCH_END, close);
  const container = dialog ? dialog.byName.get("main_container")! : fallback!.byName.get("container")!;
  const view = dialog ? dialog.byName.get("scrollview")! : uiNode(container, "scrollview", 0, 50, 630, 163);
  if (dialog) {
    formText(dialog.byName.get("win_title")!, "阵法更换", 300, 26, WHITE, 1);
    formText(dialog.byName.get("tips_label")!, "点击图标选中阵法", 480, 22, INK);
  } else {
    // Earlier releases have the common window shell and the same formation art.
    container.addComponent(BlockInputEvents);
    uiLabel(container, "tips_label", "点击图标选中阵法", 0, -70, 480, 36, 22, INK);
  }

  const { width, height } = view.getComponent(UITransform)!;
  view.addComponent(Mask).type = Mask.Type.GRAPHICS_RECT;
  const content = uiNode(view, "content", -width / 2, -height / 2, 0, 0);
  const scroll = dragScroll(view, content, "x");
  const pitch = 114;
  const start = -width / 2;
  const ordered = FORMATIONS.map((row, i) => ({ ...row, type: i + 1 })).sort((a, b) => a.level - b.level);
  scroll.range(start - Math.max(0, pitch * ordered.length - width), start);
  let selected = 1, current = 1, level = 1;
  let pick = (_type: number) => {};
  const tiles = await Promise.all(ordered.map(async (row, i) => {
    const { type } = row;
    const tile = uiNode(content, `formation_${type}`, (i + .5) * pitch, 100, 98, 98);
    await uiImage(tile, "frame", COMMON_ATLAS, "common_1005.png", 0, 0, 98, 98);
    await uiImage(tile, "icon", FORM_ATLAS, `form_icon_${type}.png`, 0, 0, 84, 84);
    const ring = await uiImage(tile, "selection", COMMON_ATLAS, "common_90019.png", 0, 0, 98, 98, [14, 14, 27, 27]);
    const banner = await uiImage(tile, "current", COMMON_ATLAS, "common_30012.png", -19, 18);
    const mark = uiLabel(banner, "label", "当前", -7, 8, 52, 27, 17, WHITE);
    mark.node.angle = 45;
    await uiImage(tile, "name_bg", COMMON_ATLAS, "common_90010.png", 0, -76, 105, 37, [17, 12, 25, 13]);
    const name = uiLabel(tile, "label", row.name, 0, -76, 105, 37, 21, INK);
    const lock = uiLabel(tile, "unlock", `${row.level}级解锁`, 0, -52, 105, 26, 16, WHITE);
    lock.enableOutline = true;
    lock.outlineColor = INK;
    tile.on(Node.EventType.TOUCH_END, (event: EventTouch) => {
      if (!isTap(event) || scroll.moved() >= 12) return;
      if (level < row.level && type !== current) { notify(`${row.level}级解锁`); return; }
      selected = type;
      paint();
    });
    return { type, ring, banner, name, lock, minLevel: row.level };
  }));
  const paint = () => {
    for (const { type, ring, banner, name, lock, minLevel } of tiles) {
      ring.active = type === selected;
      banner.active = type === current;
      lock.node.active = level < minLevel && type !== current;
      name.color = lock.node.active ? new Color(110, 99, 89) : INK;
    }
  };
  const confirm = () => { close(); pick(selected); };
  if (dialog) {
    const button = dialog.byName.get("comfirm_btn")!;
    formText(button.getChildByName("label")!, "确 定", 144, 26, WHITE, 1);
    button.on(Node.EventType.TOUCH_END, confirm);
  } else {
    await uiButton(container, "comfirm_btn", "确 定", 0, -135, 156, 64, confirm);
  }
  return {
    root, close,
    open(type: number, roleLevel: number, onPick: (type: number) => void) {
      current = selected = type;
      level = roleLevel;
      pick = onPick;
      const tileEnd = (ordered.findIndex(row => row.type === type) + 1) * pitch;
      const x = start - Math.max(0, tileEnd - width);
      content.setPosition(x, -height / 2, 0);
      paint();
      root.setSiblingIndex(parent.children.length - 1);
      root.active = true;
    },
  };
}

export interface HallowsChoice { id: number; name: string; item: number; icon?: number; owned: boolean }

export async function buildFormationHallows(parent: Node) {
  const file = "layouts/hero/form_hallows_select_panel.json";
  const original = hasFile(file) ? await formDialog(parent, file, 115) : undefined;
  const fallback = original ? undefined : await uiPanel(parent, "神技更换");
  const root = original?.root ?? fallback!.root;
  root.name = "formation_hallows";
  const close = () => { root.active = false; };
  const box = original?.byName.get("main_container") ?? fallback!.byName.get("container")!;
  if (original) {
    formText(original.byName.get("win_title")!, "神技更换", 300, 26, WHITE, 1);
    original.shade.on(Node.EventType.TOUCH_END, close);
  } else box.addComponent(BlockInputEvents);
  const area = uiNode(box, "hallows_list", 0, -7, 630, 640);
  const list = uiScroll(area);
  return {
    root, close,
    async open(choices: HallowsChoice[], current: number, pick: (id: number) => void, isOpen: () => boolean) {
      list.clear();
      if (!choices.length) uiLabel(list.content, "no_hallows", "暂无神技", 315, -48, 500, 56, 24, INK);
      for (let i = 0; i < choices.length; i++) {
        const row = choices[i];
        const y = -63 - i * 127;
        await uiImage(list.content, `hallows_row_${row.id}`, COMMON_ATLAS, "common_1029.png", 315, y, 630, 121, [10, 10, 1, 2]);
        await uiItem(list.content, row.item, 1, 64, y, .78);
        uiLabel(list.content, "name", row.name, 263, y, 250, 44, 25, INK);
        if (row.owned || row.id === current) {
          await uiButton(list.content, `hallows_${row.id}`, row.id === current ? "卸下" : "装配", 529, y, 158, 54, () => {
            if (list.moved() < 12) { close(); pick(row.id === current ? 0 : row.id); }
          });
        } else {
          uiLabel(list.content, "locked", "未开启", 529, y, 158, 54, 22, new Color(99, 80, 63));
        }
      }
      list.resize(choices.length * 127);
      if (!isOpen()) return;
      root.setSiblingIndex(parent.children.length - 1);
      root.active = true;
    },
  };
}

type Attr = [string, number];
export interface Halo { id: number; condition: number; pos_info: [number, number][]; attrs: Attr[] }
export interface HaloRule { name: string; desc: string; icon: number; pos_info: [number, number][]; attrs: Attr[] }
const ATTRS: Record<string, string> = { atk_per: "攻击", hp_max_per: "生命", hit_magic: "命中", dodge_rate: "闪避", dam: "伤害", res: "免伤", crit_rate: "暴击" };
const formatAttrs = (attrs: Attr[]) => attrs.map(([key, value]) => `${ATTRS[key] ?? key}+${value / 10}%`).join("　");

export async function buildFormationHalo(parent: Node, groups: HaloRule[][]) {
  const file = "layouts/battle/battle_camp_view.json";
  const original = hasFile(file) ? await formDialog(parent, file, 115, [], "image_bg") : undefined;
  const fallback = original ? undefined : await uiPanel(parent, "阵营光环");
  const root = original?.root ?? fallback!.root;
  root.name = "formation_halo";
  const close = () => { root.active = false; };
  const box = original?.byName.get("main_container") ?? fallback!.byName.get("container")!;
  const summary = uiLabel(box, "halo_summary", "", 0, original ? 74 : 100, 560, 64, 23, original ? new Color(255, 177, 100) : INK);
  const rows: { node: Node; group: HaloRule[]; labels: Label[]; active: Node; bg: Node; icon: Sprite }[] = [];
  if (original) {
    original.shade.on(Node.EventType.TOUCH_END, close);
    const legend = original.byName.get("sp_camp_3")!.getChildByName("label")!;
    formText(legend, "传奇", 90, 20, WHITE, 1);
    legend.setPosition(0, -43, 0);
    for (const [name, value, width] of [["title_label_1", "阵营克制", 130], ["title_label_2", "阵营克制效果", 172],
      ["attr_label_1", "伤害+25%", 110], ["attr_label_2", "命中+20%", 110]] as const) {
      formText(original.byName.get(name)!, value, width, 25);
    }
    const list = uiScroll(original.byName.get("list_panel")!);
    const row = await loadJson<LNode>("layouts/battle/battle_camp_item.json");
    for (const group of groups) {
      const card = await buildLayout(row, list.content);
      const n = (name: string) => card.byName.get(name)!;
      const icon = n("form_icon").getComponent(Sprite)!;
      icon.spriteFrame = await spriteFrame(`ui/campicon/campicon_${group[0].icon}.webp`);
      formText(n("name"), group[0].name, 330, 22);
      const container = n("main_container");
      const labels = group.map((rule, i) => {
        const l = uiLabel(container, `rule_${i}`, `${rule.desc}　${formatAttrs(rule.attrs)}`, 340, 117 - i * 19, 488, 23, 16, WHITE);
        l.horizontalAlign = Label.HorizontalAlign.LEFT;
        return l;
      });
      rows.push({ node: card.root, group, labels, icon, active: n("sp_activate"), bg: n("cur_bg") });
    }
    list.resize(rows.length * 165);
  }
  return {
    close,
    open(halos: Halo[]) {
      const attrs = new Map<string, number>(), counts = new Map<number, number>();
      for (const row of halos) {
        for (const [name, value] of row.attrs) attrs.set(name, (attrs.get(name) ?? 0) + value);
        for (const [camp, count] of row.pos_info) counts.set(camp, (counts.get(camp) ?? 0) + count);
      }
      summary.string = attrs.size ? `总加成效果　${formatAttrs(Array.from(attrs))}` : "未激活阵营光环";
      const enabled = (rule: HaloRule) => rule.pos_info.every(([camp, count]) => (counts.get(camp) ?? 0) >= count);
      const fusion = rows[5]?.group.some(enabled);
      rows.forEach((row, index) => {
        row.active.active = row.bg.active = (!fusion || index === 5) && row.group.some(enabled);
        row.icon.grayscale = !row.active.active;
        row.labels.forEach((l, i) => { l.color = row.active.active && enabled(row.group[i]) ? new Color(134, 224, 119) : WHITE; });
      });
      rows.slice().sort((a, b) => Number(b.active.active) - Number(a.active.active)).forEach((row, i) => {
        row.node.setPosition(0, -160 - 165 * i, 0);
      });
      if (rows.length) rows[0].node.parent!.setPosition(-593 / 2, 402 / 2, 0);
      root.setSiblingIndex(parent.children.length - 1);
      root.active = true;
    },
  };
}

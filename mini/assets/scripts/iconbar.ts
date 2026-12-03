// The main city's function icons, placed as MainUiView.setIconPosition does (design coordinates, origin bottom-left, 720x1280): a row of up to
// six under the top bar (type 1), a column down the right edge (type 2) and a row along the bottom right (type 3). Level-opened icons come from
// the table alone; an activity icon shows once the server lists it as open (setPushed).
// Types 3 and 4 (the bottom row and the column above the handle) fold away behind the round "+" handle, as MainUiView.shrinkBtnContainer does.
import { Label, Node, UIOpacity, UITransform, tween, view } from "cc";
import { ARENA_PLUS_UI } from "./arenaplusdata";
import { atlasFrame, hasFile, loadJson, spriteFrame } from "./cdn";
import { H } from "./design";
import { ESCORT_ART, ESCORT_ICON } from "./escortdata";
import { growthEntry } from "./growthactivitydata";
import { CAMP_LEVEL, competitiveIconOpen, DAYSRANK_ICON, ESCORT_LEVEL, festivalIcon } from "./polishnav";
import { CAMP_ART, CAMP_ICON } from "./trainingcampdata";
import { buildLayout, setRawSprite, type LNode } from "./ui";

// id -> [icon picture, row type, order, name, level to open, open type], from tables/functions.json; open type 1 opens by level alone, 2 (an
// activity) also needs the server to say so
type FunctionTable = { [id: string]: [string, number, number, string, number, number] };
export interface IconBar {
  root: Node;
  setLevel(lev: number): void;
  setPushed(ids: number[]): void;
  setOpen(id: number, open: boolean): void;
  setMailAttention(count: number): void;
  setFriendAttention(count: number): void;
  setAttention(check: (name: string) => boolean): void;
  show(on: boolean): void;
  onIcon(f: (id: number, name: string) => void): void;
}

const TOP_H = 97;
const MAIL = "2";
const FRIEND = "1";
const SKIP = new Set(["30", "111"]); // Older H5 packages also include the scanner and platform game center.
// cell sizes of function_icon_left.csb / function_icon_right.csb, and the gaps MainUiView uses
const LEFT = { w: 74, h: 84 }, RIGHT = { w: 74, h: 74 };

export async function buildIconBar(parent: Node, handle: Node): Promise<IconBar> {
  const layoutFor = (side: string) => {
    const path = `layouts/mainui/function_icon_${side}.json`;
    return hasFile(path) ? loadJson<LNode>(path) : undefined;
  };
  const [table, leftTree, rightTree] = await Promise.all([
    loadJson<FunctionTable>("tables/functions.json"),
    layoutFor("left"), layoutFor("right"),
  ]);
  if (hasFile(ESCORT_ART)) table[ESCORT_ICON] ??= ["icon_17", 3, 17, "护送", ESCORT_LEVEL, 1];
  else delete table[ESCORT_ICON];
  if (hasFile(CAMP_ART)) table[CAMP_ICON] ??= ["icon_36", 3, 36, "训练营", CAMP_LEVEL, 1];
  else delete table[CAMP_ICON];
  const root = new Node("icon_bar");
  root.layer = parent.layer;
  root.addComponent(UITransform).setContentSize(0, 0);
  parent.addChild(root);
  let tapped = (_id: number, _name: string) => {};
  let attention = (_name: string) => false;
  let lev = 0;
  let pushed = new Set<string>();
  const counts = new Map<string, number>();
  const cells = new Map<string, { root: Node; paint?(): void }>();
  const leftName = leftTree?.children.find(node => node.name === "main_container")?.children.find(node => node.name === "name");
  const iconLayout = (type: number) => type === 3 || type === 4 ? rightTree : leftTree;

  function cell({ id, name, res, type }: { id: string; name: string; res: string; type: number }) {
    const cached = cells.get(id);
    if (cached) return cached.root;
    const tree = iconLayout(type)!;
    const rootCell = new Node(name);
    rootCell.layer = root.layer;
    const [w, h] = tree.size!;
    rootCell.addComponent(UITransform).setContentSize(w, h);
    rootCell.active = false;
    const cachedCell: { root: Node; paint?(): void } = { root: rootCell };
    cells.set(id, cachedCell);
    void (async () => {
      const [built, frame] = await Promise.all([buildLayout(tree, rootCell), spriteFrame(`icons/function/${res}.webp`)]);
      if (!root.isValid) { rootCell.destroy(); return; }
      built.root.setPosition(-w / 2, -h / 2, 0);
      setRawSprite(built.byName.get("button")!, frame);
      const tips = built.byName.get("tips")!;
      const count = built.byName.get("num")?.getComponent(Label);
      if (count) count.node.active = false;
      let title = built.byName.get("name")?.getComponent(Label);
      if (id === MAIL && leftName && !title) {
        const label = await buildLayout(leftName, tips.parent!);
        label.root.setPosition(0, 10 - h / 2, 0);
        title = label.root.getComponent(Label)!;
      }
      if (title) { title.string = name; title.overflow = Label.Overflow.NONE; }
      if ((id === MAIL || id === FRIEND) && count) {
        setRawSprite(tips, await atlasFrame("ui/mainui/mainui.json", "mainui_1034.png"));
        tips.setPosition(56 - w / 2, 59 - h / 2, 0); // FunctionIcon.ctor
        count.overflow = Label.Overflow.NONE;
        tips.setSiblingIndex(tips.parent!.children.length - 1);
        count.node.setSiblingIndex(count.node.parent!.children.length - 1);
        cachedCell.paint = () => {
          const value = counts.get(id) ?? 0;
          tips.active = count.node.active = value > 0;
          count.string = String(value);
        };
      } else cachedCell.paint = () => { tips.active = attention(name); };
      cachedCell.paint();
      rootCell.on(Node.EventType.TOUCH_END, () => tapped(Number(id), name));
      rootCell.active = true;
    })().catch(error => {
      cells.delete(id);
      rootCell.destroy();
      console.warn(`city icon ${id}:`, error);
    });
    return rootCell;
  }

  // the two folding groups and the handle; the groups hold icons at absolute positions and slide as a whole
  const group = (parent: Node, name: string) => {
    const g = new Node(name);
    g.layer = root.layer;
    g.addComponent(UITransform).setContentSize(0, 0);
    g.addComponent(UIOpacity);
    parent.addChild(g);
    return g;
  };
  const bottom = group(root, "fold_menu");
  const row = group(bottom, "row"), column = group(bottom, "column");
  handle.setParent(bottom);
  handle.setPosition(675, 168, 0); // MainUiView uses the visible bottom and right edges.
  const top = group(root, "top_icons");
  const fitScreen = () => {
    const extra = Math.max(0, (view.getVisibleSize().height - H) / 2);
    bottom.setPosition(0, -extra, 0);
    top.setPosition(0, extra, 0);
  };
  fitScreen();
  view.on("design-resolution-changed", fitScreen);
  root.once(Node.EventType.NODE_DESTROYED, () => view.off("design-resolution-changed", fitScreen));
  let folded = false, folding = false;
  const FOLD = 100; // the original moves the row 100 right and the column 100 down while fading, in 0.1 s
  handle.on(Node.EventType.TOUCH_END, () => {
    if (folding) return;
    folding = true;
    folded = !folded;
    row.active = column.active = true;
    const slide = (g: Node, dx: number, dy: number, last: boolean) => {
      const o = g.getComponent(UIOpacity)!, p = g.position;
      const k = folded ? 1 : -1;
      tween(g).to(0.1, { position: p.clone().add3f(dx * k, dy * k, 0) }).call(() => {
        if (folded) g.active = false;
        if (last) folding = false;
      }).start();
      tween(o).to(0.1, { opacity: folded ? 0 : 255 }).start();
    };
    slide(row, FOLD, 0, true);
    slide(column, 0, -FOLD, false);
  });

  const layout = () => {
    row.removeAllChildren();
    column.removeAllChildren();
    top.removeAllChildren();
    const recoveredArena = hasFile(ARENA_PLUS_UI);
    const open = Object.entries(table)
      .filter(([id, r]) => {
        if (SKIP.has(id) || !iconLayout(r[1]) || !hasFile(`icons/function/${r[0]}.webp`)) return false;
        const icon = Number(id);
        if (icon === DAYSRANK_ICON || festivalIcon(icon)) return lev >= r[4] && pushed.has(id);
        return competitiveIconOpen(icon, lev, r[4], (r[5] === 1 && !growthEntry(icon)) || pushed.has(id), recoveredArena);
      })
      .map(([id, r]) => ({ id, res: r[0], type: r[1], index: r[2], name: r[3] }))
      .sort((a, b) => a.index - b.index);
    const of = (type: number) => open.filter(o => o.type === type);
    // type 1: container at (607, top bar bottom - 10 + ...) hanging from its top right; the first icon sits at the right and the rest go left
    of(1).forEach((o, i) => {
      const c = cell(o);
      c.setPosition(607 - LEFT.w / 2 - (i % 6) * (LEFT.w + 15), H - TOP_H + 10 - 90 + 45 - Math.floor(i / 6) * 100, 0);
      top.addChild(c);
    });
    // type 2: the same left-style cell (picture over a name), hung from (709, below the top bar), going down
    of(2).forEach((o, i) => {
      const c = cell(o);
      c.setPosition(709 - LEFT.w / 2, H - TOP_H - 28 - 90 + 90 - LEFT.h / 2 - i * (LEFT.h + 8), 0);
      top.addChild(c);
    });
    // type 3: a container (79 wide, hanging from x = 618) at the handle's height; the first icon is at its right end, the rest go left, 7 to a line
    of(3).forEach((o, i) => {
      const c = cell(o);
      c.setPosition(618 - 79 + 79 - RIGHT.w / 2 - (i % 7) * (RIGHT.w + 20), 168 - Math.floor(i / 7) * 79, 0);
      row.addChild(c);
    });
    // type 4: the column above the handle, from y = 223 going up
    of(4).forEach((o, i) => {
      const c = cell(o);
      c.setPosition(675, 223 + RIGHT.h / 2 + i * (RIGHT.h + 20), 0);
      column.addChild(c);
    });
    handle.active = of(3).length + of(4).length > 0;
  };

  const setCount = (id: string, count: number) => {
    counts.set(id, count);
    cells.get(id)?.paint?.();
  };
  root.once(Node.EventType.NODE_DESTROYED, () => {
    cells.forEach(cell => { if (!cell.root.parent) cell.root.destroy(); });
    cells.clear();
  });
  return {
    root,
    setLevel(l) { lev = l; layout(); },
    setPushed(ids) { pushed = new Set(ids.map(String)); layout(); },
    setOpen(id, open) { if (open) pushed.add(String(id)); else pushed.delete(String(id)); layout(); },
    setMailAttention: count => setCount(MAIL, count),
    setFriendAttention: count => setCount(FRIEND, count),
    setAttention(check) {
      attention = check;
      cells.forEach(cell => cell.paint?.());
    },
    show(on) { root.active = on; },
    onIcon(f) { tapped = f; },
  };
}

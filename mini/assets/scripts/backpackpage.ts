// BackPackWindow supplies the CSB shell. Its tabs and scroll view are positioned by the original Lua.
import { Color, Mask, Node, Sprite } from "cc";
import { atlasFrame, spriteFrame } from "./cdn";
import { H, W } from "./design";
import { buildGoodsCell, loadInventoryArt, loadInventoryLayout, place, sizeOf, touch } from "./inventorydialog";
import { EQUIPMENT_BAG, ITEM_BAG, ordinaryEquipment, type BagStorage, type ItemDetail, type Slot } from "./inventorymodel";
import { uiLabel, uiNode, uiScroll } from "./moduleui";
import { spineNode } from "./spine";
import { blockInput, buildLayout } from "./ui";
import { dragScroll } from "./widgets";

const ATLAS = "ui/backpack/backpack.json";
const TABS = [
  { name: "装备", sub: 1, storage: EQUIPMENT_BAG },
  { name: "道具", sub: 2, storage: ITEM_BAG },
  { name: "碎片", sub: 3, storage: ITEM_BAG },
  { name: "特殊", sub: 4, storage: ITEM_BAG },
  { name: "幽灵", sub: 6, storage: ITEM_BAG },
  { name: "神装", sub: 5, storage: EQUIPMENT_BAG },
];
const COLS = 5, MIN_ROWS = 6, CELL = 119, COL_GAP = 4, ROW_GAP = 10, SHARD_ROW_GAP = 30;
const GRID_WIDTH = 620, GRID_HEIGHT = 600;
const TAB_WIDTH = 128, TAB_STEP = TAB_WIDTH + 5, TAB_VIEW = 640;
const TAB_TRAVEL = TAB_STEP * (TABS.length - 1) + TAB_WIDTH - TAB_VIEW;

export interface BackpackPage { root: Node; setItems(items: Slot[], equips?: Slot[]): void; show(on: boolean): void }

export async function buildBackpackPage(parent: Node, actions: {
  openItem(source: Node, slot: Slot, storage: BagStorage): void;
  quickSell(source: Node): void;
  readShards(ids: number[]): Promise<ReadonlyMap<number, ItemDetail>>;
}): Promise<BackpackPage> {
  const [tree, assets, [normal, selected], backdrop, pattern] = await Promise.all([
    loadInventoryLayout("backpack/backpack_window"), loadInventoryArt(),
    Promise.all(["backpack_2.png", "backpack_3.png"].map(name => atlasFrame(ATLAS, name, [47, 40, 0, 0]))),
    spriteFrame("bg/bigbg_2.webp"), spriteFrame("bg/pattern_3.webp"),
  ]);
  const { root, byName } = await buildLayout(tree, parent);
  root.setPosition(-W / 2, -H / 2, 0);
  blockInput(root, W, H);
  root.active = false;
  const node = (name: string) => byName.get(name)!;
  const bg = node("background").addComponent(Sprite);
  bg.sizeMode = Sprite.SizeMode.CUSTOM;
  bg.spriteFrame = backdrop;
  const paper = node("Image_1_0");
  // The paper is right-anchored and spans the full width of the container.
  place(paper, sizeOf(paper.parent!).width, 845);
  const strip = uiNode(paper, "pattern_3", 0, 0, pattern.originalSize.width, pattern.originalSize.height);
  place(strip, sizeOf(paper).width / 2, 55);
  strip.setScale(1, 1.5, 1);
  const stripSprite = strip.addComponent(Sprite);
  stripSprite.spriteFrame = pattern;
  void spineNode("spine/fx/E24120/action", "action", node("title_img")).then(s => place(s.node, -122, -180),
    err => console.warn("backpack title:", err));

  const tabBox = node("tab_container");
  const stripView = uiNode(tabBox, "category_view", 40 + TAB_VIEW / 2, 3 + 75 / 2, TAB_VIEW, 75);
  stripView.addComponent(Mask).type = Mask.Type.GRAPHICS_RECT;
  const tabs = uiNode(stripView, "categories", -TAB_VIEW / 2, -75 / 2, 0, 0);
  const tabScroll = dragScroll(stripView, tabs, "x");
  tabScroll.range(-TAB_VIEW / 2 - TAB_TRAVEL, -TAB_VIEW / 2);
  let tab = 1;
  const tabViews = TABS.map(({ name, sub }, i) => {
    const n = uiNode(tabs, `tab_btn_${sub}`, TAB_WIDTH / 2 + i * TAB_STEP, 32, TAB_WIDTH, 64);
    const sprite = n.addComponent(Sprite);
    sprite.sizeMode = Sprite.SizeMode.CUSTOM;
    sprite.type = Sprite.Type.SLICED;
    const label = uiLabel(n, "label", name, 0, 0, TAB_WIDTH, 42, 26, Color.WHITE);
    label.enableOutline = true;
    label.outlineColor = new Color(2, 0, 25);
    label.outlineWidth = 2;
    touch(n, () => { if (tabScroll.moved() < 12) selectTab(i); });
    return { sprite, label };
  });

  const holder = node("container");
  const view = uiNode(holder, "item_scrollview", 0, 0, GRID_WIDTH, GRID_HEIGHT);
  place(view, 54 + GRID_WIDTH / 2, 85 + GRID_HEIGHT / 2);
  const scroll = uiScroll(view);
  const top = scroll.content.position.y;
  const quick = node("quick_sell_btn");
  touch(quick, () => actions.quickSell(root));

  let bag: Slot[] = [], equips: Slot[] = [], shown: Slot[] = [];
  let shards: ReadonlyMap<number, ItemDetail> = new Map();
  let shardReads = 0;
  let maxOffset = 0;
  const step = () => CELL + (tab === 2 ? SHARD_ROW_GAP : ROW_GAP);
  const need = (s: Slot) => shards.get(s.base_id)?.cost.find(c => c.bid === s.base_id)?.num ?? 0;
  const cells = await Promise.all(Array.from({ length: MIN_ROWS * COLS }, async (_, i) => {
    const cell = await buildGoodsCell(scroll.content, assets);
    let slot: Slot | undefined;
    touch(cell.root, () => {
      if (slot && scroll.moved() < 12) actions.openItem(root, slot, TABS[tab].storage);
    });
    return {
      draw(row: number) {
        const col = i % COLS;
        slot = shown[row * COLS + col];
        cell.root.name = slot ? `goods_${slot.base_id}` : "goods_item";
        cell.move(CELL / 2 + col * (CELL + COL_GAP), -CELL / 2 - row * step());
        cell.show(slot, { count: tab === 1, need: tab === 2 && slot ? need(slot) : 0 });
      },
    };
  }));

  function render() {
    const first = Math.floor(Math.max(0, scroll.content.position.y - top) / step());
    cells.forEach((cell, i) => cell.draw(first + Math.floor(i / COLS)));
  }

  function refill(reset = false) {
    const category = TABS[tab];
    const list = category.storage === EQUIPMENT_BAG ? equips : bag;
    const { items, art } = assets;
    shown = list.filter(s => (items[s.base_id]?.[4] || 2) === category.sub);
    if (category.sub === 1) shown = shown.filter(s => ordinaryEquipment(items, s.base_id));
    shown.sort((a, b) => {
      const aRow = items[a.base_id], bRow = items[b.base_id];
      if (tab === 2) {
        const ready = (s: Slot) => Number(need(s) > 0 && s.quantity >= need(s));
        return ready(b) - ready(a) || (bRow?.[3] ?? 0) - (aRow?.[3] ?? 0) || a.base_id - b.base_id;
      }
      return (bRow?.[3] ?? 0) - (aRow?.[3] ?? 0) || (art.sort[bRow?.[2]] ?? 0) - (art.sort[aRow?.[2]] ?? 0) || b.base_id - a.base_id;
    });
    // The original shard list reserves its last gap for the composition bar below the cell.
    const rows = Math.max(MIN_ROWS, Math.ceil(shown.length / COLS));
    const height = rows * step() - (tab === 2 ? 0 : ROW_GAP);
    maxOffset = Math.max(0, height - GRID_HEIGHT);
    scroll.resize(height);
    const y = reset ? top : Math.min(scroll.content.position.y, top + maxOffset);
    scroll.content.setPosition(scroll.content.position.x, y, 0);
    render();
  }

  function refreshShards() {
    if (tab !== 2 || !root.active || !shown.length) return;
    const pending = ++shardReads;
    void actions.readShards(shown.map(s => s.base_id)).then(details => {
      if (root.isValid && tab === 2 && pending === shardReads) { shards = details; refill(); }
    }, () => {});
  }

  function selectTab(i: number) {
    tab = i;
    shardReads++;
    tabViews.forEach(({ sprite, label }, index) => {
      sprite.spriteFrame = index === i ? selected : normal;
      label.color = index === i ? Color.WHITE : new Color(248, 194, 60);
    });
    tabs.setPosition(-TAB_VIEW / 2 - (i >= 3 ? TAB_TRAVEL : 0), -75 / 2, 0);
    node("left_arrow").active = i > 0;
    node("right_arrow").active = i < TABS.length - 1;
    quick.active = i === 0;
    refill(true);
    refreshShards();
  }

  // The arrows change category, and swiping the item viewport moves the five-column grid.
  const left = node("left_arrow");
  left.setScale(-Math.abs(left.scale.x), left.scale.y, 1);
  left.setPosition(left.position.x + sizeOf(left).width, left.position.y, 0);
  touch(left, () => { if (tab > 0) selectTab(tab - 1); });
  touch(node("right_arrow"), () => { if (tab < TABS.length - 1) selectTab(tab + 1); });
  view.on(Node.EventType.TOUCH_MOVE, render);
  view.on(Node.EventType.MOUSE_WHEEL, (event: { getScrollY(): number }) => {
    const y = Math.max(top, Math.min(top + maxOffset, scroll.content.position.y - event.getScrollY()));
    scroll.content.setPosition(scroll.content.position.x, y, 0);
    render();
  });
  selectTab(tab);

  return {
    root,
    setItems(list, equipment = []) { bag = list; equips = equipment; refill(); refreshShards(); },
    show(on) { root.active = on; if (on) refreshShards(); },
  };
}

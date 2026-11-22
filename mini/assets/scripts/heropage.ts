// The hero list: the original `hero/hero_bag_window` with one cell per hero, drawn the way the original's HeroExhibitionItem does (Lua-built, no
// layout of its own): a quality frame by star, the head picture, the camp badge, level and stars. The grid scrolls by dragging.
import { Color, Label, Mask, Node, Sprite, UITransform } from "cc";
import { loadJson, spriteFrame } from "./cdn";
import { type CatalogGrowth, Hero, PartnerTable, catalogEntry, heroCellMaker } from "./herocell";
import { listed } from "./herofilter";
import { LNode, buildLayout, opaqueBase } from "./ui";
import { dragScroll } from "./widgets";
import { W, H } from "./design";

// HeroBagWindow lays out 119-square cards in four 150-wide slots.
const COLUMNS = 4, COLUMN_WIDTH = 150;
const HERO_ROW_HEIGHT = 136, HERO_VERTICAL_INSET = 4;
type LibraryTap = (bid: number, star: number) => void;

export interface HeroPage { root: Node; setHeroes(list: Hero[], capacity?: number): void; show(on: boolean): void; onHero(f: (h: Hero) => void): void; onEmbattle(f: () => void): void; onTab(f: (index: number) => void): void; onLibraryHero(f: LibraryTap): void; setLibrary(on: boolean): void }

export async function buildHeroPage(canvas: Node): Promise<HeroPage> {
  let everyone: Hero[] = [], cap: number | undefined, campFilter = 0;
  let tapLibraryHero: LibraryTap = () => {}, library = false;
  let tapHero: (h: Hero) => void = () => {}, embattle = () => {}, tapTab: (index: number) => void = () => {};
  let renderHeroes = () => {}; // set once the grid code below exists; the camp buttons are wired before that
  const [win, table, growth] = await Promise.all([loadJson<LNode>("layouts/hero/hero_bag_window.json"), loadJson<PartnerTable>("tables/partners.json"), loadJson<CatalogGrowth>("tables/hero_growth.json")]);
  const built = await buildLayout(win, canvas, {
    hide: ["no_vedio_label", "no_vedio_image", "library_btn", "img_line", "con_panel"],
  });
  const root = built.root;
  root.setPosition(-W / 2, -H / 2, 0);
  opaqueBase(root, W, H);
  root.active = false;

  // the layout's background and box_1 are placeholders; hero_bag_window.lua loads the window's own pictures into them
  const picture = async (name: string, logical: string, w: number, h: number) => {
    const n = built.byName.get(name)!;
    const s = n.getComponent(Sprite) ?? n.addComponent(Sprite);
    s.sizeMode = Sprite.SizeMode.CUSTOM;
    try { s.spriteFrame = await spriteFrame(logical); } catch (e) { console.warn(`hero ${name}:`, e); }
    n.getComponent(UITransform)!.setContentSize(w, h);
  };
  await Promise.all([picture("background", "bg/hero/hero_bag_bg.webp", W, H), picture("box_1", "bg/hero/hero_bag_bg_1.webp", 720, 990)]);

  built.byName.get("embattle_btn")?.on(Node.EventType.TOUCH_END, () => embattle()); // the formation button of the hero page

  // the camp filter on the hero tab: seven round buttons 58 wide and 20 apart centred on the node (HeroBagWindow.setCampBtnPos), the ring on "all"
  const camp = built.byName.get("camp_node")!;
  const xs = [0, 1, 2, 3, 4, 5, 7].map((_, i) => -(58 * 7 + 20 * 6) / 2 + 29 + i * 78);
  [0, 1, 2, 3, 4, 5, 7].forEach((c, i) => { const b = camp.getChildByName(`camp_btn${c}`)!; b.setPosition(xs[i], b.position.y, 0); });
  const ring = camp.getChildByName("img_select")!;
  ring.setPosition(xs[0] - 0.5, camp.getChildByName("camp_btn0")!.position.y + 1, 0);
  // tapping a camp moves the ring onto it and filters the grid (the original: _onClickBtnShowByIndex -> updateHeroList)
  [0, 1, 2, 3, 4, 5, 7].forEach((c, i) => {
    camp.getChildByName(`camp_btn${c}`)!.on(Node.EventType.TOUCH_END, () => {
      campFilter = c;
      ring.setPosition(xs[i] - 0.5, camp.getChildByName("camp_btn0")!.position.y + 1, 0);
      renderHeroes();
    });
  });

  // the four tabs (英雄 图鉴 幽灵 信念): the first is this page; a tap on any is handed to onTab (图鉴 opens the library, the others have no page yet)
  const tabs = ["英雄", "图鉴", "幽灵", "信念"];
  const tabButtons: { btn: Node; label: Label }[] = [];
  const markTab = (sel: number) => tabButtons.forEach(({ btn, label }, i) => {
    label.color = i === sel ? new Color(255, 255, 255, 255) : new Color(248, 194, 60, 255);
    btn.getChildByName("select_img")!.active = i === sel;
    btn.getChildByName("normal_img")!.active = i !== sel;
  });
  tabs.forEach((title, i) => {
    const btn = built.byName.get("tab_container")!.getChildByName(`tab_btn_${i + 1}`)!;
    const label = btn.getChildByName("label")!.getComponent(Label)!;
    label.string = title;
    label.fontSize = 24;
    label.lineHeight = 28;
    label.overflow = Label.Overflow.NONE;
    const on = i === 0;
    label.color = on ? new Color(255, 255, 255, 255) : new Color(248, 194, 60, 255);
    btn.getChildByName("select_img")!.active = on;
    btn.getChildByName("normal_img")!.active = !on;
    btn.getChildByName("red_point")!.active = false;
    tabButtons.push({ btn, label });
    btn.on(Node.EventType.TOUCH_END, () => { if (i <= 1) setLibrary(i === 1); else tapTab(i); }); // the hero and library tabs are this page's two modes
  });

  // the scroll area: a clipped viewport and a content node dragged inside it
  const view = built.byName.get("lay_scrollview")!;
  const vt = view.getComponent(UITransform)!;
  view.addComponent(Mask).type = Mask.Type.GRAPHICS_RECT;
  const content = new Node("content");
  content.layer = view.layer;
  content.addComponent(UITransform).setContentSize(vt.width, 0);
  view.addChild(content);
  const emptyImage = built.byName.get("no_vedio_image")!;
  const emptyLabel = built.byName.get("no_vedio_label")!.getComponent(Label)!;
  emptyLabel.string = "一个英雄都没有哦，快去召唤吧";
  emptyLabel.overflow = Label.Overflow.NONE;
  const showEmpty = (on: boolean) => {
    emptyImage.active = emptyLabel.node.active = on && !!emptyImage.getComponent(Sprite)?.spriteFrame;
  };
  const scroll = dragScroll(view, content, "y");

  const makeCell = heroCellMaker(table, view.layer, h => tapHero(h));
  const libCell = heroCellMaker(table, view.layer, h => tapLibraryHero(h.bid, h.star));

  const count = built.byName.get("item_buy_panel")?.getChildByName("label")?.getComponent(Label);

  // draw the heroes of the chosen camp (0: all), strongest first; the count under the grid is of the whole bag, as in the original
  const place = (nodes: Node[], rowHeight: number, verticalInset = 0) => {
    const rows = Math.ceil(nodes.length / COLUMNS);
    const contentH = Math.max(vt.height, rows * rowHeight + 2 * verticalInset);
    content.getComponent(UITransform)!.setContentSize(vt.width, contentH);
    content.getComponent(UITransform)!.setAnchorPoint(0.5, 1);
    const x0 = -((COLUMNS - 1) * COLUMN_WIDTH) / 2;
    const y0 = -verticalInset - rowHeight / 2;
    nodes.forEach((cell, i) => {
      const column = i % COLUMNS, row = Math.floor(i / COLUMNS);
      cell.setPosition(x0 + column * COLUMN_WIDTH, y0 - row * rowHeight, 0);
      content.addChild(cell);
    });
    const top = vt.height / 2;
    scroll.range(top, top + Math.max(0, contentH - vt.height));
    content.setPosition(0, top, 0);
  };
  // The library uses the same initial-star filter as the hero list. Unowned heroes appear in grey.
  const renderLibrary = () => {
    for (const child of content.children.slice()) child.destroy();
    const owned = new Set(everyone.map(h => h.bid));
    const nodes = Object.keys(table.base)
      .map(k => ({ bid: Number(k), row: table.base[k] }))
      .filter(h => listed(table, h.bid) && h.row[1] === campFilter)
      .sort((a, b) => a.row[2] - b.row[2] || a.row[4] - b.row[4] || a.bid - b.bid)
      .map(h => {
        const c = libCell(catalogEntry(growth, h.bid, h.row[2]).hero);
        if (!owned.has(h.bid)) for (const sp of c.getComponentsInChildren(Sprite)) sp.grayscale = true;
        return c;
      });
    place(nodes, COLUMN_WIDTH);
    showEmpty(false);
  };
  const render = () => {
    if (library) { renderLibrary(); return; }
    for (const child of content.children.slice()) child.destroy();
    const heroes = everyone
      .filter(h => listed(table, h.bid, h.star))
      .filter(h => campFilter === 0 || (table.base[String(h.bid)]?.[1] ?? 0) === campFilter)
      .sort((a, b) => b.star - a.star || b.power - a.power || a.partner_id - b.partner_id);
    place(heroes.map(h => makeCell(h)), HERO_ROW_HEIGHT, HERO_VERTICAL_INSET);
    showEmpty(heroes.length === 0);
    if (count) count.string = cap ? `${everyone.length}/${cap}` : String(everyone.length);
  };
  renderHeroes = render;

  // the two modes: the library has no "all" camp button and starts on the first camp; the bag count is the hero bag's
  const campIndex = (c: number) => [0, 1, 2, 3, 4, 5, 7].indexOf(c);
  const setLibrary = (on: boolean) => {
    library = on;
    campFilter = on ? 1 : 0;
    camp.getChildByName("camp_btn0")!.active = !on;
    ring.setPosition(xs[campIndex(campFilter)] - 0.5, camp.getChildByName("camp_btn0")!.position.y + 1, 0);
    const buy = built.byName.get("item_buy_panel");
    if (buy) buy.active = !on;
    markTab(on ? 1 : 0);
    render();
  };

  return {
    root,
    setHeroes(list, capacity) { everyone = list; cap = capacity; render(); },
    show(on) { root.active = on; if (!on && library) setLibrary(false); },
    onHero(f) { tapHero = f; },
    onEmbattle(f) { embattle = f; },
    onTab(f) { tapTab = f; },
    onLibraryHero(f) { tapLibraryHero = f; },
    setLibrary,
  };
}

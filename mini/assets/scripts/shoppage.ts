// MallWindow2 is the city entrance. Currency 8 and 27 share its original points pane.
import { Color, HorizontalTextAlignment, Label, Node, Slider, Sprite, view, type SpriteFrame } from "cc";
import { atlasFrame, spriteFrame } from "./cdn";
import { H, W } from "./design";
import {
  buildGoodsCell, caption, COMMON, inventoryWindow, itemIcon, loadInventoryArt, loadInventoryLayout,
  picture, place, sizeOf, touch, type InventoryArt,
} from "./inventorydialog";
import { uiLabel, uiNode, uiScroll } from "./moduleui";
import { shopMaxCount, type ShopOffer, type ShopSection } from "./shared/shop";
import { blockInput, buildLayout, type LNode } from "./ui";

const MARKET = 1, ARENA = 8, PRESTIGE = 24, HONOR = 27;
const PERIOD = ["", "今日", "本周", "本月"];
const TAB_NORMAL = new Color(248, 194, 60);
const QUOTA_INK = new Color(71, 44, 30); // MallItem's original limit label.
const numberFormat = new Intl.NumberFormat("zh-CN");
export const shopNumber = (value: number | bigint) => numberFormat.format(value);

interface ViewState {
  sections: ShopSection[];
  loading: boolean;
  loadFailed: boolean;
  buying: boolean;
  pending: boolean;
}

interface Actions {
  close(): void;
  openMarket?(): void;
  refresh(): void;
  buy(section: ShopSection, offer: ShopOffer, count: number): void;
  notice(text: string): void;
}

function setText(node: Node, value: string, width: number, left = false) {
  const label = node.getComponent(Label)!;
  if (left) label.horizontalAlign = HorizontalTextAlignment.LEFT;
  label.string = value;
  sizeOf(node).setContentSize(width, label.lineHeight);
  label.overflow = Label.Overflow.SHRINK;
  label.enableWrapText = false;
}

function viewport(parent: Node, name: string, x: number, y: number, width: number, height: number) {
  const node = uiNode(parent, name, 0, 0, width, height);
  sizeOf(node).setAnchorPoint(0, 0);
  place(node, x, y);
  return node;
}

function quota(offer: ShopOffer) {
  return offer.period ? `${PERIOD[offer.period]}剩余 ${shopNumber(offer.remaining)}` : "";
}

function soldOut(offer: ShopOffer) {
  return offer.period > 0 && offer.remaining === 0;
}

const layouts = {
  window: "mall/mall_window_2", tab: "mall/mall_tab_btn_2", points: "mall/mall_son_panel",
  exchangeCell: "mall/mall_item", market: "market/market_main_window", marketCell: "market/gold_market_item",
  prestige: "seerpalace/seerpalace_shop_window", buy: "mall/mall_buy_panel",
};

async function offerCell(parent: Node, tree: LNode, market: boolean, art: InventoryArt,
  coin: SpriteFrame, offer: ShopOffer, choose: () => void) {
  const { root, byName } = await buildLayout(tree, parent, {
    panelImages: true, hide: ["discount", "need_icon", "need_label", "limit_tips"],
  });
  root.name = `offer_${offer.id}`;
  const node = (name: string) => byName.get(name)!;
  const panel = node("main_container");
  const cell = await buildGoodsCell(panel, art, market ? .8 : 1);
  cell.move((market ? 5 : 10) + 119 / 2, sizeOf(panel).height / 2);
  cell.show({ id: offer.itemId, base_id: offer.itemId, quantity: offer.bundle });
  setText(node("name"), offer.name, market ? 225 : 163, true);
  setText(node("price"), shopNumber(offer.price), 90, market);
  node("coin").getComponent(Sprite)!.spriteFrame = coin;
  const limit = uiLabel(panel, "quota", quota(offer), 0, 0, market ? 174 : 165, 26, 20, QUOTA_INK);
  limit.horizontalAlign = HorizontalTextAlignment.LEFT;
  sizeOf(limit.node).setAnchorPoint(0, market ? .5 : 0);
  place(limit.node, market ? 310 : 133, market ? 40 : 25);
  if (market) {
    node("limit_icon").active = offer.period > 0;
    node("limit_icon").setSiblingIndex(panel.children.length - 1);
    caption(node("buy_btn"), soldOut(offer) ? "已购完" : "购买");
    const trend = uiLabel(panel, "trend", "一 一", 0, 0, 150, 28, 22, QUOTA_INK);
    place(trend.node, 380, offer.period ? 80 : 60);
  } else {
    node("sold").active = node("grey").active = soldOut(offer);
    node("grey").setSiblingIndex(panel.children.length - 1);
    node("sold").setSiblingIndex(panel.children.length - 1);
  }
  touch(root, choose);
  return root;
}

function offerList(viewport: Node, kind: "market" | "points" | "prestige" | "ladder", tree: LNode, art: InventoryArt,
  coins: ReadonlyMap<number, SpriteFrame>, emptyFrame: SpriteFrame, actions: Actions,
  choose: (section: ShopSection, offer: ShopOffer) => void) {
  const scroll = uiScroll(viewport);
  const { width, height } = sizeOf(viewport);
  // The coordinates, columns and pitches come from each shop's Lua scroll settings.
  const market = kind === "market";
  const cols = market ? 1 : 2, pitch = market ? 118 : 145;
  const left = kind === "points" ? 4.5 : kind === "prestige" ? 2 : 0;
  const gap = kind === "ladder" || market ? 0 : 2;
  const top = kind === "prestige" ? 8 : 0;
  const empty = uiNode(viewport, "empty_goods", 0, 0, 200, 200);
  place(empty, width / 2, height / 2 + 10);
  picture(empty, "empty_mark", 100, 100).spriteFrame = emptyFrame;
  const message = uiLabel(empty, "empty_text", "", 0, -110, width, 30, 22, QUOTA_INK);
  if (kind === "ladder") touch(empty, actions.refresh);
  let section: ShopSection | undefined;
  let camp = 0;
  let contentHeight = 0;
  let revision = 0;
  let hasOffers = false;

  function offset(value: number) {
    const y = Math.min(Math.max(0, contentHeight - height), Math.max(0, value));
    scroll.content.setPosition(-width / 2, height / 2 + y, 0);
  }
  viewport.on(Node.EventType.MOUSE_WHEEL, (event: { getScrollY(): number }) => {
    offset(scroll.content.position.y - height / 2 - event.getScrollY());
  });

  return (next: ShopSection | undefined, state: ViewState, nextCamp = 0) => {
    if (next !== section || nextCamp !== camp) {
      const keepOffset = section?.currencyId === next?.currencyId && camp === nextCamp;
      const y = keepOffset ? scroll.content.position.y - height / 2 : 0;
      section = next;
      camp = nextCamp;
      const offers = next?.offers.filter(offer => !camp || art.art.items[offer.itemId]?.[2] === camp) ?? [];
      hasOffers = offers.length > 0;
      const drawing = ++revision;
      for (const child of scroll.content.children) child.active = false;
      scroll.clear();
      const rows = Math.ceil(offers.length / cols);
      const [cellW, cellH] = tree.size!;
      contentHeight = rows ? top + (rows - 1) * pitch + cellH : 0;
      scroll.resize(contentHeight);
      offset(y);
      if (next && hasOffers) {
        const staging = new Node("offers");
        staging.layer = viewport.layer;
        void Promise.all(offers.map(async (offer, i) => {
          const cell = await offerCell(staging, tree, market, art, coins.get(next.currencyId)!, offer, () => {
            if (scroll.moved() < 12) choose(next, offer);
          });
          // uiScroll's origin is already at the top left. A CSB cell is bottom left anchored.
          const x = left + i % cols * (cellW + gap);
          cell.setPosition(x, -top - Math.floor(i / cols) * pitch - cellH, 0);
          return cell;
        })).then(cells => {
          if (drawing !== revision || !viewport.isValid) { staging.destroy(); return; }
          cells.forEach((cell, i) => cell.setSiblingIndex(i));
          scroll.content.addChild(staging);
        }, () => {
          staging.destroy();
          if (drawing === revision && viewport.activeInHierarchy) actions.notice("商品资源加载失败，请刷新");
        });
      }
    }
    empty.active = !hasOffers;
    const failed = kind === "ladder" ? "读取失败，点击重试" : "读取失败，请刷新";
    message.string = state.loading ? "正在读取商品…" : state.loadFailed ? failed : market ? "空空如也" : "暂无数据";
  };
}

export async function buildShopBuyDialog(parent: Node, art: InventoryArt, coins: ReadonlyMap<number, SpriteFrame>,
  actions: Pick<Actions, "buy">, buyCurrency = MARKET) {
  let draft: { section: ShopSection; offer: ShopOffer; count: number; max: number } | undefined;
  const w = await inventoryWindow(parent, layouts.buy, dismiss);
  w.root.name = "confirm_order";
  w.root.active = false;
  const node = (name: string) => w.byName.get(name)!;
  const background = node("background");
  sizeOf(background).setAnchorPoint(.5, .5);
  place(background, W / 2, H / 2);
  const item = await buildGoodsCell(node("item_con"), art);
  item.move(110, sizeOf(node("item_con")).height / 2 - 2);

  // The original slider runs from 10% to 89% along its CSB track.
  const sliderNode = node("slider");
  const { width, height } = sizeOf(sliderNode);
  const range = uiNode(sliderNode, "quantity_range", width * -.005, 0, width * .79, height);
  const progress = picture(sliderNode, "progress", width / 2, height / 2, 227, 33);
  progress.type = Sprite.Type.FILLED;
  progress.fillType = Sprite.FillType.HORIZONTAL;
  progress.spriteFrame = await atlasFrame(COMMON, "common_1047.png");
  const knob = picture(range, "knob", 0, height / 2);
  knob.spriteFrame = await atlasFrame(COMMON, "common_1046.png");
  range.setSiblingIndex(sliderNode.children.length - 1);
  const slider = range.addComponent(Slider);
  slider.handle = knob;

  function dismiss() {
    draft = undefined;
    w.root.active = false;
  }
  function count(value: number) {
    if (!draft) return;
    draft.count = Math.max(1, Math.min(draft.max, value));
    const fraction = draft.count / draft.max;
    slider.progress = progress.fillRange = fraction;
    setText(node("buy_count"), shopNumber(draft.count), 132, true);
    setText(node("total_price"), shopNumber(BigInt(draft.offer.price) * BigInt(draft.count)), 270, true);
    item.show({ id: draft.offer.itemId, base_id: draft.offer.itemId, quantity: draft.offer.bundle * draft.count });
  }
  range.on("slide", () => { if (draft) count(Math.round(slider.progress * draft.max)); });
  touch(node("min_btn"), () => { if (draft) count(draft.count - 1); });
  touch(node("plus_btn"), () => { if (draft) count(draft.count + 1); });
  touch(node("max_btn"), () => { if (draft) count(draft.max); });
  touch(node("cancel_btn"), dismiss);
  touch(node("ok_btn"), () => {
    const order = draft;
    dismiss();
    if (order) actions.buy(order.section, order.offer, order.count);
  });
  caption(node("cancel_btn"), "取消");
  caption(node("max_btn"), "最大");

  return {
    root: w.root, dismiss,
    open(section: ShopSection, offer: ShopOffer, max: number) {
      draft = { section, offer, count: 1, max };
      const verb = section.currencyId === buyCurrency ? "购买" : "兑换";
      setText(node("title_label"), verb, 133);
      setText(node("buy_count_title"), `${verb}数量：`, 115, true);
      setText(node("name"), offer.name, 320, true);
      setText(node("price"), shopNumber(offer.price), 90);
      setText(node("limit"), quota(offer), 175, true);
      node("coin").getComponent(Sprite)!.spriteFrame = coins.get(section.currencyId)!;
      caption(node("ok_btn"), verb);
      count(1);
      slider.enabled = max > 1;
      w.root.active = true;
    },
  };
}

export async function buildShopPage(parent: Node, actions: Actions) {
  const [art, backdrop, empty, mainTree, tabTree, pointsTree, marketTree, exchangeCell, marketCell] = await Promise.all([
    loadInventoryArt(), spriteFrame("bg/bigbg_2.webp"), spriteFrame("bg/bigbg_3.webp"),
    loadInventoryLayout(layouts.window), loadInventoryLayout(layouts.tab), loadInventoryLayout(layouts.points),
    loadInventoryLayout(layouts.market), loadInventoryLayout(layouts.exchangeCell), loadInventoryLayout(layouts.marketCell),
  ]);
  const coins = new Map(await Promise.all([MARKET, ARENA, PRESTIGE, HONOR].map(async id =>
    [id, await spriteFrame(itemIcon(art.items, id))] as const)));
  const root = uiNode(parent, "shop_page", 0, 0, W, H);
  root.active = false;
  try {
    let state: ViewState = { sections: [], loading: true, loadFailed: false, buying: false, pending: false };
    let currency = MARKET, pointsCurrency = ARENA, camp = 0, prestigeOpen = false;
    const { root: window, byName } = await buildLayout(mainTree, root, { panelImages: true, hide: ["good_cons", "scrollCon", "tips_btn"] });
    window.setPosition(-W / 2, -H / 2, 0);
    blockInput(window, W, H);
    const node = (name: string) => byName.get(name)!;
    const bg = node("background").addComponent(Sprite);
    bg.sizeMode = Sprite.SizeMode.CUSTOM;
    bg.spriteFrame = backdrop;
    const fitBackground = () => {
      const visible = view.getVisibleSize();
      const scale = Math.max(1, visible.width / W, visible.height / H);
      bg.node.setScale(scale, scale, 1);
    };
    const container = node("container");
    setText(node("win_title"), "商城", 160);
    touch(node("close_btn"), actions.close);
    touch(node("btn"), () => { if (!state.loading && !state.buying) actions.refresh(); });

    const selectTab = (target: number) => {
      if (target === PRESTIGE) { prestigeOpen = true; camp = 0; }
      else currency = target === MARKET ? MARKET : pointsCurrency;
      draw();
    };
    const tabIds = [MARKET, ARENA, PRESTIGE, 0];
    const tabTitles = actions.openMarket ? ["贝里市场", "积分", "声望商城", "交易行"] : ["贝里市场", "积分", "声望商城"];
    const tabs = await Promise.all(tabTitles.map(async (title, i) => {
      const tab = await buildLayout(tabTree, node("tab_container"), { hide: ["tab_tips", "red_num"] });
      tab.root.name = i === 3 ? "shop_tab_market" : `shop_tab_${tabIds[i]}`;
      // MallWindow2 places at most four tabs with a 5 px leading inset and a 125 px step.
      place(tab.root, 5 + i * 125, 0);
      const button = tab.byName.get("tab_btn")!;
      const label = tab.byName.get("title")!;
      setText(label, title, 118);
      touch(button, () => { if (i === 3) actions.openMarket?.(); else selectTab(tabIds[i]); });
      return { label: label.getComponent(Label)!, selected: tab.byName.get("select_bg")! };
    }));

    const market = await buildLayout(marketTree, container, {
      panelImages: true, hide: ["tab_container", "tips_btn", "sliver_sell_tips"],
    });
    market.root.name = "market_panel";
    place(market.root, 40, 0);
    const marketView = viewport(market.byName.get("scroll_con")!, "market_goods", 0, 4, 622, 590);
    const points = await buildLayout(pointsTree, container, {
      panelImages: true, hide: ["add_btn", "refresh_panel", "Image_2_0_0", "Image_2_0_0_0"],
    });
    points.root.name = "points_panel";
    place(points.root, 40, 103);
    const pointsNode = (name: string) => points.byName.get(name)!;
    for (const name of ["count", "coin"]) {
      const n = pointsNode(name);
      n.setPosition(n.position.x, n.position.y + 4);
    }
    const pointTabs = await Promise.all(Array.from({ length: 5 }, async (_, i) => {
      const button = pointsNode(`tab_btn_${i + 1}`);
      const label = pointsNode(`title_${i + 1}`);
      button.active = label.active = i < 2;
      if (i >= 2) return undefined;
      setText(label, i === 0 ? "竞技" : "段位", 110);
      const id = i === 0 ? ARENA : HONOR;
      touch(button, () => { currency = pointsCurrency = id; draw(); });
      const [selected, normal] = await Promise.all([
        atlasFrame(COMMON, i === 0 ? "common_2021.png" : "common_2024.png"),
        atlasFrame(COMMON, i === 0 ? "common_2023.png" : "common_2022.png"),
      ]);
      return { id, label: label.getComponent(Label)!, sprite: button.getComponent(Sprite)!, selected, normal };
    }));
    const pointsView = viewport(pointsNode("scrollCon"), "points_goods", 0, 8, 622, 648);

    const prestige = await inventoryWindow(root, layouts.prestige, () => { prestigeOpen = false; draw(); });
    prestige.root.name = "prestige_shop";
    prestige.root.active = false;
    const prestigeNode = (name: string) => prestige.byName.get(name)!;
    setText(prestigeNode("win_title"), "声望商城", 160);
    const camps = Array.from({ length: 6 }, (_, i) => {
      const button = prestigeNode(`camp_btn_${i + 1}`);
      touch(button, () => { camp = i; draw(); });
      return button.getChildByName("select_image")!;
    });
    const confirm = await buildShopBuyDialog(root, art, coins, actions);
    const renderMarket = offerList(marketView, "market", marketCell, art, coins, empty, actions, choose);
    const renderPoints = offerList(pointsView, "points", exchangeCell, art, coins, empty, actions, choose);
    const renderPrestige = offerList(prestigeNode("list_panel"), "prestige", exchangeCell, art, coins, empty, actions, choose);
    const setFunds = (count: Node, icon: Node, section: ShopSection | undefined) => {
      setText(count, section ? shopNumber(section.balance) : "", 98, true);
      icon.active = !!section;
      if (section) icon.getComponent(Sprite)!.spriteFrame = coins.get(section.currencyId)!;
    };

    function choose(section: ShopSection, offer: ShopOffer) {
      if (!root.active || !state.sections.includes(section) || state.loading || state.loadFailed || state.buying) return;
      if (state.pending) { actions.notice("请先确认上一笔交易"); return; }
      if (soldOut(offer)) { actions.notice("已达购买上限"); return; }
      const max = shopMaxCount(offer, section);
      if (max === 0) { actions.notice(`${section.currencyName}余额不足`); return; }
      confirm.open(section, offer, max);
    }

    function draw() {
      const mainSection = state.sections.find(s => s.currencyId === currency);
      const marketSelected = currency === MARKET;
      market.root.active = marketSelected;
      points.root.active = !marketSelected;
      node("count").active = marketSelected;
      node("coin").active = marketSelected && !!mainSection;
      caption(node("btn"), state.buying ? "交易确认中" : state.loading ? "读取中…" : state.pending ? "重试本次" : "刷新");
      tabs.forEach((tab, i) => {
        tab.selected.active = tabIds[i] === (prestigeOpen ? PRESTIGE : marketSelected ? MARKET : ARENA);
        tab.label.color = tab.selected.active ? Color.WHITE : TAB_NORMAL;
      });
      pointTabs.forEach(tab => {
        if (!tab) return;
        tab.sprite.spriteFrame = tab.id === pointsCurrency ? tab.selected : tab.normal;
        tab.label.color = tab.id === pointsCurrency ? Color.WHITE : TAB_NORMAL;
      });
      if (marketSelected) {
        setFunds(node("count"), node("coin"), mainSection);
        renderMarket(mainSection, state);
      } else {
        setFunds(pointsNode("count"), pointsNode("coin"), mainSection);
        renderPoints(mainSection, state);
      }
      prestige.root.active = prestigeOpen;
      if (prestigeOpen) {
        const section = state.sections.find(s => s.currencyId === PRESTIGE);
        camps.forEach((selected, i) => { selected.active = i === camp; });
        setFunds(prestigeNode("res_label"), prestigeNode("res_icon"), section);
        renderPrestige(section, state, camp);
      }
    }

    fitBackground();
    view.on("design-resolution-changed", fitBackground);
    root.once(Node.EventType.NODE_DESTROYED, () => view.off("design-resolution-changed", fitBackground));
    return {
      root,
      render(value: ViewState) { state = value; draw(); },
      arenaPoints() {
        prestigeOpen = false;
        currency = pointsCurrency = ARENA;
        draw();
      },
      // 伟大召唤处's 声望商城 (openSeerpalaceShopWindow) opens the prestige shop directly
      prestige() { selectTab(PRESTIGE); },
      show(on: boolean) {
        if (!on) {
          confirm.dismiss();
          prestigeOpen = false;
          prestige.root.active = false;
        }
        root.active = on;
      },
    };
  } catch (error) {
    root.destroy();
    throw error;
  }
}

// MallWindow2 opens MallSonPanel with the first points tab selected for FriendShop.
export async function buildLadderShopPage(parent: Node, actions: Actions) {
  const [art, cell, empty] = await Promise.all([loadInventoryArt(), loadInventoryLayout(layouts.exchangeCell), spriteFrame("bg/bigbg_3.webp")]);
  const coins = new Map([[21, await spriteFrame(itemIcon(art.items, 21))]]);
  const root = uiNode(parent, "ladder_shop", 0, 0, W, H);
  root.active = false;
  try {
    const w = await inventoryWindow(root, "ladder/ladder_shop_window", actions.close);
    const node = (name: string) => w.byName.get(name)!;
    setText(node("win_title"), "积分商城", 164);
    const confirm = await buildShopBuyDialog(root, art, coins, actions);
    let state: ViewState;
    const renderOffers = offerList(node("list_panel"), "ladder", cell, art, coins, empty, actions, (section, offer) => {
      if (!root.active || state.loading || state.loadFailed || state.buying || state.sections[0] !== section) return;
      if (soldOut(offer)) { actions.notice("本周已兑完"); return; }
      const max = Math.min(20, shopMaxCount(offer, section));
      if (!max) { actions.notice("天梯积分不足"); return; }
      confirm.open(section, offer, max);
    });
    return {
      root,
      render(value: ViewState) {
        state = value;
        if (state.loading) confirm.dismiss();
        const section = state.sections[0];
        setText(node("res_label"), section ? shopNumber(section.balance) : "", 98, true);
        renderOffers(section, state);
      },
      show(on: boolean) {
        if (!on) confirm.dismiss();
        root.active = on;
      },
    };
  } catch (error) {
    root.destroy();
    throw error;
  }
}

export async function buildExpeditionShopPage(parent: Node, actions: Actions) {
  const [art, backdrop, empty, mainTree, tabTree, pointsTree, exchangeCell] = await Promise.all([
    loadInventoryArt(), spriteFrame("bg/bigbg_2.webp"), spriteFrame("bg/bigbg_3.webp"),
    loadInventoryLayout(layouts.window), loadInventoryLayout(layouts.tab), loadInventoryLayout(layouts.points),
    loadInventoryLayout(layouts.exchangeCell),
  ]);
  const medal = await spriteFrame(itemIcon(art.items, 25));
  const coins = new Map([[25, medal]]);
  const root = uiNode(parent, "expedition_shop", 0, 0, W, H);
  root.active = false;
  try {
    let state: ViewState;
    const { root: window, byName } = await buildLayout(mainTree, root, {
      panelImages: true, hide: ["good_cons", "scrollCon", "tips_btn", "add_btn", "count", "coin", "btn", "Image_4"],
    });
    window.setPosition(-W / 2, -H / 2, 0);
    blockInput(window, W, H);
    const node = (name: string) => byName.get(name)!;
    const bg = node("background").addComponent(Sprite);
    bg.sizeMode = Sprite.SizeMode.CUSTOM;
    bg.spriteFrame = backdrop;
    const fit = () => {
      const visible = view.getVisibleSize();
      const scale = Math.max(1, visible.width / W, visible.height / H);
      bg.node.setScale(scale, scale, 1);
    };
    fit();
    view.on("design-resolution-changed", fit);
    root.once(Node.EventType.NODE_DESTROYED, () => view.off("design-resolution-changed", fit));
    setText(node("win_title"), "远征商城", 160);
    touch(node("close_btn"), actions.close);

    const tab = await buildLayout(tabTree, node("tab_container"), { hide: ["tab_tips", "red_num"] });
    place(tab.root, 5, 0);
    tab.byName.get("select_bg")!.active = true;
    setText(tab.byName.get("title")!, "积分", 118);
    const points = await buildLayout(pointsTree, node("container"), {
      panelImages: true, hide: ["add_btn", "refresh_panel", "Image_2_0_0", "Image_2_0_0_0"],
    });
    points.root.name = "expedition_points";
    place(points.root, 40, 103);
    for (let i = 2; i <= 5; i++) {
      points.byName.get(`tab_btn_${i}`)!.active = points.byName.get(`title_${i}`)!.active = false;
    }
    const title = points.byName.get("title_1")!;
    const tabSprite = points.byName.get("tab_btn_1")!.getComponent(Sprite)!;
    tabSprite.spriteFrame = await atlasFrame(COMMON, "common_2021.png");
    const count = points.byName.get("count")!, coin = points.byName.get("coin")!;
    count.setPosition(count.position.x, count.position.y + 4);
    coin.setPosition(coin.position.x, coin.position.y + 4);
    coin.getComponent(Sprite)!.spriteFrame = medal;

    const confirm = await buildShopBuyDialog(root, art, coins, actions);
    const list = viewport(points.byName.get("scrollCon")!, "expedition_goods", 0, 8, 622, 648);
    const renderOffers = offerList(list, "points", exchangeCell, art, coins, empty, actions, (section, offer) => {
      if (!root.active || state.loading || state.loadFailed || state.buying || !state.sections.includes(section)) return;
      if (soldOut(offer)) { actions.notice("已达购买上限"); return; }
      const max = Math.min(20, shopMaxCount(offer, section));
      if (!max) { actions.notice(`${section.currencyName}余额不足`); return; }
      confirm.open(section, offer, max);
    });
    // Static exchanges hide the refresh control. The original button provides a retry after a failed read.
    const retry = node("btn");
    retry.setSiblingIndex(retry.parent!.children.length - 1);
    caption(retry, "刷新");
    touch(retry, actions.refresh);
    return {
      root,
      render(value: ViewState) {
        state = value;
        const section = state.sections[0];
        setText(title, section?.name ?? "征战", 110);
        setText(count, section ? shopNumber(section.balance) : "", 98, true);
        coin.active = !!section;
        retry.active = state.loadFailed && !state.loading;
        renderOffers(section, state);
      },
      show(on: boolean) {
        if (!on) confirm.dismiss();
        root.active = on;
      },
    };
  } catch (error) {
    root.destroy();
    throw error;
  }
}

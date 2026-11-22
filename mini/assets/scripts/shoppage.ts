import { BlockInputEvents, Color, Graphics, HorizontalTextAlignment, Node, Sprite } from "cc";
import { hasFile, loadJson, spriteFrame } from "./cdn";
import { W, H } from "./design";
import { uiLabel, uiNode } from "./moduleui";
import { shopMaxCount, type ShopOffer, type ShopSection } from "./shared/shop";

const PAGE_SIZE = 6;
const INK = new Color(70, 42, 26);
const MUTED = new Color(110, 73, 50);
const CREAM = new Color(255, 241, 209);
const BRASS = new Color(229, 177, 95);
const FRAME = new Color(130, 79, 40);
const WOOD = new Color(72, 40, 28);
const PAPER = new Color(245, 223, 183);
const numberFormat = new Intl.NumberFormat("zh-CN");
export const shopNumber = (value: number | bigint) => numberFormat.format(value);

interface ViewState {
  sections: ShopSection[];
  loading: boolean;
  loadFailed: boolean;
  buying: boolean;
  pending: boolean;
  status: string;
}

interface Actions {
  close(): void;
  refresh(): void;
  buy(section: ShopSection, offer: ShopOffer, count: number): void;
}

function surface(parent: Node, name: string, x: number, y: number, width: number, height: number, color: Color, radius = 0) {
  const node = uiNode(parent, name, x, y, width, height);
  const g = node.addComponent(Graphics);
  g.fillColor = color;
  g.roundRect(-width / 2, -height / 2, width, height, radius);
  g.fill();
  return node;
}

function shade(parent: Node) {
  surface(parent, "shade", 0, 0, W * 3, H * 3, new Color(16, 9, 6, 184)).addComponent(BlockInputEvents);
}

function button(parent: Node, name: string, x: number, y: number, width: number, height: number, press: () => void) {
  const node = uiNode(parent, name, x, y, width, height);
  const g = node.addComponent(Graphics);
  const label = uiLabel(node, "label", "", 0, 0, width - 14, height - 8, 25, CREAM);
  let enabled = false;
  node.on(Node.EventType.TOUCH_END, () => { if (enabled) press(); });
  return {
    node,
    set(text: string, allow: boolean, primary = false) {
      enabled = allow;
      g.clear();
      g.fillColor = allow ? (primary ? BRASS : WOOD) : new Color(212, 188, 150);
      g.roundRect(-width / 2, -height / 2, width, height, 9);
      g.fill();
      label.color = allow && !primary ? CREAM : INK;
      label.string = text;
    },
  };
}

const QUOTA_LABEL = ["", "今日", "本周", "本月"];

export function buildShopPage(parent: Node, actions: Actions) {
  const root = uiNode(parent, "shop_page", 0, 0, W, H);
  root.active = false;
  shade(root);
  const frame = surface(root, "frame", 0, 0, 668, 1104, FRAME, 20);
  const panel = surface(frame, "wood", 0, 0, 658, 1094, WOOD, 17);
  uiLabel(panel, "title", "商城", 0, 484, 280, 70, 43, CREAM);
  button(panel, "close", 263, 484, 108, 62, actions.close).set("关闭", true, true);
  const goodsPanel = surface(panel, "goods", 0, -89, 634, 884, PAPER, 14);

  let state: ViewState;
  let sectionIndex = 0;
  let pageIndex = 0;
  const tabs = Array.from({ length: 4 }, (_, i) => button(panel, `section_${i}`, (i - 1.5) * 157, 398, 149, 62, () => {
    sectionIndex = i;
    pageIndex = 0;
    draw();
  }));
  const funds = uiLabel(goodsPanel, "balance", "", -84, 390, 432, 58, 25, INK);
  funds.horizontalAlign = HorizontalTextAlignment.LEFT;
  const refresh = button(goodsPanel, "refresh", 233, 390, 135, 66, actions.refresh);
  const empty = uiLabel(goodsPanel, "empty", "", 0, 42, 560, 82, 27, MUTED);
  const status = uiLabel(goodsPanel, "status", "", 0, -407, 603, 58, 23, INK);
  const pageNumber = uiLabel(goodsPanel, "page_number", "", 0, -343, 132, 56, 23, MUTED);
  const previous = button(goodsPanel, "previous", -144, -343, 128, 64, () => { --pageIndex; draw(); });
  const next = button(goodsPanel, "next", 144, -343, 128, 64, () => { ++pageIndex; draw(); });

  type ItemTable = Record<string, [name: string, icon: number]>;
  const items = hasFile("tables/items.json") ? loadJson<ItemTable>("tables/items.json").catch(() => ({})) : Promise.resolve({});
  const rows = Array.from({ length: PAGE_SIZE }, (_, i) => {
    const row = uiNode(goodsPanel, `offer_${i}`, 0, 291 - i * 109, 606, 105);
    surface(row, "line", 0, -53, 606, 2, new Color(216, 181, 132));
    const iconSurface = surface(row, "item_frame", -254, 1, 80, 80, new Color(226, 198, 155), 11);
    const icon = uiNode(iconSurface, "icon", 0, 0, 74, 74).addComponent(Sprite);
    icon.sizeMode = Sprite.SizeMode.CUSTOM;
    const name = uiLabel(row, "name", "", -57, 29, 294, 37, 27, INK);
    const price = uiLabel(row, "price", "", -57, -3, 294, 31, 23, INK);
    const quota = uiLabel(row, "quota", "", -57, -32, 294, 29, 21, MUTED);
    name.horizontalAlign = price.horizontalAlign = quota.horizontalAlign = HorizontalTextAlignment.LEFT;
    let itemId = 0;
    let choose = () => {};
    const buy = button(row, "buy", 225, 0, 148, 68, () => choose());
    return {
      row, name, price, quota, buy,
      updateIcon(id: number) {
        if (id === itemId) return;
        itemId = id;
        icon.spriteFrame = null;
        void items.then(table => {
          const def = table[String(id)];
          const path = def && `icons/item/${def[1]}.webp`;
          if (path && hasFile(path)) return spriteFrame(path);
        }).then(sf => {
          if (sf && icon.isValid && itemId === id) icon.spriteFrame = sf;
        }).catch(() => {});
      },
      onBuy(action: () => void) { choose = action; },
    };
  });

  const confirm = uiNode(root, "confirm_order", 0, 0, W, H);
  confirm.active = false;
  shade(confirm);
  const border = surface(confirm, "frame", 0, 0, 564, 518, FRAME, 18);
  const bill = surface(border, "bill", 0, 0, 552, 506, PAPER, 15);
  const title = uiLabel(bill, "title", "", 0, 180, 468, 65, 35, INK);
  const receives = uiLabel(bill, "receives", "", 0, 105, 467, 70, 28, INK);
  const cost = uiLabel(bill, "cost", "", 0, 46, 470, 46, 26, INK);
  const countLabel = uiLabel(bill, "count", "", -8, -49, 112, 66, 29, INK);
  const minus = button(bill, "minus", -125, -49, 78, 65, () => step(-1));
  const plus = button(bill, "plus", 108, -49, 78, 65, () => step(1));
  const max = button(bill, "max", 199, -49, 83, 65, () => {
    if (draft) step(draft.max - draft.count);
  });
  button(bill, "cancel", -121, -165, 211, 73, dismiss).set("取消", true);
  const accept = button(bill, "accept", 121, -165, 211, 73, () => {
    const order = draft;
    dismiss();
    if (order) actions.buy(order.section, order.offer, order.count);
  });
  let draft: { section: ShopSection; offer: ShopOffer; verb: string; count: number; max: number } | undefined;

  function dismiss() {
    draft = undefined;
    confirm.active = false;
  }

  function step(delta: number) {
    if (!draft) return;
    draft.count = Math.min(draft.max, Math.max(1, draft.count + delta));
    const { section, offer, verb, count } = draft;
    title.string = `确认${verb}`;
    receives.string = `${offer.name} × ${shopNumber(offer.bundle * count)}`;
    cost.string = `花费 ${shopNumber(offer.price * count)} ${section.currencyName}`;
    countLabel.string = String(count);
    minus.set("−", count > 1);
    plus.set("+", count < draft.max);
    max.set("最多", count < draft.max);
    accept.set(`确认${verb}`, true, true);
  }

  function draw() {
    const section = state.sections[sectionIndex];
    const canBuy = !state.loading && !state.loadFailed && !state.buying && !state.pending;
    const idle = !state.loading && !state.buying;
    tabs.forEach((tab, i) => {
      const option = state.sections[i];
      tab.node.active = !!option;
      if (option) tab.set(option.name, true, i === sectionIndex);
    });
    const retrying = !!state.pending;
    refresh.set(retrying ? "重试本次" : "刷新", idle, retrying);
    funds.string = section ? `${section.currencyName}余额　${shopNumber(section.balance)}` : "";
    status.string = [state.status, state.loadFailed && section ? "刷新失败，请重试" : ""].filter(Boolean).join("\n");

    const offers = section?.offers ?? [];
    empty.node.active = offers.length === 0;
    if (empty.node.active) {
      empty.string = state.loading ? "正在读取商品…" : state.loadFailed ? "商城读取失败，请刷新重试" :
        retrying ? "请重试本次交易，确认购买结果" : "当前没有可购买的商品";
    }
    const pages = Math.max(1, Math.ceil(offers.length / PAGE_SIZE));
    pageIndex = Math.min(pageIndex, pages - 1);
    previous.node.active = next.node.active = pageNumber.node.active = pages > 1;
    previous.set("上一页", pageIndex > 0);
    next.set("下一页", pageIndex + 1 < pages);
    pageNumber.string = `${pageIndex + 1} / ${pages}`;

    const verb = section?.currencyId === 1 ? "购买" : "兑换";
    rows.forEach((row, i) => {
      const offer = offers[pageIndex * PAGE_SIZE + i];
      row.row.active = !!offer;
      if (!offer) return;
      row.name.string = offer.name;
      row.price.string = `× ${shopNumber(offer.bundle)}　·　${shopNumber(offer.price)} ${section.currencyName}`;
      row.quota.string = offer.period ? `${QUOTA_LABEL[offer.period]}剩余 ${offer.remaining} 份` : "";
      row.updateIcon(offer.itemId);
      const count = shopMaxCount(offer, section);
      const soldOut = offer.period > 0 && offer.remaining === 0;
      row.buy.set(soldOut ? "已购完" : count === 0 ? "余额不足" : verb, canBuy && count > 0, true);
      row.onBuy(() => {
        draft = { section, offer, verb, count: 1, max: count };
        step(0);
        confirm.active = true;
      });
    });
  }

  return {
    root,
    render(value: ViewState) { state = value; draw(); },
    show(on: boolean) { if (!on) dismiss(); root.active = on; },
  };
}

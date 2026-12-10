import { EditBox, HorizontalTextAlignment, Node } from "cc";
import { attempt, type App } from "./app";
import { canvasButton, canvasColors, canvasEdit, canvasModal, canvasScroll, canvasText } from "./canvasui";
import { loadJson } from "./cdn";
import { uiNode, uiItem } from "./moduleui";
import { shopNumber } from "./shoppage";
import { solidSprite } from "./ui";

const MARKET_VIEW = 60722, MARKET_ORDER = 60723;
const POST = 1, BUY = 2, CANCEL = 3;
type MarketTab = 1 | 2 | 3;
type Listing = { id: number; seller: number; sellerName: string; item: number; quantity: number; remaining: number; price: number; status: number };
type Material = { item: number; name: string; available: number; guidePrice: number };
type MarketView = { role?: number; before?: number; listings?: Listing[]; materials?: Material[] };
type Order = { action: number; subject: number; quantity: number; price: number; request_id: string };
type Selection = { action: typeof POST; item: Material } | { action: typeof BUY | typeof CANCEL; listing: Listing };

function integer(text: string) {
  return /^\d+$/.test(text) ? Number(text) : 0;
}

export function peerMarketFeature(app: App) {
  const role = app.session.last.get(10301);
  const key = `h5-peer-market:${role?.srv_id ?? ""}:${role?.rid ?? ""}`;
  let selected: MarketTab = 1, revision = 0, busy = false, issuing = false, selection: Selection | undefined;
  let view: MarketView = {};
  let pending: Order | undefined;
  try {
    const saved = JSON.parse(sessionStorage.getItem(key) ?? "null") as Order | null;
    if (saved && /^[0-9a-f]{32}$/.test(saved.request_id)) pending = saved;
  } catch { /* The active request can stay in memory. */ }

  function remember(order: Order | undefined) {
    pending = order;
    try {
      if (order) sessionStorage.setItem(key, JSON.stringify(order));
      else sessionStorage.removeItem(key);
    } catch { /* The active request can stay in memory. */ }
  }

  const window = app.windows.define("popup", async parent => {
    const items = await loadJson<Record<string, [string, number]>>("tables/items.json");
    const itemName = (id: number) => items[id]?.[0] || `物品 ${id}`;
    const w = canvasModal(parent, "peer_market", 648, 938);
    const host = w.panel;
    canvasText(host, "title", "交易行", -158, 413, 238, 55, 38);
    const balance = canvasText(host, "balance", "", 76, 414, 246, 41, 24, canvasColors.accent, HorizontalTextAlignment.RIGHT);
    canvasButton(host, "close", "关闭", 254, 414, 88, 48, close);
    const tabs = (["在售", "我的挂单", "发布挂单"] as const).map((name, i) => canvasButton(host, `market_tab_${i + 1}`, name,
      (i - 1) * 198, 328, 190, 56, () => changeTab((i + 1) as MarketTab)));
    const hint = canvasText(host, "status", "", 0, 263, 588, 58, 22, canvasColors.muted);
    const list = canvasScroll(host, "market_list", 0, -50, 592, 538);
    canvasButton(host, "refresh", "刷新", -224, -398, 142, 54, () => attempt(app, () => refresh()));
    const more = canvasButton(host, "more", "更多挂单", 224, -398, 144, 54, () => attempt(app, () => refresh(true)));
    const retry = canvasButton(host, "retry", "重试确认", 0, -398, 166, 54, () => attempt(app, settle), true);

    const editor = canvasModal(w.root, "market_editor", 584, 532);
    const edit = editor.panel;
    const title = canvasText(edit, "title", "", 0, 204, 518, 60, 34);
    const detail = canvasText(edit, "detail", "", 0, 132, 518, 66, 25);
    const quantity = canvasEdit(edit, "market_quantity", "数量", -134, 38, 250, 64, { numeric: true, limit: 3 });
    const price = canvasEdit(edit, "market_price", "每件贝里", 134, 38, 250, 64, { numeric: true, limit: 10 });
    const quantityLabel = canvasText(edit, "quantity_label", "数量", -134, 83, 250, 34, 21, canvasColors.muted);
    const priceLabel = canvasText(edit, "price_label", "每件贝里", 134, 83, 250, 34, 21, canvasColors.muted);
    const total = canvasText(edit, "total", "", 0, -70, 518, 62, 24, canvasColors.accent);
    const abort = canvasButton(edit, "cancel", "返回", -139, -172, 244, 58, () => { if (!issuing) editor.show(false); });
    const submit = canvasButton(edit, "confirm", "确认", 139, -172, 244, 58, () => attempt(app, placeOrder), true);
    const totalText = () => {
      const current = selection;
      if (!current) return;
      if (current.action === CANCEL) {
        total.string = `退回 ${shopNumber(current.listing.remaining)} 件到背包`;
      } else {
        const unit = current.action === BUY ? current.listing.price : integer(price.string);
        const kind = current.action === BUY ? "支付" : "全部成交可得";
        total.string = `${kind} ${shopNumber(integer(quantity.string) * unit)} 贝里`;
      }
    };
    for (const field of [quantity, price]) field.node.on(EditBox.EventType.TEXT_CHANGED, totalText);

    function showEditor(current: Selection) {
      if (pending || busy || issuing) return;
      selection = current;
      const isPost = current.action === POST;
      const isBuy = current.action === BUY;
      const name = isPost ? (current.item.name || itemName(current.item.item)) : itemName(current.listing.item);
      title.string = isPost ? "发布挂单" : isBuy ? "购买物品" : "撤回挂单";
      detail.string = isPost ? `${name}　持有 ${shopNumber(current.item.available)} 件` :
        `${name}　${shopNumber(current.listing.price)} 贝里 / 件`;
      quantity.node.active = quantityLabel.node.active = current.action !== CANCEL;
      price.node.active = priceLabel.node.active = isPost;
      quantity.string = "1";
      price.string = isPost ? String(Math.min(current.item.guidePrice, 1_000_000_000)) : "";
      submit.label.string = isPost ? "确认寄售" : isBuy ? "确认购买" : "确认撤回";
      totalText();
      editor.show(true);
    }

    function draw() {
      if (!w.root.activeInHierarchy) return;
      balance.string = `${shopNumber(app.store.assets.coin)} 贝里`;
      tabs.forEach((tab, index) => tab.setEnabled(selected !== index + 1 && !issuing, selected === index + 1));
      retry.node.active = !!pending;
      retry.button.interactable = !issuing;
      more.node.active = !!view.before && !pending;
      more.button.interactable = !busy;
      submit.setEnabled(!issuing);
      abort.setEnabled(!issuing);
      const offset = list.offset();
      list.clear();
      const listings = view.listings ?? [], materials = view.materials ?? [];
      const count = selected === 3 ? materials.length : listings.length;
      hint.string = pending ? "上一笔交易尚待确认。重试会查询同一笔订单。" : busy ? "正在读取交易行…" :
        !count ? (selected === 3 ? "背包暂时没有可寄售的材料" : selected === 2 ? "你还没有挂单" : "当前没有在售挂单") :
          selected === 1 ? "成交后物品直接进入背包" : selected === 2 ? "成交收益直接到账，撤回时退还余量" : "选择材料，填写数量和每件价格";
      list.resize(count * 88);
      list.scrollTo(offset);
      for (let i = 0; i < count; i++) {
        const material = materials[i], listing = listings[i];
        const item = selected === 3 ? material.item : listing.item;
        const row = uiNode(list.content, `market_row_${selected === 3 ? item : listing.id}`, 296, -43 - i * 88, 584, 84);
        solidSprite(row, i % 2 ? canvasColors.paper : canvasColors.panel);
        void uiItem(row, item, 1, -250, 0, 0.47).catch(() => {});
        canvasText(row, "item", itemName(item), -57, 15, 326, 37, 25);
        let status: string;
        if (selected === 3) {
          status = `可寄售 ${shopNumber(material.available)} 件`;
        } else {
          const quantity = shopNumber(listing.quantity), remaining = shopNumber(listing.remaining);
          const count = listing.status === 3 ? `退回 ${remaining} 件` :
            listing.status === 2 ? `成交 ${quantity} 件` : `剩余 ${remaining} / ${quantity} 件`;
          status = `${shopNumber(listing.price)} 贝里 / 件 · ${count}`;
        }
        canvasText(row, "quote", status, -57, -18, 326, 37, 20, canvasColors.muted);
        const mine = selected === 2 || listing?.seller === view.role;
        const action = selected === 3 ? "寄售" : listing.status === 2 ? "已售完" : listing.status === 3 ? "已撤回" : mine ? "撤回" : "购买";
        const button = canvasButton(row, "action", action, 217, 0, 120, 51, () => {
          if (list.moved() > 12) return;
          if (selected === 3) showEditor({ action: POST, item: material });
          else showEditor({ action: mine ? CANCEL : BUY, listing });
        }, action === "购买" || action === "寄售");
        button.setEnabled(!busy && !pending && (selected === 3 || listing.status === 1));
      }
    }

    w.root.once(Node.EventType.NODE_DESTROYED, app.store.watch("assets", () => {
      if (w.root.activeInHierarchy) balance.string = `${shopNumber(app.store.assets.coin)} 贝里`;
    }));
    return { ...w, draw, editor, quantity, price, resetScroll: () => list.scrollTo(0) };
  }, w => { w.editor.show(false); w.show(false); });

  function changeTab(tab: MarketTab) {
    if (issuing) return;
    selected = tab;
    view = {};
    window.ready()?.resetScroll();
    attempt(app, () => refresh());
  }

  async function refresh(append = false) {
    const w = window.ready();
    if (!w?.root.activeInHierarchy || issuing || (append && (busy || !view.before))) return;
    const mine = ++revision, tab = selected;
    busy = true;
    w.draw();
    try {
      await app.ensureConnected();
      const reply = await app.session.request(MARKET_VIEW, { view: tab, before: append ? view.before! : 0 }, MARKET_VIEW);
      if (mine !== revision) return;
      if (Number(reply.code) !== 1) throw new Error(String(reply.msg || "交易行读取失败"));
      const result = JSON.parse(String(reply.data)) as MarketView;
      if (append) result.listings = [...(view.listings ?? []), ...(result.listings ?? [])];
      view = result;
    } finally {
      if (mine === revision) { busy = false; w.draw(); }
    }
  }

  async function placeOrder() {
    const w = window.ready(), current = selection;
    if (!w || !current || issuing || pending) return;
    const n = integer(w.quantity.string);
    const unit = current.action === POST ? integer(w.price.string) : current.listing.price;
    if (current.action !== CANCEL) {
      const max = current.action === POST ? current.item.available : current.listing.remaining;
      if (n < 1 || n > Math.min(999, max) || unit < 1 || unit > 1_000_000_000) {
        app.toast("请输入有效的数量和单价");
        return;
      }
    }
    const id = Array.from(crypto.getRandomValues(new Uint8Array(16)), b => b.toString(16).padStart(2, "0")).join("");
    remember({ action: current.action, subject: current.action === POST ? current.item.item : current.listing.id,
      quantity: current.action === CANCEL ? 0 : n, price: current.action === CANCEL ? 0 : unit, request_id: id });
    await settle();
  }

  async function settle() {
    const order = pending, w = window.ready();
    if (!order || !w?.root.activeInHierarchy || issuing) return;
    issuing = true;
    w.draw();
    try {
      await app.ensureConnected();
      const reply = await app.session.request(MARKET_ORDER, order, MARKET_ORDER);
      remember(undefined);
      w.editor.show(false);
      if (Number(reply.code) !== 1) {
        app.toast(String(reply.msg || "交易未完成"));
      } else {
        app.toast(order.action === POST ? "挂单已发布" : order.action === BUY ? "购买成功，物品已到账" : "挂单已撤回");
        if (order.action === POST) selected = 2;
      }
    } catch {
      w.editor.show(false);
      app.toast("交易结果待确认，点重试确认");
    } finally {
      issuing = false;
      w.draw();
    }
    if (!pending) await refresh();
  }

  async function open() {
    const mine = ++revision;
    const w = await window.front();
    if (mine !== revision) return;
    w.show(true);
    await refresh();
  }

  function close() {
    revision++;
    busy = false;
    selection = undefined;
    window.hide();
  }

  return { open, close };
}

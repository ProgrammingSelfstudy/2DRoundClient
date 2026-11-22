import { App } from "./app";
import { buildShopPage, shopNumber } from "./shoppage";
import {
  buyShop, createShopOrder, readShopCatalog, SHOP_CATALOG,
  type ShopOffer, type ShopOrder, type ShopSection,
} from "./shared/shop";

export function shopFeature(app: App) {
  const role = app.session.last.get(10301);
  const storageKey = role?.rid && role.srv_id ? `h5-shop:${role.srv_id}:${role.rid}` : "";
  let sections: ShopSection[] = [];
  let pending = loadPending();
  let status = pending ? pendingText(pending) : "";
  let loading = false;
  let loadFailed = false;
  let buying = false;

  const page = app.windows.define("popup", async parent => buildShopPage(parent, {
    close: () => page.hide(),
    refresh: () => { if (pending) void settle(); else void refresh(); },
    buy: submit,
  }), w => w.show(false));

  function loadPending(): ShopOrder | undefined {
    if (!storageKey) return;
    try {
      const order = JSON.parse(sessionStorage.getItem(storageKey) || "null") as ShopOrder | null;
      if (order && order.offer && /^[0-9a-f]{32}$/.test(order.requestID)) return order;
    } catch {
      // The order can still be kept in memory when browser storage is unavailable.
    }
  }

  function remember(order: ShopOrder | undefined, previousID: string) {
    pending = order;
    if (!storageKey) return;
    try {
      if (order) sessionStorage.setItem(storageKey, JSON.stringify(order));
      else if (loadPending()?.requestID === previousID) sessionStorage.removeItem(storageKey);
    } catch {
      // Keep the active request in memory.
    }
  }

  function pendingText(order: ShopOrder) {
    const cost = shopNumber(order.offer.price * order.count);
    return `待确认　${order.offer.name} × ${shopNumber(order.offer.bundle * order.count)} · ${cost} ${order.currencyName}`;
  }

  function paint() {
    const w = page.ready();
    if (w?.root.isValid && w.root.active) {
      w.render({ sections, loading, loadFailed, buying, pending: !!pending, status });
    }
  }

  async function refresh() {
    if (loading || buying) return;
    loading = true;
    loadFailed = false;
    paint();
    try {
      await app.ensureConnected();
      sections = readShopCatalog(await app.session.request(SHOP_CATALOG, {}, SHOP_CATALOG));
    } catch {
      loadFailed = true;
    } finally {
      loading = false;
      paint();
    }
  }

  function submit(section: ShopSection, offer: ShopOffer, count: number) {
    if (pending || loading || buying || loadFailed || !sections.includes(section)) return;
    const order = createShopOrder(section, offer, count);
    if (!order) return;
    remember(order, "");
    void settle();
  }

  async function settle() {
    const order = pending;
    if (!order || loading || buying) return;
    buying = true;
    status = "正在确认交易…";
    paint();
    try {
      await app.ensureConnected();
      const result = await buyShop(app.session, order);
      remember(undefined, order.requestID);
      status = result.ok === true
        ? `已扣 ${shopNumber(result.cost)} ${order.currencyName}，已到账 ${order.offer.name} × ${shopNumber(result.amount)}`
        : result.message;
    } catch {
      status = pendingText(order);
    } finally {
      buying = false;
    }
    if (!pending && page.ready()?.root.active) await refresh();
    else paint();
  }

  async function open() {
    const w = await page.front();
    if (!w.root.isValid || w.root.active) return;
    w.show(true);
    paint();
    if (!pending) await refresh();
  }

  return { open };
}

import { App } from "./app";
import { buildShopPage, shopNumber } from "./shoppage";
import {
  buyShop, createShopOrder, readShopCatalog, SHOP_CATALOG,
  type ShopOffer, type ShopOrder, type ShopSection,
} from "./shared/shop";

export function shopFeature(app: App, openMarket: () => void) {
  const role = app.session.last.get(10301);
  const storageKey = role?.rid && role.srv_id ? `h5-shop:${role.srv_id}:${role.rid}` : "";
  let sections: ShopSection[] = [];
  let pending = loadPending();
  let loading = false;
  let loadFailed = false;
  let buying = false;
  let opening = 0;

  const page = app.windows.define("popup", async parent => buildShopPage(parent, {
    close,
    openMarket,
    refresh: () => { if (pending) void settle(); else void refresh(); },
    buy: submit,
    notice,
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
    if (w?.root.isValid && w.root.activeInHierarchy) {
      w.render({ sections, loading, loadFailed, buying, pending: !!pending });
    }
  }

  function notice(text: string) {
    if (page.ready()?.root.activeInHierarchy) app.toast(text);
  }

  async function refresh() {
    if (loading || buying) return;
    loading = true;
    loadFailed = false;
    paint();
    try {
      await app.ensureConnected();
      sections = readShopCatalog(await app.session.request(SHOP_CATALOG, {}, SHOP_CATALOG));
    } catch (error) {
      loadFailed = true;
      notice((error as Error).message || "商城读取失败，请刷新重试");
    } finally {
      loading = false;
      paint();
    }
  }

  function submit(section: ShopSection, offer: ShopOffer, count: number) {
    if (pending || loading || buying || loadFailed || !sections.includes(section) || !section.offers.includes(offer)) return;
    const order = createShopOrder(section, offer, count);
    if (!order) return;
    remember(order, "");
    void settle();
  }

  async function settle() {
    const order = pending;
    if (!order || loading || buying) return;
    buying = true;
    paint();
    try {
      await app.ensureConnected();
      const result = await buyShop(app.session, order);
      remember(undefined, order.requestID);
      notice(result.ok === true
        ? `已扣 ${shopNumber(result.cost)} ${order.currencyName}，已到账 ${order.offer.name} × ${shopNumber(result.amount)}`
        : result.message);
    } catch {
      notice(pendingText(order));
    } finally {
      buying = false;
    }
    if (!pending && page.ready()?.root.activeInHierarchy) await refresh();
    else paint();
  }

  async function open(target?: "arena" | "prestige") {
    const request = ++opening;
    const w = await page.front();
    if (request !== opening || !w.root.isValid) return;
    const alreadyOpen = w.root.active;
    if (!alreadyOpen) w.show(true);
    if (target === "arena") w.arenaPoints();
    if (target === "prestige") w.prestige();
    if (alreadyOpen) return;
    paint();
    if (pending) notice(pendingText(pending));
    await refresh();
  }

  function close() {
    opening++;
    page.hide();
  }

  return { open: () => open(), openArena: () => open("arena"), openPrestige: () => open("prestige"), close };
}

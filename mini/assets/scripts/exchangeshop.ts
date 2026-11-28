import { Node } from "cc";
import { attempt, type App } from "./app";
import { loadJson } from "./cdn";
import { itemName, loadInventoryArt, type InventoryArt } from "./inventorydialog";
import type { ShopOffer, ShopSection } from "./shared/shop";
import { shopMaxCount } from "./shared/shop";
import type { Msg } from "./shared/proto/codec";
import { buildExpeditionShopPage, buildLadderShopPage } from "./shoppage";

export const LADDER_SHOP_TABLE = "tables/ladder_shop.json";

interface ExchangeShelf {
  name: string;
  goods: { id: number; itemId: number; bundle: number; price: number; day: number; week: number; month: number }[];
}

function readShelf(shelf: ExchangeShelf, reply: Msg, art: InventoryArt, currencyId: number, balance: number): ShopSection {
  if (Number(reply.code) !== 1) throw new Error(String(reply.msg || "无法读取商城"));
  const bought = new Map((reply.item_list as Msg[]).map(row => [Number(row.item_id),
    Number((row.ext as Msg[]).find(ext => Number(ext.key) === 1)?.val ?? 0)]));
  const offers = shelf.goods.flatMap(good => {
    const { id, itemId, bundle, price, day, week, month } = good;
    // The item table's grade is the star count for hero cards and fragments.
    const grade = art.art.items[itemId]?.[3] ?? 0;
    if (grade > 0 && grade < 5 && art.items[itemId]?.[4] === 3) return [];
    const period = day ? 1 : week ? 2 : month ? 3 : 0;
    const remaining = Math.max(0, (day || week || month) - (bought.get(id) ?? 0));
    return [{ id, itemId, name: itemName(art.items, itemId), bundle, price, period, remaining }];
  });
  return { name: shelf.name, currencyId, currencyName: itemName(art.items, currencyId), balance: BigInt(balance), offers };
}

export function expeditionShopFeature(app: App) {
  return exchangeShop(app, 8, 25, "tables/expedition_shop_ui.json", () => app.store.assets.expeditionMedal, buildExpeditionShopPage);
}

export function ladderShopFeature(app: App, clock: () => number) {
  // Unix time zero was a Thursday. Quotas change on Monday at 00:00 in UTC+8.
  const week = () => Math.floor((clock() + 8 * 3600 + 3 * 86400) / (7 * 86400));
  return exchangeShop(app, 30, 21, LADDER_SHOP_TABLE, () => app.store.assets.ladderPoints, buildLadderShopPage, week);
}

function exchangeShop(app: App, type: number, currencyId: number, table: string, wallet: () => number,
  build: typeof buildExpeditionShopPage, period?: () => number) {
  const { session, store, windows } = app;
  let visit = 0, buying = false, loading = false, loadFailed = false;
  let section: ShopSection | undefined;
  let shelf: ExchangeShelf, art: InventoryArt, loadedPeriod: number | undefined;
  const page = windows.define("popup", parent => build(parent, {
    close,
    refresh: () => attempt(app, refresh),
    buy: (selected, offer, count) => attempt(app, () => buy(selected, offer, count)),
    notice: message => app.toast(message),
  }), w => w.show(false));

  const alive = (at: number) => at === visit && !!page.ready()?.root.activeInHierarchy;
  const unwatch = store.watch("assets", paint);
  windows.layer("popup").once(Node.EventType.NODE_DESTROYED, unwatch);

  function paint() {
    const w = page.ready();
    if (!w?.root.activeInHierarchy) return;
    if (section) section.balance = BigInt(wallet());
    w.render({ sections: section ? [section] : [], loading, loadFailed, buying, pending: false });
  }

  async function refresh() {
    const at = visit;
    if (!alive(at) || buying || loading) return;
    loading = true;
    loadFailed = false;
    paint();
    try {
      await app.ensureConnected();
      if (!alive(at)) return;
      const stamp = period?.();
      const { msg } = await session.requestAny(13401, { type }, [13401], (_, reply) => Number(reply.type) === type);
      if (alive(at)) {
        section = readShelf(shelf, msg, art, currencyId, wallet());
        loadedPeriod = stamp;
      }
    } catch (err) {
      if (alive(at)) { section = undefined; loadFailed = true; app.toast((err as Error).message); }
    } finally {
      if (at === visit) { loading = false; paint(); }
    }
  }

  async function buy(selected: ShopSection, offer: ShopOffer, count: number) {
    const at = visit;
    if (!alive(at) || selected !== section || buying || loading || loadFailed) return;
    buying = true;
    paint();
    try {
      await app.ensureConnected();
      if (!alive(at)) return;
      if (period?.() !== loadedPeriod) { app.toast("兑换次数已更新，请重新选择"); return; }
      selected.balance = BigInt(wallet());
      if (!Number.isInteger(count) || count < 1 || count > Math.min(20, shopMaxCount(offer, selected))) {
        app.toast(`${selected.currencyName}不足或已达购买上限`);
        return;
      }
      const { msg } = await session.requestAny(13402, { eid: offer.id, num: count }, [13402],
        (_, reply) => Number(reply.eid) === offer.id && Number(reply.type) === type);
      if (alive(at)) app.toast(String(msg.msg || (Number(msg.code) === 1 ? `兑换成功，获得${offer.name} ×${offer.bundle * count}` : "兑换失败")));
    } catch {
      if (alive(at)) app.toast("未收到兑换回执，请核对余额和购买次数");
    } finally {
      buying = false;
      // This original command has no request ID. Reload the shelf after a lost reply without resending the order.
      await refresh();
    }
  }

  async function open() {
    const at = ++visit;
    const [w, config, inventory] = await Promise.all([
      page.front(), loadJson<ExchangeShelf>(table), loadInventoryArt(),
    ]);
    if (at !== visit || !w.root.isValid) return;
    shelf = config;
    art = inventory;
    section = undefined;
    loading = loadFailed = false;
    w.show(true);
    paint();
    await refresh();
  }

  function close() {
    visit++;
    loading = false;
    page.hide();
  }

  function tick() {
    if (section && !loadFailed && alive(visit) && period?.() !== loadedPeriod) attempt(app, refresh);
  }
  return { open, close, tick };
}

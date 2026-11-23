import { Node } from "cc";
import { attempt, type App } from "./app";
import { loadJson } from "./cdn";
import { itemName, loadInventoryArt, type InventoryArt } from "./inventorydialog";
import type { ShopOffer, ShopSection } from "./shared/shop";
import { shopMaxCount } from "./shared/shop";
import type { Msg } from "./shared/proto/codec";
import { buildExpeditionShopPage } from "./shoppage";

const SHOP_TYPE = 8, MEDAL = 25;

interface ExpeditionShelf {
  name: string;
  goods: { id: number; itemId: number; bundle: number; price: number; day: number; week: number; month: number }[];
}

function readShelf(shelf: ExpeditionShelf, reply: Msg, art: InventoryArt, balance: number): ShopSection {
  if (Number(reply.code) !== 1) throw new Error(String(reply.msg || "无法读取远征商城"));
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
  return { name: shelf.name, currencyId: MEDAL, currencyName: itemName(art.items, MEDAL), balance: BigInt(balance), offers };
}

export function expeditionShopFeature(app: App) {
  const { session, store, windows } = app;
  let visit = 0, buying = false, loading = false, loadFailed = false;
  let section: ShopSection | undefined;
  let shelf: ExpeditionShelf, art: InventoryArt;
  const page = windows.define("popup", parent => buildExpeditionShopPage(parent, {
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
    if (section) section.balance = BigInt(store.assets.expeditionMedal);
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
      const { msg } = await session.requestAny(13401, { type: SHOP_TYPE }, [13401], (_, reply) => Number(reply.type) === SHOP_TYPE);
      if (alive(at)) section = readShelf(shelf, msg, art, store.assets.expeditionMedal);
    } catch (err) {
      if (alive(at)) { loadFailed = true; app.toast((err as Error).message); }
    } finally {
      if (at === visit) { loading = false; paint(); }
    }
  }

  async function buy(selected: ShopSection, offer: ShopOffer, count: number) {
    const at = visit;
    if (!alive(at) || selected !== section || buying || loading || loadFailed) return;
    if (count < 1 || count > Math.min(20, shopMaxCount(offer, selected))) {
      app.toast("征战勋章不足或已达购买上限");
      return;
    }
    buying = true;
    paint();
    try {
      await app.ensureConnected();
      if (!alive(at)) return;
      const { msg } = await session.requestAny(13402, { eid: offer.id, num: count }, [13402],
        (_, reply) => Number(reply.eid) === offer.id);
      if (alive(at)) app.toast(String(msg.msg || (Number(msg.code) === 1 ? "兑换成功" : "兑换失败")));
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
      page.front(), loadJson<ExpeditionShelf>("tables/expedition_shop_ui.json"), loadInventoryArt(),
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

  return { open, close };
}

import { Color, Node } from "cc";
import { adventureSpine } from "./adventurepage";
import { attempt, type App } from "./app";
import { hasFile, spriteFrame } from "./cdn";
import { dungeonLayout, dungeonScroll, dungeonTap, dungeonText, dungeonWindow, fitDungeonBackground } from "./dungeonwidgets";
import { buildGoodsCell, itemIcon, itemName, loadInventoryArt, place, type InventoryArt } from "./inventorydialog";
import { uiImage, uiLabel } from "./moduleui";
import { buildShopBuyDialog, shopNumber } from "./shoppage";
import type { Msg } from "./shared/proto/codec";
import type { ShopOffer, ShopSection } from "./shared/shop";
import { rows } from "./treasuredata";
import { setRawSprite, solidSprite } from "./ui";

const TYPE = 16, POINTS = 18, REFRESH_COST = 50;
const windowName = "mall/score_shop_window";

async function buildShelf(parent: Node, art: InventoryArt, choose: (i: number) => void, refresh: () => void, close: () => void) {
  const { root, byName } = await dungeonWindow(parent, windowName, true, undefined, ["tips_btn", "add_btn"]);
  const get = (key: string) => byName.get(key)!;
  const background = get("background");
  solidSprite(background, new Color(40, 25, 20));
  fitDungeonBackground(root, background);
  adventureSpine(get("titleImage"), "E24129", "action", 0, 0);
  const tab = await dungeonLayout(get("btn_list"), "mall/score_shop_btn", ["tab_tips", "red_num", "unselect_bg"]);
  place(tab.root, 5, 0);
  tab.byName.get("select_bg")!.active = true;
  dungeonText(tab.byName.get("title")!, "探宝");
  const priceIcon = await spriteFrame(itemIcon(art.items, POINTS));
  setRawSprite(get("item_sp"), priceIcon);
  dungeonTap(get("close_btn"), close);
  const reset = get("reset_btn");
  dungeonTap(reset, refresh);
  const refreshText = uiLabel(reset, "refresh_cost", "50积分刷新", 0, 0, 158, 45, 24, Color.WHITE);
  refreshText.enableOutline = true;
  refreshText.outlineWidth = 2;
  const clock = uiLabel(get("Image_4"), "reset_time", "", 0, 0, 276, 30, 20, Color.WHITE);
  place(clock.node, 141, 13);
  const status = uiLabel(get("top_panel"), "shop_status", "", 0, 0, 460, 48, 25, Color.WHITE);
  place(status.node, 360, 560);
  const scroll = dungeonScroll(get("item_list"));
  for (let row = 0; row < 3; row++) {
    await uiImage(scroll.content, "shelf_board", "", "bg/mall/skin_bg_3.webp", 342, -234 - row * 276, 684, 49);
  }
  const cells = await Promise.all(Array.from({ length: 8 }, async (_, i) => {
    const cell = await dungeonLayout(scroll.content, "mall/score_shop_item", ["need_icon", "need_label"]);
    cell.root.name = "treasure_offer_" + (i + 1);
    cell.root.setPosition(30 + (i % 3) * 215, -251 - Math.floor(i / 3) * 276, 0);
    const box = cell.byName.get("container")!;
    const item = await buildGoodsCell(box, art, .9);
    item.move(97.5, 143);
    const limit = uiLabel(box, "limit_count", "", 0, 0, 177, 28, 19, new Color(57, 76, 32));
    place(limit.node, 97.5, 70);
    setRawSprite(cell.byName.get("coin")!, priceIcon);
    const sold = cell.byName.get("got_shadow")!;
    sold.setSiblingIndex(box.children.length - 1);
    dungeonTap(box, () => choose(i));
    return (offer?: ShopOffer) => {
      cell.root.active = !!offer;
      if (!offer) return;
      dungeonText(cell.byName.get("name_txt")!, offer.name, 181);
      dungeonText(cell.byName.get("price")!, shopNumber(offer.price), 100);
      item.show({ id: 0, base_id: offer.itemId, quantity: offer.bundle }, { count: true });
      limit.string = "限购 " + (offer.remaining ? "0/1" : "1/1");
      sold.active = offer.remaining === 0;
    };
  }));
  scroll.resize(15 + 2 * 276 + 236);
  return {
    root,
    balance(n: number) { dungeonText(get("count_txt"), shopNumber(n), 94); },
    tick(left: number) {
      const time = [Math.floor(left / 3600), Math.floor(left / 60) % 60, left % 60].map(v => String(v).padStart(2, "0")).join(":");
      clock.string = left > 0 ? "免费刷新 " + time : "";
    },
    show(section: ShopSection | undefined, message = "") {
      status.string = message;
      status.node.active = !!message;
      refreshText.string = section ? REFRESH_COST + "积分刷新" : message === "正在读取商品…" ? "" : "重新读取";
      cells.forEach((paint, i) => paint(section?.offers[i]));
      scroll.scrollTo(0);
    },
  };
}

interface Visit { section?: ShopSection; expires: number; busy: boolean }

export function treasureShopFeature(app: App) {
  const { windows, store, session } = app;
  let visit: Visit | undefined;
  let timer: ReturnType<typeof setInterval> | undefined;
  const now = () => Math.floor(Date.now() / 1000) + offset;
  let offset = 0;
  const sync = (msg?: Msg) => { if (Number(msg?.time) > 0) offset = Number(msg!.time) - Math.floor(Date.now() / 1000); };
  sync(session.last.get(1169));
  const offClock = session.on(1169, sync);
  const wallet = () => store.assets.treasurePoints;
  const page = windows.define("popup", async parent => buildShelf(parent, await loadInventoryArt(), index => attempt(app, () => choose(index)),
    () => attempt(app, refresh), close), w => { w.root.active = false; });
  const confirm = windows.define("popup", async parent => {
    const art = await loadInventoryArt();
    const coin = await spriteFrame(itemIcon(art.items, POINTS));
    return buildShopBuyDialog(parent, art, new Map([[POINTS, coin]]), { buy: (section, offer) => attempt(app, () => buy(section, offer)) });
  }, w => w.dismiss());
  const unwatch = store.watch("assets", () => {
    if (visit) page.ready()?.balance(wallet());
  });
  windows.layer("popup").once(Node.EventType.NODE_DESTROYED, () => { close(); unwatch(); offClock(); });

  const request = async (cmd: number, body: Msg = {}, order?: number) => {
    const { msg } = await session.requestAny(cmd, { type: TYPE, ...body }, [cmd],
      (_, m) => Number(m.type) === TYPE && (order === undefined || Number(m.order) === order));
    if (Number(msg.code) !== 1) throw new Error(String(msg.msg || "读取探宝商城失败"));
    return msg;
  };
  function close() {
    visit = undefined;
    if (timer !== undefined) clearInterval(timer);
    timer = undefined;
    confirm.hide(); page.hide();
  }
  function tick() {
    const v = visit;
    if (!v?.section) return;
    const left = Math.max(0, v.expires - now());
    page.ready()?.tick(left);
    if (left === 0 && !v.busy) { confirm.hide(); attempt(app, () => read(v)); }
  }
  async function read(v: Visit, command = 13403) {
    if (visit !== v || v.busy) return;
    v.busy = true;
    try {
      const [msg, art] = await Promise.all([request(command), loadInventoryArt()]);
      if (visit !== v) return;
      const offers = rows(msg.item_list).map(g => ({
        id: Number(g.order), itemId: Number(g.item_id), name: itemName(art.items, Number(g.item_id)), bundle: Number(g.item_num),
        price: Number(g.price), period: 0, remaining: Math.max(0, Number(g.limit_count) - Number(g.has_buy)),
      })).sort((a, b) => a.id - b.id);
      v.expires = Number(msg.refresh_time);
      v.section = { offers, name: "探宝商城", currencyId: POINTS, currencyName: "探宝积分", balance: BigInt(wallet()) };
      page.ready()?.show(v.section, offers.length ? "" : "本轮暂无商品");
      page.ready()?.balance(wallet());
      tick();
    } catch (err) {
      if (visit === v) {
        v.section = undefined;
        page.ready()?.show(undefined, "货架未更新，点击重新读取");
        app.toast((err as Error).message);
      }
    } finally { v.busy = false; }
  }
  async function refresh() {
    const v = visit;
    if (!v || v.busy) return;
    if (!v.section || now() >= v.expires) { await read(v); return; }
    if (wallet() < REFRESH_COST) { app.toast("探宝积分不足"); return; }
    await read(v, 13405);
  }
  async function choose(index: number) {
    const v = visit, section = v?.section, offer = section?.offers[index];
    if (!v || v.busy || !section || !offer) return;
    if (now() >= v.expires) { await read(v); return; }
    if (offer.remaining < 1) { app.toast("本轮已兑换"); return; }
    if (wallet() < offer.price) { app.toast("探宝积分不足"); return; }
    const dialog = await confirm.front();
    if (v === visit && section === v.section && !v.busy) dialog.open(section, offer, 1);
  }
  async function buy(section: ShopSection, offer: ShopOffer) {
    const v = visit;
    if (!v || v.busy || section !== v.section || !offer.remaining) return;
    if (now() >= v.expires) { await read(v); return; }
    if (wallet() < offer.price) { app.toast("探宝积分不足"); return; }
    v.busy = true;
    try {
      await request(13407, { order: offer.id, buy_type: 1, num: 1 }, offer.id);
      if (visit === v) app.toast("兑换成功，获得" + offer.name + " ×" + offer.bundle);
    } catch (err) {
      if (visit === v) app.toast((err as Error).message);
    } finally { v.busy = false; }
    if (visit === v) await read(v);
  }
  async function open() {
    if (!hasFile("layouts/" + windowName + ".json")) { app.toast("当前资源包尚未开放探宝商城"); return; }
    close();
    const v: Visit = { expires: 0, busy: false };
    visit = v;
    const pageView = await page.front();
    if (visit !== v) return;
    pageView.root.active = true;
    pageView.show(undefined, "正在读取商品…"); pageView.balance(wallet()); pageView.tick(0);
    timer = setInterval(tick, 1000);
    await read(v);
  }
  return { open, close };
}

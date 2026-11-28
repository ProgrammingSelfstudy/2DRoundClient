// 酒吧柜台 (the city's tavern, bid 10): the original's VarietyStoreWindows (mall/varietystore_window), the random shop
// MallConst.MallType.VarietyShop (type 4). 13403 lists the goods, 13405 deals a new list (free first, then 20 diamonds),
// 13407 buys one; every good can be bought once (VarietyStoreItem.setData sets limit_count 1). Opens after stage 10020
// (city_data 酒吧柜台 "2关解锁").
import { Color, HorizontalTextAlignment, Label, Node, RichText, Sprite } from "cc";
import { attempt, type App } from "./app";
import { hasFile } from "./cdn";
import { H, W } from "./design";
import { buildDungeonConfirm } from "./dungeonresults";
import { dungeonLayout, dungeonScroll, dungeonTap, dungeonText, dungeonWindow, fitDungeonBackground, rewardCell } from "./dungeonwidgets";
import { adventureImage } from "./adventurepage";
import { itemIcon, itemName, loadInventoryArt, place, sizeOf } from "./inventorydialog";
import { moneyText } from "./money";
import { uiLabel, uiNode } from "./moduleui";
import type { Msg } from "./shared/proto/codec";
import { blockInput, solidSprite } from "./ui";

export const VARIETY_LAYOUT = "layouts/mall/varietystore_window.json";
export const VARIETY_STAGE = 10020;
const VARIETY = 4; // MallConst.MallType.VarietyShop
// exchange_data: data_shop_exchage_cost maximum_number / max_free_times, data_shop_list[4].cost_list
const MAX_REFRESH = 100, MAX_FREE = 5, REFRESH_COST: [number, number] = [3, 20];

const rows = (value: unknown): Msg[] => Array.isArray(value) ? value as Msg[] : [];
const clock = (seconds: number) => {
  const s = Math.max(0, Math.floor(seconds));
  return `${Math.floor(s / 3600)}:${String(Math.floor(s % 3600 / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;
};

async function buildVarietyPage(parent: Node, actions: { close(): void; refresh(): void; buy(good: Msg): void }) {
  const { root, byName } = await dungeonWindow(parent, "mall/varietystore_window", false);
  root.name = "variety_store_window";
  root.active = true;
  // WinType.Full: an opaque base under the original's background
  const shade = uiNode(root, "variety_backdrop", W / 2, H / 2, W * 3, H * 3);
  shade.setSiblingIndex(0);
  solidSprite(shade, Color.BLACK);
  blockInput(shade, W * 3, H * 3);
  const at = (name: string) => byName.get(name)!;
  void adventureImage(at("background"), "bg/bigbg_72.webp", false);
  fitDungeonBackground(root, at("background")); // setScale(display.getMaxScale()): no bare edge on a taller screen
  const art = await loadInventoryArt();
  const refreshLabel = at("refresh_label").getComponent(Label)!;
  const timeLabel = at("time_label").getComponent(Label)!;
  timeLabel.string = "0:00:00";
  // createRichLabel(26) in the refresh button at (82, 30): 刷新(n/5) or <diamond> 20 刷新
  const button = at("refresh_btn");
  const buttonText = uiNode(button, "refresh_text", 0, 0, 0, 34);
  place(buttonText, 82, 30);
  const rich = buttonText.addComponent(RichText);
  rich.handleTouchEvent = false;
  rich.fontSize = 26;
  rich.fontColor = Color.WHITE;
  const costIcon = uiNode(button, "refresh_cost", 0, 0, 30, 30);
  place(costIcon, 40, 30);
  void adventureImage(costIcon, itemIcon(art.items, REFRESH_COST[0]), false);
  dungeonTap(at("close_btn"), actions.close);
  dungeonTap(button, actions.refresh);

  // CommonScrollViewLayout: three columns of 158 × 214, 20 from the left, 38 and 85 apart, 30 from the top
  // the original's scroll view starts 40 below item_list and is 50 taller
  const list = at("item_list");
  const box = sizeOf(list);
  box.setContentSize(box.width, box.height + 50);
  list.setPosition(list.position.x, list.position.y - 40, 0);
  const scroll = dungeonScroll(list);
  let ends = 0;
  const tick = () => { timeLabel.string = ends > 0 ? clock(ends - Date.now() / 1000) : "0:00:00"; };
  const timer = setInterval(() => { if (!root.isValid || !root.activeInHierarchy) return; tick(); }, 1000);
  root.once(Node.EventType.NODE_DESTROYED, () => clearInterval(timer));

  return {
    root,
    async show(msg: Msg, now: number) {
      const count = Number(msg.count), free = Number(msg.free_count);
      refreshLabel.string = `刷新次数:${count}/${MAX_REFRESH}`;
      costIcon.active = free <= 0;
      rich.string = free > 0 ? `<outline color=#294a15 width=2>刷新(${free}/${MAX_FREE})</outline>`
        : `<outline color=#294a15 width=2>   ${REFRESH_COST[1]} 刷新</outline>`;
      const refreshAt = Number(msg.refresh_time);
      ends = refreshAt > 0 ? Date.now() / 1000 + (refreshAt - now) : 0;
      tick();
      scroll.content.removeAllChildren();
      const goods = rows(msg.item_list);
      for (let i = 0; i < goods.length; i++) {
        const good = goods[i];
        const built = await dungeonLayout(scroll.content, "mall/varietystore_item");
        const col = i % 3, row = Math.floor(i / 3);
        built.root.setPosition(20 + col * (158 + 38), -(30 + row * (214 + 85) + 214), 0);
        built.root.name = `variety_good_${i + 1}`;
        const box = built.byName.get("container")!;
        box.name = `buy_btn_${i + 1}`;
        await rewardCell(box, art, [Number(good.item_id), Number(good.item_num)], 79, 150, 1);
        const sale = Number(good.discount) > 0;
        built.byName.get("image_zhe")!.active = sale;
        if (sale) dungeonText(built.byName.get("zhe_label")!, `${Number(good.discount_type)}折`, 50);
        const price = sale ? Number(good.discount) : Number(good.price);
        const tag = uiNode(box, "price", 0, 0, 0, 0);
        place(tag, 79, 30);
        const icon = uiNode(tag, "icon", 0, 0, 30, 30);
        void adventureImage(icon, itemIcon(art.items, Number(good.pay_type)), false);
        const text = uiLabel(tag, "value", moneyText(price), 0, 0, 120, 30, 26, new Color(71, 44, 30));
        text.overflow = Label.Overflow.NONE;
        text.horizontalAlign = HorizontalTextAlignment.LEFT;
        sizeOf(text.node).setAnchorPoint(0, 0.5);
        text.updateRenderData(true);
        const width = 34 + sizeOf(text.node).width;
        icon.setPosition(-width / 2 + 15, 0, 0);
        text.node.setPosition(-width / 2 + 34, 0, 0);
        const sold = Number(good.has_buy) >= 1;
        built.byName.get("image_buy")!.active = sold;
        if (sold) box.getComponentsInChildren(Sprite).forEach(sprite => { if (sprite.node.name !== "image_buy") sprite.grayscale = true; });
        else dungeonTap(box, () => actions.buy(good));
      }
      scroll.resize(Math.ceil(goods.length / 3) * (214 + 85) + 30);
    },
  };
}

export function varietyFeature(app: App) {
  const { windows, session, store } = app;
  const request = (command: number, body: Msg = {}) => session.request(command, body, command);
  const tap = (task: () => Promise<unknown>) => attempt(app, task);
  let serial = 0;
  const page = windows.define("popup", parent => buildVarietyPage(parent, {
    close,
    refresh: () => tap(refresh),
    buy: good => tap(() => buy(good)),
  }), window => { window.root.active = false; });
  const confirm = windows.define("popup", buildDungeonConfirm, window => window.close());
  // the server's clock: 1169 gives its time, kept as an offset from the browser's
  let offset = 0;
  const sync = (msg?: Msg) => { const time = Number(msg?.time); if (time > 0) offset = time - Math.floor(Date.now() / 1000); };
  sync(session.last.get(1169));
  const stopSync = session.on(1169, sync);
  windows.layer("popup").once(Node.EventType.NODE_DESTROYED, stopSync);
  const now = () => Math.floor(Date.now() / 1000) + offset;

  async function open() {
    if (!hasFile(VARIETY_LAYOUT)) { app.toast("酒吧柜台：暂未开放"); return; }
    if (!store.drama) await request(13000); // the main-line progress is read only when the campaign opens
    if (Number(store.drama?.max_dun_id ?? 0) < VARIETY_STAGE) { app.toast("通关「伟大航路2」后开启酒吧柜台"); return; }
    const current = ++serial;
    const view = await page.front();
    if (current !== serial) return;
    view.root.active = true;
    const msg = await request(13403, { type: VARIETY });
    if (current === serial && view.root.activeInHierarchy) await view.show(msg, now());
  }

  async function refresh() {
    const view = page.ready();
    if (!view?.root.activeInHierarchy) return;
    const msg = await request(13405, { type: VARIETY });
    if (Number(msg.code) !== 1) { app.toast(String(msg.msg || "刷新失败")); return; }
    if (view.root.activeInHierarchy) await view.show(msg, now());
  }

  // showAlert: with enough of the price, 是否购买<name>(拥有:n)？; without, the currency is short
  async function buy(good: Msg) {
    const art = await loadInventoryArt();
    const payType = Number(good.pay_type), price = Number(good.discount) > 0 ? Number(good.discount) : Number(good.price);
    const balance = payType === 1 ? store.assets.coin : payType === 3 ? store.assets.gold
      : store.items.reduce((sum, item) => sum + (item.base_id === payType ? item.quantity : 0), 0);
    if (balance < price) { app.toast(`${itemName(art.items, payType)}不足`); return; }
    const id = Number(good.item_id);
    const owned = store.items.reduce((sum, item) => sum + (item.base_id === id ? item.quantity : 0), 0);
    if (!await (await confirm.front()).open(`是否购买${itemName(art.items, id)}(拥有:${owned})？`)) return;
    const reply = await request(13407, { order: Number(good.order), type: VARIETY, buy_type: 1, num: 1 });
    if (Number(reply.code) !== 1) { app.toast(String(reply.msg || "购买失败")); return; }
    if (reply.msg) app.toast(String(reply.msg));
    const view = page.ready();
    if (view?.root.activeInHierarchy) await view.show(await request(13403, { type: VARIETY }), now());
  }

  function close() { serial++; page.hide(); }

  return { open: () => tap(open), close };
}

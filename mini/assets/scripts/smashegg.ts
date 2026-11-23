import { Node, type EventTouch } from "cc";
import { attempt, type App } from "./app";
import { Feed } from "./battleflow";
import { hasFile, loadJson, spriteFrame } from "./cdn";
import { buildDungeonConfirm, buildDungeonGains, buildDungeonRuleTip } from "./dungeonresults";
import type { DungeonReward } from "./dungeonrules";
import { explorationTask, requireExplorationResult, type Current } from "./explorationtask";
import { h5Loot } from "./explorationui";
import { buildInventoryDialog, itemIcon, itemName, loadInventoryArt } from "./inventorydialog";
import { buildRewardTip } from "./inventorytips";
import { EGG_LEVEL } from "./polishnav";
import type { Msg } from "./shared/proto/codec";
import type { ShopOffer } from "./shared/shop";
import { buildShopBuyDialog, shopNumber } from "./shoppage";
import { EGG_ART, EGG_DIAMOND, eggRewardRows, readEggState, sameEggBoard, type EggArt, type EggState } from "./smasheggdata";
import { buildEggBoard, buildEggEntry, buildEggRecords } from "./smasheggview";

const INFO = 16680, REFRESH = 16681, SINGLE = 16682, ALL = 16683, BUY = 16684, RECORDS = 16685;

export function smasheggFeature(app: App) {
  const { session, store, windows } = app;
  const task = explorationTask(app);
  const tap = (action: (current: Current) => Promise<unknown>) => attempt(app, () => task.run(action));
  const hide = <T extends { root: Node }>(view: T) => { view.root.active = false; };
  let art: EggArt, state: EggState | undefined, clockOffset = 0;
  const now = () => Math.floor(Date.now() / 1000) + clockOffset;
  const syncClock = (msg?: Msg) => {
    const time = Number(msg?.time);
    if (time > 0) clockOffset = time - Math.floor(Date.now() / 1000);
  };
  syncClock(session.last.get(1169));
  const stopClock = session.on(1169, syncClock);
  const hammerCount = () => store.items.reduce((count, item) => count + (item.base_id === art.const.item_bid ? item.quantity : 0), 0);
  const board = windows.define("popup", parent => buildEggBoard(parent, art, now, {
    close, buy: () => tap(showBuy), refresh: () => tap(refresh), smash: pos => tap(current => smash(current, pos)),
    rules: (button, event) => tap(current => showRules(current, button, event)), records: () => tap(showRecords),
    preview: reward => tap(current => showReward(current, reward)),
  }), hide);
  const records = windows.define("popup", parent => buildEggRecords(parent, () => records.hide()), hide);
  const confirm = windows.define("popup", buildDungeonConfirm, view => view.close());
  const gains = windows.define("popup", buildDungeonGains, view => view.close());
  const rewardTip = windows.define("popup", buildInventoryDialog, view => view.close());
  const rules = windows.define("popup", buildDungeonRuleTip, hide);
  const buy = windows.define("popup", async parent => {
    const items = await loadInventoryArt();
    const coin = await spriteFrame(itemIcon(items.items, EGG_DIAMOND));
    const view = await buildShopBuyDialog(parent, items, new Map([[EGG_DIAMOND, coin]]), {
      buy: (_, __, count) => tap(current => buyHammers(current, count)),
    }, EGG_DIAMOND);
    view.root.name = "smashegg_hammer_buy";
    return view;
  }, view => view.dismiss());
  const stopBag = store.watch("bag", () => { if (task.opened()) board.ready()?.hammers(hammerCount()); });
  windows.layer("page").once(Node.EventType.NODE_DESTROYED, () => { close(); stopClock(); stopBag(); });

  function close() {
    task.close();
    state = undefined;
    [board, records, confirm, gains, rewardTip, rules, buy].forEach(window => window.hide());
  }

  async function open() {
    if (!hasFile(EGG_ART)) { app.toast("砸金蛋暂未开放"); return; }
    if (store.role.lev < EGG_LEVEL) { app.toast(`${EGG_LEVEL}级开启砸金蛋`); return; }
    if (task.opened()) return;
    task.open();
    try {
      await task.run(async current => {
        art ??= await loadJson<EggArt>(EGG_ART);
        if (!current()) return;
        const view = await board.front();
        if (!current()) return;
        await readBoard(current);
        if (!current()) return;
        view.root.active = true;
        view.tick();
        await updateFeed(current, true);
      });
    } catch (err) {
      if (!board.ready()?.root.active) close();
      throw err;
    }
  }

  function draw(next: EggState) {
    state = next;
    const view = board.ready();
    view?.hammers(hammerCount());
    view?.draw(next);
  }

  async function readBoard(current: Current) {
    const next = readEggState(await session.request(INFO, {}, INFO));
    if (current()) draw(next);
    return next;
  }

  async function freshBoard(current: Current, expected: EggState) {
    const next = await readBoard(current);
    if (!current()) return;
    if (next.ends <= now()) { app.toast("活动已结束"); return; }
    if (!sameEggBoard(next, expected)) { app.toast("金蛋状态已更新，请重新操作"); return; }
    return next;
  }

  async function ask(current: Current, text: string) {
    const dialog = await confirm.front();
    return current() && await dialog.open(text) && current();
  }

  async function changeBoard(command: number, body: Msg, current: Current, redeal = false) {
    const feed = new Feed(session, [INFO]);
    try {
      const reply = await session.request(command, body, command);
      if (!current()) return;
      requireExplorationResult(reply, "code", "金蛋操作未完成");
      const revealed = readEggState((await feed.take([INFO])).msg);
      if (!current()) return;
      const next = redeal ? readEggState((await feed.take([INFO])).msg) : revealed;
      if (current()) return { revealed, next };
    } finally { feed.close(); }
  }

  async function refresh(current: Current) {
    const visible = state;
    if (!visible) return;
    const cost = visible.free ? 0 : art.const.refresh_gold;
    if (store.assets.gold < cost) { app.toast("钻石不足"); return; }
    const warning = visible.slots.some(slot => slot.best && !slot.opened) ? "\n刷新后，未开启的极品金蛋会消失。" : "";
    if (!await ask(current, (cost ? `消耗${shopNumber(cost)}钻石刷新金蛋？` : "使用一次免费次数刷新金蛋？") + warning)) return;
    if (!await freshBoard(current, visible)) return;
    if (store.assets.gold < cost) { app.toast("钻石不足"); return; }
    const result = await changeBoard(REFRESH, {}, current);
    if (result && current()) draw(result.next);
  }

  async function smash(current: Current, pos?: number) {
    const visible = state;
    if (!visible) return;
    const remaining = visible.slots.filter(slot => !slot.opened);
    const slots = remaining.filter(slot => pos === undefined || pos === slot.pos);
    if (!slots.length) { app.toast(pos === undefined ? "没有可以砸的蛋" : "这个蛋已经砸开了"); return; }
    if (hammerCount() < slots.length) { app.toast("小金锤数量不足，可点击＋购买"); return; }
    if (pos === undefined && !await ask(current, `消耗小金锤×${slots.length}砸开所有剩余金蛋？`)) return;
    if (!await freshBoard(current, visible)) return;
    if (hammerCount() < slots.length) { app.toast("小金锤数量不足"); return; }
    const result = await changeBoard(pos === undefined ? ALL : SINGLE, pos === undefined ? {} : { pos }, current,
      slots.length === remaining.length);
    if (!result || !current()) return;
    try {
      await board.ready()?.impact(slots.map(slot => slot.pos), current);
      if (!current()) return;
      draw(result.revealed);
      const totals = new Map<number, number>();
      result.revealed.slots.forEach(slot => {
        if (slot.reward && slots.some(selected => selected.pos === slot.pos)) {
          const [bid, num] = slot.reward;
          totals.set(bid, (totals.get(bid) ?? 0) + num);
        }
      });
      const loot = h5Loot(await loadInventoryArt(), Array.from(totals));
      if (current() && loot.length) {
        const dialog = await gains.front();
        if (current()) await dialog.open(loot, current);
      }
    } finally { if (current()) draw(result.next); }
    if (current()) await updateFeed(current, false);
  }

  const affordable = () => Math.min(9999, Math.floor(store.assets.gold / art.const.item_price));

  async function showBuy(current: Current) {
    if (!affordable()) { app.toast("钻石不足"); return; }
    const [view, items] = await Promise.all([buy.front(), loadInventoryArt()]);
    if (!current()) return;
    const bid = art.const.item_bid;
    const offer: ShopOffer = { id: bid, itemId: bid, name: itemName(items.items, bid), bundle: 1, price: art.const.item_price, period: 0, remaining: 9999 };
    const max = affordable();
    if (max) view.open({ name: "小金锤", currencyId: EGG_DIAMOND, currencyName: "钻石", balance: BigInt(store.assets.gold), offers: [offer] }, offer, max);
  }

  async function buyHammers(current: Current, count: number) {
    if (count > affordable()) { app.toast("钻石不足"); return; }
    if (!await ask(current, `消耗${shopNumber(art.const.item_price * count)}钻石购买小金锤×${count}？\n同时获得船长经验×${shopNumber(art.const.give_exp * count)}。`)) return;
    if (count > affordable()) { app.toast("钻石不足"); return; }
    const next = await readBoard(current);
    if (!current()) return;
    if (next.ends <= now()) { app.toast("活动已结束"); return; }
    if (count > affordable()) { app.toast("钻石不足"); return; }
    const reply = await session.request(BUY, { num: count }, BUY);
    if (!current()) return;
    requireExplorationResult(reply, "code", "购买未完成");
    app.toast(String(reply.msg || "购买成功"));
  }

  async function readRecords(type: 1 | 2) {
    const { msg } = await session.requestAny(RECORDS, { type }, [RECORDS], (_, reply) => Number(reply.type) === type);
    return eggRewardRows(msg);
  }

  async function updateFeed(current: Current, reset: boolean) {
    const all = await readRecords(2);
    if (current()) board.ready()?.records(all, reset);
  }

  async function showRecords(current: Current) {
    const own = await readRecords(1);
    if (!current()) return;
    const all = await readRecords(2);
    if (!current()) return;
    const view = await records.front();
    if (!current()) return;
    view.draw(own, all);
    view.root.active = true;
  }

  async function showRules(current: Current, button: Node, event: EventTouch) {
    const view = await rules.front();
    if (current() && button.activeInHierarchy) view.open(art.rules, button, event, 580);
  }

  async function showReward(current: Current, [bid, count]: DungeonReward) {
    const [view, items] = await Promise.all([rewardTip.front(), loadInventoryArt()]);
    if (!current()) return;
    const scope = view.open(board.ready()!.root);
    await scope.push(parent => buildRewardTip(parent, scope.back, items, bid, count));
  }

  return { open, close, async entry(parent: Node) {
    if (hasFile(EGG_ART)) return buildEggEntry(parent, () => attempt(app, open));
  } };
}

import { Node } from "cc";
import { attempt, type App } from "./app";
import { hasFile, loadJson } from "./cdn";
import { uiNode } from "./moduleui";
import { buildFundAwards, buildFunds, buildLimited, buildStoneShop } from "./payactivityview";
import { availableFunds, createManualOrder, firstChargeEntries, isFirstCharge, isRechargeEntry, PayReplyError, requirePaySuccess,
  UnconfirmedOrderError, value, yuan, type PayEntry, type PayTables } from "./paydata";
import { buildDayCharge, buildDealGift, buildFirstCharge, buildSmallGift } from "./paygiftview";
import { buildRecharge, buildSpecialVip } from "./payrechargeview";
import { payAlert, type PayView } from "./paywidgets";
import type { Msg } from "./shared/proto/codec";

const DATA = "tables/pay_ui.json";
const readCommands: Partial<Record<PayEntry, number[]>> = {
  recharge: [16700], vip: [16710], dailyGift: [21006], privilege: [24502], dayCharge: [10906, 21010],
  fund: [24700], limitedGift: [21210], dimeGift: [16651], yuanGift: [16651], dealGift: [28000], personalGift: [28900], stoneShop: [16601, 16688],
};
const commandsFor = (entry: PayEntry) => isFirstCharge(entry) ? [firstChargeEntries[entry].read, 16712] : readCommands[entry] ?? [];

export function payFeature(app: App, inspectHero: (bid: number, source: Node) => Promise<void>) {
  const { windows, store, session } = app;
  let tables: PayTables | undefined, entry: PayEntry | undefined;
  let visit = 0, loaded = 0, selected = 0, alertVersion = 0, awardVersion = 0, offset = 0;
  let busy = false, painting = false, dirty = false;
  const funds = new Map<number, Msg>();
  const reads = new Map<string, Promise<unknown>>();
  let unconfirmedOrder = false;

  const surface = (parent: Node, name: string) => {
    const root = uiNode(parent, name, 0, 0, 0, 0);
    root.active = false;
    return { root };
  };
  const screen = windows.define("popup", async parent => surface(parent, "pay_screen"), window => { window.root.active = false; });
  const awards = windows.define("popup", async parent => surface(parent, "fund_awards"), window => { window.root.active = false; });
  const alert = windows.define("popup", payAlert, window => { window.root.active = false; });
  const now = () => Math.floor(Date.now() / 1000) + offset;
  const syncClock = (frame?: Msg) => { if (value(frame?.time)) offset = value(frame?.time) - Math.floor(Date.now() / 1000); };
  syncClock(session.last.get(1169));

  function closeOverlays() {
    alertVersion++;
    awardVersion++;
    alert.hide();
    awards.hide();
  }

  function close() {
    visit++;
    entry = undefined;
    closeOverlays();
    screen.hide();
  }

  function still(at: number) { return entry !== undefined && visit === at; }
  const shown = () => Boolean(screen.ready()?.root.activeInHierarchy);
  function forView(at: number, action: () => void) {
    return () => { if (still(at) && shown() && !busy) action(); };
  }

  function read(key: string, request: () => Promise<unknown>) {
    let active = reads.get(key);
    if (!active) {
      active = request().finally(() => reads.delete(key));
      reads.set(key, active);
    }
    return active;
  }

  function balance(id: number) {
    if (id === 3) return value(store.assets.gold);
    if (id === 41) return value(store.assets.klb);
    return store.items.reduce((total, slot) => total + (slot.base_id === id ? slot.quantity : 0), 0);
  }

  async function refresh(at: number, data: PayTables, target: PayEntry) {
    await Promise.all(commandsFor(target).map(command => read(String(command), () => session.request(command, {}, command))));
    if (!still(at) || target !== "fund") return;
    const options = availableFunds(data, session.last.get(24700));
    const fund = options.find(option => option.id === selected) ?? options[0];
    if (!fund) return;
    selected = fund.id;
    await read(`24701:${fund.id}`, async () => {
      const reply = await session.requestAny(24701, { id: fund.id }, [24701], (_, msg) => value(msg.id) === fund.id);
      funds.set(fund.id, reply.msg);
    });
  }

  function viewFor(at: number, target: PayEntry, data: PayTables): PayView {
    return {
      tables: data, entry: target, selected, level: store.role.lev, vip: store.role.vipLev, exp: value(store.role.vipExp), get now() { return now(); },
      balance, state: command => session.last.get(command), fund: id => funds.get(id), toast: app.toast,
      close: () => { if (still(at)) close(); },
      open: next => forView(at, () => attempt(app, () => open(next)))(),
      select: next => forView(at, () => attempt(app, () => changeSelection(next)))(),
      reopenOrder: app.reopenOrder ? forView(at, () => {
        const orderNo = window.prompt("请输入要找回的订单号")?.trim();
        if (!orderNo) return;
        void (async () => {
          busy = true;
          try {
            const url = await app.reopenOrder!(orderNo);
            if (still(at)) await confirm(at, "已找回订单", "可打开付款页查看订单状态。", {
              label: "打开付款页", action: () => window.open(url, "_blank", "noopener,noreferrer"),
            });
          } catch (error) { if (still(at)) app.toast(error instanceof Error ? error.message : "未能找回订单"); }
          finally { busy = false; }
        })();
      }) : undefined,
      order: (product, known) => forView(at, () => attempt(app, () => checkout(at, data, product, known)))(),
      spend: (command, payload, text) => forView(at, () => attempt(app, () => confirm(at, "确认兑换", text,
        { label: "确认", action: () => void mutate(at, command, payload) })))(),
      claim: (command, payload) => forView(at, () => void mutate(at, command, payload))(),
      message: (title, text, next) => forView(at, () => attempt(app, () => confirm(at, title, text, next)))(),
      fundAwards: id => forView(at, () => attempt(app, () => openAwards(at, target, data, id)))(),
      hero: (bid, source) => forView(at, () => attempt(app, () => inspectHero(bid, source)))(),
    };
  }

  async function build(parent: Node, view: PayView) {
    const target = view.entry;
    if (isRechargeEntry(target)) return buildRecharge(parent, view);
    if (isFirstCharge(target)) return buildFirstCharge(parent, view, target);
    switch (target) {
      case "specialVip": return buildSpecialVip(parent, view);
      case "dayCharge": return buildDayCharge(parent, view);
      case "fund": return buildFunds(parent, view);
      case "limitedGift": return buildLimited(parent, view);
      case "dimeGift": case "yuanGift": return buildSmallGift(parent, view);
      case "dealGift": case "personalGift": return buildDealGift(parent, view);
      case "stoneShop": return buildStoneShop(parent, view);
    }
  }

  function publish(parent: Node, stage: Node) {
    parent.children.slice().forEach(child => { if (child !== stage) { child.active = false; child.destroy(); } });
    stage.active = true;
    parent.active = true;
  }

  async function paint() {
    if (painting) return;
    painting = true;
    try {
      while (entry && tables && loaded === visit && dirty) {
        dirty = false;
        const at = visit, view = viewFor(at, entry, tables);
        const { root } = await screen.get();
        if (!root.isValid || !still(at)) continue;
        const stage = surface(root, "pay_content").root;
        let visible = false;
        try {
          await build(stage, view);
          visible = root.isValid && still(at);
          if (visible) publish(root, stage);
        } catch (error) {
          if (still(at)) {
            close();
            attempt(app, async () => { throw error; });
          }
        } finally {
          if (!visible && stage.isValid) stage.destroy();
        }
      }
    } finally { painting = false; }
  }

  function repaint() {
    dirty = true;
    if (entry && loaded === visit && !painting) attempt(app, paint);
  }

  async function open(target: PayEntry) {
    if (busy) return;
    if (!hasFile(DATA)) { app.toast("当前资源版本缺少充值活动素材"); return; }
    if (entry === target && shown() && loaded === visit) return;
    closeOverlays();
    const at = ++visit;
    entry = target;
    selected = target === "vip" ? store.role.vipLev : isFirstCharge(target) ? 1 : 0;
    screen.hide();
    try {
      tables ??= await loadJson<PayTables>(DATA);
      if (!still(at)) return;
      await app.ensureConnected();
      if (!still(at)) return;
      await refresh(at, tables, target);
      if (!still(at)) return;
      await screen.front();
      if (!still(at)) return;
      loaded = at;
      dirty = true;
      await paint();
    } catch (error) {
      if (!still(at)) return;
      close();
      throw error;
    }
  }

  async function changeSelection(next: number) {
    if (selected === next || !entry || !tables) return;
    const target = entry, at = ++visit;
    selected = next;
    try {
      if (target === "fund") {
        await app.ensureConnected();
        if (still(at)) await refresh(at, tables, target);
      }
    } finally {
      if (still(at)) { loaded = at; repaint(); }
    }
  }

  async function confirm(at: number, title: string, text: string, next?: { label: string; action: () => void }) {
    const serial = ++alertVersion;
    const dialog = await alert.front();
    const current = () => still(at) && serial === alertVersion;
    if (!current() || !shown()) return;
    const dismiss = () => { if (current()) { alertVersion++; alert.hide(); } };
    dialog.set(title, text, dismiss, next?.label ?? "确定", next ? () => {
      if (!current()) return;
      dismiss();
      next.action();
    } : dismiss);
    dialog.root.active = true;
  }

  async function checkout(at: number, data: PayTables, id: number, known?: { name: string; cents: number }) {
    if (unconfirmedOrder) {
      await confirm(at, "订单待核对", "上一次订单结果未确认，请联系客服核对，勿重复下单。");
      return;
    }
    // The server prices the order from its own catalog; known only labels the confirm dialog.
    const product = data.products.find(item => item.id === id) ?? (known ? { id, ...known } : undefined);
    if (busy || !still(at) || !product || product.id === 1705 || product.id === 30017) return;
    const serial = ++alertVersion;
    const dialog = await alert.front();
    const current = () => still(at) && serial === alertVersion;
    if (!current() || !shown()) return;
    const dismiss = () => { if (current()) { alertVersion++; alert.hide(); } };
    const title = "扫码充值";
    dialog.set(title, `${product.name} · ${yuan(product.cents)}\n创建订单不代表已付款。请按订单页金额扫码、上传付款凭证，等待后台确认。已有待付款订单请勿重复创建。`,
      dismiss, "创建订单", () => { void create(); });
    dialog.root.active = true;

    async function create() {
      if (busy || !current() || unconfirmedOrder) return;
      busy = true;
      dialog.set(title, "正在向服务器创建订单…", undefined);
      try {
        await app.ensureConnected();
        if (!current()) return;
        const url = await createManualOrder(session, id, location.href, current);
        if (!url || !current()) return;
        const number = new URL(url).pathname.split("/").pop()!;
        dialog.set("待付款", `订单 ${number}\n打开付款页，按页面金额扫码并上传付款凭证。款项由后台人工确认，未确认前不会到账。`,
          dismiss, "打开付款页", () => { if (current()) window.open(url, "_blank", "noopener,noreferrer"); });
      } catch (error) {
        if (error instanceof UnconfirmedOrderError) unconfirmedOrder = true;
        if (current()) dialog.set("订单未确认", error instanceof PayReplyError ? error.message : "连接不可用，请返回后重试。",
          dismiss, "返回", dismiss);
      } finally { busy = false; }
    }
  }

  async function mutate(at: number, command: number, payload: Msg = {}) {
    if (busy || !still(at) || !entry || !tables) return;
    busy = true;
    const target = entry, data = tables;
    try {
      await app.ensureConnected();
      if (!still(at)) return;
      const reply = await requirePaySuccess(session, command, payload);
      if (still(at)) app.toast(String(reply.msg || "操作成功"));
    } catch (error) {
      if (still(at)) app.toast(error instanceof PayReplyError ? error.message : "服务器未确认操作，请核对最新状态后再试");
    } finally {
      try {
        if (still(at)) await refresh(at, data, target);
      } catch (error) { console.warn("pay refresh", error); }
      busy = false;
      if (still(at)) repaint();
    }
  }

  async function openAwards(at: number, target: PayEntry, data: PayTables, id: number) {
    const serial = ++awardVersion;
    const current = () => still(at) && serial === awardVersion;
    const { root } = await awards.front();
    if (!current()) return;
    const stage = surface(root, "fund_award_content").root;
    try {
      await buildFundAwards(stage, viewFor(at, target, data), id, () => { awardVersion++; awards.hide(); });
      if (current()) { publish(root, stage); return; }
    } finally { if (!stage.active && stage.isValid) stage.destroy(); }
  }

  function resumed() {
    if (document.hidden || !entry || !tables || !shown() || busy) return;
    const at = visit, target = entry, data = tables;
    attempt(app, async () => {
      await app.ensureConnected();
      if (!still(at)) return;
      await refresh(at, data, target);
      if (still(at)) repaint();
    });
  }

  const push = (command: number) => session.on(command, frame => {
    if (command === 24701) funds.set(value(frame.id), frame);
    if (entry && (commandsFor(entry).includes(command) || (entry === "fund" && command === 24701))) repaint();
  });
  const stops = Array.from(new Set(Object.values(readCommands).flat().concat(Object.values(firstChargeEntries).map(config => config.read), 24701, 16712))).map(push);
  stops.push(session.on(1169, syncClock), store.watch("role", () => { if (entry) repaint(); }),
    store.watch("assets", () => { if (entry && (isRechargeEntry(entry) || entry === "stoneShop")) repaint(); }),
    store.watch("bag", () => { if (entry === "stoneShop") repaint(); }),
    session.on(21002, () => {
      if (entry && loaded === visit && (isFirstCharge(entry) || entry === "dayCharge" || entry === "yuanGift" || entry === "limitedGift")) resumed();
    }));
  [21211, 24703, 28901].forEach((command, index) => stops.push(session.on(command, () => {
    if (entry === (["limitedGift", "fund", "personalGift"] as const)[index] && loaded === visit) resumed();
  })));
  document.addEventListener("visibilitychange", resumed);
  windows.layer("popup").once(Node.EventType.NODE_DESTROYED, () => {
    close();
    stops.forEach(stop => stop());
    document.removeEventListener("visibilitychange", resumed);
  });
  async function orderProduct(product: number, known: { name: string; cents: number }) {
    await open("recharge");
    if (tables) await checkout(visit, tables, product, known);
  }

  return { open, close, orderProduct };
}

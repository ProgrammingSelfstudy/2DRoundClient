// Original voyage windows and shipping_data.lua, backed by 23800–23806. The server owns costs, dispatch and rewards.
import { Color, HorizontalTextAlignment, Label, Node, Sprite, UITransform } from "cc";
import { App, attempt } from "./app";
import { atlasFrame, loadJson } from "./cdn";
import { Hero, PartnerTable, heroCellMaker } from "./herocell";
import { GREEN, INK, WHITE, uiButton, uiItem, uiLabel, uiPanel, uiScroll, uiWindow } from "./moduleui";
import { LNode, buildLayout } from "./ui";
import type { Msg } from "./shared/proto/codec";

type Pair = [number, number];
interface OrderConfig { id: number; name: string; limit_num: number; need_time: number; quality: number; award: Pair[]; condition: number[]; expend: Pair[] }
interface Condition { desc: string; conition: [string, number, number][] }
interface Config {
  const: Record<string, { val: unknown; desc: string }>;
  orders: Record<string, OrderConfig>;
  conditions: Record<string, Condition>;
  quick: Record<string, { min: number; max: number; gold: number }>;
  refresh: Record<string, { vip_lev: number; all_times: number; free_times: number; expend: Pair[] }>;
}
interface Order { order_id: number; order_bid: number; status: number; end_time: number; assign_ids: { partner_id: number }[] }
const num = (v: unknown) => Number(v ?? 0);
const duration = (seconds: number) => {
  const n = Math.max(0, Math.ceil(seconds));
  return `${Math.floor(n / 3600).toString().padStart(2, "0")}:${Math.floor(n / 60 % 60).toString().padStart(2, "0")}:${(n % 60).toString().padStart(2, "0")}`;
};
const label = (node: Node | undefined, value: string) => { const l = node?.getComponent(Label); if (l) l.string = value; };
const clear = (node: Node) => { for (const c of node.children.slice()) c.destroy(); };

export function voyageFeature(app: App) {
  const { session, store, windows } = app;
  let config: Config, partners: PartnerTable, itemNames: Record<string, [string, number, number, number]>;
  let loading: Promise<void> | undefined;
  const load = () => loading ??= Promise.all([
    loadJson<Config>("tables/voyage_ui.json"), loadJson<PartnerTable>("tables/partners.json"),
    loadJson<Record<string, [string, number, number, number]>>("tables/items.json"),
  ]).then(([c, p, i]) => { config = c; partners = p; itemNames = i; }).catch(e => { loading = undefined; throw e; });
  let orders: Order[] = [], freeUsed = 0, coinUsed = 0, busy = false, refreshing: Promise<void> | undefined;
  let chosen: number[] = [], selectedOrder = 0, camp = 0;
  const watchers = new Set<() => void>();
  const now = () => Math.floor(Date.now() / 1000);
  const energyState = () => {
    const m = session.last.get(10302);
    return { energy: num(m?.energy), max: num(m?.energy_max), red: orders.some(o => o.status === 3 || o.status === 2 && o.end_time <= now()) };
  };
  const tell = () => { for (const f of watchers) f(); };
  const costText = (cost: Pair[]) => cost.map(([id, count]) => `${itemNames?.[String(id)]?.[0] ?? (id === 7 ? "远航情报" : id === 3 ? "钻石" : `物品${id}`)} ×${count}`).join("、");
  const owned = (id: number) => id === 7 ? energyState().energy : id === 3 ? store.assets.gold : id === 1 ? store.assets.coin : store.items.filter(i => i.base_id === id).reduce((a, i) => a + i.quantity, 0);
  const activeStatus = (o: Order) => o.status === 2 && o.end_time <= now() ? 3 : o.status;
  const quickCost = (o: Order) => Object.values(config.quick).find(q => Math.max(0, o.end_time - now()) >= q.min && Math.max(0, o.end_time - now()) <= q.max)?.gold;
  const refreshCost = () => {
    const limits = Object.values(config.refresh).sort((a, b) => a.vip_lev - b.vip_lev);
    const limit = limits.filter(l => l.vip_lev <= store.role.vipLev).pop() ?? limits[0];
    const item = config.const.refresh_cost.val as Pair[];
    if (freeUsed < limit.free_times) return { cost: [] as Pair[], text: `免费刷新(${limit.free_times - freeUsed})`, available: true };
    if (item.length && owned(item[0][0]) >= item[0][1]) return { cost: item, text: "刷新券刷新", available: true };
    return { cost: limit.expend, text: `钻石刷新 ${limit.expend[0]?.[1] ?? ""}`, available: coinUsed < limit.all_times };
  };
  const occupied = () => new Set(orders.flatMap(o => o.assign_ids.map(a => num(a.partner_id))));
  const conditions = (c: OrderConfig) => c.condition.flatMap(id => config.conditions[String(id)]?.conition ?? []);
  const match = (h: Hero, kind: string, value: number) => kind === "partner_star" ? h.star >= value : kind === "partner_camp_type" ? partners.base[String(h.bid)]?.[1] === value : false;
  const meets = (c: OrderConfig, heroes: Hero[]) => conditions(c).every(([kind, value, need]) => heroes.filter(h => match(h, kind, value)).length >= need);
  const roster = () => store.heroes.filter(h => !partners.removed?.includes(h.bid));
  const chosenHeroes = () => roster().filter(h => chosen.includes(h.partner_id));

  // A small dynamic programme covers the original star/camp requirements, preferring fewer, lower-power idle heroes.
  const automatic = (c: OrderConfig) => {
    const cs = conditions(c), target = cs.map(x => x[2]).join(","), used = occupied();
    const states = new Map<string, number[]>([[cs.map(() => 0).join(","), []]]);
    for (const h of roster().filter(h => !used.has(h.partner_id)).sort((a, b) => a.power - b.power || a.partner_id - b.partner_id)) {
      for (const [key, ids] of Array.from(states.entries())) {
        if (ids.length >= c.limit_num) continue;
        const counts = key ? key.split(",").map(Number) : [];
        const next = cs.map(([kind, value, need], i) => Math.min(need, counts[i] + (match(h, kind, value) ? 1 : 0))).join(",");
        const previous = states.get(next);
        if (!previous || previous.length > ids.length + 1) states.set(next, [...ids, h.partner_id]);
      }
    }
    const result = states.get(target);
    if (result?.length) return result;
    if (!cs.length) return roster().filter(h => !used.has(h.partner_id)).slice(0, 1).map(h => h.partner_id);
    return [];
  };

  const notice = windows.define("popup", async parent => {
    const w = await uiPanel(parent, "远航确认"), box = w.byName.get("container")!;
    const message = uiLabel(box, "message", "", 0, 140, 540, 340, 25);
    let accept: (() => void) | undefined;
    const yes = await uiButton(box, "confirm", "确定", 140, -125, 190, 62, () => { const action = accept; accept = undefined; w.close(); action?.(); });
    await uiButton(box, "cancel", "取消", -140, -125, 190, 62, () => { accept = undefined; w.close(); });
    return { ...w, set(text: string, fn?: () => void) { message.string = text; accept = fn; label(yes.getChildByName("label") ?? undefined, fn ? "确定" : "知道了"); w.show(true); } };
  }, w => w.close());
  const confirm = async (text: string, fn?: () => void) => { (await notice.front()).set(text, fn); };

  const refresh = (): Promise<void> => {
    if (refreshing) return refreshing;
    refreshing = load().then(() => session.request(23800, {}, 23800)).then(() => {}).finally(() => { refreshing = undefined; });
    return refreshing;
  };
  const mutate = async (cmd: number, data: Msg, after?: () => void) => {
    if (busy) return;
    busy = true; main.ready()?.status();
    try {
      const reply = await session.request(cmd, data, cmd);
      app.toast(String(reply.msg ?? (num(reply.flag) === 1 ? "操作成功" : "操作失败")));
      if (num(reply.flag) === 1) after?.();
      await refresh();
    } finally { busy = false; main.ready()?.status(); dispatch.ready()?.draw(); }
  };
  const finish = async (o: Order) => {
    if (busy) return;
    if (activeStatus(o) === 3) return mutate(23803, { order_id: o.order_id, type: 0 });
    const price = quickCost(o);
    if (price === undefined) throw new Error("未找到该剩余时间的加速价格");
    await confirm(price ? `消耗 ${price} 钻石，立即完成「${config.orders[String(o.order_bid)]?.name ?? "远航"}」并领取奖励？` : "本次加速免费，立即完成并领取奖励？", () => attempt(app, () => mutate(23803, { order_id: o.order_id, type: 1 })));
  };
  const doRefresh = async () => {
    if (busy) return;
    const p = refreshCost();
    if (!p.available) return app.toast("今日钻石刷新次数已用完");
    const send = () => attempt(app, () => mutate(23804, {}));
    if (!p.cost.length) send();
    else await confirm(`消耗 ${costText(p.cost)} 刷新未接取的订单？\n进行中和已完成的订单会保留。`, send);
  };

  const main = windows.define("popup", async parent => {
    await load();
    const w = await uiWindow(parent, "voyage/voyage_main_window", ["no_order_image"]), by = w.byName;
    const refreshButton = by.get("refresh_btn")!, receiveButton = by.get("receive_btn")!;
    const refreshLabel = uiLabel(refreshButton, "label", "", 0, 0, 152, 58, 24, WHITE);
    const scroll = uiScroll(by.get("order_list")!);
    const rowLayout = await loadJson<LNode>("layouts/voyage/voyage_order_item.json");
    const countLabel = by.get("item_count")?.getComponent(Label);
    label(by.get("win_title"), "远航商人");
    refreshButton.on(Node.EventType.TOUCH_END, () => attempt(app, doRefresh));
    receiveButton.on(Node.EventType.TOUCH_END, () => attempt(app, () => mutate(23806, {})));
    by.get("explain_btn")?.on(Node.EventType.TOUCH_END, () => attempt(app, () => confirm("选择远航订单，派遣满足星级和阵营条件的英雄。\n\n消耗情报出航，完成后领取奖励。派遣中的英雄不能同时参加另一份订单。\n\n每天有免费刷新次数；用完后依次消耗刷新券、钻石，付费前会确认。")));
    by.get("special_btn")?.on(Node.EventType.TOUCH_END, () => attempt(app, () => confirm("远航高级特权：每日首次刷新保障紫色订单。\n远航豪华特权：每日第三次刷新保障橙色订单。\n\n已激活的特权由服务器结算。")));
    // The original replaces the CSB's placeholder refresh-ticket icon (10004) with refresh_cost's actual item.
    const ticketIcon = by.get("item_icon")!;
    ticketIcon.active = false;
    const mainBox = by.get("main_container")!;
    const ticket = (config.const.refresh_cost.val as Pair[])[0]?.[0];
    if (ticket) await uiItem(mainBox, ticket, 1, ticketIcon.position.x, ticketIcon.position.y, 0.38);
    let rowClocks: (() => void)[] = [], drawing = false, again = false;
    const status = () => {
      const energy = energyState();
      label(by.get("progress_value"), `${energy.energy}/${energy.max}`);
      const progress = by.get("progress")?.getComponent(Sprite); if (progress) progress.fillRange = energy.max ? Math.min(1, energy.energy / energy.max) : 0;
      refreshLabel.string = busy ? "请稍候…" : refreshCost().text;
      if (countLabel) countLabel.string = String(ticket ? owned(ticket) : 0);
      label(receiveButton.getChildByName("label") ?? undefined, busy ? "请稍候…" : "一键领取");
      rowClocks.forEach(f => f());
    };
    const draw = async () => {
      if (drawing) { again = true; return; }
      drawing = true;
      try {
        do {
          again = false; scroll.clear(); rowClocks = [];
          const sorted = orders.slice().sort((a, b) => {
            const rank: Record<number, number> = { 3: 0, 1: 1, 2: 2 };
            return rank[activeStatus(a)] - rank[activeStatus(b)] || (config.orders[String(b.order_bid)]?.quality ?? 0) - (config.orders[String(a.order_bid)]?.quality ?? 0) || a.order_id - b.order_id;
          });
          by.get("no_order_image")!.active = sorted.length === 0;
          for (let index = 0; index < sorted.length; index++) {
            const order = sorted[index], c = config.orders[String(order.order_bid)];
            const row = await buildLayout(rowLayout, scroll.content, { panelImages: true });
            row.root.setPosition(10, -(index + 1) * 179 + 8, 0);
            const r = row.byName, name = r.get("order_name")!;
            name.getComponent(UITransform)!.setContentSize(390, 34);
            const title = name.getComponent(Label)!; title.string = c?.name ?? `未识别订单 ${order.order_bid}`; title.horizontalAlign = HorizontalTextAlignment.LEFT;
            if (!c) { r.get("get_btn")!.active = false; continue; }
            r.get("rarity_image")!.getComponent(Sprite)!.spriteFrame = await atlasFrame("ui/voyage/voyage.json", `txt_cn_voyage_100${6 - c.quality}.png`, [15, 15, 1, 5]);
            for (let n = 0; n < c.award.length; n++) await uiItem(r.get("goods_list")!, c.award[n][0], c.award[n][1], 40 + n * 92, 42, 0.65);
            const action = uiLabel(r.get("get_btn")!, "label", "", 0, 0, 150, 49, 23, WHITE);
            const expenditure = uiLabel(r.get("container")!, "expend", costText(c.expend), 505, 118, 230, 30, 20, INK);
            rowClocks.push(() => {
              const st = activeStatus(order), left = Math.max(0, order.end_time - now());
              expenditure.node.active = st === 1; r.get("progress_bg")!.active = st !== 1;
              label(r.get("progress_value"), st === 3 ? "已完成" : duration(left));
              const progress = r.get("progress")?.getComponent(Sprite); if (progress) progress.fillRange = st === 3 ? 1 : Math.max(0, Math.min(1, 1 - left / c.need_time));
              action.string = busy ? "请稍候…" : st === 1 ? "接取" : st === 3 ? "领取" : quickCost(order) === 0 ? "免费加速" : `${quickCost(order) ?? "?"}钻 加速`;
            });
            r.get("get_btn")!.on(Node.EventType.TOUCH_END, () => {
              if (busy || scroll.moved()) return;
              attempt(app, () => activeStatus(order) === 1 ? openDispatch(order.order_id) : finish(order));
            });
          }
          scroll.resize(sorted.length * 179); status();
        } while (again);
      } finally { drawing = false; }
    };
    return { ...w, draw, status };
  }, w => w.close());

  const dispatch = windows.define("popup", async parent => {
    await load();
    const w = await uiWindow(parent, "voyage/voyage_order_info", ["no_hero_image"]), by = w.byName;
    const scroll = uiScroll(by.get("lay_scrollview")!), chosenBox = by.get("hero_layout")!;
    const conditionBox = by.get("condition_layout")!;
    by.get("win_title")!.getComponent(UITransform)!.setContentSize(440, 38);
    let redraw = () => {};
    const maker = heroCellMaker(partners, w.root.layer, h => {
      if (scroll.moved() || busy) return;
      if (occupied().has(h.partner_id)) return app.toast("该英雄已被其他远航订单占用");
      const o = orders.find(o => o.order_id === selectedOrder), c = o && config.orders[String(o.order_bid)];
      if (!c) return;
      if (chosen.includes(h.partner_id)) chosen = chosen.filter(id => id !== h.partner_id);
      else if (chosen.length < c.limit_num) chosen.push(h.partner_id);
      else return app.toast(`最多派遣 ${c.limit_num} 名英雄`);
      redraw();
    });
    const draw = () => {
      if (!w.root.active) return;
      const order = orders.find(o => o.order_id === selectedOrder), c = order && config.orders[String(order.order_bid)];
      if (!order || !c || order.status !== 1) { w.close(); return; }
      const taken = occupied(); chosen = chosen.filter(id => !taken.has(id) && roster().some(h => h.partner_id === id));
      const selected = chosenHeroes();
      label(by.get("win_title"), c.name); label(by.get("item_num_label"), `${energyState().energy}/${c.expend.find(x => x[0] === 7)?.[1] ?? 0}`);
      label(by.get("time_label"), duration(c.need_time));
      const status = by.get("status_label")!.getComponent(Label)!;
      const ready = selected.length > 0 && meets(c, selected);
      status.string = busy ? "正在派遣…" : ready ? `已达成条件 · ${selected.length}/${c.limit_num}` : `选择英雄 · ${selected.length}/${c.limit_num}`;
      status.color = ready ? GREEN : INK;
      clear(conditionBox);
      c.condition.forEach((id, i) => {
        const con = config.conditions[String(id)], ok = con?.conition.every(([kind, value, need]) => selected.filter(h => match(h, kind, value)).length >= need);
        uiLabel(conditionBox, `condition_${id}`, `${ok ? "✓" : "○"} ${con?.desc ?? `条件${id}`}`, c.condition.length === 1 ? 0 : (i % 2 ? 150 : -150), -Math.floor(i / 2) * 29, 290, 28, 19, ok ? GREEN : INK);
      });
      clear(chosenBox);
      selected.forEach((h, i) => { const cell = maker(h); cell.setScale(0.78, 0.78, 1); cell.setPosition((i - (selected.length - 1) / 2) * 115, 0, 0); chosenBox.addChild(cell); });
      scroll.clear();
      const heroes = roster().filter(h => camp === 0 || partners.base[String(h.bid)]?.[1] === camp).sort((a, b) => Number(taken.has(a.partner_id)) - Number(taken.has(b.partner_id)) || b.star - a.star || b.lev - a.lev);
      by.get("no_hero_image")!.active = !heroes.length;
      heroes.forEach((h, i) => {
        const cell = maker(h); cell.setScale(0.82, 0.82, 1); cell.setPosition(65 + i % 5 * 125, -62 - Math.floor(i / 5) * 120, 0); scroll.content.addChild(cell);
        if (chosen.includes(h.partner_id) || taken.has(h.partner_id)) {
          const text = uiLabel(cell, "selected", taken.has(h.partner_id) ? "远航中" : "已选择", 0, 0, 115, 40, 25, taken.has(h.partner_id) ? new Color(230, 200, 170) : new Color(150, 255, 120));
          text.enableOutline = true; text.outlineColor = new Color(35, 20, 12); text.outlineWidth = 3;
        }
      });
      scroll.resize(Math.ceil(heroes.length / 5) * 120 + 10);
      const selectedCamp = by.get(`camp_btn${camp}`)!; by.get("img_select")!.setPosition(selectedCamp.position);
    };
    redraw = draw;
    for (let n = 0; n <= 5; n++) by.get(`camp_btn${n}`)?.on(Node.EventType.TOUCH_END, () => { if (!busy) { camp = n; draw(); } });
    label(by.get("quick_btn")?.getChildByName("label") ?? undefined, "一键调遣");
    by.get("quick_btn")!.on(Node.EventType.TOUCH_END, () => {
      if (busy) return;
      const order = orders.find(o => o.order_id === selectedOrder), c = order && config.orders[String(order.order_bid)];
      if (!c) return;
      chosen = automatic(c); draw(); if (!chosen.length) app.toast("没有满足条件的空闲英雄，可先领取已完成订单释放英雄");
    });
    by.get("dispatch_btn")!.on(Node.EventType.TOUCH_END, () => attempt(app, async () => {
      if (busy) return;
      const order = orders.find(o => o.order_id === selectedOrder), c = order && config.orders[String(order.order_bid)];
      if (!order || !c) return;
      if (!chosen.length || !meets(c, chosenHeroes())) return app.toast("不满足派遣条件");
      const missing = c.expend.find(([id, n]) => owned(id) < n);
      if (missing) return app.toast(`${itemNames[String(missing[0])]?.[0] ?? "材料"}不足`);
      await mutate(23802, { order_id: selectedOrder, assign_ids: chosen.map(partner_id => ({ partner_id })) }, () => w.close());
    }));
    return { ...w, draw };
  }, w => w.close());
  const openDispatch = async (id: number) => {
    if (busy) return;
    await store.refreshHeroes();
    if (!main.ready()?.root.active) return;
    selectedOrder = id; chosen = []; camp = 0;
    const w = await dispatch.front();
    if (!main.ready()?.root.active) return;
    w.show(true); w.draw();
  };

  const changed = () => { tell(); if (main.ready()?.root.active) attempt(app, main.ready()!.draw); dispatch.ready()?.draw(); };
  const read = (m: Msg) => {
    orders = ((m.order_list ?? []) as unknown as Order[]).map(o => ({ order_id: num(o.order_id), order_bid: num(o.order_bid), status: num(o.status), end_time: num(o.end_time), assign_ids: o.assign_ids ?? [] }));
    freeUsed = num(m.free_times); coinUsed = num(m.coin_times); changed();
  };
  const stops = [
    session.on(23800, read),
    session.on(23801, m => { const i = orders.findIndex(o => o.order_id === num(m.order_id)); const o = m as unknown as Order; if (i < 0) orders.push(o); else orders[i] = o; changed(); }),
    session.on(10302, () => { tell(); main.ready()?.status(); dispatch.ready()?.draw(); }),
    store.watch("bag", () => main.ready()?.status()), store.watch("heroes", () => dispatch.ready()?.draw()),
  ];
  const prior = session.last.get(23800); if (prior) read(prior);
  let lastRed = energyState().red, tick = 0;
  const timer = setInterval(() => {
    const red = energyState().red; if (lastRed !== red) { lastRed = red; tell(); }
    if (!main.ready()?.root.active && !dispatch.ready()?.root.active) return;
    main.ready()?.status();
    // Get authoritative completion state periodically; local clocks only control presentation.
    if (++tick % 15 === 0 && !busy) attempt(app, refresh);
  }, 1000);
  windows.layer("popup").once(Node.EventType.NODE_DESTROYED, () => { clearInterval(timer); stops.forEach(stop => stop()); watchers.clear(); });

  return {
    async open(isCurrent: () => boolean = () => true): Promise<void> {
      await refresh(); if (!isCurrent()) return;
      const w = await main.front(); if (!isCurrent()) return;
      await w.draw(); if (isCurrent()) w.show(true);
    },
    refresh,
    state: energyState,
    subscribe(fn: () => void) { watchers.add(fn); fn(); return () => { watchers.delete(fn); }; },
  };
}

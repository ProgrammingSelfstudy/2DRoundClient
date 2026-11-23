import { Node } from "cc";
import { attempt, type App } from "./app";
import { hasFile, loadJson } from "./cdn";
import { H, W } from "./design";
import { activityRows, FESTIVAL_TABLE, scheduledAims, scheduledTabs, sevenLoginDays, sevenLoginStatus,
  type FestivalConfig, type FestivalState } from "./festivalactivitydata";
import { buildFestivalLogin, buildScheduledActivities, buildSevenLogin, type FestivalActions, type FestivalSurface } from "./festivalactivityview";
import { buildReturnActivity } from "./festivalreturnview";
import { buildSeasonActivity } from "./festivalseasonview";
import { applyGrowthUpdate, GROWTH_ACTIVITY_TABLE, GROWTH_PROTOCOL, growthLevelStatus, growthTime, readGrowthState,
  type GrowthTables } from "./growthactivitydata";
import { uiNode } from "./moduleui";
import { payAlert } from "./paywidgets";
import type { FestivalEntry } from "./polishnav";
import type { Msg } from "./shared/proto/codec";

const ORDER = GROWTH_PROTOCOL.order;
const RETURN_INFO: Record<number, number> = { 101: 27900, 102: 27903, 103: 27905, 104: 27908 };
type Visit = FestivalState & {
  holder?: Node; surface?: FestivalSurface; alert?: Awaited<ReturnType<typeof payAlert>>;
  buildingAlert?: boolean; stale: boolean; refreshQueued: boolean;
};
type Mutation = [command: number, payload: Msg, result?: "flag"];

export function festivalActivityFeature(app: App, navigate: (target: string) => void, onWindow: (shown: boolean) => void) {
  const { session, store, windows } = app;
  let visit: Visit | undefined, pending: Promise<void> | undefined;
  let clock: ReturnType<typeof setInterval> | undefined, timeOffset = 0;
  const syncTime = (msg?: Msg) => {
    const time = Number(msg?.time);
    if (time > 0) timeOffset = time - Math.floor(Date.now() / 1000);
  };
  syncTime(session.last.get(1169));
  const now = () => Math.floor(Date.now() / 1000) + timeOffset;
  const live = (page: Visit) => visit === page && store.icons.includes(page.entry.icon);
  const request = (id: number, msg: Msg = {}) => session.request(id, msg, id);
  const window = windows.define("popup", async parent => {
    const config = await loadJson<FestivalConfig>(FESTIVAL_TABLE);
    const root = uiNode(parent, "festival_activities", 0, 0, W, H);
    root.active = false;
    return { root, config, growth: undefined as GrowthTables | undefined };
  }, handle => { handle.root.active = false; });

  function close() {
    const previous = visit;
    visit = undefined;
    window.hide();
    if (clock !== undefined) clearInterval(clock);
    clock = undefined;
    if (previous?.holder?.isValid) {
      previous.holder.active = false;
      if (previous.surface) previous.holder.destroy();
    }
    if (previous) onWindow(false);
  }

  function paintClock(page: Visit) {
    const time = page.endAt > 0 ? page.endAt <= now() ? "已结束" : growthTime(page.endAt - now()) : "";
    page.surface?.clock(time);
  }

  function paint(page: Visit) {
    if (!live(page)) return;
    const ticket = window.ready()?.config.returning.drawCost[0];
    if (page.entry.kind === "return") page.balance = store.items.reduce((count, item) =>
      count + (item.base_id === ticket ? item.quantity : 0), 0);
    page.surface?.paint(page);
    paintClock(page);
  }

  async function showAlert(page: Visit, title: string, description: string, action?: () => void) {
    if (!page.holder || page.buildingAlert || !live(page)) return;
    const parent = page.holder;
    page.buildingAlert = true;
    try {
      const alert = page.alert ?? await payAlert(parent);
      if (!live(page)) { if (alert.root.isValid) alert.root.destroy(); return; }
      page.alert = alert;
      const dismiss = () => { alert.root.active = false; };
      alert.root.active = true;
      alert.root.setSiblingIndex(parent.children.length - 1);
      alert.set(title, description, dismiss, action ? "确定" : "关闭", () => {
        dismiss();
        if (live(page)) action?.();
      });
    } finally { page.buildingAlert = false; }
  }

  async function readScheduledDetail(page: Visit) {
    const selected = page.schedule.find(tab => tab.id === page.tab);
    if (!selected || selected.endAt <= now()) return;
    const { msg } = await session.requestAny(16603, { bid: selected.id }, [16603],
      (_cmd, detail) => Number(detail.bid) === selected.id);
    if (!live(page) || page.tab !== selected.id) return;
    const seconds = Number(msg.remain_sec);
    page.endAt = seconds > 0 ? Math.min(now() + seconds, selected.endAt) : now();
    page.info = seconds > 0 ? msg : undefined;
  }

  async function readReturnTab(page: Visit) {
    const command = RETURN_INFO[page.tab];
    if (!command) return;
    const reply = await request(command);
    if (!live(page)) return;
    page.endAt = Number(reply.endtime) || 0;
    page.info = page.endAt > 0 ? reply : undefined;
  }

  async function refresh(page: Visit, full = false) {
    const { entry } = page;
    if (entry.kind === "seven") {
      const reply = await request(21100);
      if (!live(page)) return;
      page.info = reply;
      if (!page.selection) {
        const days = sevenLoginDays(reply);
        page.selection = Number(days.find(day => Number(day.status) === 2)?.day ?? days.find(day => Number(day.status) === 1)?.day ?? 1);
      }
    } else if (entry.kind === "festival" || entry.kind === "schedule") {
      if (full) {
        const frame = await request(16601);
        if (!live(page)) return;
        const previous = page.tab;
        page.schedule = scheduledTabs(entry, frame, now());
        page.tab = page.schedule.find(tab => tab.id === previous)?.id ?? page.schedule[0]?.id ?? 0;
        if (previous !== page.tab || !page.tab) {
          page.info = undefined;
          page.endAt = 0;
        }
        if (entry.kind === "schedule" && page.tab) {
          const red = await request(16602);
          if (!live(page)) return;
          page.attention = new Map(activityRows(red, "holiday_list").map(row => [Number(row.bid), Number(row.can_get_num)]));
        }
      }
      await readScheduledDetail(page);
    } else if (entry.kind === "return") {
      if (full) {
        const frame = await request(27902);
        if (!live(page)) return;
        page.returnDay = Number(frame.open_day);
        const config = window.ready()!.config.returning;
        page.tabs = Number(frame.is_open) === 1 && Number(frame.period) === 1 ? Object.values(config.tabs)
          .filter(tab => tab.min_day <= page.returnDay && page.returnDay <= tab.max_day)
          .map(tab => ({ id: tab.camp_id, title: tab.title, icon: tab.ico })).sort((left, right) => left.id - right.id) : [];
        if (!page.tabs.some(tab => tab.id === page.tab)) {
          page.tab = page.tabs[0]?.id ?? 0;
          page.info = undefined;
          page.endAt = 0;
        }
      }
      await readReturnTab(page);
    } else {
      const reply = await request(ORDER.overview);
      if (!live(page)) return;
      page.order = readGrowthState("order", reply);
      page.endAt = page.order.period === entry.period ? page.order.endAt : 0;
      if (page.order.period === entry.period) {
        const received = await request(ORDER.rewards);
        if (!live(page)) return;
        applyGrowthUpdate(page.order, ORDER.rewards, received);
      }
    }
    page.loaded = true;
    page.stale = false;
  }

  function run(page: Visit, job: () => Promise<void>) {
    if (!live(page) || page.busy) return;
    page.busy = true;
    paint(page);
    const before = pending;
    const work = Promise.resolve().then(async () => {
      if (before) await before.catch(() => {});
      if (!live(page)) return;
      await app.ensureConnected();
      if (live(page)) await job();
    });
    pending = work;
    attempt(app, async () => {
      try { await work; }
      catch (error) {
        if (!live(page)) return;
        page.stale = true;
        if (!page.surface) close();
        throw error;
      } finally {
        if (pending === work) pending = undefined;
        page.busy = false;
        if (live(page)) {
          paint(page);
          if (page.refreshQueued) {
            page.refreshQueued = false;
            run(page, () => refresh(page, true));
          }
        }
      }
    });
  }

  function select(id: number) {
    const page = visit;
    if (!page || page.busy || id === page.tab) return;
    if (page.entry.kind === "season") {
      if (id !== 1 && id !== 2) return;
      page.tab = id;
      paint(page);
      return;
    }
    if (!(page.entry.kind === "return" ? page.tabs : page.schedule).some(tab => tab.id === id)) return;
    page.tab = id;
    page.info = undefined;
    page.endAt = 0;
    run(page, () => refresh(page, page.stale));
  }

  function choose(id: number) {
    const page = visit;
    if (!page || !(id > 0 && id <= (page.entry.kind === "seven" ? 7 : 3))) return;
    page.selection = id;
    paint(page);
  }

  function mutation(page: Visit, id: number, confirmed: boolean): Mutation | undefined {
    if (page.endAt > 0 && now() >= page.endAt) return;
    const info = page.info;
    switch (page.entry.kind) {
      case "seven": return sevenLoginStatus(info, id) === 2 ? [21101, { day: id }] : undefined;
      case "festival":
      case "schedule":
        if (Number(info?.bid) === page.tab && scheduledAims(info).some(aim => aim.id === id && aim.status === 1)) {
          return [16604, { bid: page.tab, aim: id, arg: 0 }];
        }
        break;
      case "return":
        if (!info || !page.endAt) return;
        if (page.tab === 101 && Number(info.flag) === 0) return [27901, {}];
        if (page.tab === 103 && activityRows(info, "quest_list").some(row => Number(row.id) === id && Number(row.finish) === 1)) {
          return [27907, { id }];
        }
        if (page.tab === 104 && activityRows(info, "status_list").some(row => Number(row.day) === id && Number(row.status) === 1)) {
          return [27909, { day: id }];
        }
        if (page.tab === 102 && [1, 10].includes(id) && Number(info.draw_time) < Number(info.limit_draw_time)) {
          if (id === 1 && (Number(info.free_time) > 0 || page.balance >= window.ready()!.config.returning.drawCost[1])) {
            return [27904, { type: 1 }];
          }
          if (confirmed) return [27904, { type: id === 1 ? 2 : 3 }];
        }
        break;
      case "season": {
        const state = page.order;
        if (!state || state.period !== page.entry.period) return;
        if (page.tab === 2) {
          if (state.tasks.get(id)?.status === 1) return [ORDER.claimTask, { id }];
        } else {
          const levels = window.ready()?.growth?.order[state.period]?.levels ?? [];
          if (levels.some(level => (id === 0 || level.level === id) && growthLevelStatus(state, level) === 1)) {
            return [ORDER.claimLevel, { id }, "flag"];
          }
        }
      }
    }
  }

  function claim(page: Visit, id: number, confirmed = false) {
    if (!live(page) || page.busy) return;
    if (page.endAt && page.endAt <= now()) { app.toast("活动已结束"); return; }
    if (page.entry.kind === "return" && page.tab === 102 && page.info && !confirmed && !mutation(page, id, false)) {
      const { drawCost: [, cost], drawDiamondRate: rate } = window.ready()!.config.returning;
      const times = Math.min(id, Number(page.info.limit_draw_time) - Number(page.info.draw_time));
      if (times > 0) attempt(app, () => showAlert(page, "英雄祈愿", `祈愿${times}次需${times * cost}英雄祈愿券，不足时按每张${rate}钻石补足。`,
        () => claim(page, id, true)));
      return;
    }
    const selected = page.tab, endAt = page.endAt;
    const camp = page.schedule.find(tab => tab.id === selected)?.camp;
    run(page, async () => {
      if (page.stale) await refresh(page, true);
      if (!live(page) || selected !== page.tab || endAt && page.endAt && Math.abs(endAt - page.endAt) > 2
        || camp !== page.schedule.find(tab => tab.id === selected)?.camp) return;
      const command = mutation(page, id, confirmed);
      if (!command) return;
      const [send, payload, result = "code"] = command;
      const reply = await request(send, payload);
      if (!live(page)) return;
      app.toast(String(reply.msg || (Number(reply[result]) === 1 ? "领取成功" : "操作未成功")));
      await refresh(page);
    });
  }

  function open(entry: FestivalEntry) {
    if (!store.icons.includes(entry.icon) || !hasFile(FESTIVAL_TABLE)) return;
    const existing = visit;
    if (existing?.entry.icon === entry.icon) {
      if (existing.stale) run(existing, () => refresh(existing, true));
      return;
    }
    close();
    const current: Visit = { entry, tab: entry.kind === "season" ? 1 : 0, selection: entry.kind === "season" ? 1 : 0,
      schedule: [], tabs: [], attention: new Map(), endAt: 0, returnDay: 0, balance: 0, busy: false, loaded: false, stale: true, refreshQueued: false };
    visit = current;
    onWindow(true);
    const actions: FestivalActions = {
      close: () => { if (live(current)) close(); },
      select: id => { if (live(current)) select(id); },
      choose: id => { if (live(current)) choose(id); },
      claim: id => claim(current, id), notice: app.toast,
      rule: (title, message) => attempt(app, () => showAlert(current, title, message)),
      shortcut: target => { if (live(current)) { close(); navigate(target); } },
    };
    run(current, async () => {
      const handle = await window.front();
      if (!live(current)) return;
      const holder = uiNode(handle.root, "festival_visit", 0, 0, W, H);
      holder.active = false;
      current.holder = holder;
      try {
        if (entry.kind === "seven") current.surface = await buildSevenLogin(holder, handle.config, actions);
        else if (entry.kind === "festival") current.surface = await buildFestivalLogin(holder, entry, actions);
        else if (entry.kind === "schedule") current.surface = await buildScheduledActivities(holder, actions);
        else if (entry.kind === "return") current.surface = await buildReturnActivity(holder, handle.config.returning, actions);
        else {
          handle.growth ??= await loadJson<GrowthTables>(GROWTH_ACTIVITY_TABLE);
          current.surface = await buildSeasonActivity(holder, entry, handle.growth.order[entry.period], actions);
        }
        if (!live(current)) { holder.destroy(); return; }
        paint(current);
        holder.active = handle.root.active = true;
        clock = setInterval(() => paintClock(current), 1000);
        await refresh(current, true);
      } finally {
        if (!current.surface && holder.isValid) holder.destroy();
      }
    });
  }

  const stop = [store.follow("icons", () => { if (visit && !live(visit)) close(); }),
    store.follow("bag", () => { if (visit?.entry.kind === "return") paint(visit); }),
    session.onDisconnect(() => { if (visit) visit.stale = true; }), session.on(1169, syncTime),
    session.on(16607, msg => {
      const page = visit;
      if (!page || Number(msg.type) !== 0 || !(page.entry.kind === "schedule" || page.entry.kind === "festival")) return;
      if (page.busy) page.refreshQueued = true;
      else run(page, () => refresh(page, true));
    }),
    session.on(16606, msg => {
      const page = visit, bid = Number(msg.bid);
      if (!page?.schedule.some(row => row.id === bid)) return;
      page.attention.set(bid, Number(msg.can_get_num));
      if (page.tab === bid && !page.busy) run(page, () => refresh(page, page.stale));
      else paint(page);
    }),
    session.on(27906, msg => {
      const page = visit;
      if (page?.entry.kind !== "return" || page.tab !== 103 || !page.info) return;
      const rows = activityRows(page.info, "quest_list");
      page.info = { ...page.info, quest_list: rows.map(row => Number(row.id) === Number(msg.id) ? msg : row) };
      paint(page);
    }),
    ...[ORDER.taskUpdate, ORDER.progress, ORDER.rewards, ORDER.card].map(cmd => session.on(cmd, msg => {
      const page = visit;
      if (page?.entry.kind === "season" && page.order?.period === page.entry.period && applyGrowthUpdate(page.order, cmd, msg)) paint(page);
    })),
  ];
  windows.layer("popup").once(Node.EventType.NODE_DESTROYED, () => { stop.forEach(unsubscribe => unsubscribe()); close(); });
  return { open, close };
}

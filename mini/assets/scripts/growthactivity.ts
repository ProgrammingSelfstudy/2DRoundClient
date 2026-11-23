import { Node } from "cc";
import { attempt, type App } from "./app";
import { hasFile } from "./cdn";
import { applyGrowthUpdate, GROWTH_ACTIVITY_TABLE, GROWTH_PROTOCOL, growthEntry, growthIsOpen, growthKind, growthLevelStatus,
  growthPremiumReady, growthRemaining, growthShortcut, growthTime, readGrowthState, type GrowthState, type GrowthTask } from "./growthactivitydata";
import { buildGrowthActivityView, type GrowthDetail, type GrowthPaint, type GrowthTab } from "./growthactivityview";
import { entryUnavailable } from "./polishnav";
import type { Msg } from "./shared/proto/codec";

type GrowthWindow = Awaited<ReturnType<typeof buildGrowthActivityView>>;
type Visit = {
  icon: number;
  state?: GrowthState;
  surface?: Awaited<ReturnType<GrowthWindow["surface"]>>;
  detail?: { kind: GrowthDetail; panel: Awaited<ReturnType<GrowthWindow["detail"]>> };
  detailRevision: number;
  tab: GrowthTab;
  day: number;
  busy: boolean;
  stale: boolean;
};

export function growthActivityFeature(app: App, navigate: (entry: string) => void, onWindow: (shown: boolean) => void) {
  const { session, store, windows } = app;
  let visit: Visit | undefined;
  let pending: Promise<void> | undefined;
  let clock: ReturnType<typeof setInterval> | undefined;
  let timeOffset = 0;
  let shown = false;

  const syncClock = (frame?: Msg) => {
    const time = Number(frame?.time);
    if (time > 0) timeOffset = time - Math.floor(Date.now() / 1000);
  };
  syncClock(session.last.get(1169));
  const now = () => Math.floor(Date.now() / 1000) + timeOffset;
  const live = (current: Visit) => visit === current && store.icons.includes(current.icon);
  const request = (cmd: number, msg: Msg = {}) => session.request(cmd, msg, cmd);

  function paint(current: Visit, reset = false) {
    const model = viewModel(current);
    if (!model) return;
    current.surface?.paint(model, reset);
    if (current.detail) current.detail.panel.paint(model, current.detail.kind, reset);
    paintClock(current);
  }

  function paintClock(current: Visit) {
    const state = current.state;
    if (state) current.surface?.clock(growthIsOpen(state, now()) ? growthTime(growthRemaining(state, now())) : "已结束");
  }

  function viewModel(current: Visit): GrowthPaint | undefined {
    if (!current.state || !live(current)) return;
    const { state, tab, day } = current;
    return { state, tab, day, period: window.ready()?.tables[state.kind][state.period],
      busy: current.busy || !growthIsOpen(state, now()) };
  }

  function back() {
    if (!visit) return;
    visit.detailRevision++;
    visit.detail = undefined;
    window.ready()?.back();
  }

  function close() {
    visit = undefined;
    window.hide();
    if (clock !== undefined) clearInterval(clock);
    clock = undefined;
    if (shown) { shown = false; onWindow(false); }
  }

  async function refresh(current: Visit) {
    const kind = growthKind(growthEntry(current.icon)!);
    const protocol = GROWTH_PROTOCOL[kind];
    const reply = await request(protocol.overview);
    if (!live(current)) return;
    const state = readGrowthState(kind, reply);
    const cycleChanged = current.state?.period !== state.period || current.state?.endAt !== state.endAt;
    current.state = state;
    if (cycleChanged) current.day = state.day;
    if (state.period) {
      const commands = kind === "order" ? [protocol.rewards, GROWTH_PROTOCOL.order.card] : [protocol.rewards];
      for (const cmd of commands) {
        if (!live(current)) return;
        const msg = await request(cmd);
        if (live(current)) applyGrowthUpdate(state, cmd, msg);
      }
    }
    current.stale = false;
  }

  async function run(current: Visit, action: () => Promise<void>) {
    current.busy = true;
    paint(current);
    const operation = Promise.resolve().then(async () => {
      if (!live(current)) return;
      await app.ensureConnected();
      if (live(current)) await action();
    });
    pending = operation;
    try { await operation; }
    finally {
      if (pending === operation) pending = undefined;
      current.busy = false;
      if (live(current)) paint(current);
    }
  }

  function mutate(commandFor: (model: GrowthPaint) => [number, Msg] | undefined, resultField: "code" | "flag") {
    const current = visit;
    if (!current || !current.state || !live(current) || current.busy) return;
    if (!growthIsOpen(current.state, now())) { app.toast("活动已结束"); return; }
    const expected = current.state;
    attempt(app, () => run(current, async () => {
      if (current.stale) await refresh(current);
      const model = viewModel(current);
      if (!model || !growthIsOpen(model.state, now()) || model.state.period !== expected.period || model.state.endAt !== expected.endAt) return;
      const mutation = commandFor(model);
      if (!mutation) return;
      try {
        const reply = await request(...mutation);
        if (!live(current)) return;
        app.toast(String(reply.msg || (Number(reply[resultField]) === 1 ? "领取成功" : "暂不能领取")));
        await refresh(current);
      } catch (error) {
        current.stale = true;
        if (live(current)) throw error;
      }
    }));
  }

  const window = windows.define("popup", parent => buildGrowthActivityView(parent, {
    close, back,
    tab(tab) {
      if (!visit || !live(visit) || visit.tab === tab) return;
      visit.tab = tab;
      paint(visit, true);
    },
    day(day) {
      if (!visit?.state || !live(visit)) return;
      if (day > visit.state.day) { app.toast("该日尚未开启"); return; }
      visit.day = day;
      paint(visit, true);
    },
    detail(kind) {
      const current = visit;
      const view = window.ready();
      if (!current || !view || !live(current)) return;
      const revision = ++current.detailRevision;
      attempt(app, async () => {
        const panel = await view.detail(kind);
        const model = viewModel(current);
        if (!model || revision !== current.detailRevision) return;
        current.detail = { kind, panel };
        panel.paint(model, kind, true);
        view.showDetail(panel);
      });
    },
    claimTask(id) {
      mutate(({ state }) => state.tasks.get(id)?.status === 1 ? [GROWTH_PROTOCOL[state.kind].claimTask, { id }] : undefined, "code");
    },
    claimLevel(id) {
      mutate(({ state, period }) => {
        const row = period?.levels.find(level => level.level === id);
        return row && growthLevelStatus(state, row) === 1 ? [GROWTH_PROTOCOL[state.kind].claimLevel, { id }] : undefined;
      }, "flag");
    },
    claimPremium() {
      mutate(({ state, period }) => state.kind === "order" && period && growthPremiumReady(state, period.levels)
        ? [GROWTH_PROTOCOL.order.claimPremium, {}] : undefined, "flag");
    },
    shortcut(task: GrowthTask) {
      const target = growthShortcut(task);
      if (!target) { app.toast("该任务暂无快捷入口"); return; }
      close();
      navigate(target);
    },
    notice: text => app.toast(text),
  }), view => view.hide());

  const stop = [session.on(1169, syncClock),
    session.onDisconnect(() => { if (visit) visit.stale = true; }),
    store.watch("icons", () => { if (visit && !live(visit)) close(); }),
  ];
  ([GROWTH_PROTOCOL.seven, GROWTH_PROTOCOL.order] as const).forEach(protocol => {
    const commands = [protocol.taskUpdate, protocol.progress, protocol.rewards, ...("card" in protocol ? [protocol.card] : [])];
    commands.forEach(cmd => stop.push(session.on(cmd, msg => {
      const current = visit;
      if (current?.state && live(current) && applyGrowthUpdate(current.state, cmd, msg) && !current.busy) paint(current);
    })));
  });
  windows.layer("popup").once(Node.EventType.NODE_DESTROYED, () => {
    if (clock !== undefined) clearInterval(clock);
    visit = undefined;
    stop.forEach(unsubscribe => unsubscribe());
  });

  return {
    close,
    openIcon(id: number) {
      const entry = growthEntry(id);
      if (!entry) return false;
      if (!store.icons.includes(id) || !hasFile(GROWTH_ACTIVITY_TABLE)) { app.toast(entryUnavailable(entry.target)); return true; }
      if (visit?.icon === id) return true;
      close();
      const current: Visit = { icon: id, tab: entry.skin === "order" ? "levels" : "tasks", day: 0, detailRevision: 0, busy: true, stale: false };
      visit = current;
      attempt(app, async () => {
        try {
          await pending?.catch(() => {});
          if (!live(current)) return;
          await run(current, async () => {
            await refresh(current);
            if (!live(current)) return;
            if (!current.state || !growthIsOpen(current.state, now())) {
              close();
              app.toast(entryUnavailable(entry.target));
              return;
            }
            const view = await window.front();
            const surface = await view.surface(entry);
            if (!live(current)) return;
            current.surface = surface;
            view.show(surface);
            shown = true;
            onWindow(true);
            paint(current, true);
            clock = setInterval(() => { if (live(current)) paintClock(current); }, 1000);
          });
        } catch (error) {
          if (!live(current)) return;
          close();
          throw error;
        }
      });
      return true;
    },
  };
}

import { Node } from "cc";
import { attempt, type App } from "./app";
import { buildDaysRankDetail, buildDaysRankRules, buildDaysRankView } from "./daysrankview";
import { DAYSRANK_ICON } from "./polishnav";
import { DAYSRANK, daysRankClaimable, daysRankRemaining, readDaysRankBoard, readDaysRankTabs, readDaysRankTasks,
  type DaysRankBoard, type DaysRankTab, type DaysRankTask } from "./shared/daysrank";
import type { Msg } from "./shared/proto/codec";

type Visit = {
  tabs: DaysRankTab[]; id: number; revision: number; board?: DaysRankBoard; tasks: Map<number, DaysRankTask>;
  stale: boolean; claiming: boolean; expired: boolean; view?: Awaited<ReturnType<typeof buildDaysRankView>>;
};
const shortcuts: Readonly<Partial<Record<number, string>>> = {
  1: "campaign", 2: "tower", 4: "heroes", 5: "arena", 6: "endless", 7: "heroes",
};

export function daysRankFeature(app: App, navigate: (target: string) => void, onWindow: (shown: boolean) => void) {
  const { session, store, windows } = app;
  let visit: Visit | undefined, clock: ReturnType<typeof setInterval> | undefined;
  let pending = Promise.resolve(), timeOffset = 0, overlayRevision = 0;
  const live = (current: Visit) => visit === current && store.icons.includes(DAYSRANK_ICON);
  const now = () => Math.floor(Date.now() / 1000) + timeOffset;
  const endAt = (current: Visit) => current.board?.endAt || current.tabs.find(tab => tab.id === current.id)?.endAt || 0;
  const syncClock = (msg?: Msg) => {
    const time = Number(msg?.time);
    if (time > 0) timeOffset = time - Math.floor(Date.now() / 1000);
    if (visit) tick(visit);
  };
  syncClock(session.last.get(1169));

  const detail = windows.define("popup", parent => buildDaysRankDetail(parent, closeOverlay), view => { view.root.active = false; });
  const rules = windows.define("popup", parent => buildDaysRankRules(parent, closeOverlay), view => { view.root.active = false; });
  const window = windows.define("popup", parent => buildDaysRankView(parent, {
    close, select, claim,
    detail() {
      const current = visit;
      if (!current || !live(current)) return;
      const board = current.board;
      if (!board) { app.toast("排行榜查询中"); return; }
      if (!board.players.length) { app.toast("该排行榜暂无数据"); return; }
      const name = current.view?.ranks.find(rank => rank.id === current.id)?.name ?? "详细排行";
      closeOverlay();
      const revision = overlayRevision;
      attempt(app, async () => {
        const panel = await detail.front();
        if (live(current) && revision === overlayRevision) panel.show(board, name, store.role.name);
      });
    },
    rules() {
      const current = visit;
      if (!current || !live(current)) return;
      const tips = current.view?.ranks.find(rank => rank.id === current.id)?.tips;
      if (!tips) return;
      closeOverlay();
      const revision = overlayRevision;
      attempt(app, async () => {
        const panel = await rules.front();
        if (live(current) && revision === overlayRevision) panel.show(tips);
      });
    },
    go() {
      const target = shortcuts[visit?.id ?? 0];
      if (!target) { app.toast("幸运探宝暂未开放"); return; }
      close();
      navigate(target);
    },
    recharge() { close(); navigate("recharge"); },
    notice: text => app.toast(text),
  }), view => { view.root.active = false; });

  function closeOverlay() {
    overlayRevision++;
    detail.hide();
    rules.hide();
  }

  function close() {
    const shown = !!visit?.view;
    visit = undefined;
    if (clock !== undefined) clearInterval(clock);
    clock = undefined;
    closeOverlay();
    window.hide();
    if (shown) onWindow(false);
  }

  function paint(current: Visit, reset = false) {
    if (!current.view || !live(current)) return;
    const deadline = endAt(current), time = now(), remaining = daysRankRemaining(deadline, time);
    current.expired = remaining === 0;
    current.view.paint({ ...current, endAt: deadline, now: time, busy: current.claiming }, reset);
    current.view.clock(remaining);
  }

  function tick(current: Visit) {
    if (!current.view || !live(current)) return;
    const remaining = daysRankRemaining(endAt(current), now());
    if ((remaining === 0) !== current.expired) paint(current);
    else current.view.clock(remaining);
  }

  function run(current: Visit, work: () => Promise<void>, failed?: () => void) {
    const job = pending.then(async () => {
      if (!live(current)) return;
      try { await work(); }
      catch (error) { if (live(current)) { failed?.(); throw error; } }
    });
    pending = job.catch(() => {});
    attempt(app, () => job);
  }

  async function refreshTasks(current: Visit) {
    const stop = session.on(DAYSRANK.tasks, msg => {
      if (!live(current)) return;
      current.tasks = readDaysRankTasks(msg);
      current.stale = false;
    });
    try {
      await session.request(DAYSRANK.tasks, {}, DAYSRANK.tasks);
      paint(current);
    } finally { stop(); }
  }

  async function refreshBoard(current: Visit, id: number, revision: number) {
    if (!live(current) || current.revision !== revision) return;
    const { msg } = await session.requestAny(DAYSRANK.board, { id }, [DAYSRANK.board], (_, reply) => Number(reply.id) === id);
    if (!live(current) || current.revision !== revision) return;
    current.board = readDaysRankBoard(msg);
    paint(current);
  }

  function select(id: number) {
    const current = visit;
    if (!current || !live(current) || current.claiming || !current.tabs.some(tab => tab.id === id)) return;
    if (id === current.id && current.board && !current.stale) return;
    const revision = ++current.revision;
    current.id = id;
    current.board = undefined;
    closeOverlay();
    paint(current, true);
    run(current, async () => {
      if (current.revision !== revision) return;
      await app.ensureConnected();
      if (!live(current) || current.revision !== revision) return;
      if (current.stale) await refreshTasks(current);
      await refreshBoard(current, id, revision);
    });
  }

  function claim(id: number) {
    const current = visit;
    if (!current || !live(current) || current.claiming || !daysRankClaimable(current.tasks.get(id), endAt(current), now())) return;
    if (!current.view?.ranks.find(rank => rank.id === current.id)?.tasks.some(task => task.id === id)) return;
    current.claiming = true;
    paint(current);
    run(current, async () => {
      try {
        await app.ensureConnected();
        if (!live(current)) return;
        if (current.stale) await refreshTasks(current);
        const task = current.tasks.get(id);
        if (!live(current) || !daysRankClaimable(task, endAt(current), now())) return;
        const { msg } = await session.requestAny(DAYSRANK.claim, { quest_id: id }, [DAYSRANK.claim], (_, reply) => Number(reply.quest_id) === id);
        if (!live(current)) return;
        const claimed = Number(msg.result) === 1;
        if (claimed && task) current.tasks.set(id, { ...task, status: 2 });
        app.toast(String(msg.msg || (claimed ? "领取成功" : "暂不能领取")));
        await refreshTasks(current);
      } catch (error) {
        current.stale = true;
        throw error;
      } finally {
        current.claiming = false;
        paint(current);
      }
    });
  }

  const stop = [session.on(1169, syncClock), session.onDisconnect(() => { if (visit) visit.stale = true; }),
    session.on(DAYSRANK.taskUpdate, msg => {
      const current = visit;
      if (!current || !live(current)) return;
      current.tasks = readDaysRankTasks(msg, current.tasks);
      paint(current);
    }),
    store.watch("icons", () => { if (visit && !live(visit)) close(); }),
  ];
  windows.layer("popup").once(Node.EventType.NODE_DESTROYED, () => {
    if (clock !== undefined) clearInterval(clock);
    visit = undefined;
    stop.forEach(unsubscribe => unsubscribe());
  });

  return {
    close,
    open() {
      if (visit || !store.icons.includes(DAYSRANK_ICON)) return;
      const current: Visit = { tabs: [], id: 0, revision: 0, tasks: new Map(), stale: false, claiming: false, expired: false };
      visit = current;
      run(current, async () => {
        await app.ensureConnected();
        if (!live(current)) return;
        const { msg } = await session.requestAny(DAYSRANK.overview, { is_cluster: 0 }, [DAYSRANK.overview], (_, reply) => Number(reply.is_cluster) === 0);
        if (!live(current)) return;
        current.tabs = readDaysRankTabs(msg).filter(tab => tab.endAt > now());
        if (!current.tabs.length) { close(); app.toast("冲榜活动暂未开放或已结束"); return; }
        current.id = current.tabs[0].id;
        await refreshTasks(current);
        if (!live(current)) return;
        const view = await window.front();
        if (!live(current)) return;
        current.view = view;
        paint(current, true);
        onWindow(true);
        clock = setInterval(() => tick(current), 1000);
        await refreshBoard(current, current.id, current.revision);
      }, () => { if (!current.view) close(); });
    },
  };
}

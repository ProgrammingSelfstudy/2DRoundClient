import { Node } from "cc";
import { attempt, type App } from "./app";
import { entryLock } from "./polishnav";
import { buildFailWindow } from "./battlefail";
import { Feed, runFight } from "./battleflow";
import { buildBattleScene } from "./battlescene";
import { hasFile, loadJson } from "./cdn";
import type { FormationFeature } from "./formation";
import type { Msg } from "./shared/proto/codec";
import { buildTowerPage, TOWER_DATA, type TowerConfig, type TowerMilestone, type TowerState } from "./startowerpage";
import { buildTowerStatistics } from "./startowerstatistics";
import { buildTowerDetail, buildTowerMilestones, buildTowerPrompt, buildTowerRank, buildTowerReplays,
  buildTowerResult, buildTowerReward, towerAwards, towerRows } from "./startowerwindows";

const FORM_TOWER = 17;
const COMBAT_TOWER = 7;

export function starTowerFeature(app: App, formation: FormationFeature, onShow: (value: boolean) => void) {
  const { session, store, windows, log } = app;
  let data: TowerConfig;
  let shown = false, busy = false, fighting = false;
  let generation = 0, selected = 0, recordGeneration = 0;
  const state: TowerState = { cleared: 0, count: 0, bought: 0, buysLeft: 0, price: 0, canClaim: false };
  const statuses = new Map<number, number>();
  let recording: Promise<Msg> | undefined;

  const tap = (f: () => Promise<unknown>) => attempt(app, f);
  const page = windows.define("full", parent => buildTowerPage(parent, data, {
    close, rules: () => tap(openRules), buy: () => tap(() => offerPurchase()), awards: () => tap(openAwards),
    rank: () => tap(openRank), floor: floor => tap(() => openFloor(floor)),
  }), w => w.show(false));
  const detail = windows.define("popup", parent => buildTowerDetail(parent, {
    fight: () => tap(setFormation), sweep: () => tap(() => sweepFloor(selected)), replays: () => tap(openReplays),
  }), w => w.close());
  const milestones = windows.define("popup", parent => buildTowerMilestones(parent, row => tap(() => claim(row)), () => {
    milestones.hide();
    page.ready()?.focus(state.cleared + 1);
  }), w => w.close());
  const prompt = windows.define("popup", buildTowerPrompt, w => w.close());
  const reward = windows.define("popup", buildTowerReward, w => w.close());
  const rank = windows.define("popup", buildTowerRank, w => w.close());
  const replays = windows.define("popup", parent => buildTowerReplays(parent, (id, sid) => tap(() => playReplay(id, sid))), w => w.close());
  const battle = windows.define("battle", parent => buildBattleScene(parent, "battle", data.units), w => { w.stop(); w.show(false); });
  const fail = windows.define("popup", buildFailWindow, w => w.close());
  const result = windows.define("popup", parent => buildTowerResult(parent, () => battle.hide(), () => {
    const next = state.cleared + 1;
    if (next <= data.floors.length) tap(() => challenge(next));
  }), w => w.close());
  const statistics = windows.define("popup", parent => buildTowerStatistics(parent, data.unitHeads, () => pauseSettlement(false)), w => w.close());

  function close() {
    generation++;
    recordGeneration++;
    if (!shown) return;
    shown = false;
    [page, detail, milestones, prompt, reward, rank, replays, statistics, fail, result, battle].forEach(win => win.hide());
    onShow(false);
  }

  const visible = () => shown && (page.ready()?.root.activeInHierarchy ?? false);
  const isCurrent = (at: number) => generation === at && visible();
  const lockMessage = () => entryLock("tower", { level: store.role.lev, maxStage: 0 }, { level: data.level });

  function paint(focus = false) {
    if (!data) return;
    const vip = Math.max(0, Math.min(store.role.vipLev, data.vipBuys.length - 1));
    state.buysLeft = Math.max(0, data.vipBuys[vip] - state.bought);
    state.price = state.buysLeft ? data.prices[state.bought] ?? 0 : 0;
    state.canClaim = Array.from(statuses.values()).includes(1);
    if (!visible()) return;
    page.ready()!.set(state, focus);
    if (detail.ready()?.root.active && selected) tap(() => detail.ready()!.render(data.floors[selected - 1], selected > state.cleared, state));
    if (milestones.ready()?.root.active) milestones.ready()!.set(data.milestones, statuses);
  }

  function applyStatuses(rows: unknown) {
    for (const row of towerRows(rows)) statuses.set(Number(row.id), Number(row.status));
  }

  function applyCount(msg: Msg) {
    state.count = Number(msg.count);
    if (msg.buy_count !== undefined) state.bought = Number(msg.buy_count);
  }

  let refreshing: Promise<boolean> | undefined;
  function refresh() {
    if (refreshing) return refreshing;
    refreshing = session.request(11320, {}, 11320).then(msg => {
      if (Number(msg.result) !== 1) { app.toast(lockMessage() ?? String(msg.msg || "暂时无法进入海底监狱")); return false; }
      state.cleared = Number(msg.max_tower);
      applyCount(msg);
      statuses.clear();
      applyStatuses(msg.award_list);
      paint();
      return true;
    }).finally(() => { refreshing = undefined; });
    return refreshing;
  }

  async function loadRankTop(at = generation) {
    const reply = await session.request(11327, {}, 11327);
    if (isCurrent(at)) page.ready()!.setRank(towerRows(reply.rank_lists).map(row => ({ name: String(row.name), tower: Number(row.tower) })));
  }

  const stop = session.on(11329, msg => { applyStatuses(msg.award_list); paint(); });
  const stopRole = store.watch("role", () => { if (visible()) paint(); });
  windows.layer("full").once(Node.EventType.NODE_DESTROYED, () => { stop(); stopRole(); });

  async function open() {
    if (visible() || busy) return;
    const at = ++generation;
    if (!hasFile(TOWER_DATA)) { app.toast("当前资源版本缺少海底监狱素材"); return; }
    data ??= await loadJson<TowerConfig>(TOWER_DATA);
    if (at !== generation) return;
    const locked = lockMessage();
    if (locked) { app.toast(locked); return; }
    await app.ensureConnected();
    if (at !== generation || !(await refresh())) return;
    const w = await page.front();
    if (at !== generation) return;
    log.record("tower");
    shown = true;
    w.show(true);
    paint(true);
    onShow(true);
    tap(() => loadRankTop(at));
  }

  async function openFloor(floor: number) {
    if (busy || !visible()) return;
    if (floor > state.cleared + 1) { app.toast("当前关卡未开启"); return; }
    const at = generation, record = ++recordGeneration;
    selected = floor;
    recording = undefined;
    const w = await detail.front();
    if (!isCurrent(at) || record !== recordGeneration) return;
    w.setReplay();
    w.show(true);
    recording = session.request(11325, { tower: floor }, 11325);
    const records = recording.then(reply => {
      if (isCurrent(at) && record === recordGeneration) {
        w.setReplay(towerRows(reply.tower_replay_data));
      }
    }, error => {
      if (isCurrent(at) && record === recordGeneration) { recording = undefined; w.setReplay([]); }
      throw error;
    });
    await Promise.all([w.render(data.floors[floor - 1], floor > state.cleared, state), records]);
  }

  async function openReplays() {
    if (!recording || busy) return;
    const at = generation, record = recordGeneration;
    const [w, reply] = await Promise.all([replays.front(), recording]);
    if (isCurrent(at) && record === recordGeneration && detail.ready()?.root.active) w.open(reply, store.role.faceId);
  }

  async function openAwards() {
    if (!visible() || busy) return;
    const at = generation;
    const w = await milestones.front();
    if (!isCurrent(at)) return;
    w.set(data.milestones, statuses, true);
    w.show(true);
  }

  async function openRank() {
    if (!visible() || busy) return;
    const at = generation;
    const [w, reply] = await Promise.all([rank.front(), session.request(12900, { type: 3, start: 1, num: 100 }, 12900)]);
    if (isCurrent(at)) w.open(reply);
  }

  async function openRules() {
    if (!visible() || busy) return;
    const at = generation;
    const w = await prompt.front();
    if (isCurrent(at)) w.open("海底监狱规则", `1. 首次挑战每层免费，首通可获得进阶石。\n2. 已通关的楼层可扫荡，扫荡和重复挑战消耗次数。\n3. 每天${data.reset}:00重置次数，赠送${data.free}次免费挑战，可用钻石购买次数。\n4. 达到指定层数后，可在奖励总览领取通关奖励。`);
  }

  async function mutate(action: (at: number) => Promise<void>) {
    if (busy || !visible()) return;
    const at = generation;
    busy = true;
    try {
      await app.ensureConnected();
      if (isCurrent(at)) await action(at);
    } finally {
      busy = false;
    }
  }

  async function claim(row: TowerMilestone) {
    if (statuses.get(row.id) !== 1) return;
    await mutate(async at => {
      const reply = await session.request(11328, { id: row.id }, 11328);
      if (Number(reply.result) !== 1) { app.toast(String(reply.msg)); return; }
      statuses.set(row.id, 2);
      paint();
      if (!isCurrent(at) || !milestones.ready()?.root.active) return;
      const w = await reward.front();
      if (isCurrent(at)) await w.open(`第${row.tower}层通关奖励`, row.award);
    });
  }

  async function offerPurchase(after?: () => Promise<void>) {
    if (busy || !visible()) return;
    const at = generation;
    await app.ensureConnected();
    if (!isCurrent(at) || !(await refresh()) || !isCurrent(at)) return;
    if (after && state.count > 0) { await after(); return; }
    if (!state.price) { app.toast("本日购买次数已达上限"); return; }
    const price = state.price;
    const w = await prompt.front();
    if (!isCurrent(at)) return;
    w.open("购买挑战次数", `是否花费${price}钻石购买一次挑战次数？`, () => tap(async () => {
      let purchased = false;
      await mutate(async () => {
        if (state.price !== price) { app.toast("购买价格已变化，请重新确认"); return; }
        const reply = await session.request(11321, {}, 11321);
        applyCount(reply);
        paint();
        purchased = Number(reply.result) === 1;
        app.toast(String(reply.msg));
      });
      if (purchased && isCurrent(at)) await after?.();
    }));
  }

  async function sweepFloor(floor: number) {
    if (floor > state.cleared || floor < 1) return;
    if (!state.count) { await offerPurchase(() => sweepFloor(floor)); return; }
    await mutate(async at => {
      const feed = new Feed(session, [11323]);
      try {
        const reply = await session.request(11324, { tower: floor }, 11324);
        applyCount(reply);
        paint();
        if (Number(reply.result) !== 1) { app.toast(String(reply.msg)); return; }
        const settlement = (await feed.take([11323])).msg;
        if (!isCurrent(at)) return;
        const w = await reward.front();
        if (isCurrent(at)) await w.open(`${data.floors[floor - 1].name}扫荡奖励`, towerAwards(settlement.award));
      } finally {
        feed.close();
      }
    });
  }

  async function setFormation() {
    if (busy || !visible()) return;
    const at = generation, floor = selected;
    const isOpen = () => isCurrent(at) && floor === selected && !!detail.ready()?.root.activeInHierarchy;
    if (!isOpen()) return;
    if (floor <= state.cleared && !state.count) { await offerPurchase(setFormation); return; }
    await formation.open(() => challenge(floor), { kind: FORM_TOWER, isOpen });
  }

  function pauseSettlement(paused: boolean) {
    result.ready()?.pause(paused);
    fail.ready()?.pause(paused);
  }

  async function openStatistics(report: Msg, actor: string, replayID = 0) {
    const at = generation;
    pauseSettlement(true);
    try {
      const w = await statistics.front();
      if (isCurrent(at)) w.open(report, actor, replayID > 0 ? () => tap(() => playReplay(replayID, "")) : undefined);
    } finally {
      if (!statistics.ready()?.root.active) pauseSettlement(false);
    }
  }

  async function challenge(floor: number) {
    await mutate(async at => {
      const feed = new Feed(session, [20027, 20002, 20004, 11323]);
      fighting = true;
      let showingResult = false;
      try {
        const scene = await battle.front();
        if (!isCurrent(at) || feed.closed) return;
        const reply = await session.request(11322, { tower: floor }, 11322);
        if (Number(reply.result) !== 1) { app.toast(String(reply.msg)); return; }
        detail.hide();
        const next = await feed.take([20027, 11323]);
        if (next.cmd === 20027 && Number(next.msg.combat_type) !== COMBAT_TOWER) throw new Error("海底监狱战斗未能开始");
        const settlement = next.cmd === 11323 ? next.msg : await runFight(feed, scene, next.msg, data.map, 11323);
        if (!isCurrent(at)) return;
        const before = state.cleared;
        state.cleared = Number(settlement.max_tower);
        applyCount(settlement);
        paint(state.cleared !== before);
        const actor = String(next.cmd === 20027 ? next.msg.actor_role_name : store.role.name);
        const onStats = towerRows(settlement.hurt_statistics).length
          ? () => tap(() => openStatistics(settlement, actor, Number(settlement.replay_id))) : undefined;
        if (Number(settlement.result) !== 1) {
          const w = await fail.front();
          showingResult = true;
          void w.open(`海底监狱 · ${data.floors[floor - 1].name}`, onStats).then(() => { if (!fighting) battle.hide(); });
          return;
        }
        if (state.cleared > before) tap(() => loadRankTop(at));
        const w = await result.front();
        if (!isCurrent(at)) return;
        await w.open(settlement, state.cleared < data.floors.length && floor === state.cleared, onStats);
        showingResult = true;
      } finally {
        feed.close();
        if (!showingResult) battle.hide();
        fighting = false;
      }
    });
  }

  async function playReplay(id: number, sid: string) {
    await mutate(async at => {
      const feed = new Feed(session, [20027, 20002, 20004, 20006]);
      fighting = true;
      let started = false, finished = false;
      const restoreList = replays.ready()?.root.active ? replays.ready() : null;
      const restoreFloor = detail.ready()?.root.active ? detail.ready() : null;
      try {
        const scene = await battle.front();
        if (!isCurrent(at) || feed.closed) return;
        const reply = await session.request(20036, { replay_id: id, replay_srv_id: sid }, 20036);
        if (Number(reply.code) !== 1) { app.toast(String(reply.msg)); return; }
        started = true;
        statistics.hide();
        result.hide();
        fail.hide();
        replays.hide();
        detail.hide();
        const opening = (await feed.take([20027])).msg;
        if (Number(opening.combat_type) !== COMBAT_TOWER) throw new Error("录像类型不匹配");
        const report = await runFight(feed, scene, opening, data.map, 20006);
        finished = true;
        if (isCurrent(at) && towerRows(report.hurt_statistics).length) await openStatistics(report, String(opening.actor_role_name ?? ""));
      } finally {
        if (started && !finished && !feed.closed) {
          try { feed.send(20062); } catch { /* disconnected during playback */ }
        }
        feed.close();
        battle.hide();
        if (started && isCurrent(at)) { restoreFloor?.show(true); restoreList?.show(true); }
        fighting = false;
      }
    });
  }

  return { open, close, fighting: () => fighting };
}

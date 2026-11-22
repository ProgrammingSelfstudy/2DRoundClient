import { Node } from "cc";
import { attempt, type App } from "./app";
import {
  ARENA_COMBAT, ARENA_DEFENSE, ARENA_LEVEL, ARENA_UI, arenaApi, arenaAttemptCost, arenaChestStatus, arenaRefreshSeconds,
  arenaResult, arenaTicketCount, type ArenaArt, type ArenaLobby, type ArenaOpponent, type ArenaRewards, type Ranking,
} from "./arenadata";
import { buildArenaPage } from "./arenapage";
import { buildArenaOpponent, buildArenaPurchase, buildArenaReports, buildArenaResult, buildArenaStats } from "./arenapanels";
import { buildGlobalRank, buildRankMenu } from "./arenarank";
import { BATTLE, arenaLine, arenaTap } from "./arenawidgets";
import { Feed, runFight } from "./battleflow";
import { buildBattleScene } from "./battlescene";
import { hasFile, loadJson } from "./cdn";
import { H, W } from "./design";
import type { FormationFeature } from "./formation";
import { WHITE, uiImage } from "./moduleui";
import type { Msg } from "./shared/proto/codec";
import { blockInput } from "./ui";

const OK = 1;
const REFRESH_COOLDOWN = 3;
const CHALLENGE_RESULT = 20210, REPLAY_END = 20006;

export function arenaFeature(app: App, formation: FormationFeature) {
  const { session, store, windows } = app;
  const api = arenaApi(session);
  const tap = (f: () => Promise<unknown>) => attempt(app, f);
  const tickets = () => arenaTicketCount(store.items);
  let opened = false, busy = false, fighting = false, generation = 0, rankGeneration = 0;
  let lobby: ArenaLobby | null = null, rewardState: ArenaRewards | null = null;
  let settlement: Msg | undefined;
  let refreshUntil = 0;
  let tick: ReturnType<typeof setInterval> | undefined;
  let skipNext = false, reportAttention = Number(session.last.get(20223)?.flag) === 1;
  let endPlayback: (() => void) | undefined;
  let artwork: Promise<ArenaArt> | undefined;
  const art = () => artwork ??= loadJson<ArenaArt>(ARENA_UI).catch(e => { artwork = undefined; throw e; });

  const page = windows.define("popup", async parent => buildArenaPage(parent, await art(), {
    close, refresh: () => tap(refresh), defense: () => tap(defense), buy: () => tap(openPurchase),
    reports: () => tap(openReports), rank: () => tap(openArenaRank),
    detail: o => tap(() => openOpponent(o)), challenge: o => tap(() => selectOpponent(o)),
    chest: count => tap(() => openChest(count)), skip: () => tap(toggleSkip),
    unavailable: () => app.toast("暂未开放"),
  }), w => w.show(false));
  const detail = windows.define("popup", parent => buildArenaOpponent(parent, () => detail.hide(), o => tap(() => selectOpponent(o))), w => w.show(false));
  const purchase = windows.define("popup", parent => buildArenaPurchase(parent, () => purchase.hide(), count => tap(() => buy(count))), w => w.show(false));
  const reports = windows.define("popup", parent => buildArenaReports(parent, () => reports.hide(), id => tap(() => replay(id))), w => w.show(false));
  const result = windows.define("popup", async parent => buildArenaResult(parent, await art(), () => result.hide(), () => tap(openStats)), w => {
    stats.hide();
    w.show(false);
    settlement = undefined;
  });
  const stats = windows.define("popup", parent => buildArenaStats(parent, () => stats.hide()), w => w.show(false));
  const rankMenu = windows.define("popup", parent => buildRankMenu(parent, () => rankMenu.hide(), kind => tap(() => openBoard(kind)),
    () => app.toast("跨服排行榜暂未开放")), w => { ++rankGeneration; w.show(false); });
  const globalRank = windows.define("popup", async parent => {
    const stages = await loadJson<Record<string, [string]>>("tables/dungeons.json");
    return buildGlobalRank(parent, id => stages[id]?.[0] ?? `关卡 ${id}`, () => globalRank.hide());
  }, w => { ++rankGeneration; w.show(false); });

  const battle = windows.define("popup", async parent => {
    const scene = await buildBattleScene(parent, "battle");
    blockInput(scene.root, W, H);
    const [skip, exit] = await Promise.all([
      uiImage(scene.root, "arena_skip", BATTLE, "battle_10028.png", W - 41, H / 2 + 175, 78, 49, [20, 24, 1, 2]),
      uiImage(scene.root, "arena_exit_replay", BATTLE, "battle_exit.png", W - 60, H - 140),
    ]);
    arenaLine(skip, "skip_label", "跳过", 39, 24, 74, 24, WHITE);
    for (const button of [skip, exit]) arenaTap(button, () => endPlayback?.());
    return { root: scene.root, scene, skip, exit };
  }, w => { w.scene.stop(); w.scene.show(false); });

  const current = (at: number) => opened && at === generation;
  const cooldown = () => arenaRefreshSeconds(refreshUntil / 1000, performance.now() / 1000);
  const attemptCost = () => arenaAttemptCost(lobby?.standing.free ?? 0, tickets());

  function paint() {
    if (!opened) return;
    page.ready()?.setControls(lobby, tickets(), cooldown());
    const offer = purchase.ready();
    if (offer?.root.active) offer.set(store.assets.gold, busy);
  }
  function markReports(on: boolean) {
    reportAttention = on;
    page.ready()?.reportAttention(on);
  }

  function close() {
    ++generation;
    ++rankGeneration;
    opened = busy = false;
    lobby = rewardState = null;
    clearInterval(tick);
    for (const win of [page, detail, purchase, reports, result, stats, rankMenu, globalRank, battle]) win.hide();
  }

  const stopBag = store.watch("bag", paint);
  const stopAssets = store.watch("assets", paint);
  const stopReports = session.on(20223, row => markReports(Number(row.flag) === 1));
  windows.layer("popup").once(Node.EventType.NODE_DESTROYED, () => {
    close();
    stopBag();
    stopAssets();
    stopReports();
  });

  async function exclusive(work: (at: number) => Promise<void>) {
    if (busy || !opened) return;
    const at = generation;
    busy = true;
    paint();
    try {
      await app.ensureConnected();
      if (current(at)) await work(at);
    } finally {
      if (current(at)) { busy = false; paint(); }
    }
  }

  async function syncLobby(at: number) {
    const p = page.ready()!;
    try {
      const next = await api.lobby();
      if (!current(at)) return;
      lobby = next;
      const wait = arenaRefreshSeconds(next.standing.refreshAt, Date.now() / 1000);
      refreshUntil = performance.now() + Math.min(REFRESH_COOLDOWN, wait) * 1000;
      await p.setLobby(lobby, "");
    } catch (e) {
      if (!current(at)) return;
      console.warn("竞技场列表", e);
      lobby = null;
      await p.setLobby(null, "竞技场资料加载失败，请刷新");
    }
    paint();
  }

  async function syncRewards(at: number) {
    const state = await api.rewards();
    if (current(at)) {
      rewardState = state;
      page.ready()?.setRewards(state, skipNext);
    }
  }

  async function open() {
    if (opened) return;
    if (store.role.lev < ARENA_LEVEL) { app.toast(`竞技场需达到 ${ARENA_LEVEL} 级`); return; }
    if (!hasFile(ARENA_UI)) { app.toast("当前资源版本缺少竞技场素材"); return; }
    close();
    opened = true;
    const at = generation;
    try {
      const p = await page.front();
      if (!current(at)) return;
      await p.setLobby(null, "正在加载竞技场…");
      if (!current(at)) return;
      p.setTab(0);
      p.setRewards(null, false);
      p.reportAttention(reportAttention);
      p.show(true);
      tick = setInterval(paint, 500);
      await exclusive(readArena);
    } catch (e) {
      if (!current(at)) return;
      if (!page.ready()?.root.active) close();
      else if (!lobby) await page.ready()!.setLobby(null, "竞技场资料加载失败，请刷新");
      throw e;
    }
  }

  async function readArena(at: number) {
    await Promise.all([syncLobby(at), syncRewards(at).catch(error => console.warn("竞技场宝箱", error))]);
  }

  async function refresh() {
    const remaining = cooldown();
    if (lobby && remaining > 0) { app.toast(`请在${remaining}秒后刷新`); return; }
    await exclusive(async at => {
      if (lobby) {
        const reply = await api.refresh();
        if (!current(at)) return;
        if (Number(reply.code) !== OK) app.toast(String(reply.msg || "刷新失败"));
      }
      await readArena(at);
    });
  }

  async function defense() {
    await exclusive(at => formation.open(undefined, { kind: ARENA_DEFENSE, onlyTab: "竞技场防守", isOpen: () => current(at) }));
  }

  async function openOpponent(o: ArenaOpponent) {
    await exclusive(async at => {
      try {
        const [w, entry] = await Promise.all([detail.front(), api.detail(o)]);
        if (!current(at)) return;
        w.set(entry);
        w.show(true);
      } catch (e) {
        if (!current(at)) return;
        console.warn("竞技场对手", e);
        app.toast("对手资料已变化，请刷新列表");
        await syncLobby(at);
      }
    });
  }

  function available(o: ArenaOpponent) {
    const entry = lobby?.opponents.find(row => row.slot === o.slot && row.id === o.id && row.server === o.server);
    if (!entry) { app.toast("对手已变化，请刷新列表"); return false; }
    if (entry.fought) { app.toast("已经挑战过该对手"); return false; }
    if (attemptCost() === "none") { app.toast("挑战次数不足"); return false; }
    return true;
  }

  async function selectOpponent(o: ArenaOpponent) {
    if (busy || !opened || !available(o)) return;
    await exclusive(async at => {
      detail.hide();
      await formation.open(() => challenge(o), {
        kind: 0, onlyTab: "队伍", arenaAttack: true, isOpen: () => current(at),
      });
    });
  }

  async function openPurchase() {
    if (!opened || busy) return;
    const at = generation;
    const w = await purchase.front();
    if (current(at)) w.open(store.assets.gold);
  }

  async function buy(count: number) {
    if (!count) { app.toast("钻石不足"); return; }
    await exclusive(async at => {
      if (!purchase.ready()?.root.active) return;
      const reply = await api.buy(count);
      if (!current(at)) return;
      if (Number(reply.code) !== OK) { app.toast(String(reply.msg || "钻石不足")); return; }
      purchase.hide();
      app.toast(String(reply.msg || "购买成功"));
      await syncLobby(at);
    });
  }

  async function openChest(count: number) {
    if (busy || !opened) return;
    if (!rewardState || arenaChestStatus(count, rewardState) !== "ready") {
      page.ready()?.previewChest(count);
      return;
    }
    await exclusive(async at => {
      const reply = await api.claim(count);
      if (!current(at)) return;
      app.toast(String(reply.msg || (Number(reply.code) === OK ? "领取成功" : "领取失败")));
      if (Number(reply.code) === OK) await session.request(10500, {}, 10500);
      if (current(at)) await syncRewards(at);
    });
  }

  async function toggleSkip() {
    const at = generation;
    const { skipCount } = await art();
    if (!current(at) || busy) return;
    if ((rewardState?.fights ?? 0) < skipCount) {
      app.toast(`本赛季中挑战达${skipCount}次后可跳过战斗`);
      return;
    }
    skipNext = !skipNext;
    page.ready()?.setRewards(rewardState, skipNext);
  }

  async function openReports() {
    await exclusive(async at => {
      const [w, entries] = await Promise.all([reports.front(), api.reports()]);
      if (!current(at)) return;
      await w.set(entries, store.role);
      if (!current(at)) return;
      markReports(false);
      w.show(true);
    });
  }

  async function openArenaRank() {
    if (!opened || busy) return;
    const p = page.ready()!;
    p.setTab(1);
    await p.rank.set(null, store.role, "正在加载排行…");
    try {
      await exclusive(async at => {
        const data = await api.rank(5);
        if (current(at)) await p.rank.set(data, store.role, "");
      });
    } catch (e) {
      if (!opened) return;
      await p.rank.set(null, store.role, "排行榜加载失败，请点榜单重试");
      throw e;
    }
  }

  async function openRank() {
    if (!hasFile(ARENA_UI)) { app.toast("当前资源版本缺少排行榜素材"); return; }
    const at = ++rankGeneration;
    const menu = await rankMenu.front();
    if (at !== rankGeneration) return;
    await menu.set([]);
    if (at !== rankGeneration) return;
    menu.show(true);
    await app.ensureConnected();
    if (at !== rankGeneration) return;
    const leaders = await api.rankLeaders();
    if (at === rankGeneration) await menu.set(leaders);
  }

  async function openBoard(kind: Ranking) {
    const at = ++rankGeneration;
    const w = await globalRank.front();
    if (at !== rankGeneration) return;
    await w.set(kind, null, store.role, "正在加载排行…");
    if (at !== rankGeneration) return;
    w.show(true);
    try {
      await app.ensureConnected();
      if (at !== rankGeneration) return;
      const data = await api.rank(kind);
      if (at === rankGeneration) await w.set(kind, data, store.role, "");
    } catch (e) {
      if (at !== rankGeneration) return;
      await w.set(kind, null, store.role, "排行榜加载失败");
      throw e;
    }
  }

  async function challenge(o: ArenaOpponent) {
    if (!available(o)) return;
    await exclusive(async at => {
      const data = await art();
      const canSkip = (rewardState?.fights ?? 0) >= data.skipCount;
      const auto = canSkip && skipNext;
      const outcome = await play(at, () => api.challenge(o, auto), CHALLENGE_RESULT, data, auto, canSkip);
      if (!current(at)) return;
      await readArena(at);
      if (!current(at) || !outcome) return;
      const w = await result.front();
      if (!current(at)) return;
      settlement = outcome;
      markReports(true);
      const groups = outcome.hurt_statistics as Msg[] | undefined;
      await w.set(arenaResult(outcome), store.role, !!groups?.length);
      if (current(at)) w.show(true);
    });
  }

  async function openStats() {
    if (!settlement) return;
    const reply = settlement, at = generation;
    const w = await stats.front();
    if (!current(at) || reply !== settlement) return;
    await w.set(reply, store.role.name);
    if (current(at) && reply === settlement) w.show(true);
  }

  async function replay(id: number) {
    if (id <= 0) { app.toast("暂无录像"); return; }
    await exclusive(async at => { await play(at, () => api.replay(id), REPLAY_END, await art()); });
  }

  async function play(at: number, request: () => Promise<Msg>, end: number, data: ArenaArt, auto = false, canSkip = false) {
    const w = await battle.front();
    if (!current(at)) return;
    const feed = new Feed(session, [20027, 20002, 20004, end]);
    let accepted = false, finished = false;
    fighting = true;
    try {
      const reply = await request();
      if (Number(reply.code) !== OK) { app.toast(String(reply.msg || "战斗未能开始")); return; }
      accepted = true;
      const first = await feed.take([20027, end]);
      if (first.cmd === end) { finished = true; return first.msg; }
      if (Number(first.msg.combat_type) !== ARENA_COMBAT) {
        accepted = false;
        throw new Error("收到的战斗类型不匹配");
      }

      w.exit.active = end === REPLAY_END;
      w.skip.active = end === CHALLENGE_RESULT;
      endPlayback = () => {
        if (end === CHALLENGE_RESULT && !canSkip) {
          app.toast(`本赛季中挑战达${data.skipCount}次后可跳过战斗`);
          return;
        }
        try {
          session.send(20062, {});
          w.exit.active = w.skip.active = false;
        } catch {
          app.toast("连接已断开");
        }
      };

      let outcome: Msg;
      if (auto) {
        session.send(20062, {});
        outcome = (await feed.take([end])).msg;
      } else {
        outcome = await runFight(session, feed, w.scene, first.msg, data.map, end);
      }
      finished = true;
      return outcome;
    } catch (e) {
      if (end === REPLAY_END) throw e;
      console.warn("竞技场战斗", e);
      if (current(at)) app.toast(accepted ? "播放中断，结算可在战报中查看" : "挑战连接中断，请查看次数和战报");
    } finally {
      if (accepted && !finished) {
        try { session.send(20062, {}); } catch { /* the server already saved the challenge */ }
      }
      feed.close();
      endPlayback = undefined;
      battle.hide();
      fighting = false;
    }
  }

  return { open, openRank, close, fighting: () => fighting };
}

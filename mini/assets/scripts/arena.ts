import { Node } from "cc";
import { attempt, type App } from "./app";
import {
  ARENA_COMBAT, ARENA_DEFENSE, ARENA_LEVEL, arenaApi, arenaAttemptCost, arenaChestStatus, arenaRefreshSeconds, arenaResult,
  arenaTicketCount, type ArenaLobby, type ArenaOpponent, type ArenaRewards, type Ranking,
} from "./arenadata";
import { arenaButton, buildArenaPage } from "./arenapage";
import { buildArenaOpponent, buildArenaPurchase, buildArenaRank, buildArenaReports, buildArenaResult, buildArenaRewards } from "./arenapanels";
import { Feed, runFight } from "./battleflow";
import { buildBattleScene } from "./battlescene";
import { hasFile, loadJson } from "./cdn";
import { chapterMap, H, W } from "./design";
import type { FormationFeature } from "./formation";
import type { PartnerTable } from "./herocell";
import type { Msg } from "./shared/proto/codec";
import { blockInput } from "./ui";

const OK = 1;
const REFRESH_COOLDOWN = 3;
const itemFallback: Record<number, string> = {
  1: "贝里", 8: "竞技声望", 22: "英雄经验", 10002: "远航刷新券", 10403: "高级召唤券", 37002: "高级探宝券", 14001: "强者招募令",
};

export function arenaFeature(app: App, formation: FormationFeature) {
  const { session, store, windows } = app;
  const api = arenaApi(session);
  const tap = (f: () => Promise<unknown>) => attempt(app, f);
  const tickets = () => arenaTicketCount(store.items);
  let opened = false, busy = false, fighting = false, generation = 0, rankGeneration = 0;
  let lobby: ArenaLobby | null = null, rewardState: ArenaRewards | null = null, selected: ArenaOpponent | null = null;
  let refreshUntil = 0;
  let tick: ReturnType<typeof setInterval> | undefined;
  let skipBattle: (() => void) | undefined;
  let partners: PartnerTable | null = null;

  async function itemNames() {
    const items = await loadJson<Record<string, [string]>>("tables/items.json").catch(() => null);
    return (bid: number) => items?.[bid]?.[0] ?? itemFallback[bid] ?? `道具 ${bid}`;
  }

  const page = windows.define("popup", async parent => {
    partners = await loadJson<PartnerTable>("tables/partners.json").catch(() => null);
    const p = buildArenaPage(parent, partners, {
      close, refresh: () => tap(refresh), retry: () => tap(retry), defense: () => tap(defense),
      buy: () => tap(openPurchase), rewards: () => tap(openRewards), reports: () => tap(openReports),
      rank: () => tap(() => openRank(true)), detail: opponent => tap(() => openOpponent(opponent)),
    });
    const stopBag = store.watch("bag", paint);
    const stopAssets = store.watch("assets", paint);
    p.root.once(Node.EventType.NODE_DESTROYED, () => {
      opened = false;
      ++generation;
      clearInterval(tick);
      stopBag();
      stopAssets();
    });
    return p;
  }, w => w.show(false));
  const detail = windows.define("popup", async parent => buildArenaOpponent(parent, partners, () => detail.hide(), () => tap(challenge)), w => w.show(false));
  const purchase = windows.define("popup", async parent => buildArenaPurchase(parent, () => purchase.hide(), () => tap(buy)), w => w.show(false));
  const rewards = windows.define("popup", async parent => buildArenaRewards(parent, await itemNames(), () => rewards.hide(), count => tap(() => claim(count))), w => w.show(false));
  const reports = windows.define("popup", async parent => buildArenaReports(parent, () => reports.hide(), id => tap(() => replay(id))), w => w.show(false));
  const result = windows.define("popup", async parent => buildArenaResult(parent, await itemNames(), () => result.hide(), id => tap(() => replay(id))), w => w.show(false));
  const rank = windows.define("popup", async parent => {
    const stages = await loadJson<Record<string, [string]>>("tables/dungeons.json").catch(() => null);
    return buildArenaRank(parent, id => stages?.[id]?.[0] ?? `关卡 ${id}`, () => rank.hide(), kind => tap(() => loadRank(kind)));
  }, w => { ++rankGeneration; w.show(false); });
  const battle = windows.define("popup", async parent => {
    const scene = await buildBattleScene(parent);
    blockInput(scene.root, W, H);
    const skip = arenaButton(scene.root, "查看结算", W - 117, 100, 186, 88, () => skipBattle?.());
    return { root: scene.root, scene, skip };
  }, w => w.scene.stop());

  const current = (at: number) => opened && at === generation;
  const cooldown = () => arenaRefreshSeconds(refreshUntil / 1000, performance.now() / 1000);
  const attemptCost = () => arenaAttemptCost(lobby?.standing.free ?? 0, tickets());

  function paint() {
    if (!opened) return;
    page.ready()?.setControls(lobby, busy, tickets(), cooldown());
    const offer = purchase.ready();
    if (offer?.root.active) offer.set(store.assets.gold, tickets(), busy);
    const chests = rewards.ready();
    if (chests?.root.active && rewardState) chests.set(rewardState, busy);
  }

  function close() {
    ++generation;
    ++rankGeneration;
    opened = busy = false;
    lobby = rewardState = selected = null;
    clearInterval(tick);
    for (const win of [page, detail, purchase, rewards, reports, result, rank, battle]) win.hide();
  }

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
      refreshUntil = performance.now() + Math.min(REFRESH_COOLDOWN,
        arenaRefreshSeconds(next.standing.refreshAt, Date.now() / 1000)) * 1000;
      p.setLobby(lobby, "");
    } catch (e) {
      if (!current(at)) return;
      console.warn("竞技场列表", e);
      lobby = null;
      p.setLobby(null, "竞技场资料加载失败");
    }
    paint();
  }

  async function retry() {
    const at = generation;
    try {
      await exclusive(syncLobby);
    } catch (e) {
      if (current(at)) {
        page.ready()?.setLobby(null, "连接失败，请重试");
        throw e;
      }
    }
  }

  async function open() {
    if (opened) return;
    if (store.role.lev < ARENA_LEVEL) {
      app.toast(`竞技场需达到 ${ARENA_LEVEL} 级`);
      return;
    }
    close();
    opened = true;
    const at = generation;
    const p = await page.front();
    if (!current(at)) return;
    p.setLobby(null, "");
    p.show(true);
    tick = setInterval(paint, 250);
    await retry();
  }

  async function refresh() {
    if (cooldown() > 0 || !lobby) return;
    await exclusive(async at => {
      const reply = await api.refresh();
      if (!current(at)) return;
      if (Number(reply.code) !== OK) app.toast(String(reply.msg || "刷新失败"));
      await syncLobby(at);
    });
  }

  async function defense() {
    if (busy || !lobby) return;
    const at = generation;
    await app.ensureConnected();
    if (current(at)) await formation.open(undefined, { kind: ARENA_DEFENSE, onlyTab: "竞技场防守", isOpen: () => current(at) });
  }

  async function openOpponent(o: ArenaOpponent) {
    await exclusive(async at => {
      const w = await detail.front();
      if (!current(at)) return;
      try {
        const entry = await api.detail(o);
        if (!current(at)) return;
        selected = entry;
        w.set(entry, attemptCost());
        w.show(true);
      } catch (e) {
        if (!current(at)) return;
        console.warn("竞技场对手", e);
        app.toast("对手资料已变化，请刷新列表");
        await syncLobby(at);
      }
    });
  }

  async function openPurchase() {
    if (busy || !opened) return;
    const at = generation;
    const w = await purchase.front();
    if (!current(at)) return;
    w.show(true);
    paint();
  }

  async function buy() {
    const w = purchase.ready();
    await exclusive(async at => {
      if (!w?.root.active) return;
      const reply = await api.buy();
      if (!current(at)) return;
      if (Number(reply.code) !== OK) { app.toast(String(reply.msg || "钻石不足")); return; }
      purchase.hide();
      app.toast("已购买 1 张竞技挑战券");
      await syncLobby(at);
    });
  }

  async function openRewards() {
    await exclusive(async at => {
      const [w, state] = await Promise.all([rewards.front(), api.rewards()]);
      if (!current(at)) return;
      rewardState = state;
      w.show(true);
      paint();
    });
  }

  async function claim(count: number) {
    if (!rewardState || arenaChestStatus(count, rewardState) !== "ready") return;
    await exclusive(async at => {
      if (!rewards.ready()?.root.active) return;
      try {
        const reply = await api.claim(count);
        if (!current(at)) return;
        app.toast(String(reply.msg || (Number(reply.code) === OK ? "领取成功" : "领取失败")));
        if (Number(reply.code) === OK) await session.request(10500, {}, 10500); // apply the chest item to the H5 backpack
      } finally {
        if (current(at)) {
          const state = await api.rewards();
          if (current(at)) rewardState = state;
        }
      }
    });
  }

  async function openReports() {
    await exclusive(async at => {
      const [w, entries] = await Promise.all([reports.front(), api.reports()]);
      if (!current(at)) return;
      w.set(entries);
      w.show(true);
    });
  }

  async function openRank(fromArena = false) {
    if (fromArena && (busy || !opened)) return;
    const at = ++rankGeneration;
    const w = await rank.front();
    if (at !== rankGeneration) return;
    w.show(true);
    await loadRank(fromArena ? 5 : 6);
  }

  async function loadRank(kind: Ranking) {
    const w = rank.ready();
    if (!w?.root.active) return;
    const at = ++rankGeneration;
    w.set(kind, null, "正在加载排行…");
    try {
      await app.ensureConnected();
      if (at !== rankGeneration) return;
      const data = await api.rank(kind);
      if (at === rankGeneration) w.set(kind, data, "");
    } catch (e) {
      if (at !== rankGeneration) return;
      console.warn("排行榜", e);
      w.set(kind, null, "排行榜加载失败，请点榜单重试");
    }
  }

  async function challenge() {
    const o = selected;
    if (!o || o.fought || attemptCost() === "none") return;
    await exclusive(async at => {
      if (!detail.ready()?.root.active) return;
      const outcome = await play(at, () => api.challenge(o), 20210);
      if (!current(at)) return;
      detail.hide();
      await syncLobby(at);
      if (!current(at) || !outcome) return;
      const w = await result.front();
      if (current(at)) { w.set(arenaResult(outcome)); w.show(true); }
    });
  }

  async function replay(id: number) {
    if (id <= 0) return;
    await exclusive(async at => { await play(at, () => api.replay(id), 20006); });
  }

  async function play(at: number, request: () => Promise<Msg>, resultCmd: number): Promise<Msg | undefined> {
    const w = await battle.front();
    if (!current(at)) return;
    const feed = new Feed(session, [20027, 20002, 20004, resultCmd]);
    let accepted = false, finished = false;
    fighting = true;
    try {
      const reply = await request();
      if (Number(reply.code) !== OK) { app.toast(String(reply.msg || "战斗未能开始")); return; }
      accepted = true;
      const first = await feed.take([20027, resultCmd]);
      if (first.cmd === resultCmd) { finished = true; return first.msg; }
      if (Number(first.msg.combat_type) !== ARENA_COMBAT) {
        accepted = false;
        throw new Error("收到的战斗类型不匹配");
      }
      const label = resultCmd === 20006 ? "结束回放" : "查看结算";
      w.skip.set(true, label);
      skipBattle = () => {
        try {
          session.send(20062, {});
          w.skip.set(false, "正在结束…");
        } catch {
          app.toast("连接已断开");
        }
      };
      const map = Number(session.last.get(20000)?.combat_map ?? 0);
      const hasMap = map > 0 && (hasFile(`bg/battle/${map}/b_bg.webp`) || hasFile(`bg/battle/${map}/map_bg.webp`));
      const outcome = await runFight(session, feed, w.scene, first.msg, hasMap ? map : chapterMap(0), resultCmd);
      finished = true;
      return outcome;
    } catch (e) {
      if (resultCmd === 20006) throw e;
      console.warn("竞技场战斗", e);
      if (current(at)) app.toast(accepted ? "播放中断，结算可在战报中查看" : "挑战连接中断，请查看次数和战报");
    } finally {
      if (accepted && !finished) {
        try { session.send(20062, {}); } catch { /* the server already saved the challenge */ }
      }
      feed.close();
      skipBattle = undefined;
      battle.hide();
      fighting = false;
    }
  }

  return { open, openRank, close, fighting: () => fighting };
}

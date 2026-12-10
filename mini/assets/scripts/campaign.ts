// The centre tab plays consecutive server-authoritative campaign encounters on one battlefield.
import { App, attempt } from "./app";
import { Feed, runFight } from "./battleflow";
import { buildFailWindow } from "./battlefail";
import { buildMvpWindow } from "./battlemvp";
import { FIRST_STAGE, chapterMap } from "./design";
import { type DramaPage, buildDramaPage } from "./dramapage";
import { buildHookReward } from "./hookreward";
import { buildQuickWindow } from "./quickwindow";
import { h5Timing } from "./polishtiming";
import { Node } from "cc";
import { campaignModules } from "./campaignmodules";

export function campaignFeature(app: App, navigate: (target: string) => void, onChallenge: () => void) {
  const { session, store, windows, log } = app;
  const modules = campaignModules(app, navigate);
  windows.layer("page").once(Node.EventType.NODE_DESTROYED, modules.destroy);

  const mvp = windows.define("popup", buildMvpWindow, w => { w.root.active = false; }); // used by the MVP preview
  const fail = windows.define("popup", buildFailWindow, w => w.close()); // used by the defeat preview
  const reward = windows.define("popup", parent => buildHookReward(parent, () => store.role.faceId), w => w.close()); // 13007: what a quick battle or a hook claim paid
  const quick = windows.define("popup", async parent => {
    const q = await buildQuickWindow(parent);
    q.onQuick(() => attempt(app, async () => {
      const reply = await session.request(13004, {}, 13004);
      app.toast(String(reply.msg ?? ""));
    }));
    return q;
  }, w => w.close());
  session.on(13006, m => quick.ready()?.setQuick(m)); // after a quick battle the server pushes the new count
  session.on(13007, m => { quick.hide(); attempt(app, async () => (await reward.front()).open(m)); });

  let attemptedStage = 0;
  let leaving: Promise<void> | undefined;
  let activeFeed: Feed | undefined;
  let hookRequest: Promise<void> | undefined;
  let incomeRequest: Promise<void> | undefined;
  const refreshIncome = (): Promise<void> => {
    if (incomeRequest) return incomeRequest;
    incomeRequest = session.request(13017, {}, 13017).then(() => {}).finally(() => { incomeRequest = undefined; });
    return incomeRequest;
  };
  const refreshHook = (): Promise<void> => {
    if (hookRequest) return hookRequest;
    if (activeFeed || !page.ready()?.root.active) return Promise.resolve();
    hookRequest = session.request(20060, { combat_type: 3 }, 20061).then(data => {
      if (!activeFeed && Number(data.combat_type) === 3) return page.ready()?.setHook(data);
    }).finally(() => { hookRequest = undefined; });
    return hookRequest;
  };
  function startIfReady(p: DramaPage) {
    if (!p.root.activeInHierarchy || activeFeed || leaving) return;
    const id = Number(store.drama?.dun_id);
    if (p.gate()) { attempt(app, refreshHook); return; }
    if (attemptedStage === id) return;
    attemptedStage = id;
    const feed = Feed.forFight(session, 13016, 13001);
    activeFeed = feed;
    p.beginStage(id);
    onChallenge();
    attempt(app, async () => {
      let retry = false;
      try {
        const map = chapterMap(Number(store.drama!.chapter_id));
        const started = h5Timing.now();
        log.record("battle");
        const reply = await session.request(13003, { is_auto: 1 }, 13003);
        if (feed.closed) return;
        if (Number(reply.code) !== 1) { retry = true; app.toast(String(reply.msg || "暂时无法挑战")); return; }
        const opening = (await feed.take([20027])).msg;
        const result = await runFight(feed, p.scene, opening, map, 13016, false,
          () => h5Timing.firstBattleReady(started, () => p.root.isValid && p.root.activeInHierarchy), false);
        if (Number(result.result) !== 1) { log.record("battleLost"); retry = true; return; }
        log.record("battleWon");
        p.showLoot(result);
        // A win pays the encounter. Only the progress push authorizes the next one.
        await feed.take([13001]);
      } catch (error) {
        if (activeFeed === feed) { retry = true; throw error; }
      } finally {
        feed.close();
        if (activeFeed === feed) {
          activeFeed = undefined;
          if (p.root.isValid) {
            p.finish(retry);
            if (retry || Number(store.drama?.dun_id) === id) attempt(app, refreshHook);
            else startIfReady(p);
          }
        }
      }
    });
  }

  function leaveFight(p: DramaPage) {
    attemptedStage = 0;
    const feed = activeFeed;
    if (!feed) return;
    activeFeed = undefined;
    feed.close(); p.scene.stop(); p.finish(false);
    // The player can open Heroes immediately. Settle the already-issued challenge once,
    // then allow a quick return to resume from the server's newly confirmed stage.
    const end = new Feed(session, [13016, 13001]);
    leaving = (async () => {
      const reply = await session.request(20062, {}, 20062);
      if (Number(reply.code) !== 1) return;
      if (Number((await end.take([13016])).msg.result) === 1) await end.take([13001]);
    })().finally(() => {
      end.close(); leaving = undefined;
      if (p.root.isValid) startIfReady(p);
    });
    attempt(app, () => leaving!);
  }

  const page = windows.define<DramaPage>("page", async parent => {
    const p = await buildDramaPage(parent);
    modules.bind(p.hud);
    p.onStronger(() => navigate("stronger"));
    const draw = () => {
      p.setDrama(store.drama, store.role.lev);
      quick.ready()?.setStage(p.maxDunId());
      if (p.root.active) startIfReady(p);
    };
    const stopDrama = store.follow("drama", draw);
    const stopIncome = session.on(13017, m => p.setIncome(Number(m.hook_time ?? 0)));
    p.root.on(Node.EventType.NODE_DESTROYED, stopIncome);
    const stopFormation = session.on(11212, m => {
      if (Number(m.code) === 1) attempt(app, refreshHook);
    });
    p.onShow(on => {
      modules.show(on);
      if (on) { startIfReady(p); attempt(app, refreshIncome); }
      else leaveFight(p);
    });
    p.onNotice(message => app.toast(message));
    p.onCollect(async () => {
      // The server owns rewards and the reset; 13007 opens the reward window and 13017 resets the clock.
      const reply = await session.request(13018, {}, 13018);
      if (Number(reply.code) !== 1) {
        app.toast(String(reply.msg ?? "暂无可领取的挂机收益"));
        await refreshIncome();
      }
    });
    let lev = store.role.lev;
    const stopRole = store.watch("role", () => { if (store.role.lev !== lev) { lev = store.role.lev; draw(); } });
    p.root.once(Node.EventType.NODE_DESTROYED, () => {
      const feed = activeFeed; activeFeed = undefined; feed?.close(); stopDrama(); stopRole(); stopFormation();
    });
    p.onRetry(() => { attemptedStage = 0; startIfReady(p); });
    p.onQuick(() => navigate("quick"));
    return p;
  }, w => w.show(false));

  return { page, mvp, fail, reward, modules, async openQuick(isCurrent = () => true) {
    log.record("quick");
    const p = await page.get();
    const state = await session.request(13006, {}, 13006);
    if (!isCurrent()) return;
    const w = await quick.front();
    if (isCurrent()) w.open(p.maxDunId() || FIRST_STAGE, state);
  } };
}

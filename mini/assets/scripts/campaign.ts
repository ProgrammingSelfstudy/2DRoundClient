// The centre tab plays consecutive server-authoritative campaign encounters on one battlefield.
import { App, attempt } from "./app";
import { Feed, runFight } from "./battleflow";
import { buildFailWindow } from "./battlefail";
import { buildMvpWindow } from "./battlemvp";
import { FIRST_STAGE, chapterMap } from "./design";
import { type DramaPage, buildDramaPage } from "./dramapage";
import type { FormationFeature } from "./formation";
import { buildHookReward } from "./hookreward";
import { buildQuickWindow } from "./quickwindow";
import { h5Timing } from "./polishtiming";
import { Node } from "cc";
import { campaignModules } from "./campaignmodules";

export function campaignFeature(app: App, formation: FormationFeature, navigate: (target: string) => void, onChallenge: () => void) {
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

  let fighting = false, continuing = false;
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
    if (fighting || !page.ready()?.root.active) return Promise.resolve();
    hookRequest = session.request(20060, { combat_type: 3 }, 20061).then(data => {
      if (!fighting && Number(data.combat_type) === 3) return page.ready()?.setHook(data);
    }).finally(() => { hookRequest = undefined; });
    return hookRequest;
  };
  async function run(p: DramaPage) {
    if (fighting) {
      continuing = !continuing;
      p.continueAfter(continuing);
      return;
    }
    const blocked = p.gate();
    if (blocked) { app.toast(blocked); return; }
    fighting = true; continuing = true;
    p.continueAfter(true);
    onChallenge();
    let message = "", retry = false;
    try {
      while (continuing && p.root.activeInHierarchy && !p.gate()) {
        const id = Number(store.drama!.dun_id);
        const map = chapterMap(Number(store.drama!.chapter_id));
        const started = h5Timing.now();
        p.beginStage(id, "");
        const feed = new Feed(session, [20027, 20002, 20004, 13016, 13001]);
        activeFeed = feed;
        try {
          log.record("battle");
          const reply = await session.request(13003, { is_auto: 1 }, 13003);
          if (Number(reply.code) !== 1) { message = String(reply.msg || "暂时无法挑战"); retry = true; break; }
          const opening = (await feed.take([20027])).msg;
          p.beginStage(id, String(opening.target_role_name || ""));
          const result = await runFight(feed, p.scene, opening, map, 13016, false,
            () => h5Timing.firstBattleReady(started, () => p.root.isValid && p.root.activeInHierarchy), p.setRound);
          if (Number(result.result) !== 1) {
            log.record("battleLost"); message = "本关未通过，可以调整阵容"; retry = true; break;
          }
          log.record("battleWon");
          p.showLoot(result);
          // The result pays the fight. Only the progress push authorizes starting a different stage.
          const next = (await feed.take([13001])).msg;
          if (Number(next.dun_id) === id) { message = Number(next.status) === 3 ? "已到达终点" : "本关已结束"; break; }
        } finally {
          feed.close();
          activeFeed = undefined;
        }
      }
      if (!continuing && !message) message = "已暂停";
    } catch (error) {
      message = "闯关已中断，点击重试"; retry = true;
      throw error;
    } finally {
      fighting = false; continuing = false;
      if (p.root.isValid) {
        p.finish(message, retry);
        attempt(app, refreshHook);
      }
    }
  }

  const page = windows.define<DramaPage>("page", async parent => {
    const p = await buildDramaPage(parent);
    modules.bind(p.hud);
    p.onStronger(() => navigate("stronger"));
    const draw = () => {
      p.setDrama(store.drama, store.role.lev);
      if (p.root.active) attempt(app, refreshHook);
    };
    const stopDrama = store.follow("drama", draw);
    const stopIncome = session.on(13017, m => p.setIncome(Number(m.hook_time ?? 0)));
    p.root.on(Node.EventType.NODE_DESTROYED, stopIncome);
    const stopFormation = session.on(11212, m => {
      if (Number(m.code) === 1) attempt(app, refreshHook);
    });
    p.onShow(on => {
      if (!on) continuing = false;
      modules.show(on);
      if (on) { attempt(app, refreshHook); attempt(app, refreshIncome); }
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
      continuing = false; activeFeed?.close(); stopDrama(); stopRole(); stopFormation();
    });
    p.onBoss(() => { log.record("boss"); attempt(app, () => run(p)); });
    p.onFormation(() => {
      if (!fighting) attempt(app, () => formation.open());
    });
    p.onQuick(() => navigate("quick"));
    return p;
  }, w => w.show(false));

  return { page, mvp, fail, reward, modules, fighting: () => fighting, async openQuick(isCurrent = () => true) {
    log.record("quick");
    const p = await page.get();
    const state = await session.request(13006, {}, 13006);
    if (!isCurrent()) return;
    const w = await quick.front();
    if (isCurrent()) w.open(p.maxDunId() || FIRST_STAGE, state);
  } };
}

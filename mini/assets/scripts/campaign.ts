// The campaign: the stage page of the centre tab, the quick battle and its reward window, and a fight from the boss button to its result.
//   boss button -> formation window -> 13003 (code 1: the fight starts) -> 20027 ... 13016 (see battleflow.ts) -> the win or the defeat window
// The new stage after a win (13001) and what the fight paid (10302) reach the pages through the store.
import { App, attempt } from "./app";
import { Feed, runFight } from "./battleflow";
import { buildFailWindow } from "./battlefail";
import { buildMvpWindow } from "./battlemvp";
import { buildBattleScene } from "./battlescene";
import { FIRST_STAGE, chapterMap } from "./design";
import { DramaPage, buildDramaPage } from "./dramapage";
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

  const battle = windows.define("battle", async parent => {
    const b = await buildBattleScene(parent);
    b.onTap(() => b.show(false)); // no controls yet: a tap goes back to the stage page
    return b;
  }, w => { w.stop(); w.show(false); });
  const mvp = windows.define("popup", buildMvpWindow, w => { w.root.active = false; }); // 13016: the win window
  const fail = windows.define("popup", buildFailWindow, w => w.close()); // 13016 with result 2: the defeat window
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

  let fighting = false;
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
      if (Number(data.combat_type) === 3) page.ready()?.setHook(data);
    }).finally(() => { hookRequest = undefined; });
    return hookRequest;
  };
  const fight = async () => {
    if (fighting) return;
    const feed = new Feed(session, [20027, 20002, 20004, 13016]);
    fighting = true;
    page.ready()?.pauseHook(true);
    try {
      log.record("battle");
      const requestedAt = h5Timing.now();
      const reply = await session.request(13003, { is_auto: 0 }, 13003);
      if (Number(reply.code) !== 1) return app.toast(String(reply.msg ?? "")); // no fight: the server says why
      const opening = (await feed.take([20027])).msg;
      const scene = await battle.front();
      const result = await runFight(feed, scene, opening, chapterMap(Number(store.drama?.chapter_id ?? 0)), undefined, undefined,
        () => h5Timing.firstBattleReady(requestedAt, () => scene.root.isValid && scene.root.activeInHierarchy));
      log.record(Number(result.result) === 1 ? "battleWon" : "battleLost");
      // the win or the defeat window over the battle, then back to the stage page
      if (Number(result.result) === 1) await (await mvp.front()).open(result);
      else await (await fail.front()).open();
    } finally {
      feed.close();
      battle.hide();
      fighting = false;
      page.ready()?.pauseHook(false);
      attempt(app, refreshHook);
    }
  };
  const nextChapter = async () => {
    const reply = await session.request(13002, {}, 13002);
    app.toast(String(reply.msg ?? ""));
  };

  const page = windows.define<DramaPage>("page", async parent => {
    const p = await buildDramaPage(parent);
    modules.bind(p.hud);
    p.onStronger(() => navigate("stronger"));
    const draw = () => {
      p.setDrama(store.drama, store.role.lev);
      if (p.root.active) attempt(app, refreshHook);
    };
    store.follow("drama", draw);
    const stopIncome = session.on(13017, m => p.setIncome(Number(m.hook_time ?? 0)));
    p.root.on(Node.EventType.NODE_DESTROYED, stopIncome);
    p.onShow(on => {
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
    store.watch("role", () => { if (store.role.lev !== lev) { lev = store.role.lev; draw(); } }); // the boss button depends on the level
    p.onBoss(a => {
      log.record("boss");
      if (a === "level") return app.toast("等级不足");
      if (a === "fight") onChallenge();
      attempt(app, a === "next" ? nextChapter : () => formation.open(fight));
    });
    p.onQuick(() => navigate("quick"));
    return p;
  }, w => w.show(false));

  return { page, battle, mvp, fail, reward, modules, fighting: () => fighting, async openQuick(isCurrent = () => true) {
    log.record("quick");
    const p = await page.get();
    const state = await session.request(13006, {}, 13006);
    if (!isCurrent()) return;
    const w = await quick.front();
    if (isCurrent()) w.open(p.maxDunId() || FIRST_STAGE, state);
  } };
}

import { Label, Node } from "cc";
import { attempt, type App } from "./app";
import { Feed } from "./battleflow";
import { loadJson } from "./cdn";
import { dungeonBattle, EXPEDITION_COMBAT, STONE_COMBAT } from "./dungeonbattle";
import { STONE_DIFFICULTY, STONE_KINDS } from "./dungeondata";
import { buildDungeonNotice, buildDungeonPage, describeLoot, type DungeonSection, type DungeonView, type ItemNames } from "./dungeonpage";
import { dungeonRewards, expeditionHealth, expeditionTeam, EXPEDITION_MODES, EXPEDITION_POINTS, readExpeditionState, readStoneState, stoneAttempts, stoneGate } from "./dungeonrules";
import { buildFormPanel } from "./formpanel";
import type { Msg } from "./shared/proto/codec";

export function dailyDungeonFeature(app: App) {
  const { session, store, windows } = app;
  const items = () => loadJson<ItemNames>("tables/items.json");
  const fight = dungeonBattle(app);
  let section: DungeonSection | undefined;
  let generation = 0, busy = false, fighting = false, error = "";
  let kind = 0, stage = 0;
  let leave = () => {};
  let stone: DungeonView["stone"];
  let expedition: DungeonView["expedition"];
  let floorRewards: DungeonView["floorRewards"] = [];
  let health = new Map<number, number>();
  let savedTeam: Msg | undefined;
  const tap = (fn: () => Promise<unknown>) => attempt(app, fn);
  const page = windows.define("popup", async parent => buildDungeonPage(parent, await items(), {
    back() { if (section === "dungeons") { close(); leave(); } else tap(() => enter("dungeons")); },
    enter: next => tap(() => enter(next)),
    retry: () => {
      const current = section;
      if (current) tap(() => enter(current));
    },
    stoneKind(i) { kind = i; stage = 0; paint(); },
    stoneStage(i) { stage = i; paint(); },
    stoneRun: sweep => tap(() => runStone(sweep)),
    expeditionMode: mode => tap(() => chooseMode(mode)),
    expeditionFight: () => tap(openExpeditionTeam),
    expeditionBox: id => tap(() => claimBox(id)),
  }), view => view.show(false));
  const notice = windows.define("popup", buildDungeonNotice, view => view.close());
  const form = windows.define("popup", async parent => {
    const panel = await buildFormPanel(parent, app.toast, () => store.role.lev);
    const controls = panel.root.getChildByPath("main_container/form_panel");
    const hallows = controls?.getChildByName("equip_btn");
    if (hallows) hallows.active = false;
    const help = controls?.getChildByPath("fight_hero_node/pos_tips")?.getComponent(Label);
    if (help) help.string = "点选出战英雄，长按查看远征剩余血量";
    panel.onInspect(hero => app.toast(`远征剩余血量 ${health.get(hero.partner_id) ?? 100}%`));
    panel.onSave(async formation => {
      savedTeam = {
        formation_type: formation.formation_type,
        hallows_id: 0,
        pos_info: formation.slots.flatMap((hero, i) => hero ? [{ pos: i + 1, id: hero.partner_id, owner_id: 0, owner_srv_id: "" }] : []),
      };
      return true;
    });
    return panel;
  }, panel => panel.close());

  function paint() {
    if (!section) return;
    const roster = store.heroes;
    const expeditionPower = roster.map(hero => hero.power).sort((a, b) => b - a).slice(0, 5).reduce((sum, power) => sum + power, 0);
    page.ready()?.render({
      section, busy, error, stone, kind, stage, role: store.role, gold: store.assets.gold,
      expedition, floorRewards, availableHeroes: roster.filter(hero => (health.get(hero.partner_id) ?? 100) > 0).length,
      expeditionPower,
    });
  }

  const stop = [store.watch("role", paint), store.watch("assets", paint), store.watch("heroes", paint)];
  windows.layer("popup").once(Node.EventType.NODE_DESTROYED, () => { stop.forEach(unwatch => unwatch()); });

  function close() {
    ++generation;
    section = undefined;
    page.hide();
    notice.hide();
    form.hide();
    fight.close();
  }

  async function open(next: DungeonSection, onLeave = () => {}) {
    if (busy) return;
    leave = onLeave;
    await enter(next);
  }

  async function enter(next: DungeonSection) {
    if (busy) return;
    const at = ++generation;
    section = next;
    error = "";
    stone = expedition = undefined;
    floorRewards = [];
    const view = await page.front();
    if (at !== generation) return;
    paint();
    view.show(true);
    if (next === "dungeons") return;
    try {
      await app.ensureConnected();
      if (at !== generation) return;
      if (next === "expedition") await store.refreshHeroes();
      if (at === generation) await refresh(at);
    } catch {
      if (at !== generation) return;
      error = "无法读取副本进度，请重试";
      paint();
    }
  }

  async function refresh(at = generation, pushed?: Msg) {
    if (at !== generation || section === "dungeons" || !section) return;
    if (section === "stone") {
      const state = readStoneState(pushed ?? await session.request(13030, {}, 13030));
      if (at === generation) stone = state;
    } else {
      const state = readExpeditionState(pushed ?? await session.request(24400, {}, 24400));
      if (at !== generation) return;
      const floor = state.mode && EXPEDITION_POINTS.some(point => point.id === state.guard)
        ? session.request(24401, { id: state.guard }, 24401) : undefined;
      const [report, hp] = await Promise.all([floor, session.request(24409, {}, 24409)]);
      if (at !== generation) return;
      expedition = state;
      floorRewards = dungeonRewards(report?.rewards);
      health = expeditionHealth(hp);
    }
    paint();
  }

  async function act(action: (at: number) => Promise<void>) {
    if (!section || busy) return;
    const at = generation;
    busy = true;
    paint();
    try {
      await app.ensureConnected();
      if (at === generation) await action(at);
    } catch (err) {
      if (at !== generation) return;
      app.toast((err as Error).message);
      try {
        await app.ensureConnected();
        await refresh(at);
      } catch {
        if (at !== generation) return;
        stone = expedition = undefined;
        error = "无法同步副本进度，请重试";
      }
    } finally {
      busy = false;
      paint();
    }
  }

  async function showRewards(title: string, detail: string, loot: DungeonView["floorRewards"]) {
    const w = await notice.front();
    const text = describeLoot(loot, await items());
    await w.open(title, [detail, text].filter(Boolean).join("\n\n"));
  }

  async function showBattleResult(result: Msg, name: string) {
    const code = Number(result.result);
    if (code === 0) {
      await showRewards("远征进度已更新", "本场未结算，请查看当前关卡", []);
      return;
    }
    await showRewards(code === 1 ? "战斗胜利" : "战斗失败", name, dungeonRewards(result.item_rewards));
  }

  async function runStone(sweep: boolean) {
    if (section !== "stone" || !stone) return;
    const category = STONE_KINDS[kind], row = category.stages[stage];
    const name = `${category.name} · ${STONE_DIFFICULTY[stage]}`;
    const approved = stoneAttempts(category.id, stone.used.get(category.id) ?? 0, store.role.vipLev);
    await act(async at => {
      if (approved.cost) {
        const w = await notice.front();
        if (!await w.open(sweep ? "扫荡副本" : "挑战副本", `${name}\n消耗 ${approved.cost} 钻石`, true)) return;
      }
      await refresh(at);
      if (!stone || at !== generation) return;
      const gate = stoneGate(category, row, store.role.lev, store.role.power, stone.cleared);
      if (gate) { app.toast(gate); return; }
      if (sweep && !stone.cleared.has(row[0])) { app.toast("通关后才能扫荡"); return; }
      const latest = stoneAttempts(category.id, stone.used.get(category.id) ?? 0, store.role.vipLev);
      if (!latest.remaining) { app.toast("今日剩余次数不足"); return; }
      if (latest.cost !== approved.cost) { app.toast("消耗已变化，请重新确认"); return; }
      if (store.assets.gold < latest.cost) { app.toast("钻石不足"); return; }
      const feed = new Feed(session, [13030, 12742]);
      try {
        if (sweep) {
          const reply = await session.request(13032, { id: row[0] }, 13032);
          if (Number(reply.code) !== 1) throw new Error(String(reply.msg || "扫荡失败"));
          const { msg: gains } = await feed.take([12742]);
          await refresh(at, (await feed.take([13030])).msg);
          refreshBag();
          await showRewards("扫荡奖励", name, dungeonRewards(gains.asset_list));
        } else {
          fighting = true;
          const result = await fight.play(13031, { id: row[0] }, STONE_COMBAT);
          await refresh(at, (await feed.take([13030])).msg);
          if (Number(result.result) === 1) refreshBag();
          await showBattleResult(result, name);
        }
      } finally {
        feed.close();
        fighting = false;
      }
    });
  }

  function refreshBag() {
    // Stone rewards use bag deltas in the original wire flow. The H5 store reads full snapshots.
    tap(() => session.request(10500, {}, 10500));
  }

  async function chooseMode(mode: number) {
    if (section !== "expedition" || !expedition || expedition.mode) return;
    await act(async at => {
      const w = await notice.front();
      const label = EXPEDITION_MODES.find(row => row.id === mode)?.name;
      if (!await w.open(`开启${label ?? ""}远征`, "选定后当天无法更换。若符合条件，将自动扫荡昨天通过的部分关卡。", true)) return;
      const feed = new Feed(session, [24400, 24414]);
      try {
        const reply = await session.request(24412, { difficulty: mode }, 24412);
        if (Number(reply.code) !== 1) throw new Error(String(reply.msg || "无法选择该难度"));
        const first = await feed.take([24400, 24414]);
        const info = first.cmd === 24400 ? first.msg : (await feed.take([24400])).msg;
        await refresh(at, info);
        if (first.cmd === 24414) {
          await showRewards("自动扫荡奖励", `已扫荡 ${Number(first.msg.floor_id)} 关`, dungeonRewards(first.msg.rewards));
        }
      } finally {
        feed.close();
      }
    });
  }

  async function claimBox(id: number) {
    if (section !== "expedition" || !expedition || !expedition.mode || expedition.taken.has(id) || id >= expedition.guard) return;
    await act(async at => {
      const preview = await session.request(24401, { id }, 24401);
      const reply = await session.request(24402, { id }, 24402);
      if (Number(reply.code) !== 1) throw new Error(String(reply.msg || "无法领取宝箱"));
      await refresh(at);
      await showRewards("远征宝箱", "", dungeonRewards(preview.rewards));
    });
  }

  async function openExpeditionTeam() {
    if (section !== "expedition" || !expedition?.mode) return;
    await act(async at => {
      const guard = expedition?.guard, mode = expedition?.mode;
      const floor = EXPEDITION_POINTS.find(point => point.id === guard)?.floor;
      if (!floor) return;
      const [panel, formation, hp] = await Promise.all([
        form.front(), savedTeam ?? session.request(11211, { type: 0 }, 11211),
        session.request(24409, {}, 24409), store.refreshHeroes(),
      ]);
      health = expeditionHealth(hp);
      if (at !== generation) return;
      const heroes = store.heroes.filter(hero => (health.get(hero.partner_id) ?? 100) > 0);
      if (!heroes.length) { app.toast("没有可出战的英雄"); return; }
      panel.open(expeditionTeam(formation, heroes, health), heroes, async () => {
        await act(async current => {
          await refresh(current);
          if (expedition?.guard !== guard || expedition?.mode !== mode) { app.toast("远征进度已更新，请重新布阵"); return; }
          if (!savedTeam) return;
          fighting = true;
          const feed = new Feed(session, [24400]);
          try {
            const result = await fight.play(24403, savedTeam, EXPEDITION_COMBAT);
            const info = Number(result.result) === 1 ? (await feed.take([24400])).msg : undefined;
            await refresh(current, info);
            await showBattleResult(result, `英雄远征 · 第 ${floor} 关`);
          } finally {
            feed.close();
            fighting = false;
          }
        });
      });
    });
  }

  return { open, close, fighting: () => fighting };
}

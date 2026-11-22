import type { App } from "./app";
import { Feed, runFight } from "./battleflow";
import { buildBattleScene } from "./battlescene";
import { hasFile, loadJson } from "./cdn";
import { H, W, chapterMap } from "./design";
import { STONE_KINDS } from "./dungeondata";
import { blockInput } from "./ui";
import type { Msg } from "./shared/proto/codec";

export const STONE_COMBAT = 14;
export const EXPEDITION_COMBAT = 21;

async function stoneModels() {
  const { p } = await loadJson<{ p: Record<string, string> }>("tables/battle_models.json");
  const byHero = new Map<number, string>();
  for (const [key, model] of Object.entries(p)) {
    const hero = Number(key.split("_")[0]);
    if (!byHero.has(hero) || hasFile(`spine/hero/${model}/stand2.json`)) byHero.set(hero, model);
  }
  const units: Record<string, [string, number]> = {};
  for (const kind of STONE_KINDS) {
    for (const stage of kind.stages) {
      for (const [id, hero] of stage[5]) {
        const model = byHero.get(hero);
        if (model) units[id] = [model, 1000];
      }
    }
  }
  return units;
}

export function dungeonBattle(app: App) {
  const { session, windows } = app;
  const battle = windows.define("popup", async parent => {
    const scene = await buildBattleScene(parent, "battle", await stoneModels());
    blockInput(scene.root, W, H);
    return scene;
  }, scene => scene.stop());

  async function play(command: number, body: Msg, combat: number): Promise<Msg> {
    const scene = await battle.front();
    const feed = new Feed(session, [20027, 20002, 20004, 20006]);
    try {
      const response = await session.request(command, body, command);
      if (Number(response.code) !== 1) throw new Error(String(response.msg || "无法开始副本战斗"));
      const { msg: opening } = await feed.take([20027]);
      if (Number(opening.combat_type) !== combat) throw new Error("副本战斗未能开始");
      const result = await runFight(session, feed, scene, opening, chapterMap(0), 20006, false);
      if (Number(result.combat_type) !== combat) throw new Error("副本战斗结算未能读取");
      return result;
    } finally {
      feed.close();
      battle.hide();
    }
  }
  return { play, close: () => battle.hide() };
}

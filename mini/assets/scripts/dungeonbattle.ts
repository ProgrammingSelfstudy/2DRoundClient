import type { App } from "./app";
import { Feed, runFight } from "./battleflow";
import { buildBattleScene } from "./battlescene";
import { H, W } from "./design";
import { dungeonArt } from "./dungeondata";
import { blockInput } from "./ui";
import type { Msg } from "./shared/proto/codec";

export const STONE_COMBAT = 14;
export const EXPEDITION_COMBAT = 21;

export function dungeonBattle(app: App) {
  const { session, windows } = app;
  const battle = windows.define("popup", async parent => {
    const scene = await buildBattleScene(parent, "battle", (await dungeonArt()).units);
    blockInput(scene.root, W, H);
    return scene;
  }, scene => { scene.stop(); scene.show(false); });

  async function play(command: number, body: Msg, combat: number, current: () => boolean) {
    const [scene, art] = await Promise.all([battle.front(), dungeonArt()]);
    if (!current()) throw new Error("副本已关闭");
    const feed = new Feed(session, [20027, 20002, 20004, 20006]);
    let accepted = false;
    function verify(result: Msg) {
      if (Number(result.combat_type) !== combat) throw new Error("副本战斗结算未能读取");
      return result;
    }
    try {
      const response = await session.request(command, body, command);
      if (Number(response.code) !== 1) throw new Error(String(response.msg || "无法开始副本战斗"));
      accepted = true;
      const { msg: opening } = await feed.take([20027]);
      if (Number(opening.combat_type) !== combat) throw new Error("副本战斗数据有误");
      const map = combat === STONE_COMBAT ? art.stoneMap : art.expeditionMap;
      return verify(await runFight(feed, scene, opening, map, 20006, false));
    } catch (err) {
      if (!accepted || feed.closed) throw err;
      // The original skip command settles the accepted attempt if battle playback fails.
      const skip = await session.request(20062, {}, 20062, 4000).catch(() => undefined);
      if (Number(skip?.code) === 1) {
        const result = await feed.take([20006], 4000).catch(() => undefined);
        if (result) return verify(result.msg);
      }
      throw new Error("未收到副本结算，请核对当前进度");
    } finally { feed.close(); }
  }
  return { play, close: () => battle.hide() };
}

import type { App } from "./app";
import { Feed, runFight } from "./battleflow";
import { defineBattleWindow } from "./battlewindow";
import { dungeonArt } from "./dungeondata";
import type { Msg } from "./shared/proto/codec";

export const STONE_COMBAT = 14;
export const EXPEDITION_COMBAT = 21;

export function dungeonBattle(app: App) {
  const { session, windows } = app;
  const battle = defineBattleWindow(windows, { units: async () => (await dungeonArt()).units });

  async function play(command: number, body: Msg, combat: number, current: () => boolean) {
    const [scene, art] = await Promise.all([battle.front(), dungeonArt()]);
    if (!current()) throw new Error("副本已关闭");
    const feed = await Feed.foregroundFight(session, 20006);
    let accepted = false;
    function verify(result: Msg) {
      if (Number(result.combat_type) !== combat) throw new Error("副本战斗结算未能读取");
      return result;
    }
    try {
      if (!current()) throw new Error("副本已关闭");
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

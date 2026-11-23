import type { App } from "./app";
import { Feed, runFight } from "./battleflow";
import { buildBattleScene } from "./battlescene";
import { GUILD_BOSS_COMBAT, GUILD_FORM, int, rows, str, type GuildArt } from "./guildmodel";

export function guildBattle(app: App) {
  const { session, windows } = app;
  let sceneWindow: ReturnType<typeof makeScene>;
  function makeScene(art: GuildArt) {
    return windows.define("battle", parent => buildBattleScene(parent, "battle", art.units), scene => {
      scene.stop();
      scene.show(false);
    });
  }
  return async (bossId: number, art: GuildArt) => {
    sceneWindow ??= makeScene(art);
    const [scene, form] = await Promise.all([
      sceneWindow.front(), session.request(11211, { type: GUILD_FORM }, 11211),
    ]);
    const feed = new Feed(session, [20000, 20027, 20002, 20004, 21309]);
    let accepted = false;
    try {
      const result = await session.request(21308, {
        boss_id: bossId, formation_type: int(form.formation_type), hallows_id: int(form.hallows_id), pos_info: rows(form.pos_info),
      }, 21308);
      if (int(result.code) !== 1) throw new Error(str(result.msg) || "公会 Boss 挑战失败");
      accepted = true;
      const map = (await feed.take([20000])).msg;
      const opening = (await feed.take([20027])).msg;
      if (int(map.combat_type) !== GUILD_BOSS_COMBAT || int(opening.combat_type) !== GUILD_BOSS_COMBAT) {
        throw new Error("公会 Boss 战斗数据有误");
      }
      // BattleController.curBattleResId resolves non-campaign fights through BattleBgData.data_info.
      return await runFight(feed, scene, opening, art.battleMap, 21309);
    } catch (err) {
      if (!accepted || feed.closed) throw err;
      // The server committed the attempt before playback. End the stream when the client could
      // not play it, so a scene/asset error can still show the authoritative settlement.
      const skip = await session.request(20062, {}, 20062, 4000).catch(() => undefined);
      if (skip && int(skip.code) === 1) {
        const result = await feed.take([21309], 4000).catch(() => undefined);
        if (result) return result.msg;
      }
      throw new Error("挑战已结算，请刷新公会 Boss 查看次数与伤害");
    } finally {
      feed.close();
      sceneWindow.hide();
    }
  };
}

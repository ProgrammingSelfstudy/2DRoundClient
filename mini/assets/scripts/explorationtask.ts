import type { App } from "./app";
import { Feed, runFight } from "./battleflow";
import { buildBattleScene } from "./battlescene";
import { H, W } from "./design";
import { dungeonRows } from "./dungeonrules";
import type { Msg } from "./shared/proto/codec";
import { blockInput } from "./ui";

export type Current = () => boolean;

export function explorationTask(app: App) {
  let generation = 0, pending: number | undefined, opened = false;
  return {
    open() { opened = true; },
    close() { opened = false; generation++; pending = undefined; },
    opened: () => opened,
    async run(action: (current: Current) => Promise<unknown>) {
      if (!opened || pending !== undefined) return;
      const at = generation, current = () => opened && at === generation;
      pending = at;
      try {
        await app.ensureConnected();
        if (current()) await action(current);
      } catch (err) {
        if (current()) throw err;
      } finally {
        if (pending === at) pending = undefined;
      }
    },
  };
}

export function requireExplorationResult(reply: Msg, field: "result" | "code" | "flag", message: string) {
  if (Number(reply[field]) !== 1) throw new Error(String(reply.msg || message));
}

export function explorationCombat(app: App, units?: () => Promise<Record<string, [string, number]>>) {
  const { session, windows } = app;
  const battle = windows.define("popup", async parent => {
    const scene = await buildBattleScene(parent, "battle", await units?.(), true);
    blockInput(scene.root, W, H);
    return scene;
  }, scene => { scene.stop(); scene.show(false); });
  let playing = false;
  async function play(command: number, body: Msg, ack: "result" | "code" | "flag", type: number,
    result: number, map: number, current: Current) {
    if (playing || !current()) return;
    playing = true;
    let frames: Feed | undefined, accepted = false;
    try {
      const scene = await battle.front();
      if (!current()) return;
      frames = new Feed(session, [20027, 20002, 20004, result]);
      requireExplorationResult(await session.request(command, body, command), ack, "无法开始战斗");
      accepted = true;
      const opening = await frames.take([20027]);
      if (Number(opening.msg.combat_type) !== type) { accepted = false; throw new Error("收到的战斗类型不匹配"); }
      const objects = dungeonRows(opening.msg.objects).filter(object => Number(object.object_type) !== 2 || Number(object.star) >= 5);
      return await runFight(frames, scene, { ...opening.msg, objects }, map, result, false);
    } catch (err) {
      if (!accepted || !frames || frames.closed || !current()) throw err;
      const skip = await session.request(20062, {}, 20062, 4000).catch(() => undefined);
      if (Number(skip?.code) === 1) return (await frames.take([result], 4000)).msg;
      throw new Error("未收到战斗结算，请核对当前进度");
    } finally {
      frames?.close();
      battle.hide();
      playing = false;
    }
  }
  return { play, close: () => battle.hide(), playing: () => playing };
}

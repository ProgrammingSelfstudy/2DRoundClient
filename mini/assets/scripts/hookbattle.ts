import { Node } from "cc";
import { buildBattleScene, type BattleScene } from "./battlescene";
import { chapterMap } from "./design";
import { hookOpening, hookRound } from "./hookplan";
import type { Msg } from "./shared/proto/codec";

export async function buildHookBattle(parent: Node) {
  const scene = await buildBattleScene(parent, "hook");
  scene.root.name = "hook_scene";
  await scene.start({ objects: [] }, chapterMap(1));
  return hookBattlePlayback(scene);
}

export function hookBattlePlayback(scene: BattleScene) {
  let mapId = chapterMap(1);
  let data: Msg | undefined;
  let shown = false, paused = false, generation = 0;
  const wait = (ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms));
  const restart = () => {
    const mine = ++generation;
    scene.stop();
    if (!shown || paused) return;
    scene.show(true);
    if (!data) return;
    const packet = data;
    const current = () => mine === generation && shown && !paused && scene.root.isValid;
    void (async () => {
      const waves = (packet.wave_list as Msg[] | undefined) ?? [];
      let wave = 0;
      let lastAlly: number | undefined;
      while (current()) {
        const opening = hookOpening(packet, wave);
        await scene.start(opening, mapId);
        if (!current()) return;
        scene.show(true);
        const objects = opening.objects as Msg[];
        // With no formation, leave the actual enemies visible instead of fabricating a player hero.
        if (!objects.some(o => o.group === 1) || !objects.some(o => o.group === 2)) return;
        await wait(900);
        for (let round = 0; current() && round < 30; round++) {
          const plays = hookRound(objects, Math.random, lastAlly);
          if (!plays.length) break;
          await scene.prepare(plays);
          if (!current()) return;
          await scene.play(plays);
          for (const play of plays) {
            if (Number(play.actor) <= 9) lastAlly = Number(play.actor);
          }
          if (!objects.some(o => o.group === 1 && Number(o.hp) > 0) || !objects.some(o => o.group === 2 && Number(o.hp) > 0)) break;
          await wait(400);
        }
        await wait(1200);
        wave = (wave + 1) % Math.max(1, waves.length);
      }
    })().catch(e => { if (current()) console.warn("挂机场景加载失败:", e); });
  };
  scene.root.on(Node.EventType.NODE_DESTROYED, () => { generation++; shown = false; });
  return {
    root: scene.root,
    setData(value: Msg | undefined, map = chapterMap(1)) {
      data = value;
      mapId = map;
      if (shown && !paused) restart();
    },
    show(on: boolean) { if (shown === on) return; shown = on; restart(); },
    pause(on: boolean) { if (paused === on) return; paused = on; restart(); },
  };
}

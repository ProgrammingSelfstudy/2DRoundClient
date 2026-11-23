import { Node } from "cc";
import type { App } from "./app";
import { ARENA_MIN_HERO_STAR } from "./arenadata";
import { BATTLE, arenaLine, arenaTap } from "./arenawidgets";
import { Feed, runFight } from "./battleflow";
import { buildBattleScene } from "./battlescene";
import { H, W } from "./design";
import { WHITE, uiImage } from "./moduleui";
import type { Msg } from "./shared/proto/codec";
import { blockInput } from "./ui";

export const REPLAY_END = 20006;

interface ArenaPlayback {
  request(): Promise<Msg>;
  map: number | ((combat: number) => number);
  end: number;
  isCurrent(): boolean;
  expected?: number | readonly number[];
  auto?: boolean;
  skip?: () => boolean;
  originalOnly?: boolean;
  onAccepted?(): void;
}

export function arenaCombatFeature(app: App) {
  const { session, windows } = app;
  let playing = false, feed: Feed | undefined, exitFight: (() => void) | undefined;

  const makeBattle = (originalOnly: boolean) => windows.define("popup", async parent => {
    const scene = await buildBattleScene(parent, "battle", undefined, originalOnly);
    blockInput(scene.root, W, H);
    const [skip, exit] = await Promise.all([
      uiImage(scene.root, "arena_skip", BATTLE, "battle_10028.png", W - 41, H / 2 + 175, 78, 49, [20, 24, 1, 2]),
      uiImage(scene.root, "arena_exit_replay", BATTLE, "battle_exit.png", W - 60, H - 140),
    ]);
    arenaLine(skip, "skip_label", "跳过", 39, 24, 74, 24, WHITE);
    for (const button of [skip, exit]) arenaTap(button, () => exitFight?.());
    return { root: scene.root, scene, skip, exit };
  }, view => { view.scene.stop(); view.scene.show(false); });
  const regular = makeBattle(false), original = makeBattle(true);
  windows.layer("popup").once(Node.EventType.NODE_DESTROYED, () => feed?.close());

  async function play(options: ArenaPlayback) {
    if (playing || !options.isCurrent()) return;
    playing = true;
    const battle = options.originalOnly ? original : regular;
    const replay = options.end === REPLAY_END;
    let accepted = false, finished = false;
    try {
      const view = await battle.front();
      if (!options.isCurrent()) return;
      const frames = feed = new Feed(session, [20027, 20002, 20004, options.end]);
      const reply = await options.request();
      if (Number(reply.code) !== 1) { app.toast(String(reply.msg || "战斗未能开始")); return; }
      accepted = true;
      options.onAccepted?.();
      const first = await frames.take([20027, options.end]);
      if (first.cmd === options.end) { finished = true; return first.msg; }
      const type = Number(first.msg.combat_type);
      const expected = options.expected;
      if (expected !== undefined && (typeof expected === "number" ? expected !== type : !expected.includes(type))) {
        accepted = false;
        throw new Error("收到的战斗类型不匹配");
      }
      const map = typeof options.map === "number" ? options.map : options.map(type);
      view.exit.active = replay;
      view.skip.active = !replay && !!options.skip;
      exitFight = () => {
        if (!replay && !options.skip?.()) return;
        try {
          frames.send(20062);
          view.exit.active = view.skip.active = false;
        } catch {
          app.toast("连接已断开");
        }
      };
      let result: Msg;
      if (options.auto) {
        frames.send(20062);
        result = (await frames.take([options.end])).msg;
      } else {
        const opening = options.originalOnly && Array.isArray(first.msg.objects) ? {
          ...first.msg, objects: (first.msg.objects as Msg[]).filter(object => Number(object.object_type) !== 2 ||
            Number(object.star) >= ARENA_MIN_HERO_STAR),
        } : first.msg;
        result = await runFight(frames, view.scene, opening, map, options.end, replay);
      }
      finished = true;
      return result;
    } finally {
      if (accepted && !finished && feed && !feed.closed) {
        try { feed.send(20062); } catch { }
      }
      feed?.close();
      feed = undefined;
      exitFight = undefined;
      battle.hide();
      playing = false;
    }
  }

  function replay(id: number, server: string, map: ArenaPlayback["map"], isCurrent: () => boolean,
    expected?: ArenaPlayback["expected"], originalOnly = true) {
    if (id <= 0) { app.toast("暂无录像"); return Promise.resolve(undefined); }
    return play({ request: () => session.request(20036, { replay_id: id, replay_srv_id: server }, 20036),
      end: REPLAY_END, map, isCurrent, expected, originalOnly });
  }

  return { play, replay, fighting: () => playing };
}

export type ArenaCombat = ReturnType<typeof arenaCombatFeature>;

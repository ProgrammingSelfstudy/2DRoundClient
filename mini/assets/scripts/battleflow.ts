// Plays one campaign fight against the server, in the order the original does (see internal/game/fight.go of the server):
//   13003 -> 20000, 20027 (who fights)   20001 (the scene is ready) -> 20001, 20002 (round start)
//   20019 (start animation over) -> 20004 (the attacks)   20005 (attacks played) -> 20002 of the next round, or 13016 (the result)
import type { GameplaySession } from "./shared/session";
import type { Msg } from "./shared/proto/codec";
import type { BattleScene } from "./battlescene";

// a queue of the frames of some commands, so a push that arrives before the code asks for it is not lost
type BattleFrame = { cmd: number; msg: Msg };
type BattleSession = Pick<GameplaySession, "on" | "onDisconnect" | "send">;

export class Feed {
  private queue: BattleFrame[] = [];
  private waiter?: { cmds: number[]; resolve(frame: BattleFrame): void; reject(error: Error): void };
  private stop: (() => void)[];
  private session: BattleSession;
  private failure?: Error;

  constructor(session: BattleSession, cmds: number[]) {
    this.session = session;
    this.stop = cmds.map(cmd => session.on(cmd, msg => {
      this.queue.push({ cmd, msg });
      this.wake();
    }));
    this.stop.push(session.onDisconnect(error => this.close(error)));
  }

  get closed(): boolean { return !!this.failure; }

  close(error = new Error("战斗已关闭")) {
    if (this.failure) return;
    this.failure = error;
    for (const stop of this.stop) stop();
    this.queue = [];
    this.waiter?.reject(error);
  }

  ensureOpen() {
    if (this.failure) throw this.failure;
  }

  send(cmd: number) {
    this.ensureOpen();
    this.session.send(cmd, {});
  }

  private wake() {
    const w = this.waiter;
    if (!w) return;
    const i = this.queue.findIndex(q => w.cmds.indexOf(q.cmd) >= 0);
    if (i < 0) return;
    w.resolve(this.queue.splice(i, 1)[0]);
  }

  take(cmds: number[], timeoutMs = 10000): Promise<BattleFrame> {
    if (this.failure) return Promise.reject(this.failure);
    return new Promise((resolve, reject) => {
      const done = () => { clearTimeout(timer); this.waiter = undefined; };
      const timer = setTimeout(() => { done(); reject(new Error(`战斗中等不到 ${cmds.join("/")}`)); }, timeoutMs);
      this.waiter = { cmds, resolve: frame => { done(); resolve(frame); }, reject: error => { done(); reject(error); } };
      this.wake();
    });
  }
}

const MAX_ROUNDS = 15; // the round limit of a campaign fight (maxFightRounds of the server)

// The caller subscribes before asking for the fight. Resolve with the result command for the current mode.
export async function runFight(feed: Feed, scene: BattleScene, opening: Msg, mapId: number, resultCmd = 13016,
  replay = resultCmd === 20006, onSceneShown?: () => void, showRound = true): Promise<Msg> {
  await scene.start(opening, mapId);
  feed.ensureOpen();
  scene.show(true);
  onSceneShown?.();
  feed.send(20001);
  let next = await feed.take([20002, resultCmd]);
  for (let round = 0; round < 60; round++) { // the server's script never runs this long
    if (next.cmd === resultCmd) return next.msg;
    const roundNumber = Number(next.msg.action_count) || round + 1;
    if (showRound) {
      if (replay) scene.caption(`录像回放 · 第${roundNumber}/${MAX_ROUNDS}回合`);
      else scene.round(roundNumber, MAX_ROUNDS);
    }
    const startPlays = next.msg.skill_plays as Msg[] | undefined;
    if (startPlays?.length) await scene.playRoundStart(startPlays);
    const startBuffs = next.msg.round_buff as Msg[] | undefined;
    if (startBuffs?.length) await scene.playRoundBuffs(startBuffs);
    feed.send(20019);
    const plays = await feed.take([20004, resultCmd]);
    if (plays.cmd === resultCmd) return plays.msg;
    await scene.play((plays.msg.skill_plays as Msg[] | undefined) ?? []);
    const endBuffs = plays.msg.round_buff as Msg[] | undefined;
    if (endBuffs?.length) await scene.playRoundBuffs(endBuffs);
    feed.send(20005);
    next = await feed.take([20002, resultCmd]);
    if (next.cmd === resultCmd) return next.msg;
  }
  throw new Error("战斗回合数过多");
}

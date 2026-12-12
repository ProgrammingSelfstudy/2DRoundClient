// Shared round playback for live battles and recordings. Each mode supplies its settlement command.
import type { GameplaySession } from "./shared/session";
import type { Msg } from "./shared/proto/codec";
import type { BattleScene } from "./battlescene";

// a queue of the frames of some commands, so a push that arrives before the code asks for it is not lost
type BattleFrame = { cmd: number; msg: Msg };
type BattleSession = Pick<GameplaySession, "on" | "onDisconnect" | "send">;

type FightSubscriptions = { count: number; waiting: number; background?: Promise<Error | undefined> };
const subscriptions = new WeakMap<BattleSession, FightSubscriptions>();

function subscriptionsOf(session: BattleSession): FightSubscriptions {
  let state = subscriptions.get(session);
  if (!state) {
    state = { count: 0, waiting: 0 };
    subscriptions.set(session, state);
  }
  return state;
}

export class Feed {
  private queue: BattleFrame[] = [];
  private waiter?: { cmds: number[]; resolve(frame: BattleFrame): void; reject(error: Error): void };
  private stop: (() => void)[];
  private session: BattleSession;
  private failure?: Error;

  private releaseBackground?: (error?: Error) => void;

  static fightBusy(session: BattleSession): boolean {
    const state = subscriptionsOf(session);
    return state.count > 0 || state.waiting > 0;
  }

  // Reserve before the first request, so a background round cannot claim a live foreground stream.
  static tryBackgroundFight(session: BattleSession, result: number, ...extra: number[]): Feed | undefined {
    const state = subscriptionsOf(session);
    if (Feed.fightBusy(session)) return undefined;
    const feed = Feed.forFight(session, result, ...extra);
    state.background = new Promise(resolve => { feed.releaseBackground = resolve; });
    return feed;
  }

  static async foregroundFight(session: BattleSession, result: number, ...extra: number[]): Promise<Feed> {
    const state = subscriptionsOf(session);
    if (state.background) {
      state.waiting++;
      try {
        const error = await state.background;
        if (error) throw error;
      } finally {
        state.waiting--;
      }
    }
    return Feed.forFight(session, result, ...extra);
  }

  static forFight(session: BattleSession, result: number, ...extra: number[]): Feed {
    if (subscriptionsOf(session).background) throw new Error("后台闯关尚未结束");
    return new Feed(session, [20027, 20002, 20004, result, ...extra]);
  }

  constructor(session: BattleSession, cmds: number[]) {
    this.session = session;
    this.stop = cmds.map(cmd => session.on(cmd, msg => {
      this.queue.push({ cmd, msg });
      this.wake();
    }));
    subscriptionsOf(session).count++;
    this.stop.push(session.onDisconnect(error => this.close(error)));
  }

  get closed(): boolean { return !!this.failure; }

  close(error?: Error) {
    if (this.failure) return;
    this.failure = error ?? new Error("战斗已关闭");
    for (const stop of this.stop) stop();
    this.queue = [];
    this.waiter?.reject(this.failure);
    const state = subscriptionsOf(this.session);
    state.count--;
    if (this.releaseBackground) {
      state.background = undefined;
      this.releaseBackground(error);
      this.releaseBackground = undefined;
    }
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
export async function runFight(feed: Feed, scene: BattleScene | null, opening: Msg, mapId: number, resultCmd = 13016,
  replay = resultCmd === 20006, onSceneShown?: () => void, showRound = true): Promise<Msg> {
  if (scene) await scene.start(opening, mapId);
  feed.ensureOpen();
  scene?.show(true);
  if (scene) onSceneShown?.();
  feed.send(20001);
  let next = await feed.take([20002, resultCmd]);
  const balance = (opening.string_ext_args as Msg[] | undefined)?.some(row => row.param === "h5.trial.balance.8");
  for (let round = 0; round < 60; round++) { // the server's script never runs this long
    if (next.cmd === resultCmd) return next.msg;
    const roundNumber = Number(next.msg.action_count) || round + 1;
    if (scene && showRound) {
      if (balance && roundNumber >= 8) scene.caption(`第${roundNumber}/${MAX_ROUNDS}回合 · 天平模式 受疗降低30%`);
      else if (replay) scene.caption(`录像回放 · 第${roundNumber}/${MAX_ROUNDS}回合`);
      else scene.round(roundNumber, MAX_ROUNDS);
    }
    const startPlays = next.msg.skill_plays as Msg[] | undefined;
    if (scene && startPlays?.length) await scene.playRoundStart(startPlays);
    const startBuffs = next.msg.round_buff as Msg[] | undefined;
    if (scene && startBuffs?.length) await scene.playRoundBuffs(startBuffs);
    feed.send(20019);
    const plays = await feed.take([20004, resultCmd]);
    if (plays.cmd === resultCmd) return plays.msg;
    if (scene) await scene.play((plays.msg.skill_plays as Msg[] | undefined) ?? []);
    const endBuffs = plays.msg.round_buff as Msg[] | undefined;
    if (scene && endBuffs?.length) await scene.playRoundBuffs(endBuffs);
    feed.send(20005);
    next = await feed.take([20002, resultCmd]);
    if (next.cmd === resultCmd) return next.msg;
  }
  throw new Error("战斗回合数过多");
}

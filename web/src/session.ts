// A logged-in-or-not game session on top of GameSocket: it signs commands the way the client does (gamenet.lua SendPrev) and turns
// "send a command, wait for the answer" into a promise. The signature is only logged by the server, but we send the real one.
import { md5 } from "./md5.ts";
import { GameSocket } from "./net.ts";
import type { Msg } from "./proto/codec.ts";

export const SIGN_KEY = "__sszg666__";

// commands the client sends without a 1197 in front of them
export function signExempt(cmd: number): boolean {
  if (cmd === 10300 || (cmd >= 16601 && cmd <= 16603)) return true;
  const g = Math.floor(cmd / 100);
  return g === 111 || g === 200;
}
export const expectedSign = (idx: number, time: number, cmd: number) => md5(`${idx}${time}${cmd}${SIGN_KEY}`);
export const expectedCode = (cmd: number, idx: number) => cmd + ((idx + 5) % 16);

type Reply = { cmd: number; msg: Msg };
type Waiter = (cmd: number, msg: Msg | null, error?: Error) => void;
export type GameplaySession = Pick<Session, "last" | "on" | "onDisconnect" | "send" | "request" | "requestAny" | "waitFor">;

export class Session {
  readonly sock: GameSocket;
  private idx = 0;
  // who waits for the next frame of a command, first come first served: two requests for the same answer each get their own frame
  private waiters = new Map<number, Waiter[]>();
  // the newest decoded frame of every server command, and when the last frame of any kind arrived
  readonly last = new Map<number, Msg>();
  lastFrameAt = 0;
  private listeners = new Map<number, Array<(m: Msg) => void>>();

  constructor(sock: GameSocket) {
    this.sock = sock;
    this.onDisconnect(error => this.rejectPending(error));
    sock.onFrame = (cmd, msg) => {
      this.lastFrameAt = Date.now();
      if (msg) this.last.set(cmd, msg);
      const fs = this.listeners.get(cmd);
      if (msg && fs) for (const f of fs) f(msg);
      const w = this.waiters.get(cmd)?.[0];
      if (w) w(cmd, msg);
    };
  }

  private wait(cmd: number, w: Waiter) {
    const list = this.waiters.get(cmd);
    if (list) list.push(w);
    else this.waiters.set(cmd, [w]);
  }

  private unwait(cmd: number, w: Waiter) {
    const list = this.waiters.get(cmd);
    if (!list) return;
    const i = list.indexOf(w);
    if (i >= 0) list.splice(i, 1);
    if (!list.length) this.waiters.delete(cmd);
  }

  private rejectPending(error = new Error("connection closed before reply")) {
    const pending = new Set(Array.from(this.waiters.values()).flat());
    pending.forEach(waiter => waiter(0, null, error));
  }

  onDisconnect(listener: (error: Error) => void): () => void {
    return this.sock.watchState(state => {
      if (state === "error" || state.startsWith("closed")) listener(new Error("connection closed before reply"));
    });
  }

  gameplay(ready: () => boolean): GameplaySession {
    const check = () => { if (!ready()) throw new Error("not connected"); };
    return {
      last: this.last,
      on: this.on.bind(this),
      onDisconnect: this.onDisconnect.bind(this),
      send: (cmd, msg) => { check(); this.send(cmd, msg); },
      request: async (...args) => { check(); return this.request(...args); },
      requestAny: async (...args) => { check(); return this.requestAny(...args); },
      waitFor: async (...args) => { check(); return this.waitFor(...args); },
    };
  }

  // call `f` for every decoded frame of `cmd` from now on (a server push the UI follows, unlike waitFor's single wait);
  // the function it returns stops the calls
  on(cmd: number, f: (m: Msg) => void): () => void {
    this.listeners.set(cmd, [...(this.listeners.get(cmd) ?? []), f]);
    return () => { this.listeners.set(cmd, (this.listeners.get(cmd) ?? []).filter(g => g !== f)); };
  }

  // connect and wait until the socket is open; the UI's own state listener keeps working
  open(url: string, timeoutMs = 6000): Promise<void> {
    this.close();
    this.reset();
    return new Promise((resolve, reject) => {
      const done = (err?: Error) => {
        clearTimeout(timer);
        unwatch();
        err ? reject(err) : resolve();
      };
      const unwatch = this.sock.watchState(st => {
        if (st === "open") done();
        else if (st.startsWith("closed") || st === "error") done(new Error(`connection failed (${st})`));
      });
      const timer = setTimeout(() => {
        done(new Error("connect timed out"));
        this.close();
      }, timeoutMs);
      try { this.sock.connect(url); } catch (e) { done(e as Error); }
    });
  }

  close() {
    this.sock.close();
    this.rejectPending();
  }

  reset() {
    this.idx = 0;
    this.rejectPending();
    this.last.clear();
    this.lastFrameAt = 0;
  }

  // resolve once no frame has arrived for `quietMs` (the server has stopped answering), or after `maxMs`
  quiet(quietMs = 500, maxMs = 6000): Promise<void> {
    if (!this.sock.isOpen) return Promise.reject(new Error("not connected"));
    const start = Date.now();
    return new Promise((resolve, reject) => {
      let timer: ReturnType<typeof setTimeout> | undefined;
      const stop = this.onDisconnect(error => { clearTimeout(timer); stop(); reject(error); });
      const tick = () => {
        const now = Date.now();
        if (now - Math.max(this.lastFrameAt, start) >= quietMs || now - start >= maxMs) {
          stop();
          resolve();
        } else timer = setTimeout(tick, 50);
      };
      tick();
    });
  }

  // send a command, preceded by its 1197 unless it is exempt
  send(cmd: number, msg: Msg = {}) {
    if (!signExempt(cmd)) {
      this.idx++;
      const time = Math.floor(Date.now() / 1000);
      this.sock.send(1197, { code: expectedCode(cmd, this.idx), idx: this.idx, sign: expectedSign(this.idx, time, cmd), time });
    }
    this.sock.send(cmd, msg);
  }

  // send and wait for the next frame with command `reply`
  request(cmd: number, msg: Msg, reply: number, timeoutMs = 8000): Promise<Msg> {
    return this.requestAny(cmd, msg, [reply], undefined, timeoutMs).then(frame => frame.msg);
  }

  // Some commands answer with either their result or a separate refusal packet.
  requestAny(cmd: number, msg: Msg, replies: readonly number[], matches?: (cmd: number, msg: Msg) => boolean,
    timeoutMs = 8000): Promise<Reply> {
    return this.waitForFrame(replies, timeoutMs, `no answer ${replies.join("/")} to ${cmd} within ${timeoutMs} ms`,
      () => this.send(cmd, msg), matches);
  }

  // wait for a server push without sending anything
  waitFor(cmd: number, timeoutMs = 8000): Promise<Msg> {
    if (!this.sock.isOpen) return Promise.reject(new Error("not connected"));
    return this.waitForFrame([cmd], timeoutMs, `no ${cmd} within ${timeoutMs} ms`).then(frame => frame.msg);
  }

  private waitForFrame(replies: readonly number[], timeoutMs: number, timeoutMessage: string, send?: () => void,
    matches?: (cmd: number, msg: Msg) => boolean): Promise<Reply> {
    return new Promise((resolve, reject) => {
      const finish: Waiter = (cmd, msg, error) => {
        if (msg && matches && !matches(cmd, msg)) return;
        clearTimeout(timer);
        for (const reply of replies) this.unwait(reply, finish);
        if (error) reject(error);
        else if (msg) resolve({ cmd, msg });
        else reject(new Error(`frame ${cmd} could not be decoded`));
      };
      const timer = setTimeout(() => finish(0, null, new Error(timeoutMessage)), timeoutMs);
      for (const reply of replies) this.wait(reply, finish);
      try { send?.(); } catch (e) { finish(0, null, e as Error); }
    });
  }
}

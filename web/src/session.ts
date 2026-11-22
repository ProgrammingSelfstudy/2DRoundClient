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

type Waiter = (msg: Msg | null, error?: Error) => void;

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
    sock.watchState(state => {
      if (state === "error" || state.startsWith("closed")) this.rejectPending();
    });
    sock.onFrame = (cmd, msg) => {
      this.lastFrameAt = Date.now();
      if (msg) this.last.set(cmd, msg);
      const fs = this.listeners.get(cmd);
      if (msg && fs) for (const f of fs) f(msg);
      const w = this.waiters.get(cmd)?.[0];
      if (w) w(msg);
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

  private rejectPending() {
    const error = new Error("connection closed before reply");
    for (const list of Array.from(this.waiters.values())) {
      for (const waiter of list.slice()) waiter(null, error);
    }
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
    const start = Date.now();
    return new Promise(resolve => {
      const tick = () => {
        const now = Date.now();
        if (now - Math.max(this.lastFrameAt, start) >= quietMs || now - start >= maxMs) resolve();
        else setTimeout(tick, 50);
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
    return this.waitForFrame(reply, timeoutMs, `no answer ${reply} to ${cmd} within ${timeoutMs} ms`, () => this.send(cmd, msg));
  }

  // wait for a server push without sending anything
  waitFor(cmd: number, timeoutMs = 8000): Promise<Msg> {
    return this.waitForFrame(cmd, timeoutMs, `no ${cmd} within ${timeoutMs} ms`);
  }

  private waitForFrame(cmd: number, timeoutMs: number, timeoutMessage: string, send?: () => void): Promise<Msg> {
    return new Promise((resolve, reject) => {
      const finish: Waiter = (msg, error) => {
        clearTimeout(timer);
        this.unwait(cmd, finish);
        if (error) reject(error);
        else if (msg) resolve(msg);
        else reject(new Error(`frame ${cmd} could not be decoded`));
      };
      const timer = setTimeout(() => finish(null, new Error(timeoutMessage)), timeoutMs);
      this.wait(cmd, finish);
      try { send?.(); } catch (e) { finish(null, e as Error); }
    });
  }
}

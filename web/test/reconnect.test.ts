import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import { LoginRejectedError } from "../src/login.ts";
import { GameSocket } from "../src/net.ts";
import { encode, type Msg } from "../src/proto/codec.ts";
import { encodeFrame, FrameParser } from "../src/proto/frame.ts";
import { recv } from "../src/proto/schema.ts";
import { Reconnect, type ConnectionState } from "../src/reconnect.ts";
import { Session } from "../src/session.ts";

const url = "wss://gateway.test/ws";

class TestWebSocket {
  static OPEN = 1;
  static latest: TestWebSocket;
  readyState = 0;
  closed = false;
  sent: number[] = [];
  onopen = () => {};
  onclose = (_e: { code: number }) => {};
  onmessage = (_e: { data: ArrayBufferLike }) => {};

  constructor() { TestWebSocket.latest = this; }
  accept() { this.readyState = TestWebSocket.OPEN; this.onopen(); }
  close() { this.readyState = 3; this.closed = true; }
  drop() { this.close(); this.onclose({ code: 1006 }); }
  send(bytes: Uint8Array) { this.sent.push(...new FrameParser().push(bytes).map(f => f.cmd)); }
  frame(cmd: number, msg: Msg) { this.onmessage({ data: encodeFrame(cmd, encode(recv[cmd], msg)).buffer }); }
}

function setup(t: TestContext) {
  const realWebSocket = globalThis.WebSocket;
  globalThis.WebSocket = TestWebSocket as unknown as typeof WebSocket;
  const session = new Session(new GameSocket());
  t.after(() => { session.close(); globalThis.WebSocket = realWebSocket; });
  return {
    session,
    async connect() {
      const opened = session.open(url);
      const ws = TestWebSocket.latest;
      ws.accept();
      await opened;
      return ws;
    },
  };
}

test("a disconnect rejects pending requests and old frames cannot resolve requests on the new socket", async t => {
  const { session, connect } = setup(t);
  const old = await connect();
  const claim = session.request(13018, {}, 13017);
  assert.deepEqual(old.sent, [1197, 13018]);
  old.drop();
  await assert.rejects(claim, /connection closed before reply/);

  const next = await connect();
  const beat = session.request(1169, {}, 1169);
  old.frame(1169, { time: 11 });
  old.onclose({ code: 1006 });
  assert.ok(session.sock.isOpen);
  next.frame(1169, { time: 12 });
  assert.equal((await beat).time, 12);
  assert.deepEqual(next.sent, [1197, 1169]);
});

test("a timed-out socket cannot become active later", async t => {
  const { session } = setup(t);
  const opening = session.open(url, 5);
  const late = TestWebSocket.latest;
  await assert.rejects(opening, /connect timed out/);
  assert.equal(late.closed, true);
  late.accept();
  assert.equal(session.sock.isOpen, false);
});

test("disconnect offers a single in-flight rejoin and waits for the refresh before showing connected", async t => {
  const { session, connect } = setup(t);
  const old = await connect();
  const states: ConnectionState[] = [];
  let restores = 0;
  let finish!: () => void;
  const refreshed = new Promise<void>(resolve => { finish = resolve; });
  const connection = new Reconnect(session, async () => {
    restores++;
    await connect();
    await refreshed;
  }, () => true, state => states.push(state));
  t.after(() => connection.dispose());
  old.drop();
  const first = connection.retry();
  assert.equal(connection.ensureConnected(), first);
  assert.equal(connection.retry(), first);
  await Promise.resolve();
  assert.equal(restores, 1);
  assert.deepEqual(states, ["disconnected", "reconnecting"]);
  finish();
  await first;
  assert.deepEqual(states, ["disconnected", "reconnecting", "connected"]);
});

test("foreground probes share one heartbeat and only a dead socket is replaced", async t => {
  t.mock.timers.enable({ apis: ["setTimeout", "setInterval"] });
  const { session, connect } = setup(t);
  const old = await connect();
  const states: ConnectionState[] = [];
  let active = false;
  let restores = 0;
  const connection = new Reconnect(session, async () => { restores++; await connect(); }, () => active, state => states.push(state));
  t.after(() => connection.dispose());

  t.mock.timers.tick(30000);
  await connection.resume();
  assert.deepEqual(old.sent, []);
  active = true;
  const probes = [connection.resume(), connection.resume()];
  assert.deepEqual(old.sent, [1197, 1169]);
  old.frame(1169, { time: 1 });
  await Promise.all(probes);
  assert.equal(restores, 0);

  const recovery = connection.resume();
  t.mock.timers.tick(5000);
  await recovery;
  assert.equal(old.closed, true);
  assert.equal(restores, 1);
  assert.deepEqual(states, ["disconnected", "reconnecting", "connected"]);
});

test("server kicks require a deliberate retry and only auth rejection requests sign-in", async t => {
  const { session, connect } = setup(t);
  const old = await connect();
  const states: ConnectionState[] = [];
  let restores = 0;
  let expired = false;
  const connection = new Reconnect(session, async () => {
    restores++;
    if (expired) throw new LoginRejectedError("invalid token");
    throw new Error("temporary failure");
  }, () => true, state => states.push(state));
  t.after(() => connection.dispose());

  old.frame(10310, { is_show: 1, msg: "账号在别处登录" });
  await connection.resume();
  await assert.rejects(connection.ensureConnected(), /手动重新连接/);
  assert.equal(restores, 0);
  await assert.rejects(connection.retry(), /temporary failure/);
  expired = true;
  await assert.rejects(connection.retry(), LoginRejectedError);
  await assert.rejects(connection.retry(), /请重新登录/);
  assert.equal(restores, 2);
  assert.deepEqual(states, ["kicked", "reconnecting", "disconnected", "reconnecting", "login-required"]);
});

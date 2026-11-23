import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import { Feed } from "../../mini/assets/scripts/battleflow.ts";
import { loadH5City, MAIN_CITY_REQUESTS } from "../src/city.ts";
import { enterGame, LoginRejectedError } from "../src/login.ts";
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
  onerror = () => {};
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

async function advance(t: TestContext, ms: number) {
  t.mock.timers.tick(ms);
  await new Promise(resolve => setImmediate(resolve));
}

test("a disconnect rejects pending requests and old frames cannot resolve requests on the new socket", async t => {
  const { session, connect } = setup(t);
  const old = await connect();
  const claim = session.request(13018, {}, 13017);
  const alternative = session.requestAny(23201, {}, [23201, 12741, 12745]);
  const push = session.waitFor(10302);
  const quiet = session.quiet();
  assert.deepEqual(old.sent, [1197, 13018, 1197, 23201]);
  const aborted = [claim, alternative, push, quiet].map(work => assert.rejects(work, /connection closed before reply/));
  old.drop();
  await Promise.all(aborted);
  await assert.rejects(session.waitFor(10302), /not connected/);

  const next = await connect();
  const beat = session.request(1169, {}, 1169);
  old.frame(1169, { time: 11 });
  old.onclose({ code: 1006 });
  assert.ok(session.sock.isOpen);
  next.frame(1169, { time: 12 });
  assert.equal((await beat).time, 12);
  assert.deepEqual(next.sent, [1197, 1169]);
});

test("battle push waits and sends cannot carry over to the replacement socket", async t => {
  const { session, connect } = setup(t);
  const old = await connect();
  const feed = new Feed(session, [20002, 13016]);
  const waiting = assert.rejects(feed.take([20002]), /connection closed before reply/);
  old.onerror();
  await waiting;
  assert.equal(old.closed, true);
  const next = await connect();
  next.frame(13016, { result: 1 });
  await assert.rejects(feed.take([13016]), /connection closed before reply/);
  assert.throws(() => feed.send(20019), /connection closed before reply/);
  assert.deepEqual(next.sent, []);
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

test("error starts one same-role rejoin and gates gameplay until the city refresh succeeds", async t => {
  t.mock.timers.enable({ apis: ["setTimeout", "setInterval", "Date"] });
  const { session, connect } = setup(t);
  const old = await connect();
  const states: ConnectionState[] = [];
  const role = { rid: 29, srv_id: "symlf_2", name: "saved role" };
  let restores = 0;
  const connection = new Reconnect(session, async () => {
    restores++;
    await enterGame(session, url, "testh5", "", () => {}, "saved-token", role);
    await loadH5City(session, true);
  }, () => true, state => states.push(state));
  t.after(() => connection.dispose());
  const gameplay = session.gameplay(() => connection.ready);
  const pendingClaim = assert.rejects(gameplay.request(13018, {}, 13018), /connection closed before reply/);
  old.onerror();
  old.onclose({ code: 1006 });
  await pendingClaim;
  await Promise.all([connection.resume(), connection.resume()]);
  await assert.rejects(connection.ensureConnected(), /连接未恢复/);
  await advance(t, 999);
  assert.equal(restores, 0);
  await advance(t, 1);
  assert.equal(restores, 1);
  const next = TestWebSocket.latest;
  next.accept();
  await advance(t, 0);
  assert.deepEqual(next.sent, [1197, 1164]);
  next.frame(1164, { code: 1, roles: [role] });
  await advance(t, 0);
  next.frame(10193, { code: 1 });
  await advance(t, 0);
  assert.deepEqual(next.sent, [1197, 1164, 1197, 10193, 10300]);
  next.frame(10301, role);
  next.frame(10302, { coin: "1200" });
  for (const _request of MAIN_CITY_REQUESTS) await advance(t, 20);
  next.frame(10922, { act_list: [{ id: 615, status: 1 }] });
  await advance(t, 500);
  const badgeReads = [10800, 10400, 16400, 20300, 25810, 13008, 10926, 23800];
  assert.deepEqual(next.sent.filter(cmd => cmd !== 1197), [1164, 10193, ...MAIN_CITY_REQUESTS.map(([cmd]) => cmd), ...badgeReads]);
  badgeReads.slice(1).forEach(cmd => next.frame(cmd, {}));
  await assert.rejects(gameplay.request(13018, {}, 13018), /not connected/);
  await assert.rejects(gameplay.requestAny(23201, {}, [23201, 12741]), /not connected/);
  assert.throws(() => gameplay.send(13018), /not connected/);
  await connection.resume();
  assert.deepEqual(states, ["reconnecting"]);
  assert.equal(restores, 1);
  next.frame(10800, { mail: [{ id: 100, status: 0 }] });
  await advance(t, 0);
  assert.deepEqual(states, ["reconnecting", "connected"]);
  assert.ok(!next.sent.includes(13018));
  assert.equal(gameplay.last.get(10302)?.coin, "1200");
  assert.equal((gameplay.last.get(10800)?.mail as Msg[])[0].id, 100);
  const played = gameplay.request(13018, {}, 13018);
  next.frame(13018, { code: 1 });
  assert.equal((await played).code, 1);
});

test("recovery backs off to the cap, then resets its delay after a successful rejoin", async t => {
  t.mock.timers.enable({ apis: ["setTimeout", "setInterval"] });
  const { session, connect } = setup(t);
  const old = await connect();
  let restores = 0;
  let recover = false;
  const connection = new Reconnect(session, async () => {
    restores++;
    if (!recover) throw new Error("temporary failure");
    await connect();
  }, () => true, () => {});
  t.after(() => connection.dispose());
  old.drop();
  const delays = [1000, 2000, 4000, 8000, 15000, 15000];
  for (const [index, delay] of delays.entries()) {
    await advance(t, delay - 1);
    assert.equal(restores, index);
    await advance(t, 1);
    assert.equal(restores, index + 1);
  }
  recover = true;
  await advance(t, 15000);
  assert.equal(connection.ready, true);
  TestWebSocket.latest.drop();
  await advance(t, 1000);
  assert.equal(restores, 8);
  assert.equal(connection.ready, true);
});

test("foreground probes share one heartbeat and the periodic heartbeat detects a half-open socket", async t => {
  t.mock.timers.enable({ apis: ["setTimeout", "setInterval"] });
  const { session, connect } = setup(t);
  const old = await connect();
  const states: ConnectionState[] = [];
  let active = false;
  let restores = 0;
  const connection = new Reconnect(session, async () => { restores++; await connect(); }, () => active, state => states.push(state));
  t.after(() => connection.dispose());

  await advance(t, 30000);
  await connection.resume();
  assert.deepEqual(old.sent, []);
  active = true;
  const probes = [connection.resume(), connection.resume()];
  assert.deepEqual(old.sent, [1197, 1169]);
  old.frame(1169, { time: 1 });
  await Promise.all(probes);
  assert.equal(restores, 0);

  await advance(t, 30000);
  assert.deepEqual(old.sent, [1197, 1169, 1197, 1169]);
  await advance(t, 5000);
  assert.equal(old.closed, true);
  await advance(t, 1000);
  assert.equal(restores, 1);
  assert.deepEqual(states, ["reconnecting", "connected"]);
});

test("background and offline pause automatic recovery, including an offline transition during rejoin", async t => {
  t.mock.timers.enable({ apis: ["setTimeout", "setInterval"] });
  const { session, connect } = setup(t);
  const old = await connect();
  let visible = true, online = true, restores = 0;
  const connection = new Reconnect(session, async () => {
    restores++;
    await connect();
    await session.request(10800, {}, 10800);
  }, () => visible && online, () => {});
  t.after(() => connection.dispose());
  old.drop();
  visible = false;
  await connection.resume();
  await advance(t, 30000);
  assert.equal(restores, 0);
  online = false;
  connection.disconnect();
  visible = true;
  await connection.resume();
  await advance(t, 30000);
  assert.equal(restores, 0);
  online = true;
  await connection.resume();
  await advance(t, 1000);
  const interrupted = TestWebSocket.latest;
  assert.equal(restores, 1);
  online = false;
  connection.disconnect();
  await advance(t, 30000);
  assert.equal(interrupted.closed, true);
  assert.equal(restores, 1);
  online = true;
  await connection.resume();
  await advance(t, 2000);
  assert.equal(restores, 2);
  TestWebSocket.latest.frame(10800, {});
  await advance(t, 0);
  assert.equal(connection.ready, true);
});

test("a replacement login stops the old client, including during rejoin", async t => {
  t.mock.timers.enable({ apis: ["setTimeout", "setInterval"] });
  const { session, connect } = setup(t);
  const old = await connect();
  const states: Array<[ConnectionState, string?]> = [];
  let restores = 0;
  const connection = new Reconnect(session, async () => {
    restores++;
    await connect();
    await session.request(10800, {}, 10800);
  }, () => true, (state, message) => states.push([state, message]));
  t.after(() => connection.dispose());
  old.drop();
  await advance(t, 1000);
  const next = TestWebSocket.latest;
  next.frame(10310, { is_show: 1, msg: "账号在别处登录" });
  await connection.resume();
  connection.disconnect();
  await assert.rejects(connection.ensureConnected(), /请重新登录/);
  await advance(t, 60000);
  assert.equal(restores, 1);
  assert.equal(next.closed, true);
  assert.deepEqual(states, [["reconnecting", undefined], ["login-required", "账号在别处登录"]]);
});

test("an expired token stops retrying after a transient rejoin error", async t => {
  t.mock.timers.enable({ apis: ["setTimeout", "setInterval"] });
  const { session, connect } = setup(t);
  const old = await connect();
  const states: Array<[ConnectionState, string?]> = [];
  let restores = 0;
  const connection = new Reconnect(session, async () => {
    if (++restores === 1) throw new Error("temporary failure");
    throw new LoginRejectedError("invalid token");
  }, () => true, (state, message) => states.push([state, message]));
  t.after(() => connection.dispose());
  old.drop();
  await advance(t, 1000);
  await advance(t, 2000);
  await connection.resume();
  await advance(t, 60000);
  await assert.rejects(connection.ensureConnected(), /请重新登录/);
  assert.equal(restores, 2);
  assert.deepEqual(states, [["reconnecting", undefined], ["login-required", "invalid token"]]);
});

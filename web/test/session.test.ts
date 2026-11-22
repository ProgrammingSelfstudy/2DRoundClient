// Session: two requests waiting for the same answer each get their own frame, and a listener can be taken off again.
import assert from "node:assert/strict";
import { test } from "node:test";
import type { GameSocket } from "../src/net.ts";
import type { Msg } from "../src/proto/codec.ts";
import { Session } from "../src/session.ts";

function fake() {
  const sent: number[] = [];
  const sock = { onFrame: (_c: number, _m: Msg | null) => {}, watchState: () => () => {}, send: (cmd: number) => { sent.push(cmd); } };
  return { sock, sent, session: new Session(sock as unknown as GameSocket) };
}

test("two requests for the same answer are served in the order they were sent", async () => {
  const { sock, session } = fake();
  const a = session.request(11063, { partner_id: 1 }, 11063);
  const b = session.request(11063, { partner_id: 2 }, 11063);
  sock.onFrame(11063, { partner_id: 1 });
  sock.onFrame(11063, { partner_id: 2 });
  assert.equal((await a).partner_id, 1);
  assert.equal((await b).partner_id, 2);
});

test("a request that timed out does not take the frame of a later one", async () => {
  const { sock, session } = fake();
  await assert.rejects(session.request(11025, {}, 11025, 10));
  const later = session.request(11025, {}, 11025);
  sock.onFrame(11025, { num: 7 });
  assert.equal((await later).num, 7);
});

test("an alternate response ends the request and releases the success and refusal waiters", async () => {
  const { sock, sent, session } = fake();
  let delivered = "";
  session.on(12741, m => { delivered = String(m.msg); });
  const matches = (cmd: number, m: Msg) => cmd !== 12741 || m.msg === "召唤所需资源不足";
  const draw = session.requestAny(23201, {}, [23201, 12741, 12745], matches);
  sock.onFrame(12741, { msg: "充值成功" });
  assert.equal(delivered, "充值成功");
  const shortage = { bid: 10403, need_num: 10, num: 1 };
  sock.onFrame(12745, shortage);
  assert.deepEqual(await draw, { cmd: 12745, msg: shortage });
  const next = session.requestAny(23201, {}, [23201, 12741, 12745], matches);
  sock.onFrame(23201, { group_id: 300, times: 10 });
  assert.equal((await next).cmd, 23201);
  assert.deepEqual(sent, [1197, 23201, 1197, 23201]);
});

test("on() returns a function that stops the calls", () => {
  const { sock, session } = fake();
  let calls = 0;
  const off = session.on(10302, () => { calls++; });
  sock.onFrame(10302, { coin: 1 });
  off();
  sock.onFrame(10302, { coin: 2 });
  assert.equal(calls, 1);
});

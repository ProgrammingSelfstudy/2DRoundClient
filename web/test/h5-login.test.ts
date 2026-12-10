import assert from "node:assert/strict";
import { test } from "node:test";
import { enterGame, httpLogin, httpRegister, LoginRejectedError, serverList } from "../src/login.ts";
import type { Msg } from "../src/proto/codec.ts";
import type { Session } from "../src/session.ts";

test("H5 login and registration send the password only in a no-store POST body", async t => {
  const password = "p+ &?=中文";
  const calls: Request[] = [];
  t.mock.method(globalThis, "fetch", async (url: string, init: RequestInit) => {
    const request = new Request("https://game.test" + url, init);
    calls.push(request);
    return new Response(url.endsWith("userRegs") ? '{msg="205"}' : '{code=1, msg="token"}');
  });
  await httpRegister("testh5", password);
  assert.equal(await httpLogin("testh5", password), "token");
  assert.deepEqual(calls.map(r => new URL(r.url).pathname), [
    "/loginapi/index.php/userlogin/userRegs", "/loginapi/index.php/userlogin/userLogins2",
  ]);
  for (const request of calls) {
    assert.equal(new URL(request.url).search, "");
    assert.equal(request.redirect, "error");
    assert.equal(request.method, "POST");
    assert.equal(request.cache, "no-store");
    assert.match(request.headers.get("content-type") ?? "", /^application\/x-www-form-urlencoded/);
    assert.deepEqual(Object.fromEntries(new URLSearchParams(await request.text())), {
      username: "testh5", password, client: "h5",
    });
  }
});

test("an unexpected login response is not echoed into errors", async t => {
  t.mock.method(globalThis, "fetch", async () => new Response("password=reflected"));
  await assert.rejects(httpLogin("testh5", "reflected"), /^Error: 登录服务返回异常，请重试$/);
  await assert.rejects(httpRegister("testh5", "reflected"), /^Error: 注册服务返回异常，请重试$/);
});

function gateway(roleList: Msg, entryReply: Msg = { code: 1, timestamp: 1 }) {
  const commands: Array<{ cmd: number; msg: Msg; response: number }> = [];
  const urls: string[] = [];
  const session = {
    open: async (url: string) => { urls.push(url); },
    request: async (cmd: number, msg: Msg, response: number) => {
      commands.push({ cmd, msg, response });
      return cmd === 1164 ? roleList : entryReply;
    },
  } as unknown as Session;
  return { session, urls, commands };
}

const url = "wss://gateway.test/ws";
const target = { rid: 29, srv_id: "symlf_2" };
const noStep = () => {};

test("rejoin authenticates on the configured gateway and enters exactly the saved role", async t => {
  const fetch = t.mock.method(globalThis, "fetch", async () => { throw new Error("rejoin should need no HTTP"); });
  const { session, urls, commands } = gateway({ code: 1, roles: [
    { rid: 12, srv_id: target.srv_id, name: "another role" },
    { rid: target.rid, srv_id: "symlf_1", name: "another server" },
    { ...target, name: "saved role" },
  ] });
  const result = await enterGame(session, url, "testh5", "", noStep, "saved", target);
  assert.deepEqual(result, { ...target, name: "saved role", created: false, token: "saved" });
  assert.deepEqual(urls, [url]);
  assert.equal(fetch.mock.callCount(), 0);
  assert.deepEqual(commands.map(m => m.cmd), [1164, 10193]);
  const args = commands[0].msg.args as Msg[];
  assert.equal(args.find(a => a.key === "token")?.val, "saved");
  assert.equal(args.find(a => a.key === "enter_srv_id")?.val, target.srv_id);
  assert.deepEqual(commands[1], { cmd: 10193, msg: target, response: 10193 });
});

test("a selected realm uses its advertised WebSocket and opens a role there", async t => {
  const secondary = "ws://127.0.0.1:18804/ws";
  const fetch = t.mock.method(globalThis, "fetch", async () => new Response(
    `{code=200,data={server_list={{srv_id="symlf_1",name="一区",ip="127.0.0.1",port=18800,is_maintain=false},
      {srv_id="symlf_2",name="二区",ip="127.0.0.1",port=18803,ws_url="${secondary}",is_maintain=false}}}}`
  ));
  const [, realm] = await serverList("");
  assert.equal(realm.ws_url, secondary);
  const { session, urls, commands } = gateway({ code: 1, roles: [{ ...target, name: "二区玩家" }] });
  const result = await enterGame(session, realm.ws_url!, "testh5", "", noStep, "saved", undefined, realm.srv_id);
  assert.equal(result.srv_id, "symlf_2");
  assert.deepEqual(urls, [secondary]);
  assert.equal(fetch.mock.callCount(), 1);
  assert.deepEqual(commands.map(m => m.cmd), [1164, 10192]);
  const args = commands[0].msg.args as Msg[];
  assert.equal(args.find(a => a.key === "enter_srv_id")?.val, realm.srv_id);
});

test("a missing original role cannot enter another role or create one", async () => {
  for (const roles of [[], [{ rid: target.rid, srv_id: "symlf_1", name: "elsewhere" }]]) {
    const { session, commands } = gateway({ code: 1, roles });
    await assert.rejects(enterGame(session, url, "testh5", "", noStep, "saved", target), /没有返回原角色/);
    assert.deepEqual(commands.map(m => m.cmd), [1164]);
  }
});

test("an explicit credential rejection is distinguished from maintenance", async () => {
  const rejected = gateway({ code: 2, msg: "登录凭证无效，请重新登录" });
  await assert.rejects(enterGame(rejected.session, url, "testh5", "", noStep, "saved", target), LoginRejectedError);
  const maintenance = gateway({ code: 4, msg: "服务器维护中" });
  await assert.rejects(enterGame(maintenance.session, url, "testh5", "", noStep, "saved", target),
    e => e instanceof Error && !(e instanceof LoginRejectedError) && e.message === "服务器维护中");
  const roleDenied = gateway({ code: 1, roles: [target] }, { code: 2, msg: "请先登录" });
  await assert.rejects(enterGame(roleDenied.session, url, "testh5", "", noStep, "saved", target), LoginRejectedError);
});

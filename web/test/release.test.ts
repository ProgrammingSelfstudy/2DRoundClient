import assert from "node:assert/strict";
import { test } from "node:test";
import { setImmediate as nextTurn } from "node:timers/promises";
import { fetchRelease, gatewayURL, prefetchRelease } from "../src/release.ts";

const page = new URL("https://play.test:9443/");

function config(version: string) {
  return Response.json({ cdn_base: "/cdn/" + version, ws_url: "/ws/" + version, notice: version,
    force_update: version === "v2", release: { version, manifest_url: "/manifest/" + version } });
}
const manifest = (version: string) => Response.json({ version, files: {} });

test("a configured WebSocket gateway works with HTTPS and LAN defaults are preserved", () => {
  assert.equal(gatewayURL("wss://gateway.test/game", page), "wss://gateway.test/game");
  assert.equal(gatewayURL("/different-ws", page), "wss://play.test:9443/different-ws");
  assert.equal(gatewayURL("", page), "wss://play.test:9443/ws");
  assert.equal(gatewayURL(undefined, new URL("http://[::1]:8819/")), "ws://[::1]:8802/ws");
  assert.throws(() => gatewayURL("ws://gateway.test/game", page), /网关地址配置有误/);
  assert.throws(() => gatewayURL("https://gateway.test/game", page), /网关地址配置有误/);
});

test("startup claims a completed public release once and a later load gets the latest configuration", async t => {
  const calls: string[] = [];
  let version = "v1";
  t.mock.method(globalThis, "fetch", async (url: string, init: RequestInit) => {
    calls.push(url);
    assert.equal(init.cache, url === "/config" ? "no-store" : "no-cache");
    assert.equal(init.credentials, undefined);
    assert.equal(init.referrerPolicy, "no-referrer");
    assert.equal(init.body, undefined);
    return url === "/config" ? config(version) : manifest(version);
  });
  const take = prefetchRelease("/config", new URL("?fresh=1&acct=private&pass=secret", page))!;
  await nextTurn();
  assert.deepEqual(calls, ["/config", "/manifest/v1"]);
  const load = () => take() ?? fetchRelease("/config", page);
  const first = await load();
  assert.deepEqual(first, { manifest: { version: "v1", files: {} }, cdnBase: "/cdn/v1",
    notice: "v1", forceUpdate: false, wsUrl: "wss://play.test:9443/ws/v1" });
  assert.equal(calls.length, 2);
  version = "v2";
  const next = await load();
  assert.deepEqual(next, { manifest: { version: "v2", files: {} }, cdnBase: "/cdn/v2",
    notice: "v2", forceUpdate: true, wsUrl: "wss://play.test:9443/ws/v2" });
  assert.deepEqual(calls, ["/config", "/manifest/v1", "/config", "/manifest/v2"]);
});

test("the scene can join while either the configuration or the manifest is still in flight", async t => {
  for (const slow of ["/config", "/manifest/v1"]) {
    const gate = Promise.withResolvers<void>(), calls: string[] = [];
    const mock = t.mock.method(globalThis, "fetch", async (url: string) => {
      calls.push(url);
      if (url === slow) await gate.promise;
      return url === "/config" ? config("v1") : manifest("v1");
    });
    const take = prefetchRelease("/config", page)!;
    await nextTurn();
    assert.equal(calls.at(-1), slow);
    const foreground = take() ?? fetchRelease("/config", page);
    assert.equal(take(), undefined);
    gate.resolve();
    assert.equal((await foreground).manifest.version, "v1");
    assert.deepEqual(calls, ["/config", "/manifest/v1"]);
    mock.mock.restore();
  }
});

test("at 30 seconds an unclaimed release expires, including a still-downloading manifest", async t => {
  let now = 0;
  t.mock.method(Date, "now", () => now);
  for (const downloading of [false, true]) {
    const calls: string[] = [];
    let version = "v1", oldSignal: AbortSignal;
    const mock = t.mock.method(globalThis, "fetch", async (url: string, init: RequestInit) => {
      calls.push(url);
      if (url === "/config") return config(version);
      if (url === "/manifest/v1") {
        oldSignal = init.signal!;
        if (downloading) await new Promise<void>((_, reject) =>
          oldSignal.addEventListener("abort", () => reject(oldSignal.reason), { once: true }));
      }
      return manifest(version);
    });
    const take = prefetchRelease("/config", page)!;
    await nextTurn();
    now += 30_000;
    version = "v2";
    assert.equal(take(), undefined);
    assert.equal(oldSignal!.aborted, true);
    assert.equal((await fetchRelease("/config", page)).manifest.version, "v2");
    assert.deepEqual(calls, ["/config", "/manifest/v1", "/config", "/manifest/v2"]);
    mock.mock.restore();
  }
});

test("an import without a web location or fetch can skip startup without making any requests", t => {
  const original = globalThis.fetch;
  const controller = globalThis.AbortController;
  const unused = t.mock.fn(() => { throw new Error("unexpected fetch"); });
  try {
    globalThis.fetch = unused;
    assert.equal(prefetchRelease("/config"), undefined);
    assert.equal(prefetchRelease("/config", new URL("file:///fixture/index.html")), undefined);
    globalThis.AbortController = undefined!;
    assert.equal(prefetchRelease("/config", page), undefined);
    globalThis.AbortController = controller;
    globalThis.fetch = undefined!;
    assert.equal(prefetchRelease("/config", page), undefined);
    assert.equal(unused.mock.callCount(), 0);
  } finally { globalThis.fetch = original; globalThis.AbortController = controller; }
});

test("virtual time overlaps public HTTP with a 2000 ms splash for both shorter and longer transfers", async t => {
  t.mock.timers.enable({ apis: ["setTimeout", "Date"], now: 0 });
  let manifestMs = 600;
  const starts: number[] = [];
  t.mock.method(globalThis, "fetch", (url: string) => {
    starts.push(Date.now());
    return new Promise<Response>(resolve => setTimeout(() => resolve(url === "/config" ? config("v1") : manifest("v1")),
      url === "/config" ? 200 : manifestMs));
  });
  async function simulate(early: boolean) {
    const start = Date.now();
    starts.length = 0;
    const take = early ? prefetchRelease("/config", page) : undefined;
    let ready: number | undefined;
    setTimeout(async () => {
      await (take?.() ?? fetchRelease("/config", page));
      ready = Date.now() - start;
    }, 2000);
    for (let step = 0; ready === undefined && step < 50; step++) {
      t.mock.timers.tick(100);
      await nextTurn();
    }
    assert.deepEqual(starts.map(at => at - start), early ? [0, 200] : [2000, 2200]);
    return ready;
  }
  assert.equal(await simulate(false), 2800);
  assert.equal(await simulate(true), 2000);
  manifestMs = 2400;
  assert.equal(await simulate(false), 4600);
  assert.equal(await simulate(true), 2600);
});

test("config and manifest failures can be retried without reusing a partial release", async t => {
  let configStatus = 503;
  let manifest = { version: "older", files: {} };
  const fetched: [string, RequestCache | undefined][] = [];
  t.mock.method(globalThis, "fetch", async (url: string, init: RequestInit) => {
    fetched.push([url, init.cache]);
    if (url === "/config") return Response.json({
      release: { version: "dev55", manifest_url: "/manifest" },
      cdn_base: "/cdn/", ws_url: "wss://other.test/ws", notice: "欢迎",
    }, { status: configStatus });
    return Response.json(manifest);
  });
  await assert.rejects(fetchRelease("/config", page), /无法读取游戏配置/);
  assert.deepEqual(fetched, [["/config", "no-store"]]);

  configStatus = 200;
  await assert.rejects(fetchRelease("/config", page), /资源清单格式或版本有误/);
  manifest = { version: "dev55", files: { "boot/example.webp": { hash: "aabb", ext: "webp" } } };
  const release = await fetchRelease("/config", page);
  assert.deepEqual(release, { manifest, cdnBase: "/cdn", notice: "欢迎", wsUrl: "wss://other.test/ws", forceUpdate: false });
  assert.deepEqual(fetched.slice(1), [
    ["/config", "no-store"], ["/manifest", "no-cache"], ["/config", "no-store"], ["/manifest", "no-cache"],
  ]);
});

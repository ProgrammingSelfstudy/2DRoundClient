import assert from "node:assert/strict";
import { test } from "node:test";
import { fetchRelease, gatewayURL } from "../src/release.ts";

const page = new URL("https://play.test:9443/");

test("a configured WebSocket gateway works with HTTPS and LAN defaults are preserved", () => {
  assert.equal(gatewayURL("wss://gateway.test/game", page), "wss://gateway.test/game");
  assert.equal(gatewayURL("/different-ws", page), "wss://play.test:9443/different-ws");
  assert.equal(gatewayURL("", page), "wss://play.test:9443/ws");
  assert.equal(gatewayURL(undefined, new URL("http://[::1]:8819/")), "ws://[::1]:8802/ws");
  assert.throws(() => gatewayURL("ws://gateway.test/game", page), /网关地址配置有误/);
  assert.throws(() => gatewayURL("https://gateway.test/game", page), /网关地址配置有误/);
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

test("mandatory updates stop before any release transfer", async t => {
  const fetched: string[] = [];
  t.mock.method(globalThis, "fetch", async (url: string) => {
    fetched.push(url);
    return Response.json({ cdn_base: "/cdn", force_update: true, min_version: "2.0" });
  });
  await assert.rejects(fetchRelease("/config", page, true), { name: "UpdateRequired", message: /2\.0/ });
  assert.deepEqual(fetched, ["/config"]);
});

test("verified login and gameplay manifests load independently and reject changed bytes", async t => {
  const { createHash } = await import("node:crypto");
  const hash = (data: string) => createHash("sha256").update(data).digest("hex");
  const boot = JSON.stringify({ version: "v2", files: {} });
  const full = JSON.stringify({ version: "v2", files: { "city.json": { hash: "ab" } } });
  const release = { version: "v2", manifest_url: "/full", manifest_hash: hash(full),
    boot_manifest_url: "/boot", boot_manifest_hash: hash(boot) };
  const fetched: string[] = [];
  t.mock.method(globalThis, "fetch", async (url: string) => {
    fetched.push(url);
    return url === "/config" ? Response.json({ cdn_base: "/cdn", release }) : new Response(url === "/boot" ? boot : full);
  });
  const data = await fetchRelease("/config", page, true);
  assert.deepEqual(fetched, ["/config", "/boot"]);
  assert.deepEqual(await data.loadFull!(), JSON.parse(full));
  release.boot_manifest_hash = hash(boot + " ");
  await assert.rejects(fetchRelease("/config", page, true), /摘要不匹配/);
  release.boot_manifest_hash = hash(boot);
  release.manifest_hash = hash(full + " ");
  const damaged = await fetchRelease("/config", page, true);
  await assert.rejects(damaged.loadFull!(), /摘要不匹配/);
  await assert.rejects(fetchRelease("/config", page), /摘要不匹配/);
  release.manifest_hash = "";
  await assert.rejects(fetchRelease("/config", page, true), /摘要/);
});

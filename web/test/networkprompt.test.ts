import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import { setImmediate as nextTurn } from "node:timers/promises";
import { mountNetworkPrompt, retryStartup } from "../../mini/assets/scripts/networkprompt.ts";
import { fetchRelease } from "../src/release.ts";
import { cocosFixture } from "./fixtures/cocos.mjs";

class Element extends EventTarget {
  children: Element[] = [];
  parent?: Element;
  hidden = false;
  open = false;
  disabled = false;
  textContent = "";

  setAttribute() {}
  querySelector(tag: string) {
    const child = new Element();
    this.controls.set(tag, child);
    return child;
  }
  controls = new Map<string, Element>();
  append(...children: Element[]) { children.forEach(child => { child.parent = this; this.children.push(child); }); }
  remove() { if (this.parent) this.parent.children = this.parent.children.filter(child => child !== this); }
  showModal() { this.open = true; }
  close() { this.open = false; }
  focus() {}
  click() { if (!this.disabled) this.dispatchEvent(new Event("click")); }
}

function fakeDocument(t: TestContext) {
  const realDocument = globalThis.document;
  const body = new Element();
  globalThis.document = { body, createElement: () => new Element() } as unknown as Document;
  t.after(() => { globalThis.document = realDocument; });
  return body;
}

test("reconnecting is non-modal and a terminal rejection replaces the banner with a login action", t => {
  const body = fakeDocument(t);
  let returns = 0;
  const prompt = mountNetworkPrompt(() => { returns++; });
  const [dialog, banner] = body.children;
  assert.equal(banner.hidden, true);
  prompt.reconnecting();
  assert.equal(dialog.open, false);
  assert.equal(banner.hidden, false);
  assert.equal(banner.textContent, "正在重新连接…");
  prompt.hide();
  assert.equal(banner.hidden, true);
  prompt.reconnecting();
  prompt.show("请重新登录", "账号在别处登录", "返回登录");
  assert.equal(banner.hidden, true);
  assert.equal(dialog.open, true);
  const button = dialog.controls.get("button")!;
  assert.equal(button.textContent, "返回登录");
  button.click();
  assert.equal(returns, 1);
  prompt.dispose();
  assert.equal(body.children.length, 0);
});

test("boot displays a single retry action after either config or manifest fails", async t => {
  const body = fakeDocument(t);
  const fetched: string[] = [];
  let fail = "config", failures = 0;
  t.mock.method(globalThis, "fetch", async (url: string) => {
    fetched.push(url);
    if (url === "/config") return Response.json({ cdn_base: "/cdn", release: { manifest_url: "/manifest", version: "test" } },
      { status: fail === "config" ? 503 : 200 });
    return Response.json({ version: "test", files: {} }, { status: fail === "manifest" ? 503 : 200 });
  });
  const startup = retryStartup(() => fetchRelease("/config", new URL("https://play.test")), () => { failures++; });
  const [dialog] = body.children;
  const button = dialog.controls.get("button")!;
  assert.equal(button.disabled, true);
  const settle = () => new Promise(resolve => setImmediate(resolve));
  await settle();
  assert.equal(button.textContent, "重试");
  assert.equal(button.disabled, false);
  fail = "manifest";
  button.click();
  button.click();
  await settle();
  assert.equal(button.textContent, "重试");
  assert.equal(failures, 2);
  fail = "";
  button.click();
  assert.equal((await startup).manifest.version, "test");
  assert.deepEqual(fetched, ["/config", "/config", "/manifest", "/config", "/manifest"]);
  assert.equal(body.children.length, 0);
});

test("the H5 entry prefetches silently, preserves the retry count and leaves later release refreshes independent", {
  skip: !process.env.POLISH_RELEASE && "requires the Cocos release fixture",
}, async t => {
  const { canvas, load } = await cocosFixture({ engineDir: process.env.COCOS_JS_DIR,
    typescriptPath: process.env.COCOS_TYPESCRIPT, releaseDir: process.env.POLISH_RELEASE });
  const body = fakeDocument(t), cdn = load("cdn");
  const previousLocation = globalThis.location;
  Object.assign(globalThis, { location: new URL("https://play.test/?skilldemo=hero&fresh=1&acct=private&pass=secret") });
  t.after(() => { globalThis.location = previousLocation; });
  const storage = t.mock.method(localStorage, "getItem", () => null);
  const configURL = "/loginapi/client/config?platform=h5&ver=0.1";
  const calls: string[] = [], gate = Promise.withResolvers<void>();
  let failure = "config", version = "v1";
  t.mock.method(globalThis, "fetch", async (url: string, init: RequestInit) => {
    calls.push(url);
    assert.equal(init.credentials, undefined);
    assert.equal(init.referrerPolicy, "no-referrer");
    if (url === configURL) return Response.json({ release: { version, manifest_url: "/manifest/" + version },
      cdn_base: "/cdn/" + version, ws_url: "/gateway/" + version, notice: version, force_update: version === "v2" },
      { status: failure === "config" ? 503 : 200 });
    const requested = url.split("/").at(-1);
    if (requested === "slow") await gate.promise;
    return Response.json({ version: requested, files: { "proof.webp": { hash: "abc", ext: "webp" } } },
      { status: failure === "manifest" ? 503 : 200 });
  });

  const h5 = load("h5login"); // evaluate main, before the startup scene
  await nextTurn();
  assert.deepEqual(calls, [configURL]);
  assert.equal(body.children.length, 0);
  assert.equal(storage.mock.callCount(), 0);
  const q = h5.startupQuery();
  assert.equal(q.get("fresh"), "1");
  assert.equal(q.get("skilldemo"), "hero");
  assert.equal(q.has("acct") || q.has("pass"), false);
  const startup = h5.prepareH5(canvas, true);
  await nextTurn();
  const [dialog] = body.children;
  const button = dialog.controls.get("button")!;
  assert.equal(button.textContent, "重试");
  assert.match(dialog.controls.get("p")!.textContent, /无法读取游戏配置/);
  assert.deepEqual(calls, [configURL]);

  failure = "manifest";
  button.click();
  button.click();
  await nextTurn();
  assert.match(dialog.controls.get("p")!.textContent, /无法读取资源清单/);
  assert.deepEqual(calls, [configURL, configURL, "/manifest/v1"]);
  failure = "";
  button.click();
  const { page, release } = await startup;
  assert.equal(page, null); // skill previews still bypass the login page
  assert.equal(body.children.length, 0);
  assert.deepEqual(release, { version: "v1", notice: "v1", forceUpdate: false, wsUrl: "wss://play.test/gateway/v1" });
  assert.deepEqual(calls, [configURL, configURL, "/manifest/v1", configURL, "/manifest/v1"]);

  version = "slow";
  const olderPrefetch = cdn.prefetchStartupRelease();
  await nextTurn();
  version = "v2";
  const latest = await cdn.loadRelease();
  assert.deepEqual(latest, { version: "v2", notice: "v2", forceUpdate: true, wsUrl: "wss://play.test/gateway/v2" });
  const earlier = cdn.loadRelease(olderPrefetch);
  gate.resolve();
  assert.deepEqual(await earlier, latest);
  assert.equal(cdn.fileUrl("proof.webp"), "/cdn/v2/f/ab/abc.webp");
  assert.deepEqual(calls.slice(5), [configURL, "/manifest/slow", configURL, "/manifest/v2"]);
});

test("a fresh login builds its page from the prefetched release and does not resume a saved session", {
  skip: !process.env.POLISH_RELEASE && "requires the Cocos release fixture",
}, async t => {
  const { canvas, load } = await cocosFixture({ engineDir: process.env.COCOS_JS_DIR,
    typescriptPath: process.env.COCOS_TYPESCRIPT, releaseDir: process.env.POLISH_RELEASE });
  const previousLocation = globalThis.location;
  Object.assign(globalThis, { location: new URL("https://play.test/?fresh=1") });
  t.after(() => { globalThis.location = previousLocation; });
  localStorage.setItem("session", JSON.stringify({ account: "saved", token: "saved-token" }));
  const storage = t.mock.method(localStorage, "getItem");
  const originalFetch = globalThis.fetch;
  const requests = t.mock.method(globalThis, "fetch", (url, init) => originalFetch(url, init));
  const h5 = load("h5login");
  await nextTurn();
  assert.deepEqual(requests.mock.calls.map(call => call.arguments[0]), [
    "/loginapi/client/config?platform=h5&ver=0.1", "/manifest.web.json",
  ]);
  assert.equal(storage.mock.callCount(), 0);
  fakeDocument(t);
  const { page, release, log } = await h5.prepareH5(canvas, false);
  assert.equal(page.root.name, "login");
  h5.mountH5Login(canvas, page, release, h5.startupQuery(), log);
  assert.equal(page.root.active, true);
  assert.equal(storage.mock.calls.some(call => call.arguments[0] === "session"), false);
  assert.deepEqual(requests.mock.calls.map(call => call.arguments[0]).filter(url => !url.startsWith("/cdn/f/")), [
    "/loginapi/client/config?platform=h5&ver=0.1", "/manifest.web.json",
  ]);
});

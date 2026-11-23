import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import { mountNetworkPrompt, retryStartup } from "../../mini/assets/scripts/networkprompt.ts";
import { fetchRelease } from "../src/release.ts";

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

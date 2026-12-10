import assert from "node:assert/strict";
import { test } from "node:test";
import { retryStartup } from "../../mini/assets/scripts/startupretry.ts";
import { fetchRelease } from "../src/release.ts";

test("boot displays a single retry action after either config or manifest fails", async t => {
  const fetched: string[] = [];
  let fail = "config", failures = 0, disposed = false, disabled = false, label = "";
  let click: () => void = () => {};
  t.mock.method(globalThis, "fetch", async (url: string) => {
    fetched.push(url);
    if (url === "/config") return Response.json({ cdn_base: "/cdn", release: { manifest_url: "/manifest", version: "test" } },
      { status: fail === "config" ? 503 : 200 });
    return Response.json({ version: "test", files: {} }, { status: fail === "manifest" ? 503 : 200 });
  });
  const startup = retryStartup(() => fetchRelease("/config", new URL("https://play.test")), () => { failures++; }, retry => {
    click = retry;
    return {
      show(_heading, _message, action, busy) { label = action; disabled = !!busy; },
      dispose() { disposed = true; },
    };
  });
  assert.equal(disabled, true);
  const settle = () => new Promise(resolve => setImmediate(resolve));
  await settle();
  assert.equal(label, "重试");
  assert.equal(disabled, false);
  fail = "manifest";
  click();
  click();
  await settle();
  assert.equal(label, "重试");
  assert.equal(failures, 2);
  fail = "";
  click();
  assert.equal((await startup).manifest.version, "test");
  assert.deepEqual(fetched, ["/config", "/config", "/manifest", "/config", "/manifest"]);
  assert.equal(disposed, true);
});

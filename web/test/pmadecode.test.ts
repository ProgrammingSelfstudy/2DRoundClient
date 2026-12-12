import assert from "node:assert/strict";
import { test } from "node:test";
import { setImmediate as nextTurn } from "node:timers/promises";
import { runInNewContext } from "node:vm";
import { createPmaLoader, pmaWorkerSource } from "../../mini/assets/scripts/pmadecode.ts";
import { cocosFixture } from "./fixtures/cocos.mjs";

// Execute the actual Blob script in a realm with no application imports or transpiler helpers.
function scriptWorker(globals: object) {
  const self = {
    onmessage: undefined,
    postMessage(reply, transfer = []) {
      const data = structuredClone(reply, { transfer });
      queueMicrotask(() => worker.onmessage({ data }));
    },
  };
  runInNewContext(pmaWorkerSource(), { self, ...globals });
  const worker = { onmessage: undefined, onerror: undefined, onmessageerror: undefined,
    postMessage: data => self.onmessage({ data }), terminate() {} };
  return worker;
}

const pixels = (value: number) => ({ width: 1, height: 1, data: Uint8Array.of(value, 0, 0, 255) });

test("the isolated worker and page reproduce the original PMA for every channel/alpha pair", async t => {
  const width = 256, height = 256;
  const straight = new Uint8ClampedArray(width * height * 4), expected = new Uint8Array(straight.length);
  for (let alpha = 0; alpha < height; alpha++) {
    for (let channel = 0; channel < width; channel++) {
      const i = (alpha * width + channel) * 4;
      straight.set([channel, 255 - channel, channel ^ alpha, alpha], i);
      for (let offset = 0; offset < 3; offset++) expected[i + offset] = Math.round(straight[i + offset] * alpha / 255);
      expected[i + 3] = alpha;
    }
  }
  let closed = 0;
  const decode = async (_blob, options) => {
    assert.equal(options.premultiplyAlpha, "none");
    return { width, height, close() { closed++; } };
  };
  class Canvas {
    getContext(type: string) {
      assert.equal(type, "2d");
      return { drawImage() {}, getImageData: () => ({ data: straight }) };
    }
  }
  t.mock.method(globalThis, "fetch", async () => new Response("image"));
  const worker = scriptWorker({ OffscreenCanvas: Canvas, createImageBitmap: decode });
  const fromWorker = await createPmaLoader(() => worker, () => assert.fail("unexpected fallback"))("/page");
  Object.assign(globalThis, { document: { createElement: () => new Canvas() }, createImageBitmap: decode });
  t.after(() => { delete globalThis.document; delete globalThis.createImageBitmap; });
  const fromPage = await createPmaLoader(() => null)("/page");
  assert.deepEqual(fromWorker, { width, height, data: expected });
  assert.deepEqual(fromPage, fromWorker);
  assert.equal(closed, 2);
});

test("concurrent worker replies are matched by ID, including an out-of-order reply", async t => {
  const messages = [];
  const worker = { postMessage: msg => messages.push(msg), onmessage: undefined };
  t.mock.method(globalThis, "fetch", async url => new Response(url));
  const load = createPmaLoader(() => worker, () => assert.fail("unexpected fallback"));
  const result = Promise.all([load("1"), load("2")]);
  await nextTurn();
  assert.equal(messages.length, 2);
  for (const { id, blob } of messages.reverse()) {
    worker.onmessage({ data: { id, pixels: pixels(Number(await blob.text())) } });
  }
  assert.deepEqual(await result, [pixels(1), pixels(2)]);
});

test("a crashed worker drains all pending jobs, retains their Blobs and can be replaced", async t => {
  const requests = t.mock.method(globalThis, "fetch", async url => new Response(url));
  let stopped = 0;
  const crashed = { onerror: undefined, onmessageerror: undefined, postMessage() {}, terminate() { stopped++; } };
  const replacement = { onmessage: undefined, postMessage({ id }) {
    crashed.onmessageerror(); // A late event from the retired worker.
    this.onmessage({ data: { id, pixels: pixels(3) } });
  } };
  const workers = [crashed, replacement];
  const load = createPmaLoader(() => workers.shift(), async blob => pixels(Number(await blob.text())));
  const results = Promise.all([load("1"), load("2")]);
  await nextTurn();
  crashed.onerror();
  assert.deepEqual(await results, [pixels(1), pixels(2)]);
  assert.deepEqual(await load("3"), pixels(3));
  assert.equal(requests.mock.callCount(), 3);
  assert.equal(stopped, 1);
});

test("a worker without a 2D context falls back once and subsequent pages use the page decoder", async t => {
  const requests = t.mock.method(globalThis, "fetch", async () => new Response("4"));
  let decoded = 0, closed = 0;
  const worker = scriptWorker({
    OffscreenCanvas: class { getContext() { return null; } },
    createImageBitmap: async () => { decoded++; return { width: 1, height: 1, close() { closed++; } }; },
  });
  const load = createPmaLoader(() => worker, async blob => pixels(Number(await blob.text())));
  assert.deepEqual(await load("/one"), pixels(4));
  assert.deepEqual(await load("/two"), pixels(4));
  assert.equal(decoded, 1);
  assert.equal(closed, 1);
  assert.equal(requests.mock.callCount(), 2);
});

test("silent worker termination releases all outstanding jobs even without an error event", async t => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const requests = t.mock.method(globalThis, "fetch", async url => new Response(url));
  const worker = { postMessage() {}, terminate: t.mock.fn() };
  const load = createPmaLoader(() => worker, async blob => pixels(Number(await blob.text())));
  const results = Promise.all([load("4"), load("7")]);
  await nextTurn();
  t.mock.timers.tick(30_000);
  assert.deepEqual(await results, [pixels(4), pixels(7)]);
  assert.equal(worker.terminate.mock.callCount(), 1);
  assert.equal(requests.mock.callCount(), 2);
});

test("unsupported worker decode retries the same Blob on the page; a failed page decode is retryable", async t => {
  const requests = t.mock.method(globalThis, "fetch", async () => new Response("5"));
  const workerBlobs = [];
  const worker = scriptWorker({ OffscreenCanvas: class {}, async createImageBitmap(blob) {
    workerBlobs.push(blob);
    throw new Error("Unsupported format");
  } });
  const load = createPmaLoader(() => worker, async blob => {
    assert.equal(blob, workerBlobs.at(-1));
    if (workerBlobs.length === 1) throw new Error("page decode failed");
    return pixels(Number(await blob.text()));
  });
  await assert.rejects(load("/page"), /page decode failed/);
  assert.deepEqual(await load("/page"), pixels(5));
  assert.equal(requests.mock.callCount(), 2);
});

test("an unavailable page bitmap decoder uses an image URL for the same Blob and revokes it", async t => {
  const blob = new Blob(["webp"]);
  const fetch = t.mock.method(globalThis, "fetch", async () => ({ ok: true, blob: async () => blob }));
  t.mock.method(URL, "createObjectURL", value => { assert.equal(value, blob); return "blob:test-image"; });
  const revoke = t.mock.method(URL, "revokeObjectURL", () => {});
  class PageImage {
    naturalWidth = 1;
    naturalHeight = 1;
    set src(url) { assert.equal(url, "blob:test-image"); queueMicrotask(() => this.onload()); }
  }
  let draws = 0;
  Object.assign(globalThis, { document: { createElement: () => ({ getContext: () => ({
    drawImage(image) { assert.ok(image instanceof PageImage); draws++; },
    getImageData: () => ({ data: [128, 77, 23, 1] }),
  }) }) }, Image: PageImage });
  t.after(() => { delete globalThis.document; delete globalThis.Image; delete globalThis.createImageBitmap; });
  for (const bitmap of [undefined, async () => { throw new Error("Unsupported options"); }]) {
    globalThis.createImageBitmap = bitmap;
    const page = await createPmaLoader(() => null)("/page");
    assert.deepEqual(page, { width: 1, height: 1, data: Uint8Array.of(1, 0, 0, 1) });
  }
  assert.equal(draws, 2);
  assert.equal(fetch.mock.callCount(), 2);
  assert.equal(revoke.mock.callCount(), 2);
});

test("HTTP 404 reaches the caller without decoding or refetching; an explicit retry succeeds", async t => {
  const requests = t.mock.method(globalThis, "fetch", async () => new Response("6"));
  requests.mock.mockImplementationOnce(async () => new Response(null, { status: 404 }));
  const factory = t.mock.fn(() => null), fallback = t.mock.fn(async () => pixels(6));
  const load = createPmaLoader(factory, fallback);
  await assert.rejects(load("/page"), /HTTP 404/);
  assert.equal(requests.mock.callCount(), 1);
  assert.equal(factory.mock.callCount(), 0);
  assert.equal(fallback.mock.callCount(), 0);
  assert.deepEqual(await load("/page"), pixels(6));
  assert.equal(requests.mock.callCount(), 2);
});

test("the CDN cache shares in-flight PMA pages, evicts a 404 and counts only completed objects by manifest group", {
  skip: !process.env.POLISH_RELEASE && "requires the release and Cocos fixture",
}, async t => {
  const { load } = await cocosFixture({ engineDir: process.env.COCOS_JS_DIR,
    typescriptPath: process.env.COCOS_TYPESCRIPT, releaseDir: process.env.POLISH_RELEASE });
  const cdn = load("cdn"), stats = load("assetstats");
  assert.equal(stats.assetStats, undefined);
  stats.enableAssetStats();
  const logical = "boot/first_loading_bg.webp", url = cdn.fileUrl(logical);
  const fetchFile = globalThis.fetch;
  let requests = 0;
  t.mock.method(globalThis, "fetch", async path => {
    if (path !== url) return fetchFile(path);
    return ++requests === 1 ? new Response(null, { status: 404 }) : new Response("image");
  });
  Object.assign(globalThis, { createImageBitmap: async () => ({ width: 2, height: 1, close() {} }) });
  t.after(() => { delete globalThis.createImageBitmap; delete globalThis.h5AssetStats; });
  t.mock.method(HTMLCanvasElement.prototype, "getContext", () => ({
    drawImage() {}, getImageData: () => ({ data: new Uint8ClampedArray(8) }),
  }));
  const missing = cdn.texturePma(logical);
  assert.equal(cdn.texturePma(logical), missing);
  await assert.rejects(missing, /first_loading_bg\.webp.*HTTP 404/);
  assert.equal(requests, 1);
  assert.equal(stats.assetStats.snapshot().total.textures, 0);

  const retry = cdn.texturePma(logical);
  assert.notEqual(retry, missing);
  await retry;
  assert.equal(cdn.texturePma(logical), retry);
  assert.equal(requests, 2);
  const frame = await cdn.spriteFrame(logical);
  assert.equal(await cdn.spriteFrame(logical), frame);
  const atlas = "ui/common/common.json", name = "common_1000.png";
  const [left, right] = await Promise.all([cdn.atlasFrame(atlas, name), cdn.atlasFrame(atlas, name)]);
  assert.notEqual(left, right);
  assert.equal(left.texture, right.texture);
  const { total, byGroup } = stats.assetStats.snapshot();
  assert.equal(total.textures, 3);
  assert.equal(total.pmaTextures, 1);
  assert.equal(total.cachedFrames, 1);
  assert.equal(total.atlasFramesCreated, 2);
  assert.equal(total.atlasJson, 1);
  assert.equal(total.reachableFrames, 3);
  const group = byGroup.find(row => row.group === cdn.assetGroup(logical));
  assert.equal(group.rgbaBytes, (frame.texture.width * frame.texture.height + 2) * 4);
  assert.equal(group.textures, 2);
  assert.equal(total.rgbaBytes - group.rgbaBytes, left.texture.width * left.texture.height * 4);
});

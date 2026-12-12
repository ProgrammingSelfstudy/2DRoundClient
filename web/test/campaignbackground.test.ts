import { test } from "node:test";
import assert from "node:assert/strict";
import { cocosFixture } from "./fixtures/cocos.mjs";

const releaseDir = process.env.CAMPAIGN_RELEASE ?? process.env.POLISH_RELEASE;
const engineDir = process.env.COCOS_JS_DIR, typescriptPath = process.env.COCOS_TYPESCRIPT;

test("city auto-challenge uses only the stage table and current store, then reuses it on campaign entry", {
  skip: releaseDir && engineDir && typescriptPath ? false : "requires campaign release and Creator",
}, async t => {
  const { load, canvas } = await cocosFixture({ releaseDir, engineDir, typescriptPath });
  const windows = new (load("windows").Windows)(canvas);
  const json: string[] = [];
  const cdn = load("cdn"), loadJson = cdn.loadJson;
  cdn.loadJson = (name: string) => { json.push(name); return loadJson(name); };
  // These controls live in the campaign HUD and are separate from battle playback.
  load("campaignmodules").campaignModules = () => ({ bind() {}, show() {}, destroy() {} });
  const listeners = new Map<number, Set<Function>>();
  const emit = (cmd: number, data: object) => listeners.get(cmd)?.forEach(f => f(data));
  const requests: number[] = [], statuses: string[] = [], errors: string[] = [];
  const store = { role: { lev: 0 }, drama: { dun_id: 10260, chapter_id: 1, status: 2, cool_time: 0 },
    follow: (_topic: string, cb: () => void) => { cb(); return () => {}; }, watch: () => () => {} };
  let finishRound: (() => void) | undefined;
  const session = {
    onDisconnect: () => () => {},
    on(cmd: number, fn: Function) {
      const list = listeners.get(cmd) ?? new Set<Function>();
      list.add(fn); listeners.set(cmd, list);
      return () => list.delete(fn);
    },
    async request(cmd: number) {
      requests.push(cmd);
      if (cmd === 13003) emit(20027, { combat_type: 3 });
      return { code: 1 };
    },
    send(cmd: number) {
      requests.push(cmd);
      if (cmd === 20001) emit(20002, { action_count: 1 });
      if (cmd === 20019) emit(20004, {});
      if (cmd === 20005) finishRound = () => {
        emit(13016, { result: 1 });
        store.drama.dun_id = 10270;
        emit(13001, store.drama);
      }
    },
  };
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const game = load("campaign").campaignFeature({ session, store, windows, log: { record() {} },
    toast: (error: string) => errors.push(error) }, () => {}, () => {}, (s: string) => statuses.push(s));
  const tick = async () => {
    t.mock.timers.tick(6000);
    await new Promise<void>(resolve => setImmediate(resolve));
  };
  await tick();
  assert.deepEqual(json, ["tables/dungeons.json"]);
  assert.deepEqual(requests, []);
  assert.equal(game.page.ready(), null);
  assert.ok(statuses.at(-1)?.includes("级开启"));
  store.role.lev = 8;
  await tick();
  assert.equal(game.page.ready(), null);
  assert.deepEqual(json, ["tables/dungeons.json"]);
  assert.deepEqual(requests, [13003, 20001, 20019, 20005]);
  assert.equal(store.drama.dun_id, 10260);
  assert.ok(finishRound);
  assert.equal(statuses.at(-1), "自动闯关 · 第26关");
  assert.deepEqual(errors, []);
  t.mock.timers.reset();
  const page = await game.page.get();
  assert.equal(page.root.name, "campaign_page");
  assert.ok(json.includes("tables/items.json"));
  assert.equal(json.filter(name => name === "tables/dungeons.json").length, 1);
  const startsBeforeEntry = requests.filter(cmd => cmd === 13003).length;
  const rendered: number[] = [];
  page.scene.start = async () => { rendered.push(store.drama.dun_id); };
  page.show(true);
  assert.equal(requests.filter(cmd => cmd === 13003).length, startsBeforeEntry);
  finishRound();
  await new Promise<void>(resolve => setImmediate(resolve));
  assert.equal(requests.filter(cmd => cmd === 13003).length, startsBeforeEntry + 1);
  assert.deepEqual(rendered, [10270]);
  assert.equal(statuses.at(-1), "自动闯关 · 第27关");
  assert.deepEqual(errors, []);
  // End the visible encounter before disposing its listeners.
  finishRound();
  await new Promise<void>(resolve => setImmediate(resolve));
  windows.destroy();
});

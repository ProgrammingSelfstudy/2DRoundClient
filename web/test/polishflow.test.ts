import assert from "node:assert/strict";
import { test } from "node:test";
import { decode, encode, type Msg } from "../src/proto/codec.ts";
import { recv, send } from "../src/proto/schema.ts";
import { cocosFixture, findActive } from "./fixtures/cocos.mjs";

const options = {
  engineDir: process.env.COCOS_JS_DIR,
  typescriptPath: process.env.COCOS_TYPESCRIPT,
  releaseDir: process.env.POLISH_RELEASE,
};

const RID = 18, SERVER = "symlf_1", ZORO = 70501, TICKET = 10403, CAPACITY = 300, SHARD = 24700;
const starter = { partner_id: 1, bid: ZORO, lev: 1, star: 5, power: 555 };
const recent = Math.floor(Date.now() / 1000);
const copies = (count: number) => Array.from({ length: count }, (_, i) => ({ ...starter, partner_id: i + 1 }));

test("the dev54 city, original guide and summon alerts work through Cocos taps and decoded packets", {
  skip: !options.releaseDir && "requires the layered dev54 polish release and Cocos 3.8.8",
}, async t => {
  assert.ok(options.engineDir && options.typescriptPath, "Set COCOS_JS_DIR and COCOS_TYPESCRIPT");
  const { cc, canvas, load, tapCenter, settle, bounds, assertInside, setVisibleHeight } = await cocosFixture({
    ...options,
    battleScene(engine, parent, mode) {
      assert.equal(mode, "campaign");
      const root = new engine.Node("hook");
      root.layer = parent.layer;
      root.active = false;
      parent.addChild(root);
      return { root, async start() {}, async play() {}, stop() {}, show(on: boolean) { root.active = on; } };
    },
  });
  const { enterCity } = load("game"), { Windows } = load("windows"), { Store } = load("store");
  const { Session } = load("shared/session"), { readCity } = load("shared/city");
  const cdn = load("cdn");
  const originalFetch = globalThis.fetch, originalBitmap = globalThis.createImageBitmap;
  let textureRequests = 0, closedBitmaps = 0;
  try {
    globalThis.fetch = async (...args) => ++textureRequests === 1 ? new Response("", { status: 503 }) : originalFetch(...args);
    globalThis.createImageBitmap = (async () => ({ width: 1, height: 1, close: () => { closedBitmaps++; } })) as typeof createImageBitmap;
    const texture = "boot/txt_cn_logo.webp";
    await assert.rejects(cdn.texturePma(texture), /503/);
    const retried = await cdn.texturePma(texture);
    assert.equal(await cdn.texturePma(texture), retried);
    assert.equal(textureRequests, 2);
    assert.equal(closedBitmaps, 1);
  } finally {
    globalThis.fetch = originalFetch;
    globalThis.createImageBitmap = originalBitmap;
  }
  const loadImage = cc.assetManager.loadRemote.bind(cc.assetManager);
  const sky = cdn.fileUrl("scene/centercity/4.webp");
  cc.assetManager.loadRemote = (url, options, done) => {
    if (url === sky) setImmediate(() => loadImage(url, options, done));
    else loadImage(url, options, done);
  };
  const layout = await cdn.loadJson("layouts/common/common_alert.json");
  const hands = await cdn.loadJson("spine/fx/E55000/action.json");
  assert.ok(hands.animations.action1 && hands.animations.action2);
  const notices: string[] = [];
  const outgoing: { cmd: number; payload: Msg }[] = [];
  let windows: InstanceType<typeof Windows> | undefined;
  t.after(async () => { windows?.destroy(); await settle(); });

  let heroes = [starter], tickets = 10, gold = 219, shards = 0, level = 1, points = 0;
  let refuse: "capacity" | "tickets" | "gold" | undefined;
  const item = (base_id: number, quantity: number, pos: number) => ({ id: pos, base_id, quantity, pos, bind: 0 });

  function fixtureSocket() {
    const initial = {
      10400: { quest_list: [{ id: 90003, finish: 0, accept_time: recent - 3600,
        progress: [{ id: 1, finish: 0, target: 0, target_val: 3, value: 0, ext_data: [] }] }] },
      16400: { feat_list: [] }, 20300: { activity_box: [] },
      25810: { feat_list: [], finish_list: [] }, 13008: { list: [] }, 10926: { time: 0, list: [] },
      24100: { hallows: [] }, 24120: { list: [] }, 23800: { order_list: [], free_times: 1, coin_times: 0 },
      13017: { hook_time: 0, list: [] },
      11320: { result: 1, msg: "", max_tower: 0, count: 2, buy_count: 0, award_list: [] },
      11327: { rank_lists: [] },
    };
    return {
      watchState() { return () => {}; },
      onFrame(_cmd: number, _message: Msg | null) {},
      push(cmd: number, message: Msg) { this.onFrame(cmd, decode(recv[cmd], encode(recv[cmd], message))); },
      roster() { this.push(11025, { num: CAPACITY, partners: heroes }); },
      bag() {
        const items = [item(TICKET, tickets, 1), item(SHARD, shards, 2)].filter(slot => slot.quantity > 0);
        this.push(10500, { item_list: items });
      },
      assets() { this.push(10302, { lev: level, coin: "1000", gold: String(gold), hero_exp: "0", recruit_hero: points }); },
      enter() {
        this.push(10301, { rid: RID, srv_id: SERVER, name: "见习船员", lev: level, exp_max: 60, face_id: ZORO, power: 0 });
        this.push(10306, { power: starter.power, max_power: starter.power });
        this.push(13000, { dun_id: 10010, max_dun_id: 0, chapter_id: 1, status: 2, cool_time: 0 });
        this.roster(); this.bag(); this.assets();
      },
      send(cmd: number, request: Msg) {
        if (cmd === 1197) return;
        const payload = decode(send[cmd], encode(send[cmd], request));
        outgoing.push({ cmd, payload });
        queueMicrotask(() => {
          if (initial[cmd]) { this.push(cmd, initial[cmd]); return; }
          if (cmd === 13003) {
            assert.deepEqual(payload, { is_auto: 1 });
            this.push(13003, { code: 1, msg: "" });
            this.push(20027, { combat_type: 3, objects: [], target_role_name: "海贼" });
            return;
          }
          if (cmd === 20001) { this.push(20002, { action_count: 1 }); return; }
          if (cmd === 20019) { this.push(20004, { skill_plays: [] }); return; }
          if (cmd === 20062) { this.push(20062, { code: 1 }); return; }
          if (cmd === 20005) return; // The test delivers settlement and progress separately.
          if (cmd === 11025) { this.roster(); return; }
          if (cmd === 10500) { this.bag(); return; }
          if (cmd === 20060) {
            assert.deepEqual(payload, { combat_type: 3 });
            this.push(20061, { combat_type: 3, bid: 10010, partner_list: [], wave_list: [] });
            return;
          }
          if (cmd === 23200) {
            const groups = [100, 200, 300, 400];
            const keys = (end: number) => [{ key: 4, val: 0, str_val: "" }, { key: 5, val: end, str_val: "" }];
            this.push(cmd, { recruit_list: groups.map(group_id => ({ group_id, draw_list: [
              { times: 10, kv_list: keys(0) }, { times: 1, kv_list: keys(group_id === 300 ? recent + 3600 : 0) },
            ] })), must_five_num: 0 });
            return;
          }
          assert.equal(cmd, 23201, `Unexpected request ${cmd}`);
          if (payload.group_id === 400) {
            assert.deepEqual(payload, { group_id: 400, times: 1, recruit_type: 3 });
            assert.ok(points >= 1000);
            points -= 1000;
            const hero = { ...starter, partner_id: heroes.length + 1 };
            heroes = heroes.concat(hero);
            this.push(23201, { group_id: 400, times: 1, flag: 0, partner_bids: [{ partner_bid: hero.bid, init_star: 5 }] });
            this.push(11001, { partners: [hero] });
            this.assets();
            return;
          }
          if (refuse === "capacity" || refuse === "tickets") {
            assert.deepEqual(payload, { group_id: 300, times: 10, recruit_type: 4 });
            if (refuse === "capacity") {
              assert.equal(heroes.length + 10, CAPACITY + 1);
              this.push(12741, { msg: "英雄背包已满, 不能召唤英雄" });
            } else {
              assert.ok(tickets < 10);
              this.push(12745, { bid: TICKET, need_num: 10, num: tickets });
            }
            return;
          }
          if (refuse === "gold") {
            assert.deepEqual(payload, { group_id: 300, times: 1, recruit_type: 3 });
            assert.ok(gold < 220);
            this.push(12741, { msg: "召唤所需资源不足" });
            return;
          }
          assert.deepEqual(payload, { group_id: 300, times: 10, recruit_type: 4 });
          assert.equal(heroes.length, CAPACITY - 1);
          const hero = { partner_id: CAPACITY, bid: 20508, lev: 1, star: 5, power: 340 };
          const chips = Array.from({ length: 9 }, () => ({ partner_bid: 10301, chip_bid: SHARD, chip_num: 20 }));
          this.push(23201, { group_id: 300, times: 10, flag: 0, must_five_num: 0,
            partner_bids: [{ partner_bid: hero.bid, init_star: hero.star }], partner_chips: chips,
            rewards: [{ base_id: 25407, num: 1 }, ...chips.map(row => ({ base_id: row.chip_bid, num: row.chip_num }))],
          });
          heroes = heroes.concat(hero);
          tickets -= 10;
          shards += 180;
          this.push(11001, { partners: [hero] }); this.assets(); this.bag();
        });
      },
    };
  }

  async function enter() {
    windows?.destroy();
    await settle();
    await cdn.loadRelease();
    windows = new Windows(canvas);
    const socket = fixtureSocket();
    const session = new Session(socket), store = new Store(session);
    socket.enter();
    store.load(readCity(session.last));
    await enterCity({ session, store, windows, query: new URLSearchParams(), log: { record() {} },
      ensureConnected: async () => {}, toast: (message: string) => notices.push(message) });
    await settle();
    return { socket, session, store };
  }

  function active(name: string, parent = canvas) {
    const node = findActive(parent, name);
    assert.ok(node, `Expected visible ${name} (${notices.join(" / ")})`);
    return node;
  }
  const label = (name: string, parent = canvas) => active(name, parent).getComponent(cc.Label).string;
  const click = async (name: string, parent = canvas) => { tapCenter(active(name, parent)); await settle(); };
  const draws = () => outgoing.filter(row => row.cmd === 23201).length;
  function sharesCenter(a, b) {
    const box = bounds(b);
    assert.ok(Math.abs(a.worldPosition.x - (box.left + box.right) / 2) < .1);
    assert.ok(Math.abs(a.worldPosition.y - (box.bottom + box.top) / 2) < .1);
  }

  const first = await enter();
  assert.equal(label("fight_label"), "555");
  assert.deepEqual(first.store.heroes.map(({ bid, star }) => [bid, star]), [[ZORO, 5]]);
  const city = active("city_scene");
  assert.deepEqual(active("scene", city).children.slice(0, 3).map(node => node.name), ["layer4", "layer3", "layer2"]);
  for (const n of ["layer2", "layer3", "layer4"]) assert.ok(active(n, city).getComponent(cc.Sprite).spriteFrame);
  const guide = active("campaign_guide");
  sharesCenter(active("spine", guide), active("mainui_tab_4"));
  await click("mainui_tab_2");
  assert.equal(outgoing.filter(row => row.cmd === 11025).length, 0, "outside the guide target");
  await click("mainui_tab_4");
  const starts = () => outgoing.filter(x => x.cmd === 13003).length;
  assert.equal(starts(), 1, "entering the campaign starts it without another tap");
  assert.equal(label("stage_title"), "1关");
  for (const name of ["campaign_guide", "campaign_controls", "guildsign_battle_boss_btn", "campaign_formation",
    "resources_model", "item_scrollview", "image_boss", "hook_actions"]) assert.ok(!findActive(canvas, name), name);
  const stageY = active("stage_title").worldPosition.y;
  await click("mainui_tab_4");
  assert.equal(starts(), 1, "reselecting the active tab keeps the current fight");
  setVisibleHeight(1400);
  await settle();
  assert.equal(active("stage_title").worldPosition.y - stageY, 60);
  const stageBox = bounds(active("stage_title"));
  assert.ok(bounds(active("hook_menu")).right < stageBox.left);
  assert.ok(bounds(active("tasks")).top < stageBox.bottom);
  await click("hook_menu");
  const actions = active("hook_actions");
  for (const name of ["quick_hook", "claim_hook", "hook_rates"]) assertInside(active(name, actions), actions);
  await click("claim_hook", actions);
  assert.ok(notices.at(-1)?.includes("收益"));
  await click("hook_menu");
  const settleStage = (won: boolean) => first.socket.push(13016, { combat_type: 3, result: won ? 1 : 2,
    item_rewards: won ? [{ bid: 1, num: 100, is_bind: 1 }] : [] });
  const advance = (id: number) => first.socket.push(13001, { mode: 1, chapter_id: 1,
    dun_id: id, max_dun_id: id, status: 2, cool_time: 0 });
  settleStage(true);
  await settle();
  assert.equal(starts(), 1, "wait for the authoritative next stage");
  assert.ok(!findActive(windows.layer("popup"), "root_wnd"));
  advance(10020);
  await settle();
  assert.equal(starts(), 2);
  assert.equal(label("stage_title"), "2关");
  assert.match(label("recent_loot"), /100/);
  settleStage(false);
  await settle();
  assert.equal(starts(), 2, "a loss does not loop");
  await click("campaign_retry");
  assert.equal(starts(), 3);
  await click("mainui_tab_2");
  assert.ok(active("embattle_btn"), "formation is available through Heroes during auto play");
  assert.equal(outgoing.filter(row => row.cmd === 20062).length, 1);
  await click("mainui_tab_4");
  assert.equal(starts(), 3, "return waits for the fight left in progress");
  settleStage(true); advance(10030);
  await settle();
  assert.equal(starts(), 4);
  assert.equal(label("stage_title"), "3关");
  settleStage(false);
  await settle();
  await click("mainui_tab_1");

  setVisibleHeight(1280);
  level = 40;
  const { socket, session, store } = await enter(); // Rebuild the city as after a refresh, with the same character's storage.
  assert.ok(!findActive(canvas, "campaign_guide"));
  assert.equal(label("fight_label"), "555");
  await click("build_4");
  assert.ok(findActive(canvas, "star_tower_page"));
  for (const node of ["surface", "hull"]) {
    assert.ok(findActive(canvas, node)?.getComponent(cc.Sprite)?.spriteFrame, `missing sea-prison art: ${node}`);
  }
  await click("back", active("star_tower_page"));
  assert.ok(!findActive(canvas, "star_tower_page"));

  heroes = copies(CAPACITY - 9);
  socket.roster();
  await click("build_5");
  assert.ok(findActive(canvas, "summon_page"));
  await click("mainui_tab_1");
  await click("日常");
  await click("goto_btn");
  const summon = active("summon_page");
  await click("toggle", summon); // Use the original skip animation toggle for the later result.
  const ten = active("btn_summon_10", summon), one = active("btn_summon_1", summon);
  const dialog = () => active("summon_dialogs");
  async function confirmNotice(message: string | RegExp) {
    const ui = dialog();
    const panel = active("main_panel", ui);
    assert.ok(panel.getComponent(cc.Sprite).spriteFrame);
    assert.ok(active("background_panel", ui).getComponent(cc.Sprite).spriteFrame);
    const original = layout.children.find(node => node.name === "main_panel");
    assert.deepEqual([bounds(panel).right - bounds(panel).left, bounds(panel).top - bounds(panel).bottom], original.size);
    const actual = label("message", ui);
    if (typeof message === "string") assert.equal(actual, message);
    else assert.match(actual, message);
    assert.ok(!findActive(ui, "cancel_btn"));
    assert.ok(!findActive(canvas, "partnersummon_gain_window"));
    assertInside(active("ok_btn", ui), panel);
    await click("ok_btn", ui);
    assert.ok(!findActive(ui, "message"));
  }
  const unchangedSince = (from: number, goldBefore = gold) => {
    const summonRequests = outgoing.slice(from).map(row => row.cmd).filter(cmd => [23201, 23200, 11025, 10500].includes(cmd));
    assert.deepEqual(summonRequests, [23201]);
    assert.equal(store.assets.gold, goldBefore);
    assert.equal(store.heroes.length, CAPACITY - 9);
    assert.equal(shards, 0);
    assert.ok(!session.last.has(23201) && !session.last.has(11001));
  };
  let count = outgoing.length;
  refuse = "capacity";
  await click("draw_hit", ten);
  await confirmNotice("英雄背包已满, 不能召唤英雄");
  unchangedSince(count);
  assert.equal(tickets, 10);
  assert.equal(store.items.find(row => row.base_id === TICKET).quantity, 10);

  // The page still has the previous bag snapshot when the server refuses this draw.
  tickets = 1;
  count = outgoing.length;
  refuse = "tickets";
  await click("draw_hit", ten);
  await confirmNotice(/需要 10 张，当前 1 张/);
  unchangedSince(count);
  assert.equal(tickets, 1);

  tickets = 0; socket.bag();
  refuse = "gold";
  await click("draw_hit", one);
  assert.match(label("message", dialog()), /花费220钻石/);
  await click("cancel_btn", dialog());
  assert.equal(draws(), 2);
  await click("draw_hit", one);
  count = outgoing.length;
  await click("ok_btn", dialog());
  await confirmNotice("召唤所需资源不足");
  unchangedSince(count, 219);
  assert.equal(gold, 219);

  refuse = undefined;
  heroes = copies(CAPACITY - 1); socket.roster();
  tickets = 10; socket.bag();
  await click("draw_hit", ten);
  const result = active("partnersummon_gain_window");
  assert.equal(active("item_container", result).children.length, 10);
  assert.ok(findActive(result, "reward_1_20508"));
  assert.ok(findActive(result, "reward_2_24700"));
  assert.equal(draws(), 4);
  assert.equal(tickets, 0);
  assert.equal(shards, 180);
  assert.equal(store.heroes.length, CAPACITY);
  assert.ok(store.heroes.every(hero => hero.star >= 5));
  await click("guildsign_summon_comfirm_btn", result);
  assert.ok(!findActive(canvas, "partnersummon_gain_window"));
  await click("score_btn", summon);
  await confirmNotice(/还差1000积分/);
  heroes = heroes.slice(0, -1); socket.roster();
  points = 3440; socket.assets();
  await click("score_btn", summon);
  assert.match(label("message", dialog()), /消耗1000积分召唤一次/);
  await click("cancel_btn", dialog());
  assert.equal(draws(), 4);
  await click("score_btn", summon);
  await click("ok_btn", dialog());
  assert.equal(draws(), 5);
  assert.ok(findActive(result, "reward_1_" + ZORO));
  assert.ok(!findActive(result, "again_btn"));
  await click("guildsign_summon_comfirm_btn", result);
  assert.equal(label("Text_2", active("score_bg", summon)), "2440/1000");
  await click("mainui_tab_1");
  assert.ok(!findActive(canvas, "summon_page"));

  socket.push(11012, { partner_id: 1, power: 900 });
  assert.equal(store.role.power, 900 + 4 * 555);
  socket.push(10301, { rid: RID, srv_id: SERVER, name: "见习船员", lev: level, gid: 19, power: 0 });
  socket.push(10306, { power: 0, max_power: 3120 });
  store.load(readCity(session.last));
  assert.equal(label("fight_label"), "3120");
  socket.push(10306, { power: 3210, max_power: 3210 });
  assert.equal(label("fight_label"), "3210");
});

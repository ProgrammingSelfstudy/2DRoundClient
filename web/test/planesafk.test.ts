import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { entryId, entryLock } from "../../mini/assets/scripts/polishnav.ts";
import { decode, encode, type Msg } from "../src/proto/codec.ts";
import { recv, send } from "../src/proto/schema.ts";
import { cocosFixture, findActive } from "./fixtures/cocos.mjs";

const options = { engineDir: process.env.COCOS_JS_DIR, typescriptPath: process.env.COCOS_TYPESCRIPT, releaseDir: process.env.PLANES_AFK_RELEASE };
const wire = (command: number, body: Msg) => decode(recv[command], encode(recv[command], body));

test("长环岛冒险 uses the original entry, tile action, and hired-hero wire fields", () => {
  assert.equal(entryId("长环岛冒险"), "planesafk");
  assert.equal(entryLock("planesafk", { level: 29, maxStage: 0 }), "30级开启长环岛冒险");
  assert.equal(entryLock("planesafk", { level: 30, maxStage: 0 }), undefined);
  const action = { line: 6, index: 2, action: 1, ext_list: [{ type: 4, val1: 2, val2: 90000001 }] };
  assert.deepEqual(decode(send[28600], encode(send[28600], action)), action);
  assert.deepEqual(wire(28609, { partners: [{ flag: 1, partner_id: 90000001, hp_per: 32 }] }),
    { partners: [{ flag: 1, partner_id: 90000001, hp_per: 32 }] });
});

test("planesafk's verified overlay loads the original CSB, plists and tables", {
  skip: !options.releaseDir && "requires PLANES_AFK_RELEASE",
}, () => {
  const { files } = JSON.parse(readFileSync(join(options.releaseDir!, "manifest.web.json"), "utf8"));
  const { hash, ext } = files["tables/planesafk_ui.json"];
  const art = JSON.parse(readFileSync(join(options.releaseDir!, "f", hash.slice(0, 2), `${hash}.${ext}`), "utf8"));
  assert.deepEqual([art.battleMap, art.floorLimit, art.hardTower, art.hardPower], [11005, 3, 300, 300000]);
  assert.equal(art.events[710203].type, 3);
  assert.equal(art.events[3021].type, 6);
  assert.ok(art.order[1].length > 6);
  ["layouts/planesafk/planesafk_main_window.json", "layouts/planes/planes_master_info.json", "ui/planes/planes_map.json",
    "ui/planes/planes_bg.webp", "ui/planes/board_img/board_img_7.webp", "ui/planesafkorderaction/planesafkorderaction.json",
    "spine/hero/H60001/action.json", "spine/fx/E27534/action.json", "bg/battle/11005/b_bg.webp"].forEach(path => assert.ok(files[path], path));
});

test("Cocos plays the third training card through recovery, hire, merchant, battle, relic, chest, and round reset", {
  skip: !options.releaseDir && "requires PLANES_AFK_RELEASE, COCOS_JS_DIR, and COCOS_TYPESCRIPT",
}, async t => {
  assert.ok(options.engineDir && options.typescriptPath);
  const player = { rid: 80, srv_id: "symlf_1", name: "索隆", lev: 36, face_id: 70501, power: 400000 };
  const low = { flag: 0, partner_id: 160, bid: 10401, lev: 37, star: 4, hp_per: 100, power: 90000 };
  const hero = { flag: 0, partner_id: 161, bid: 70501, lev: 34, star: 6, hp_per: 53, power: 18000 };
  const injured = { flag: 0, partner_id: 162, bid: 20504, lev: 19, star: 5, hp_per: 0, power: 6000 };
  const hire = { flag: 1, partner_id: 90000001, bid: 30504, lev: 30, star: 5, hp_per: 100, power: 8000 };
  const extra = Array.from({ length: 23 }, (_, index) => ({ ...hero, partner_id: 200 + index, star: 5, power: 1000 }));
  const actor = { pos: 6, group: 1, owner_id: player.rid, owner_srv_id: player.srv_id, object_type: 2, object_id: hero.partner_id,
    object_bid: hero.bid, object_name: player.name, star: hero.star, lev: hero.lev, hp: 2800n, hp_max: 2800n };
  const enemy = { pos: 18, group: 2, object_type: 2, object_bid: 20504, object_name: "守卫", star: 5, lev: 25, hp: 350n, hp_max: 1000n };
  const plays: number[] = [];
  const { cc, canvas, load, tapCenter, wheel, settle, assertInside, bounds, setVisibleHeight } = await cocosFixture({
    ...options, designOrigin: true,
    battleScene(engine, parent, mode) {
      assert.equal(mode, "battle");
      const root = new engine.Node("fixture_planes_battle");
      root.active = false;
      parent.addChild(root);
      return { root, stop() {}, show(on: boolean) { root.active = on; }, round(number: number) { assert.equal(number, 1); },
        async start(opening: Msg, map: number) { assert.equal(opening.combat_type, 40); plays.push(map); },
        async play(rows: Msg[]) { assert.equal(Number(rows[0].actor), actor.pos); } };
    },
  });
  const { enterCity } = load("game"), { Store } = load("store"), { Windows } = load("windows"), { Session } = load("shared/session");
  const windows = new Windows(canvas), toasts: string[] = [], requests: { cmd: number; body: Msg }[] = [];
  t.after(async () => { windows.destroy(); await settle(); });
  let serverNow = Math.floor(Date.now() / 1000), ends = serverNow + 172800;
  let floor = 1, map = 2001, line = 1, index = 3, cleared = false, claimed = false;
  let roster = [low, hero, injured, ...extra], points = 0, gold = 4000, tower = 299;
  let attempts = 0, merchant = false, sold = false, hired = false, medal = false, lostBuyAck = false;
  const taken = new Set<number>(), hidden = new Set<string>(), used = new Set<string>();
  let relics = [1002, 1003, 1004, 1005, 1006, 1007];
  let loot: { base_id: number; num: number }[] = [];
  let saved: Msg = { formation_type: 1, hallows_id: 0, pos_info: [{ pos: 1, id: low.partner_id, flag: 0 }, { pos: 3, id: hero.partner_id, flag: 0 }] };
  let combat: { line: number; index: number };
  const tiles = [
    [1, 3, 0], [2, 2, 710203], [2, 4, 710202], [3, 3, 710304], [4, 2, 710405], [5, 3, 710506],
    [6, 2, 710601], [6, 4, 710604], [7, 3, 710703], [8, 2, 710803], [9, 3, 710903], [10, 2, 711003], [11, 1, 711101],
  ];
  const key = (row: number, col: number) => `${row}:${col}`;
  const tilesWire = () => tiles.map(([row, col, event]) => ({ line: row, index: col, combat_power: 10000,
    evt_id: used.has(key(row, col)) ? 0 : row === 6 && col === 2 && attempts === 2 ? 3021 : event,
    is_hide: Number(hidden.has(key(row, col))), is_walk: Number(used.has(key(row, col)) || row === 1) }));
  const board = () => ({ floor, map_id: map, line, index, tile_list: tilesWire(), is_can_reward: Number(cleared), is_reward: Number(claimed) });
  const order = () => ({ period: 1, lev: points >= 400 ? 2 : 1, win_count: points, cur_day: 8, end_time: serverNow + 604800, rmb_status: 0,
    list: Array.from({ length: 36 }, (_, at) => ({ id: at + 1, award_status: Number(taken.has(at + 1)), rmb_award_status: 0 })) });
  const stateListeners = new Set<(state: string) => void>();
  const socket = {
    onFrame(_cmd: number, _msg: Msg) {},
    watchState(callback: (state: string) => void) { stateListeners.add(callback); return () => stateListeners.delete(callback); },
    push(cmd: number, body: Msg) { this.onFrame(cmd, wire(cmd, body)); },
    disconnect() { stateListeners.forEach(listener => listener("closed 1001")); },
    send(cmd: number, payload: Msg) {
      if (cmd === 1197) return;
      const body = decode(send[cmd], encode(send[cmd], payload));
      requests.push({ cmd, body });
      queueMicrotask(() => {
        const answer = (reply: Msg) => this.push(cmd, reply);
        const delta = (tile_list = tilesWire()) => this.push(28606, { floor, line, index, tile_list });
        switch (cmd) {
          case 28601:
            if (serverNow >= ends) {
              floor = 1; map = 2001; line = 1; index = 3; ends = serverNow + 172800;
              cleared = claimed = false; roster = [low, { ...hero, hp_per: 100 }, injured];
              attempts = 0; used.clear(); hidden.clear(); relics = []; loot = [];
            }
            answer({ flag: 1 }); return;
          case 28602: answer({ update_time: ends }); return;
          case 28603: answer(board()); return;
          case 28613: answer({ partners: roster }); return;
          case 28625: answer({ item_list: loot }); return;
          case 28612: answer(saved); return;
          case 28610:
            assert.ok((body.partner_ids as Msg[]).every(member => Number(member.id) !== low.partner_id));
            answer({ power: 32000 }); return;
          case 28611:
            assert.ok((body.pos_info as Msg[]).some(member => Number(member.id) === hire.partner_id && Number(member.flag) === 1));
            assert.ok((body.pos_info as Msg[]).every(member => Number(member.id) !== low.partner_id));
            saved = body; answer({ flag: 1 }); return;
          case 28616: answer(order()); return;
          case 28617:
            assert.equal(body.id, 1); taken.add(1); answer({ flag: 1, msg: "领取成功" }); return;
          case 28620: answer({ buffs: relics.map(buff_id => ({ buff_id })) }); return;
          case 28626: return;
          case 11320: answer({ result: 1, max_tower: tower }); return;
          case 13401: assert.equal(body.type, 8); medal = true; answer({ code: 1, type: 8, item_list: [] }); return;
          case 28600: {
            const point = { line: Number(body.line), index: Number(body.index) };
            const ext = body.ext_list as Msg[];
            const step = () => { line = point.line; index = point.index; used.add(key(line, index)); delta(); };
            const ok = () => answer({ ...point, action: body.action, code: 1 });
            const goods = () => this.push(28621, { ...point, is_select: Number(merchant), item_list: [6, 7, 8, 9].map((id, at) =>
              ({ pos: at + 1, id, is_flag: Number(sold && at === 0) })).reverse() });
            if (point.line === 2 || point.line === 3) {
              assert.equal(body.action, 1, "preview must not consume the fountain or revival");
              const who = point.line === 2 ? hero : injured, hp_per = point.line === 2 ? 83 : 70;
              roster = roster.map(member => member.partner_id === who.partner_id ? { ...member, hp_per } : member);
              this.push(28609, { partners: [{ flag: 0, partner_id: who.partner_id, hp_per }] });
              hidden.add(key(2, 4)); step(); ok(); return;
            }
            if (point.line === 4) {
              if (body.action === 0) this.push(28622, { ...point, planes_load_partner: [low, ...Array.from({ length: 6 }, () => hire)]
                .map((member, at) => ({ ...member, pos: at + 1 })) });
              else {
                assert.deepEqual(ext, [{ type: 9, val1: 7, val2: 0 }]);
                hired = true; roster = [...roster, hire]; step(); this.push(28613, { partners: roster });
              }
              ok(); return;
            }
            if (point.line === 5) {
              if (body.action === 0) goods();
              else if (ext[0].type === 6) { merchant = true; goods(); }
              else if (ext[0].type === 7) {
                assert.equal(ext[0].val1, 1); assert.equal(sold, false); sold = true; gold -= 360;
                this.push(10302, { lev: player.lev, power: player.power, gold: String(gold) });
                goods();
                if (lostBuyAck) { this.disconnect(); return; }
              } else { assert.equal(ext[0].type, 8); merchant = false; step(); }
              ok(); return;
            }
            if (point.line === 6 && attempts === 2) {
              if (body.action === 0) {
                this.push(28614, { floor, ...point, index: 4, ext_list: [{ type: 1, val1: 1007 }] });
                this.push(28614, { floor, ...point, ext_list: [1001, 1002, 1003].map(val1 => ({ type: 1, val1 })) });
              } else { assert.deepEqual(ext, [{ type: 5, val1: 1001, val2: 0 }]); relics.unshift(1001); step(); }
              ok(); return;
            }
            if (point.line === 6 || point.line === 11) {
              if (body.action === 0) {
                this.push(28607, { name: enemy.object_name, guards_power: 10000, formation_type: 1,
                  guards: [{ ...low, pos: 1 }, { ...injured, pos: 3, hp_per: 100 }], buffs: [] });
                ok(); return;
              }
              assert.ok(ext.some(row => row.type === 4 && row.val2 === hire.partner_id));
              assert.ok(ext.every(row => row.type !== 3 || row.val2 !== low.partner_id));
              combat = point;
              attempts++;
              if (point.line === 6) { hidden.add(key(6, 4)); delta(tilesWire().filter(row => row.line === 6 && row.index === 4)); }
              ok();
              this.push(20027, { combat_type: 40, objects: [actor, enemy], extra_args: [{ param: point.line }, { param: point.index }] });
              return;
            }
            assert.equal(body.action, 1); step(); ok(); return;
          }
          case 20001: answer({ code: 1 }); this.push(20002, { combat_type: 40, action_count: 1, pos: actor.pos }); return;
          case 20019: this.push(20004, { skill_plays: [{ actor: actor.pos, target: enemy.pos, skill_bid: 200001 }] }); return;
          case 20005: {
            const won = attempts > 1;
            if (won) {
              loot = [{ base_id: 1, num: 150 }, { base_id: 25, num: 1 }];
              if (combat.line === 11) { cleared = true; points = 400; line = 11; index = 1; this.push(28616, order()); this.push(28624, { is_can_reward: 1 }); }
              delta();
            }
            this.push(28608, { result: won ? 1 : 2, ...combat, all_dps: 17200, target_role_name: enemy.object_name,
              award_list: won ? [{ bid: 1, num: 150 }, { bid: 25, num: 1 }] : [], hurt_statistics: [{ type: 1, partner_hurts: [hero, low].map(member =>
                ({ id: member.partner_id, bid: member.bid, lev: member.lev, star: member.star, dps: 17200 })) }] });
            roster = roster.map(member => member.partner_id === hero.partner_id ? { ...member, hp_per: 44 } : member);
            this.push(28609, { partners: [{ ...hero, hp_per: 44 }] });
            if (!won) delta();
            return;
          }
          case 28605:
            assert.equal(body.floor, floor); assert.equal(claimed, false); claimed = true;
            loot = [{ base_id: 1, num: floor === 3 ? 1050 : 450 }, { base_id: 25, num: floor === 3 ? 6 : 3 }];
            this.push(28603, board()); this.push(28625, { item_list: loot }); answer({ flag: 1 }); return;
          case 28604:
            assert.equal(claimed, true); floor = Number(body.floor); map = floor === 3 ? 2004 : 2002;
            line = 1; index = 3; cleared = claimed = false; used.clear(); hidden.clear();
            answer({ flag: 1 }); delta([]); this.push(28603, board()); return;
          default: assert.fail(`Unexpected protocol ${cmd}`);
        }
      });
    },
  };
  const session = new Session(socket), store = new Store(session);
  socket.push(10301, player);
  socket.push(10302, { lev: player.lev, power: player.power, gold: String(gold), expedition_medal: "10" });
  socket.push(1169, { time: serverNow });
  await enterCity({ session, store, windows, query: new URLSearchParams(), ensureConnected: async () => {},
    toast: (msg: string) => toasts.push(msg), log: { record() {} } });
  await settle();

  function node(name: string, root = canvas) {
    const selected = findActive(root, name);
    assert.ok(selected, `Missing ${name} in ${root.name}; notices: ${toasts.slice(-4)}; requests: ${requests.slice(-8).map(row => row.cmd)}`);
    return selected;
  }
  const text = (name: string, root = canvas) => node(name, root).getComponent(cc.Label).string;
  const count = (command: number) => requests.filter(row => row.cmd === command).length;
  const actionCount = (type: number) => requests.filter(({ cmd, body }) => cmd === 28600 && (body.ext_list as Msg[]).some(item => item.type === type)).length;
  async function click(name: string, root = canvas) { tapCenter(node(name, root)); await settle(); }
  const mapRoot = () => node("planesafk_main_window");
  const tile = (row: number, col: number) => click(`planes_tile_${row}_${col}`, mapRoot());
  const cells = (view, prefix: string) => node("content", view).children.filter(cell => cell.name.startsWith(prefix));
  const lastFitted = async (view, cell) => { wheel(view, -4000); await settle(); assertInside(cell, view); };

  setVisibleHeight(1430);
  await click("mainui_tab_5");
  const training = node("esercise_window"), list = node("scoreView", training);
  wheel(list, -350); await settle();
  const third = node("training_entry_3", training), banner = node("itemBG", third);
  assertInside(banner, list);
  assert.doesNotMatch(text("textTimeStart", third), /英雄远征/);
  await click("itemBG", third);
  assert.equal(count(24400), 0);
  assert.equal(count(28601), 1);
  assert.equal(text("floor_txt", mapRoot()), "第1层长环岛冒险(普通)");
  const mapView = node("planes_map_viewport", mapRoot());
  assert.equal(bounds(mapView).top - bounds(mapView).bottom, 1230);
  assert.ok(bounds(node("close_btn", mapRoot())).top <= 1355);
  assertInside(node("planes_tile_2_2", mapView), mapView);
  assert.ok(findActive(node("planes_tile_2_2", mapView), "event_art"));

  await click("hero_btn", mapRoot());
  const rosterPanel = node("planes_hero_list_panel"), rosterView = node("scroll_container", rosterPanel);
  assert.equal(node("win_title", rosterPanel).getComponent(cc.Label).string, "英雄列表");
  assert.equal(findActive(rosterView, "hero_10401"), undefined);
  const portraits = cells(rosterView, "hero_");
  assert.equal(portraits.length, 25);
  assertInside(portraits[0], rosterView);
  await lastFitted(rosterView, portraits.at(-1));
  await click("close_btn", rosterPanel);

  await tile(2, 2);
  let recovery = node("planes_board_window"), recoveryView = node("scroll_container", recovery);
  assert.equal(count(28600), 0);
  assertInside(cells(recoveryView, "hero_")[0], recoveryView);
  await lastFitted(recoveryView, cells(recoveryView, "hero_").at(-1));
  await click("btn_comfirm", recovery);
  assert.equal(findActive(mapRoot(), "planes_tile_2_4"), undefined);
  await tile(3, 3);
  recovery = node("planes_board_window"); recoveryView = node("scroll_container", recovery);
  assertInside(cells(recoveryView, "hero_")[0], recoveryView);
  assert.equal(node("planes_hp_fill", node("hero_70501", recoveryView)).getComponent(cc.Sprite).fillRange, .83);
  await click("btn_comfirm", recovery);
  assert.equal(line, 3);

  await tile(4, 2);
  const hirePanel = node("planes_hire_hero_window"), hireView = node("item_list", hirePanel);
  assert.equal(findActive(hirePanel, "planes_hire_1"), undefined);
  assertInside(node("planes_hire_2", hireView), hireView);
  await lastFitted(hireView, node("planes_hire_7", hireView));
  await click("planes_hire_7", hireView);
  await click("btn_sure", hirePanel);
  assert.equal(hired, true);

  await tile(5, 3);
  await click("left_btn", node("planesafk_evt_shop_panel"));
  let merchantPanel = node("planesafk_evt_shop_panel"), goodsView = node("scroll_container", merchantPanel);
  assert.equal(cells(goodsView, "planes_shop_good_").length, 4);
  [1, 2, 3, 4].forEach(pos => assertInside(node(`planes_shop_good_${pos}`, goodsView), goodsView));
  await click("comfirm_btn", node("planes_shop_good_1", goodsView));
  await click("cancel_btn", node("common_alert"));
  assert.equal(actionCount(7), 0);
  lostBuyAck = true;
  await click("comfirm_btn", node("planes_shop_good_1", goodsView));
  await click("ok_btn", node("common_alert"));
  assert.equal(findActive(canvas, "planesafk_evt_shop_panel"), undefined);
  assert.equal(actionCount(7), 1);
  await tile(5, 3);
  assert.equal(count(28601), 2, "first tap after disconnect refreshes without repeating the mutation");
  await tile(5, 3);
  merchantPanel = node("planesafk_evt_shop_panel"); goodsView = node("scroll_container", merchantPanel);
  assert.equal(text("planes_price", node("planes_shop_good_1", goodsView)), "已售完");
  assert.equal(store.assets.gold, 3640);
  await click("comfirm_btn", node("planes_shop_good_1", goodsView));
  assert.equal(actionCount(7), 1);
  await click("left_btn", merchantPanel);

  await tile(6, 2);
  let guard = node("planes_master_info");
  const enemyPanel = node("panel_role_right", guard);
  assert.equal(findActive(enemyPanel, "hero_10401"), undefined);
  assertInside(node("hero_20504", enemyPanel), enemyPanel);
  const previewLoot = node("reward_panel", guard);
  const previewCell = cells(previewLoot, "reward_")[0];
  if (previewCell) assertInside(previewCell, previewLoot);
  await click("btn_embattle", guard);
  const formation = node("formation_panel");
  assertInside(node("hero_70501", formation), node("lay_scrollview", formation));
  assert.equal(findActive(formation, "hero_10401"), undefined);
  await click("key_up_btn", formation);
  await click("save_btn", formation);
  await click("close_btn", formation);
  guard = node("planes_master_info");
  await click("btn_fight", guard);
  assert.deepEqual(plays, [11005]);
  assert.equal(findActive(mapRoot(), "planes_tile_6_4"), undefined);
  const defeat = node("battle_fail_view");
  await click("dungeon_result_return", defeat);
  await tile(6, 2);
  await click("btn_fight", node("planes_master_info"));
  assert.deepEqual(plays, [11005, 11005]);
  const victory = node("guildboss_result_window"), victoryView = node("planes_award_viewport", victory);
  assertInside(node("reward_1", victoryView), victoryView);
  assertInside(node("reward_name", node("reward_1", victoryView)), victoryView);
  await click("harm_btn", victory);
  const stats = node("planesafk_statistics");
  assert.equal(findActive(stats, "report_fighter_2"), undefined);
  await click("close_btn", stats);
  await click("dps_value", victory);
  const choice = node("planes_buff_chose"), middle = node("planes_relic_1002", choice), card = node("planes_relic_1001", choice);
  assertInside(card, node("main_container", choice));
  assert.equal(bounds(middle).top, bounds(card).top);
  await click("planes_relic_1001", choice);
  assert.equal(bounds(card).top - bounds(middle).top, 30);
  await click("btn_chose", choice);
  assert.equal(line, 6);

  await click("buff_btn", mapRoot());
  const relicPanel = node("planes_buff_list"), relicView = node("item_list", relicPanel);
  const relicCards = cells(relicView, "planes_relic_");
  assert.equal(relicCards.length, 7);
  assertInside(relicCards[0], relicView);
  assertInside(relicCards[2], relicView);
  await lastFitted(relicView, relicCards.at(-1));
  await click("close_btn", relicPanel);

  for (const [row, col] of [[7, 3], [8, 2], [9, 3], [10, 2]]) {
    await tile(row, col);
    await click("btn_comfirm", node("planes_board_window"));
  }
  await tile(11, 1);
  await click("btn_fight", node("planes_master_info"));
  await click("dps_value", node("guildboss_result_window"));
  assertInside(node("planes_floor_chest", mapView), mapView);
  await click("planes_floor_chest", mapRoot());
  assert.equal(count(28605), 1);
  const gains = node("item_exhibition_view");
  assertInside(node("reward_25", gains), node("scroll_view", gains));
  await click("confirm_btn", gains);
  await click("planes_floor_chest", mapRoot());
  assert.equal(text("floor_txt", mapRoot()), "第2层长环岛冒险(普通)");
  assert.equal(count(28604), 1);

  await click("fight_btn", mapRoot());
  let pass = node("planesafk_orderaction_window"), orderView = node("goods_item", pass);
  const orderRows = cells(orderView, "planes_order_");
  assertInside(orderRows[0], orderView);
  assertInside(node("btn_get", orderRows[0]), orderRows[0]);
  await lastFitted(orderView, orderRows.at(-1));
  wheel(orderView, 7000); await settle();
  await click("btn_get", node("planes_order_1", pass));
  pass = node("planesafk_orderaction_window");
  assert.equal(count(28617), 1);
  assert.ok(findActive(node("planes_order_1", pass), "finish_img"));
  await click("btn_close", pass);

  await click("shop_btn", mapRoot());
  assert.equal(medal, true);
  await click("close_btn", node("expedition_shop"));
  await click("close_btn", mapRoot());
  assert.equal(findActive(canvas, "planesafk_main_window"), undefined);
  assert.equal(count(28626), 1);
  await click("itemBG", third);
  assert.equal(text("floor_txt", mapRoot()), "第2层长环岛冒险(普通)");
  assert.equal(text("planes_loot_25", mapRoot()), "3");
  await click("dun_btn", mapRoot());
  const totals = node("item_exhibition_view");
  assertInside(node("reward_25", totals), node("scroll_view", totals));
  await click("confirm_btn", totals);

  line = 11; index = 1; cleared = claimed = true;
  socket.push(28603, board());
  await settle();
  await click("planes_floor_chest", mapRoot());
  const difficulty = node("planesafk_choose_difficulty_panel");
  assertInside(node("left_btn", difficulty), node("main_container", difficulty));
  assertInside(node("right_btn", difficulty), node("main_container", difficulty));
  await click("right_btn", difficulty);
  assert.match(toasts.at(-1)!, /300层/);
  assert.equal(count(28604), 1);
  tower = 300;
  await click("right_btn", difficulty);
  assert.equal(text("floor_txt", mapRoot()), "第3层长环岛冒险(困难)");
  line = 11; index = 1; cleared = true;
  socket.push(28603, board());
  await settle();
  await click("planes_floor_chest", mapRoot());
  const finalGains = node("item_exhibition_view");
  assertInside(node("reward_25", finalGains), node("scroll_view", finalGains));
  await click("confirm_btn", finalGains);
  const summary = node("planesafk_result_panel");
  assert.equal(text("tips", summary), "恭喜完成本次副本探险");
  assertInside(node("tips", summary), node("container", summary));
  assertInside(node("comfirm_btn", summary), node("container", summary));
  await click("comfirm_btn", summary);

  const entries = count(28601);
  serverNow = ends + 1;
  socket.push(1169, { time: serverNow });
  await delay(1100); await settle();
  assert.equal(count(28601), entries + 1);
  assert.equal(text("floor_txt", mapRoot()), "第1层长环岛冒险(普通)");
  assert.equal(text("planes_loot_25", mapRoot()), "0");
  assert.equal(count(28605), 2);
  assert.equal(actionCount(7), 1);
  assert.equal(actionCount(9), 1);
});

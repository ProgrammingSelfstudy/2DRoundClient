import assert from "node:assert/strict";
import { test } from "node:test";
import { cocosFixture, findActive } from "./fixtures/cocos.mjs";
import { decode, encode, type Msg } from "../src/proto/codec.ts";
import { recv, send } from "../src/proto/schema.ts";

const options = {
  engineDir: process.env.COCOS_JS_DIR,
  typescriptPath: process.env.COCOS_TYPESCRIPT,
  releaseDir: process.env.WIRE3_RELEASE,
};

test("city avatar and expedition map taps open their original profile and exchange layouts", {
  skip: !options.releaseDir && "requires the Cocos 3.8.8 bundle and dev54 expedition/profile overlay",
}, async t => {
  assert.ok(options.engineDir && options.typescriptPath, "Set COCOS_JS_DIR and COCOS_TYPESCRIPT");
  const { cc, canvas, load, tapCenter, settle, wheel } = await cocosFixture({ ...options, designOrigin: true, omitAssets: ["tables/planesafk_ui.json"] });
  const windows = new (load("windows").Windows)(canvas);
  t.after(async () => { windows.destroy(); await settle(); });
  const requests: { cmd: number; body: Msg }[] = [], toasts: string[] = [];
  const calls = (cmd: number) => requests.filter(req => req.cmd === cmd).map(req => req.body);
  const heroes = [
    { partner_id: 11, bid: 70501, lev: 24, star: 5, power: 1200 },
    { partner_id: 12, bid: 10508, lev: 7, star: 4, power: 620 },
  ];
  let name = "索隆", firstRename = true, medal = 7000, gold = 250;
  const bought = new Map<number, number>(), ownedFaces = [70501, 1001];
  const socket = {
    watchState() { return () => {}; },
    onFrame(_cmd: number, _msg: Msg) {},
    push(cmd: number, msg: Msg) { this.onFrame(cmd, decode(recv[cmd], encode(recv[cmd], msg))); },
    balances() { this.push(10302, { lev: 36, coin: "52000", gold: String(gold), hero_exp: "0", expedition_medal: medal }); },
    send(cmd: number, payload: Msg) {
      if (cmd === 1197) return;
      const body = decode(send[cmd], encode(send[cmd], payload));
      requests.push({ cmd, body });
      queueMicrotask(() => {
        const answer = (msg: Msg) => this.push(cmd, msg);
        const ext = (num: number) => [{ key: 1, val: num }];
        switch (cmd) {
          case 13300: answer({ friend_list: [] }); return;
          case 13311: answer({ friend_req_list: [] }); return;
          case 13330: answer({ black_list: [] }); return;
          case 11025: answer({ partners: heroes, num: 50 }); return;
          case 11211:
            assert.equal(body.type, 22);
            answer({ type: 22, formation_type: 1, pos_info: [{ pos: 1, id: 11 }, { pos: 2, id: 12 }] }); return;
          case 10325: answer({ face_list: ownedFaces.map(face_id => ({ face_id })) }); return;
          case 23300: answer({ base_id: 0, honor: [] }); return;
          case 10327:
            assert.equal(body.face_id, 1001);
            answer({ code: 1, msg: "", face_id: body.face_id }); return;
          case 10343: {
            assert.equal(body.sex, 1);
            if (!firstRename && gold < 200) {
              answer({ code: 0, msg: "钻石不足", name, sex: 1, is_first_rename: 0 }); return;
            }
            if (!firstRename) gold -= 200;
            name = String(body.name);
            firstRename = false;
            answer({ code: 1, msg: "", name, sex: 1, is_first_rename: 0 });
            this.balances(); return;
          }
          case 24400: answer({ guard_id: 1, difficulty: 1, max_difficulty: 0, reward: [], rewards: [] }); return;
          case 13401:
            assert.equal(body.type, 8);
            answer({ code: 1, type: 8, item_list: Array.from(bought, ([eid, num]) => ({ item_id: eid, ext: ext(num) })) });
            return;
          case 13402: {
            const eid = Number(body.eid), count = Number(body.num);
            const good = eid === 8012 ? { item: 10040, price: 3750, bundle: 50 } : { item: 72002, price: 1250, bundle: 5 };
            assert.ok(eid === 8012 || eid === 8001);
            assert.ok(medal >= good.price * count);
            if (eid === 8012) {
              assert.equal(count, 1);
              assert.equal(bought.has(eid), false);
              bought.set(eid, 1);
            }
            medal -= good.price * count;
            answer({ code: 1, type: 8, eid, ext: eid === 8012 ? ext(1) : [] });
            this.balances();
            this.push(10512, { item_list: [{ id: good.item, base_id: good.item, quantity: count * good.bundle, storage: 1, bind: 1 }] });
            return;
          }
          default: assert.fail(`Unexpected profile/expedition command ${cmd}`);
        }
      });
    },
  };
  const session = new (load("shared/session").Session)(socket), store = new (load("store").Store)(session);
  socket.push(10301, { rid: 101, srv_id: "symlf_1", name, sex: 1, is_first_rename: 1,
    face_id: 70501, lev: 36, power: 1200, vip_lev: 4, gname: "草帽团", fans_num: 2 });
  socket.balances();
  await load("game").enterCity({ session, store, windows, query: new URLSearchParams(), ensureConnected: async () => {},
    toast: (text: string) => toasts.push(text), log: { record() {} } });
  await settle();

  function node(name: string, within = canvas) {
    const found = findActive(within, name);
    assert.ok(found, `${name} is visible`);
    return found;
  }
  const label = (name: string, within = canvas) => node(name, within).getComponent(cc.Label).string;
  async function click(name: string, within = canvas) { tapCenter(node(name, within)); await settle(); }
  const cityHead = node("head_container");
  await click("player_head", cityHead);
  const profile = node("role_personal_space_panel");
  assert.equal(label("win_title", profile), "个人空间");
  assert.equal(label("role_name", profile), "索隆");
  assert.equal(label("attr_value1", profile), "36");
  assert.equal(label("attr_value2", profile), "草帽团");
  assert.equal(label("attr_value3", profile), "2");
  assert.equal(label("attr_value4", profile), "1200");
  assert.equal(label("province_value", profile), "101");
  assert.equal(label("city_value", profile), "4");
  assert.ok(node("hero_70501", profile));
  assert.equal(findActive(profile, "hero_10508"), undefined);
  assert.ok(node("showcase_slot_2", profile));
  assert.deepEqual(calls(11211), [{ type: 22 }]);
  await click("change_name_btn", profile);
  let rename = node("profile_rename");
  assert.match(label("rename_cost", rename), /免费/);
  node("profile_name_input", rename).getComponent(cc.EditBox).string = "和之国索隆";
  await click("ok_btn", rename);
  assert.equal(findActive(canvas, "profile_rename"), undefined);
  assert.equal(label("role_name", profile), "和之国索隆");

  await click("change_name_btn", profile);
  rename = node("profile_rename");
  assert.equal(label("rename_cost", rename), "改名需消耗200钻石");
  node("profile_name_input", rename).getComponent(cc.EditBox).string = "罗罗诺亚";
  await click("ok_btn", rename);
  assert.equal(store.assets.gold, 50);
  assert.equal(label("name_label", windows.layer("bar")), "罗罗诺亚");
  await click("change_name_btn", profile);
  rename = node("profile_rename");
  node("profile_name_input", rename).getComponent(cc.EditBox).string = "新名字";
  await click("ok_btn", rename);
  assert.equal(toasts.at(-1), "钻石不足");
  assert.equal(label("role_name", profile), "罗罗诺亚");
  await click("cancel_btn", rename);

  await click("player_head", profile);
  let avatars = node("role_decorate_window");
  assert.equal(label("title_label", avatars), "更换装饰");
  assert.ok(node("in_use", node("avatar_70501", avatars)));
  await click("avatar_1001", avatars);
  await click("use_avatar", avatars);
  assert.deepEqual(calls(10327), [{ face_id: 1001 }]);
  assert.equal(store.role.faceId, 1001);
  assert.ok(node("in_use", node("avatar_1001", avatars)));
  await click("close_btn", avatars);
  await click("close_btn", profile);
  await click("player_head", cityHead);
  await click("chang_name", profile);
  avatars = node("role_decorate_window");
  assert.ok(node("in_use", node("avatar_1001", avatars)));
  await click("close_btn", avatars);
  await click("close_btn", profile);

  await click("mainui_tab_5");
  const training = node("esercise_window");
  wheel(node("scoreView", training), -350);
  await settle();
  await click("itemBG", node("training_entry_3", training));
  const map = node("hero_expedit_window");
  await click("btn_shop", map);
  const shop = node("expedition_shop"), points = node("expedition_points", shop);
  assert.equal(label("win_title", shop), "远征商城");
  assert.equal(label("title_1", points), "征战");
  assert.equal(label("count", points), "7,000");
  assert.deepEqual(calls(13401), [{ type: 8 }]);
  assert.equal(label("price", node("offer_8012", shop)), "3,750");
  assert.equal(findActive(shop, "offer_8004"), undefined);
  assert.equal(findActive(shop, "offer_8005"), undefined);
  assert.equal(findActive(shop, "offer_8006"), undefined);

  await click("offer_8012", shop);
  await click("ok_btn", node("confirm_order", shop));
  assert.equal(label("count", points), "3,250");
  assert.equal(store.items.find((slot: { base_id: number }) => slot.base_id === 10040)?.quantity, 50);
  await click("offer_8012", shop);
  assert.equal(toasts.at(-1), "已达购买上限");
  await click("offer_8001", shop);
  const confirm = node("confirm_order", shop);
  await click("plus_btn", confirm);
  assert.equal(label("total_price", confirm), "2,500");
  await click("ok_btn", confirm);
  assert.deepEqual(calls(13402), [{ eid: 8012, num: 1 }, { eid: 8001, num: 2 }]);
  assert.equal(label("count", points), "750");
  assert.equal(store.items.find((slot: { base_id: number }) => slot.base_id === 72002)?.quantity, 10);
  await click("offer_8001", shop);
  assert.equal(toasts.at(-1), "征战勋章余额不足");
  await click("close_btn", shop);
  assert.equal(findActive(canvas, "expedition_shop"), undefined);
  assert.ok(node("btn_employ", map));
  await click("btn_shop", map);
  assert.equal(label("count", points), "750");
  assert.ok(node("sold", node("offer_8012", shop)));
});

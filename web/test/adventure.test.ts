import assert from "node:assert/strict";
import { test } from "node:test";
import { decode, encode, type Msg } from "../src/proto/codec.ts";
import { recv, send } from "../src/proto/schema.ts";
import { cocosFixture, findActive } from "./fixtures/cocos.mjs";

const releaseDir = process.env.ADVENTURE_RELEASE;

test("空岛冒险 picks its heroes, draws the 5 × 5 floor, opens a guard, plays the quiz and rock paper scissors and shows the floor result", {
  skip: !releaseDir && "Set ADVENTURE_RELEASE to a release with the sky island overlay",
}, async context => {
  const { canvas, cc, load, tapAt, tapCenter, settle, assertInside } = await cocosFixture({
    engineDir: process.env.COCOS_JS_DIR, typescriptPath: process.env.COCOS_TYPESCRIPT, releaseDir, designOrigin: true,
  });
  const windows = new (load("windows").Windows)(canvas);
  context.after(async () => { windows.destroy(); await settle(); });
  const epoch = 1795400000;
  const heroes = [
    { partner_id: 81, bid: 70501, star: 5, lev: 30, power: 6000 },
    { partner_id: 82, bid: 10401, star: 4, lev: 35, power: 8000 }, // four stars: H5 leaves it out
  ];
  const requests: { cmd: number; body: Msg }[] = [], notices: string[] = [];
  let picked: number[] = [];
  const floor = (n: number) => 100000 + n * 100;
  const rooms = Array.from({ length: 25 }, (_, i) => {
    const id = i + 1, guard = ({ 7: 1, 17: 2, 19: 3, 9: 4 } as Record<number, number>)[id];
    return { id, status: guard ? 2 : 0, lock: 0, evt_id: guard ? floor(1) + guard : id === 13 ? floor(1) + 6 : 0, res_id: 1 + (id % 4) };
  });
  const quiz = [50408, 50387, 50001];
  let step = 0;
  const sock = {
    onFrame(_cmd: number, _msg: Msg) {},
    watchState() { return () => {}; },
    push(cmd: number, msg: Msg) { this.onFrame(cmd, decode(recv[cmd], encode(recv[cmd], msg))); },
    base() {
      this.push(20600, { pass_id: 0, pass_num: 0, id: 1, room: 13, is_kill_boss: 0, map_id: 1, is_all_finish: 0,
        start_time: epoch, end_time: epoch + 172800, current_id: 1 });
    },
    team() {
      const list = picked.map(id => ({ ...heroes.find(h => h.partner_id === id)!, now_hp: 500, hp: 1000, skills: [] }));
      this.push(20604, { id: picked[0] ?? 0, combat_num: 0, partners: list });
    },
    send(cmd: number, data: Msg) {
      if (cmd === 1197) return;
      const body = decode(send[cmd], encode(send[cmd], data));
      requests.push({ cmd, body });
      queueMicrotask(() => {
        switch (cmd) {
          case 11025: this.push(cmd, { num: 50, partners: heroes }); return;
          case 20600: this.base(); return;
          case 20601: this.push(cmd, { buff_list: [], holiday_buff_list: [] }); return;
          case 20602: this.push(cmd, { room_list: rooms }); return;
          case 20604: this.team(); return;
          case 20605:
            picked = (body.plist as Msg[]).map(row => Number(row.id));
            this.push(cmd, { code: 1, msg: "", last_num: 99 }); return;
          case 20609: this.push(cmd, { skill_list: [1, 2, 3].map(bid => ({ bid, num: bid, use_count: 0 })) }); return;
          case 20610: this.push(cmd, { code: 1, msg: "", id: body.id }); return;
          case 20634: this.push(cmd, { kill_mon: 3, list: [1, 2, 3, 4, 5].map(id => ({ id, status: 0 })) }); return;
          case 20620: {
            const room = Number(body.room_id), action = Number(body.action);
            if (room === 7 && action === 0) this.push(20624, { hp_per: 60 });
            if (room === 2) {
              const sel = Number((body.ext_list as Msg[])[0]?.val ?? 0);
              const right = [1, 3, sel][step - 1];
              if (action === 0) { step = 1; this.push(20623, { ret: 0, sel_val: 0, right: 0, num: 1, max: 3, bid: quiz[0], ret_msg: "",
                now_items: [], max_items: [{ bid: 1, num: 66600 }], ret_items: [] }); }
              else {
                const last = step === 3;
                this.push(20623, { ret: sel === right ? 1 : 2, sel_val: sel, right, num: Math.min(step + 1, 3), max: 3, bid: last ? 0 : quiz[step],
                  ret_msg: last ? "还差一道就能全对啦，加油！" : "", now_items: last ? [] : [{ bid: 1, num: 22200 }],
                  max_items: last ? [] : [{ bid: 1, num: 66600 }], ret_items: last ? [{ bid: 1, num: 44400 }] : [] });
                step++;
              }
            }
            if (room === 3 && action === 1) this.push(20621, { sel_val: 1, ret_val: 3, ret: 1, items: [{ bid: 1, num: 100000, move_to: 0 }] });
            this.push(cmd, { code: 1, msg: "", room_id: room, action });
            return;
          }
          default: assert.fail(`Unexpected protocol ${cmd}`);
        }
      });
    },
  };
  const session = new (load("shared/session").Session)(sock);
  const store = new (load("store").Store)(session);
  sock.push(1169, { time: epoch });
  sock.push(10301, { lev: 60 });
  let closed = 0;
  const feature = load("adventure").adventureFeature({ session, store, windows, ensureConnected: async () => {},
    toast: (message: string) => notices.push(message), log: { record() {} } }, () => { closed++; });
  const node = (name: string, root = canvas) => {
    const found = findActive(root, name);
    assert.ok(found, `${name} not visible: ${notices.join(" / ")} (${requests.map(r => r.cmd).join(", ")})`);
    return found;
  };
  const click = async (name: string, root = canvas) => { tapCenter(node(name, root)); await settle(); };
  const wait = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

  // the round's heroes: only the five-star hero is offered
  await feature.open();
  await settle();
  const form = node("adventure_form_window");
  node("form_hero_81", form);
  assert.equal(findActive(form, "form_hero_82"), undefined);
  await click("form_hero_81", form);
  node("form_slot_1", form);
  await click("fight_btn", form);
  assert.deepEqual(requests.find(r => r.cmd === 20605)?.body, { plist: [{ id: 81 }] });

  // the floor: 25 rooms in five rows inside the grid, room 1 at the top left
  const map = node("adventure_main_window"), grid = node("cell_container", map);
  for (let id = 1; id <= 25; id++) assertInside(node(`adventure_room_${id}`, grid), grid);
  const at = (id: number) => node(`adventure_room_${id}`, grid).worldPosition;
  assert.ok(at(1).x < at(5).x && at(1).y > at(21).y && Math.abs(at(1).y - at(5).y) < 1);
  assert.equal(node("adventure_hero_81", map).getComponentInChildren(cc.Sprite) !== null, true);

  // a guard: our hero against the guard, whose hit points come with 20624
  await click("container", node("adventure_room_7", grid));
  node("adventure_challenge_window");
  node("adventure_guard");
  assert.ok(requests.some(r => r.cmd === 20620 && Number(r.body.room_id) === 7 && Number(r.body.action) === 0));
  // the shade around the window closes it (registerButtonEventListener(background)); its centre lies under the body,
  // which blocks taps, so tap the corner of the screen
  node("background", node("adventure_challenge_window"));
  tapAt(10, 10);
  await settle();
  assert.equal(findActive(canvas, "adventure_challenge_window"), undefined);

  // the quiz room revealed by the server (20603): start, three answers, the end line and the window closes
  sock.push(20603, { room_list: [{ id: 2, status: 2, lock: 0, evt_id: floor(1) + 9, res_id: 2 }] });
  await settle();
  await click("container", node("adventure_room_2", grid));
  await click("ack_button", node("adventure_evt_answer_start_view"));
  await settle();
  const answer = node("answer_option_1");
  assert.ok(answer);
  for (const pick of [1, 1, 2]) {
    await click(`answer_option_${pick}`);
    await wait(1100);
    await settle();
  }
  assert.ok(notices.includes("还差一道就能全对啦，加油！"), notices.join(" / "));
  const answers = requests.filter(r => r.cmd === 20620 && Number(r.body.room_id) === 2 && Number(r.body.action) === 1);
  assert.deepEqual(answers.map(r => (r.body.ext_list as Msg[])[0].val), [1, 1, 2]);

  // the quiz's rewards (item_exhibition_view) stay up until confirmed
  await wait(300);
  await settle();
  await click("confirm_btn", node("item_exhibition_view"));
  assert.equal(findActive(canvas, "item_exhibition_view"), undefined);

  // rock paper scissors: a hand first, then a stake (either order, like the original); the line comes before the rewards
  sock.push(20603, { room_list: [{ id: 3, status: 2, lock: 0, evt_id: 100122, res_id: 3 }] });
  await settle();
  await click("container", node("adventure_room_3", grid));
  const guess = node("adventure_finger_guessing_view");
  await click("Button_1", guess);
  assert.equal(requests.filter(r => Number(r.body.room_id) === 3).length, 0);
  await click("item_button_1", guess);
  const played = requests.filter(r => r.cmd === 20620 && Number(r.body.room_id) === 3);
  assert.equal(played.length, 1);
  assert.deepEqual((played[0].body.ext_list as Msg[]).map(row => [Number(row.type), Number(row.val)]).sort(), [[1, 1], [2, 1]]);
  await click("Button_2", guess); // picks after sending change nothing
  assert.equal(requests.filter(r => r.cmd === 20620 && Number(r.body.room_id) === 3).length, 1);
  await wait(2000);
  await settle();
  node("adventure_finger_guessing_view");
  assert.equal(node("guess_desc", guess).getComponent(cc.Label).string, "愿赌服输，你赢了");
  await wait(1200);
  await settle();
  assert.equal(findActive(canvas, "adventure_finger_guessing_view"), undefined);

  // a reward room's line (12741) as a plain notice
  sock.push(12741, { msg: "获得<assets=1/><div fontcolor=#289b14>32000</div>" });
  await wait(50);
  assert.ok(notices.includes("获得贝里32000"), notices.join(" / "));

  // the floor result lists what the floor paid
  sock.push(20606, { items_list: [{ bid: 1, num: 161000 }, { bid: 22, num: 36000 }], vip_buff: 0 });
  await settle();
  node("floor_result_1");
  node("floor_result_22");

  feature.close();
  assert.equal(closed, 1);
});

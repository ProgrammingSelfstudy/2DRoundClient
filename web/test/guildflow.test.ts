import assert from "node:assert/strict";
import { test } from "node:test";
import { decode, encode, type Msg } from "../src/proto/codec.ts";
import { recv, send } from "../src/proto/schema.ts";
import { cocosFixture, findActive } from "./fixtures/cocos.mjs";

const options = {
  engineDir: process.env.COCOS_JS_DIR,
  typescriptPath: process.env.COCOS_TYPESCRIPT,
  releaseDir: process.env.GUILD_RELEASE,
};

const SERVER = "symlf_1", GUILD_ID = 19, FIRST_BOSS = 101, ZORO = 70501;
const OWNER = 28, GUEST = 2, OWNER_COIN = 51_318_613;
const BOSS_UNIT = 501011, DAMAGE = 3600;
const rules = {
  minimumLevel: 18, creationVip: 2, creationGold: 100, dayExpMax: 3000, transferHours: 48, joinCooldownHours: 12,
  powerChoices: [0, 50000, 100000, 200000, 400000, 800000, 1500000, 3000000],
  donations: [
    { id: 1, name: "贝里捐献", cost: [[1, 20000]], rewards: [[10, 100], [16, 50]] },
    { id: 2, name: "钻石捐献", cost: [[3, 100]], rewards: [[10, 250], [16, 100]] },
    { id: 3, name: "至尊捐献", cost: [[3, 300]], rewards: [[10, 800], [16, 200]] },
  ],
  boxes: [
    { id: 1, threshold: 1000, rewards: [[10, 50], [1, 10000]] },
    { id: 2, threshold: 2000, rewards: [[10, 100], [1, 15000]] },
    { id: 3, threshold: 3000, rewards: [[10, 200], [1, 20000]] },
  ],
};
const featureTime = Math.floor(Date.now() / 1000);
const resetAt = featureTime + 1200;
const rosterHero = (rid: number, trained: number) => ({ partner_id: rid * 100, bid: ZORO, lev: 1, star: 5, power: 555 + trained * 10 });
const roleName = (rid: number) => rid === OWNER ? "罗宾" : "娜美";

test("the original city guild entry drives creation, membership, donations, career training and Boss settlement", {
  skip: !options.releaseDir && "requires the Cocos 3.8.8 bundle, TypeScript, and the guild release",
}, async t => {
  assert.ok(options.engineDir && options.typescriptPath, "Set COCOS_JS_DIR and COCOS_TYPESCRIPT");
  const playback: string[] = [];
  const { cc, canvas, load, tapAt, tapCenter, settle, bounds, setVisibleHeight, swipe, wheel } = await cocosFixture({
    ...options, designOrigin: true,
    battleScene(engine, layer, mode, units) {
      assert.equal(mode, "battle");
      assert.deepEqual(Array.from(units[BOSS_UNIT]), ["H30012", 1200]);
      const root = new engine.Node("guild_battle_scene");
      root.layer = layer.layer;
      root.active = false;
      layer.addChild(root);
      return {
        root, stop() {},
        show(on: boolean) { root.active = on; },
        async start(opening: Msg, map: number) {
          assert.equal(map, 10007);
          assert.equal(opening.combat_type, 9);
          assert.deepEqual((opening.objects as Msg[]).map(row => row.object_bid), [ZORO, BOSS_UNIT]);
          playback.push("start");
        },
        round() { playback.push("round"); },
        async play(plays: Msg[]) {
          assert.equal(plays.length, 1);
          assert.equal((plays[0].effect_play as Msg[])[0].hp_changed, -DAMAGE);
          playback.push("actions");
        },
      };
    },
  });
  const { Store } = load("store"), { Session } = load("shared/session"), { Windows } = load("windows");
  const { enterCity } = load("game");
  const requests: { rid: number; cmd: number; payload: Msg }[] = [];
  const balances = new Map([[OWNER, { coin: OWNER_COIN, gold: 500, guild: 0 }], [GUEST, { coin: 50000, gold: 0, guild: 0 }]]);
  const posts = new Map<number, number>();
  const applications = new Set<number>();
  const forms = new Map<number, Msg>();
  const journal: Msg[] = [];
  let guild: Msg | undefined;
  let donated = false, trained = 0, attempts = 2, hp = 1000000, buy = 0, buff = 0, damage = 0;

  const leaderInfo = () => ({ ...guild!, members_num: posts.size, members_max: 15, exp: donated ? 50 : 0, day_exp: donated ? 50 : 0 });
  const portrait = (id: number) => ({ rid: id, srv_id: SERVER, name: roleName(id), lev: id === OWNER ? 40 : 20,
    face: ZORO, power: 52000, vip_lev: id === OWNER ? 2 : 0 });
  const bossState = () => ({
    fid: 1, max_id: 0, count: attempts, buy_count: buy, ref_time: resetAt, worship: 0, coldtime: 0, buff_lev: buff, buff_end_time: buff ? resetAt : 0,
    info: [{ boss_id: FIRST_BOSS, hp }], combat_info: [{ boss_id: FIRST_BOSS, dps: damage ? DAMAGE : 0 }],
  });
  const result = () => ({
    bossid: FIRST_BOSS, all_dps: DAMAGE, best_partner: OWNER * 100, target_role_name: "海贼1号",
    award_list: [{ bid: 10, num: 1 }, { bid: 1, num: 150 }],
    hurt_statistics: [{ type: 1, partner_hurts: [{ rid: OWNER, srvid: SERVER, id: OWNER * 100, bid: ZORO,
      star: 5, lev: 1, camp_type: 7, dps: DAMAGE }] }],
  });

  function skills(career: number) {
    const names = ["气血比", "攻击比", "暴击", "暴伤", "速度", "伤害加成"];
    const attrs = ["hp_max_per", "atk_per", "crit_rate", "crit_ratio", "speed", "dam"];
    return {
      guildId: GUILD_ID, guildLevel: 1, career, group: 1, groups: 40, level: career === 3 ? trained : 0, resetGold: 300,
      resetRefund: trained ? [[1, 3000], [10, 10]] : [],
      skills: attrs.map((attribute, index) => ({
        id: (career === 3 ? 10011 : 20011) + index, name: names[index], level: 1, attribute, increment: [5, 5, 5, 10, 4, 5][index],
        cost: [[10, 10 + 2 * index], [1, [6000, 8400, 8400, 9600, 10800, 12000][index]]], active: career === 3 && index < trained,
      })),
    };
  }

  const users = new Map<number, ReturnType<typeof user>>();
  function user(rid: number) {
    const holder = new cc.Node("account_" + rid);
    holder.layer = canvas.layer;
    canvas.addChild(holder);
    const windows = new Windows(holder);
    const coins = balances.get(rid)!, player = portrait(rid);
    const socket = {
      watchState() { return () => {}; },
      onFrame(_cmd: number, _msg: Msg | null) {},
      push(cmd: number, payload: Msg) { this.onFrame(cmd, decode(recv[cmd], encode(recv[cmd], payload))); },
      assets() { this.push(10302, { lev: player.lev, coin: String(coins.coin), gold: String(coins.gold), guild: coins.guild }); },
      identity(vip = player.vip_lev) {
        this.push(10301, { ...player, power: 0, face_id: ZORO, vip_lev: vip, gid: posts.has(rid) ? GUILD_ID : 0,
          position: posts.get(rid) ?? 0, gname: posts.has(rid) ? guild!.name : "" });
      },
      heroes() {
        this.push(11025, { num: 50, partners: [
          rosterHero(rid, rid === OWNER ? trained : 0),
          { partner_id: rid * 100 + 1, bid: 10101, lev: 20, star: 5, power: 499 },
        ] });
      },
      send(cmd: number, input: Msg) {
        if (cmd === 1197) return;
        const payload = decode(send[cmd], encode(send[cmd], input));
        requests.push({ rid, cmd, payload });
        queueMicrotask(() => {
          const push = (reply: Msg) => this.push(cmd, reply);
          const success = (msg: string, rest: Msg = {}) => push({ code: 1, msg, ...rest });
          switch (cmd) {
            case 13300: push({ friend_list: [] }); break;
            case 13311: push({ friend_req_list: [] }); break;
            case 13330: push({ black_list: [] }); break;
            case 13550: {
              const view = Number(payload.view);
              const data = view === 0 ? rules : view === 1 ? skills(Number(payload.career)) : {
                guildId: GUILD_ID, bossId: FIRST_BOSS, name: "海贼1号", chapter: 1, maxHp: 1000000, hpScaled: false,
                minimumLevel: 10, buyGold: [20, 30, 40, 60][buy], buyVip: 0, buyIndex: buy, buffGold: 20, buffItem: 10020,
                buffMax: 10, challengeRewards: [[10, 10], [1, 20000]], killRewards: [[10, 200]], state: bossState(),
              };
              success("", { data: JSON.stringify(data) });
              break;
            }
            case 13501: {
              const found = guild && (payload.flag !== 2 || payload.name === guild.name);
              push({ ...payload, page_total: 1, all_count: found ? 1 : 0, guilds: found ?
                [{ ...leaderInfo(), is_apply: Number(applications.has(rid)) }] : [] });
              break;
            }
            case 13500:
              assert.equal(rid, OWNER);
              assert.deepEqual(payload, { name: "远航协会", sign: "共同远航", apply_type: 1, apply_lev: 1, apply_power: 0 });
              assert.equal(coins.gold, 500);
              coins.gold -= 100;
              guild = { ...payload, gid: GUILD_ID, gsrv_id: SERVER, lev: 1, leader_name: roleName(OWNER), rid: OWNER, srv_id: SERVER };
              posts.set(rid, 1);
              this.assets();
              success("创建成功");
              this.identity(); // GuildService.pushRoleBase sends 10301 again, without a power value.
              break;
            case 13518: push(leaderInfo()); break;
            case 13519:
              push({ members: Array.from(posts, ([id, post]) => ({ ...portrait(id), post, online: 1, join_time: featureTime,
                login_time: featureTime, donate: id === OWNER && donated ? 100 : 0, day_donate: id === OWNER && donated ? 100 : 0 })) });
              break;
            case 13523:
              push({ donate_list: donated ? [{ type: 1, num: 1 }] : [], boxes: [], donate_exp: donated ? 50 : 0 });
              break;
            case 13524:
              assert.deepEqual(payload, { type: 1 });
              assert.ok(!donated);
              donated = true; coins.coin -= 20000; coins.guild += 100;
              journal.push({ id: 1, gid: GUILD_ID, gsrv_id: SERVER, type: 2, time: featureTime, rid, srv_id: SERVER,
                role_name: roleName(rid), msg: "进行了贝里捐献" });
              this.assets();
              success("捐献成功");
              this.push(13575, { donate_exp: 50 });
              break;
            case 13521:
              guild!.sign = payload.sign;
              success("修改成功");
              this.push(13518, leaderInfo());
              break;
            case 13522:
              Object.assign(guild!, payload);
              success("设置成功");
              break;
            case 13577: push({ guild_log_info_list: journal }); break;
            case 13503:
              assert.equal(rid, GUEST);
              assert.deepEqual(payload, { gid: GUILD_ID, gsrv_id: SERVER, type: 1 });
              applications.add(rid);
              success("已提交申请", { gid: GUILD_ID, gsrv_id: SERVER, is_apply: 1 });
              users.get(OWNER)!.socket.push(13573, { code: 1 });
              break;
            case 13573: push({ code: Number(applications.size > 0) }); break;
            case 13507:
              push({ page: 1, page_total: 1, num: applications.size,
                guids: Array.from(applications, id => ({ ...portrait(id), is_online: 1 })) });
              break;
            case 13505:
              assert.equal(rid, OWNER);
              assert.deepEqual(payload, { type: 1, rid: GUEST, srv_id: SERVER });
              assert.ok(applications.delete(GUEST));
              posts.set(GUEST, 3);
              success("操作成功");
              this.push(13542, { type: 1, members: [{ ...portrait(GUEST), post: 3, online: 1 }] });
              users.get(GUEST)!.socket.identity();
              break;
            case 23701:
              assert.deepEqual(payload, { skill_id: 10011 });
              coins.guild -= 10; coins.coin -= 6000; trained++;
              this.assets();
              this.push(10306, { power: 52010 });
              this.heroes();
              success("激活成功", { career: 3, skill_id: 10011 });
              break;
            case 11025: this.heroes(); break;
            case 11211: push(forms.get(rid) ?? { type: payload.type, formation_type: 1, hallows_id: 0,
              pos_info: [{ pos: 1, id: rid * 100 }] }); break;
            case 11212:
              assert.equal(payload.type, 4);
              assert.equal((payload.pos_info as Msg[])[0].id, rid * 100);
              forms.set(rid, payload); success("保存成功", { type: 4 }); break;
            case 21319:
              assert.equal(payload.boss_id, FIRST_BOSS);
              push({ rank: damage ? 1 : 0, mydps: damage, worship: 0, day_worship: 0, rank_list: damage ? [{
                rank: 1, r_rid: OWNER, r_srvid: SERVER, name: roleName(OWNER), family_name: guild!.name,
                all_dps: damage, face_id: ZORO, lev: player.lev, power: 52010,
              }] : [] });
              break;
            case 21308: {
              assert.deepEqual(payload, { boss_id: FIRST_BOSS, formation_type: 1, hallows_id: 0, pos_info: forms.get(rid)?.pos_info });
              assert.equal(attempts, 2);
              attempts--; hp -= DAMAGE; damage += DAMAGE; coins.guild++; coins.coin += 150;
              success("");
              this.push(20000, { combat_map: 20001, combat_type: 9 });
              this.push(20027, { combat_type: 9, formation: [{ group: 1, formation_type: 1, formation_lev: 1 },
                { group: 2, formation_type: 1, formation_lev: 1 }],
                current_wave: 1, total_wave: 1, a_object_num: 1, play_speed: 1, objects: [
                  { object_id: 1, object_bid: ZORO, object_type: 2, group: 1, pos: 1, hp: 25000, hp_max: 25000, star: 5, lev: 1 },
                  { object_id: 18, object_bid: BOSS_UNIT, object_type: 3, group: 2, pos: 18, hp: 1000000, hp_max: 1000000, lev: 10 },
                ], actor_role_name: roleName(rid), target_role_name: "海贼1号",
              });
              this.push(21300, bossState());
              break;
            }
            case 20001: this.push(20001, {}); this.push(20002, { action_count: 1, total_action: 15 }); break;
            case 20019:
              this.push(20004, { skill_plays: [{ order: 1, actor: 1, target: 18, skill_bid: 541001,
                effect_play: [{ order: 1, actor: 1, target: 18, effect_bid: 541001, is_hit: 1, hp_changed: -DAMAGE, hp }],
              }] });
              break;
            case 20005: this.assets(); this.push(21309, result()); break;
            case 21317:
              assert.deepEqual(payload, { boss_id: FIRST_BOSS });
              assert.equal(attempts, 1);
              attempts--; hp -= DAMAGE; damage += DAMAGE; coins.guild++; coins.coin += 150;
              this.assets();
              success("", { ...result(), do_count: 1 });
              this.push(21300, bossState());
              break;
            case 21312:
              assert.equal(attempts, 0);
              assert.deepEqual(payload, { type: 1 });
              coins.gold -= 20; buy++; attempts++;
              this.assets(); success("购买成功", { count: attempts, buy_count: buy, type: 1 });
              break;
            case 10500: push({ item_list: [] }); break;
            case 21305:
              coins.gold -= 20; buff++;
              this.assets(); this.push(10500, { item_list: [] });
              success("激活成功"); this.push(21300, bossState()); break;
            default: assert.fail("Unexpected guild request " + cmd);
          }
        });
      },
    };
    const session = new Session(socket), store = new Store(session);
    socket.identity();
    socket.push(10306, { power: player.power, max_power: player.power });
    socket.assets();
    const messages: string[] = [];
    const app = { session, store, windows, query: new URLSearchParams(), log: { record() {} }, ensureConnected: async () => {},
      toast: (s: string) => messages.push(s) };
    return { rid, holder, windows, store, socket, app, messages };
  }

  const owner = user(OWNER), guest = user(GUEST);
  t.after(async () => {
    owner.windows.destroy(); guest.windows.destroy();
    await settle();
  });
  users.set(OWNER, owner); users.set(GUEST, guest);
  guest.holder.active = false;
  await enterCity(owner.app);
  await enterCity(guest.app);
  const visible = (parent, name: string) => {
    const node = findActive(parent, name);
    assert.ok(node, "Expected visible node " + name + " (" + owner.messages.join(" / ") + ")");
    return node;
  };
  const ownerScreen = (name: string) => visible(owner.holder, name);
  const label = (root, name: string) => visible(root, name).getComponent(cc.Label).string;
  const payloads = (cmd: number) => requests.filter(row => row.cmd === cmd).map(row => row.payload);
  const gameArea = { left: 0, bottom: 0, right: 720, top: 1280 };
  const epsilon = .02;
  function enclosed(node, region, boundary: string) {
    const rect = bounds(node);
    assert.ok(rect.left >= region.left - epsilon && rect.right <= region.right + epsilon &&
      rect.bottom >= region.bottom - epsilon && rect.top <= region.top + epsilon,
    `${node.name} is clipped by ${boundary}: ${JSON.stringify({ rect, region })}`);
  }
  function onScreen(node) {
    const rect = bounds(node);
    assert.ok(rect.right > rect.left && rect.top > rect.bottom, `${node.name} must have a nonempty bounding box`);
    enclosed(node, gameArea, "canvas (720 × 1280)");
    for (let ancestor = node.parent; ancestor; ancestor = ancestor.parent) {
      if (ancestor.getComponent(cc.Mask)?.enabledInHierarchy) enclosed(node, bounds(ancestor), ancestor.name);
    }
    return node;
  }
  function check(root, ...names: string[]) {
    return names.map(name => onScreen(visible(root, name)));
  }
  function scrollRows(view, cells, width: number, height: number) {
    const clip = onScreen(visible(view, "scroll_clip"));
    assert.ok(clip.getComponent(cc.Mask)?.enabledInHierarchy);
    const { left, right, top, bottom } = bounds(clip);
    assert.ok(Math.abs(right - left - width) < epsilon && Math.abs(top - bottom - height) < epsilon,
      `${view.name} must have a ${width} × ${height} scroll viewport`);
    for (const cell of cells) {
      assert.ok(cell.isChildOf(clip));
      onScreen(cell);
    }
  }
  const click = async node => { tapCenter(onScreen(node)); await settle(); };
  const tapGuildTab = async () => { tapAt(570, 66); await settle(); };
  const backToCity = () => click(ownerScreen("mainui_tab_1"));
  async function input(root, name: string, value: string) {
    const node = onScreen(visible(root, name));
    await click(node);
    const element = document.activeElement as HTMLInputElement;
    assert.ok(element, `Tapping ${name} must focus its H5 text field`);
    element.value = value;
    element.dispatchEvent(new Event("input"));
    assert.equal(node.getComponent(cc.EditBox).string, value);
    element.blur();
  }

  await tapGuildTab(); // First tap on the design coordinates of the Guild tab after entering the city.
  assert.ok(ownerScreen("guild_list_panel"));
  assert.ok(!findActive(owner.holder, "social_friends"), "The first Guild tap stays out of Friends");
  assert.equal(payloads(13300).length, 0);
  await backToCity();

  await click(ownerScreen("好友"));
  const friends = ownerScreen("social_friends");
  assert.equal(label(friends, "friend_count"), "好友数：0/100");
  await click(visible(friends, "close_btn"));
  assert.ok(!findActive(owner.holder, "social_friends"), "Returning from Friends closes its window");
  await tapGuildTab();
  assert.ok(ownerScreen("guild_list_panel"));
  await backToCity();

  tapCenter(ownerScreen("好友")); // Switch tabs before the pending Friends window can open.
  await tapGuildTab();
  assert.ok(!findActive(owner.holder, "social_friends"), "Tab navigation cancels the pending Friends window");
  assert.ok(ownerScreen("guild_list_panel"));
  await backToCity();

  const friendIcon = ownerScreen("好友"), friendPosition = friendIcon.position.clone();
  friendIcon.setWorldPosition(570, 66, 0); // Force overlap to exercise the HUD's input order.
  await tapGuildTab();
  friendIcon.setPosition(friendPosition);
  assert.ok(!findActive(owner.holder, "social_friends"), "The Guild tab wins when its hit area overlaps Friends");
  const browse = ownerScreen("guild_list_panel");
  assert.deepEqual(bounds(browse), { left: 40, bottom: 231, right: 680, top: 1031 });
  check(browse, "background", "checkbox", "name", "empty_tips", "desc");
  check(ownerScreen("common_window_tab"), "win_title", "tab_btn_1", "tab_btn_2", "tab_btn_3");

  assert.equal(owner.store.role.lev, 40);
  assert.equal(owner.store.assets.coin, OWNER_COIN);
  assert.equal(owner.store.assets.gold, 500);
  owner.socket.identity(1);
  await click(ownerScreen("tab_btn_2"));
  const vipLocked = ownerScreen("guild_create_panel");
  await input(vipLocked, "guild_name_input", "远航协会");
  await click(visible(vipLocked, "create_btn"));
  assert.match(owner.messages.at(-1)!, /需达VIP2/);
  assert.equal(findActive(owner.holder, "common_alert"), undefined);
  assert.equal(payloads(13500).length, 0);
  await backToCity();
  owner.socket.identity();
  assert.equal(owner.store.role.vipLev, 2);

  await tapGuildTab();
  await click(ownerScreen("tab_btn_2"));
  const create = onScreen(ownerScreen("guild_create_panel"));
  check(create, "Sprite_4", "Image_3", "Image_4", "name_title", "name_desc", "declaration_title", "guild_name_input", "guild_sign_input",
    "set_title", "set_value", "set_left", "set_right", "condition_title", "condition_value", "condition_left", "condition_right",
    "condition_title_2", "condition_value_2", "condition_left_2", "condition_right_2", "create_btn", "creation_gold");
  assert.match(label(visible(create, "create_btn"), "label"), /100.*创建/);
  for (const value of ["", "航", "远航者的公会名", "远航!"]) {
    await input(create, "guild_name_input", value);
    await click(visible(create, "create_btn"));
    assert.match(owner.messages.at(-1)!, value ? /2–6/ : /请输入公会名字/);
    assert.equal(findActive(owner.holder, "common_alert"), undefined);
  }
  assert.equal(payloads(13500).length, 0);
  assert.equal(owner.store.assets.gold, 500);
  await input(create, "guild_name_input", "远航协会");
  await input(create, "guild_sign_input", "共同远航");
  await click(visible(create, "set_right"));
  assert.equal(label(create, "set_value"), "需要验证");
  await click(visible(create, "create_btn"));
  check(ownerScreen("common_alert"), "title_label", "alert_message", "ok_btn", "cancel_btn");
  await click(ownerScreen("ok_btn"));
  assert.match(owner.messages.at(-1)!, /创建成功/);
  assert.equal(payloads(13500).length, 1);
  assert.equal(owner.app.session.last.get(10301)?.power, 0);
  assert.equal(owner.store.role.power, 52000);
  assert.equal(label(owner.holder, "fight_label"), "5万");
  assert.equal(owner.store.assets.gold, 400);
  assert.equal(owner.store.assets.coin, OWNER_COIN);
  assert.equal(findActive(owner.holder, "guild_create_panel"), undefined);
  const home = ownerScreen("guild_new_main_window");
  assert.equal(label(home, "guild_name_value"), "远航协会");
  assert.equal(label(owner.holder, "guild_sign_value"), "共同远航");
  check(home, "top_bg", "bottom_bg", "guild_panel", "mask_panel", "info_panel", "guild_name_value", "guild_leader_value",
    "guild_sign_value", "progress", "check_member_btn", "notice_btn", "sign_btn", "change_name_btn");
  assert.ok(visible(home, "mask_panel").getComponent(cc.Mask)?.enabledInHierarchy);
  for (const entrance of check(home, "guild_icon_2", "guild_icon_4", "guild_icon_8")) check(entrance, "entrance", "name_plate", "label");
  await click(visible(home, "guild_panel"));
  assert.ok(!findActive(home, "info_panel"));
  setVisibleHeight(1440);
  const map = visible(home, "bg"), start = map.position.x;
  swipe(map, -35, 0);
  assert.ok(map.position.x < start, "The fullscreen blocker leaves the original map draggable");
  setVisibleHeight(1280);
  await click(visible(home, "guild_panel"));
  check(home, "info_panel", "sign_btn");

  await click(ownerScreen("sign_btn"));
  const sign = ownerScreen("guild_change_sign_window");
  check(sign, "container", "guild_sign_input", "confirm_btn", "close_btn");
  await input(sign, "guild_sign_input", "先看公会公告");
  await click(ownerScreen("confirm_btn"));
  assert.equal(label(owner.holder, "guild_sign_value"), "先看公会公告");
  await click(ownerScreen("guild_icon_8"));
  const donate = ownerScreen("guild_donate_window");
  check(donate, "donate_container", "lev_title", "next_lev_title", "progress_bar", "exp_value", "donation_box_1", "donation_box_2", "donation_box_3");
  const donationRows = [1, 2, 3].map(id => visible(donate, "donation_" + id));
  scrollRows(visible(donate, "donate_container"), donationRows, 622, 571);
  donationRows.forEach(row => check(row, "img", "title_desc", "award_0_icon", "award_1_icon", "donate_btn", "donate_value"));
  assert.equal(new Set(donationRows.map(node => bounds(node).left)).size, 1);
  await click(visible(donationRows[0], "donate_btn"));
  assert.equal(owner.store.assets.coin, OWNER_COIN - 20000);
  assert.equal(label(ownerScreen("guild_donate_window"), "exp_value"), "50/3000");
  assert.ok(visible(ownerScreen("donation_1"), "pass_donate"));
  assert.deepEqual(payloads(13524), [{ type: 1 }]);
  await click(visible(owner.windows.layer("popup"), "close_btn"));
  await click(ownerScreen("notice_btn"));
  const notice = ownerScreen("guild_notice_window");
  check(notice, "background", "img_day_bg", "txt_cur_day", "log_line", "btn_guild_2", "btn_guild_3");
  assert.match(label(notice, "log_line"), /罗宾进行了贝里捐献/);
  await click(visible(owner.windows.layer("popup"), "close_btn"));

  await click(ownerScreen("change_name_btn"));
  const rename = ownerScreen("guild_change_name_window");
  check(rename, "container", "guild_name_input", "item_img", "cost_value", "confirm_btn", "close_btn");
  await click(visible(rename, "close_btn"));

  await click(ownerScreen("check_member_btn"));
  const recruit = ownerScreen("guild_member_window");
  check(recruit, "background", "desc", "explain_btn", "checkapply_btn", "recruit_btn", "exit_btn");
  await click(visible(recruit, "recruit_btn"));
  const settings = ownerScreen("guild_apply_set_window");
  check(settings, "win_title", "set_value", "set_left", "set_right", "condition_value", "condition_left", "condition_right",
    "condition_value_2", "condition_left_2", "condition_right_2", "confirm_btn", "close_btn");
  await click(visible(settings, "condition_right"));
  await click(visible(settings, "condition_right_2"));
  await click(visible(settings, "confirm_btn"));
  assert.deepEqual(payloads(13522), [{ apply_type: 1, apply_lev: 10, apply_power: 50000 }]);
  await click(visible(owner.windows.layer("popup"), "close_btn"));

  owner.holder.active = false; guest.holder.active = true;
  await tapGuildTab();
  const guestList = visible(guest.holder, "guild_list_panel");
  const listed = visible(guestList, "guild_19");
  scrollRows(visible(guestList, "list_viewport"), [listed], 622, 740);
  check(listed, "guild_name", "guild_lev", "leader_value", "limit_level", "limit_power", "request_btn");
  await click(visible(guest.holder, "tab_btn_3"));
  const search = visible(guest.holder, "guild_search_panel");
  check(search, "background", "search_container", "desc", "guild_search_input", "search_btn");
  await input(search, "guild_search_input", "不存在的公会");
  await click(visible(search, "search_btn"));
  const empty = visible(guest.holder, "notice_container");
  check(empty, "Sprite_1", "desc", "notice_btn");
  await click(visible(empty, "notice_btn"));
  const searchAgain = visible(guest.holder, "search_container");
  await input(searchAgain, "guild_search_input", "远航协会");
  await click(visible(searchAgain, "search_btn"));
  const results = visible(guest.holder, "list_container"), row = visible(results, "guild_19");
  check(results, "return_btn");
  scrollRows(results, [row], 622, 702);
  assert.equal(label(row, "guild_name"), "远航协会");
  await click(visible(row, "request_btn"));
  assert.equal(label(visible(guest.holder, "request_btn"), "label"), "撤回");

  guest.holder.active = false; owner.holder.active = true;
  await click(ownerScreen("check_member_btn"));
  assert.equal(label(ownerScreen("guild_member_window"), "desc"), "人数：1/15");
  await click(ownerScreen("checkapply_btn"));
  const apply = ownerScreen("application_2");
  check(ownerScreen("guild_apply_window"), "background", "item_gods");
  scrollRows(ownerScreen("item_gods"), [apply], 608, 743);
  check(apply, "applicant_head", "role_name", "confirm_btn", "cancel_btn");
  await click(visible(apply, "confirm_btn"));
  assert.equal(findActive(owner.holder, "application_2"), undefined);
  check(ownerScreen("guild_apply_window"), "empty_tips", "desc");
  await click(visible(owner.windows.layer("popup"), "close_btn"));
  const members = ownerScreen("guild_member_window");
  const memberRows = [visible(members, "member_" + OWNER), visible(members, "member_" + GUEST)];
  scrollRows(visible(members, "background"), memberRows, 608, 617);
  memberRows.forEach(row => check(row, "member_head", "role_name", "role_position", "role_donate", "role_day_donate", "role_online"));
  assert.equal(label(members, "desc"), "人数：2/15");
  await click(visible(memberRows[1], "set_post_btn"));
  const operations = ownerScreen("guild_operation_post_window");
  check(operations, "notice", "setleader_btn", "setmember_btn", "kickout_btn", "close_btn");
  await click(visible(operations, "close_btn"));
  await click(visible(owner.windows.layer("popup"), "close_btn"));
  guest.holder.active = true; owner.holder.active = false;
  assert.equal(label(guest.holder, "guild_name_value"), "远航协会");
  guest.holder.active = false; owner.holder.active = true;

  await click(ownerScreen("guild_icon_2"));
  const skillPane = ownerScreen("guildskill_main_window");
  check(skillPane, "title_name", "tab_container", "career_desc", "lev_upgrade_model", "single_item_attr_container", "box_bg",
    "scroll_view", "attr_hp_max_per", "attr_dam", "cost_bg_1", "cost_bg_2", "handle_btn", "reset_btn", "close_btn");
  scrollRows(visible(skillPane, "scroll_view"), [visible(skillPane, "attr_hp_max_per"), visible(skillPane, "attr_dam")], 620, 110);
  check(skillPane, ...Array.from({ length: 6 }, (_, i) => "item_" + (i + 1)));
  assert.equal(label(skillPane, "item_lev_1"), "0");
  const cost = visible(visible(skillPane, "cost_bg_2"), "cost_txt").getComponent(cc.Label);
  assert.equal(cost.string, "5,129万/6,000");
  assert.equal(cost.enableWrapText, false);
  assert.equal(cost.overflow, cc.Label.Overflow.SHRINK);
  setVisibleHeight(1440);
  await click(visible(skillPane, "tab_btn_2"));
  assert.match(label(ownerScreen("guildskill_main_window"), "career_desc"), /法师职业/);
  await click(visible(ownerScreen("guildskill_main_window"), "tab_btn_1"));
  await click(ownerScreen("handle_btn"));
  assert.deepEqual(payloads(23701), [{ skill_id: 10011 }]);
  assert.equal(label(ownerScreen("guildskill_main_window"), "item_lev_1"), "1");
  assert.equal(owner.store.assets.coin, OWNER_COIN - 20000 - 6000);
  assert.equal(owner.store.heroes[0].power, 565);
  setVisibleHeight(1280);
  await click(ownerScreen("reset_btn"));
  const reset = ownerScreen("hero_reset_offer_panel");
  check(reset, "win_title", "reset_desc", "list_view", "item_1", "item_10", "cancel_btn", "confirm_btn");
  await click(visible(reset, "cancel_btn"));
  await click(visible(ownerScreen("guildskill_main_window"), "close_btn"));

  await click(ownerScreen("guild_icon_4"));
  const boss = ownerScreen("guildboss_main_window");
  assert.equal(label(boss, "challenge_times_value"), "2");
  check(boss, "main_panel", "win_title", "chapter_name", "chapter_boss_container", "monster_container_1", "boss_face", "monster_model", "hp_value",
    "buff_activate_btn", "buff_name", "add_btn", "challenge_btn", "mopup_btn", "rank_container", "mail_notice", "item_10", "close_btn");
  const preview = onScreen(visible(boss, "guildboss_preview_window"));
  const strip = visible(preview, "scroll_container");
  const chapters = [1, 2, 3, 4, 5, 6].map(id => visible(strip, "boss_chapter_" + id));
  scrollRows(strip, chapters, 625, 100);
  chapters.forEach(tile => check(tile, "chapter_face", "chapter_value"));
  check(chapters[0], "chapter_selected");
  assert.equal(new Set(chapters.map(node => bounds(node).bottom)).size, 1);
  wheel(strip, -1000);
  await settle();
  scrollRows(strip, [visible(strip, "boss_chapter_7")], 625, 100);
  const challenge = ownerScreen("challenge_btn");
  await click(challenge);
  const form = ownerScreen("formation_panel"), heroes = visible(form, "lay_scrollview");
  check(form, "main_container", "win_title", "lay_scrollview", "slot_1", "fight_btn", "close_btn");
  assert.deepEqual([heroes.getComponent(cc.UITransform).width, heroes.getComponent(cc.UITransform).height], [640, 270]);
  assert.ok(heroes.getComponent(cc.Mask)?.enabledInHierarchy);
  assert.equal(findActive(heroes, "hero_10101"), undefined, "an evolved hero whose initial star is below five stays out of the H5 formation");
  const starter = rosterHero(OWNER, trained);
  const summoned = Array.from({ length: 5 }, (_, index) => ({ ...starter, partner_id: 901 + index, power: starter.power - index - 1 }));
  owner.socket.push(11025, { num: 50, partners: [starter, ...summoned] });
  await settle();
  const cells = visible(heroes, "content").children.filter(node => node.name === "hero_70501");
  assert.equal(cells.length, 6);
  const topRow = cells.filter(node => Math.abs(node.worldPosition.y - cells[0].worldPosition.y) < .01);
  assert.equal(topRow.length, 5);
  assert.equal(new Set(topRow.map(node => node.worldPosition.x)).size, 5);
  for (const cell of cells) onScreen(cell);
  const hero = cells[0];
  await click(hero);
  await click(hero);
  await click(visible(form, "fight_btn"));
  assert.equal(payloads(11212).length, 1, JSON.stringify(owner.messages));
  assert.equal(payloads(21308).length, 1, JSON.stringify(owner.messages));
  assert.deepEqual(playback, ["start", "round", "actions"], JSON.stringify(owner.messages));
  const resultWindow = ownerScreen("guildboss_result_window");
  assert.equal(label(resultWindow, "dps_value"), "总伤害：3,600");
  check(resultWindow, "container", "title_container", "dps_value", "fight_text", "hero_70501", "harm_btn", "harm_lab",
    "result_reward_0_icon", "result_reward_0", "result_reward_1_icon", "result_reward_1");
  await click(visible(resultWindow, "harm_btn"));
  const breakdown = ownerScreen("guildboss_result_dpsrank_window");
  assert.match(label(breakdown, "role_name"), /索隆/);
  scrollRows(visible(breakdown, "list_container"), [visible(breakdown, "guildboss_result_dpsrank_item")], 566, 676);
  check(breakdown, "win_title", "list_container", "rank_value", "role_name", "hero_70501", "dps", "progress_bar", "best_img", "close_btn");
  await click(visible(breakdown, "close_btn"));
  tapAt(360, 160);
  await settle();
  assert.equal(label(ownerScreen("guildboss_main_window"), "challenge_times_value"), "1");

  await click(ownerScreen("mopup_btn"));
  await click(ownerScreen("ok_btn"));
  assert.match(label(ownerScreen("guildboss_result_window"), "fight_text"), /扫荡结算/);
  tapAt(360, 160);
  await settle();
  assert.equal(label(ownerScreen("guildboss_main_window"), "challenge_times_value"), "0");
  await click(ownerScreen("add_btn"));
  await click(ownerScreen("ok_btn"));
  assert.equal(label(ownerScreen("guildboss_main_window"), "challenge_times_value"), "1");
  assert.equal(owner.store.assets.gold, 380);
  await click(ownerScreen("buff_activate_btn"));
  await click(ownerScreen("ok_btn"));
  assert.match(label(ownerScreen("guildboss_main_window"), "buff_name"), /攻击力\+2%/);
  assert.equal(owner.store.assets.gold, 360);
  await click(visible(ownerScreen("rank_container"), "rank_btn"));
  const ladder = ownerScreen("rank_window");
  check(ladder, "title_label", "top_bg", "rank_panel", "rank_header", "name_header", "damage_header", "my_rank", "my_avatar", "my_name", "my_damage", "close_btn");
  const rankingRow = visible(ladder, "boss_rank_1");
  scrollRows(visible(ladder, "rank_viewport"), [rankingRow], 640, 430);
  check(rankingRow, "rank_medal", "rank_face", "rank_role", "rank_damage");
  assert.equal(label(ladder, "my_damage"), "7,200");
  assert.equal(label(visible(ladder, "boss_rank_1"), "rank_role"), "罗宾");
  assert.deepEqual(payloads(21312), [{ type: 1 }]);
  assert.deepEqual(payloads(21305), [{}]);
  assert.deepEqual(payloads(21317), [{ boss_id: FIRST_BOSS }]);
  assert.equal(owner.messages.filter(message => /缺少|读取失败|Unexpected/.test(message)).length, 0);

  await click(visible(ladder, "close_btn"));
  await click(visible(ownerScreen("guildboss_main_window"), "main_panel").getChildByName("rank_btn")!);
  const rankRewards = ownerScreen("guildboss_rank_window");
  assert.match(label(rankRewards, "rewards_notice"), /通过邮件发放/);
  check(rankRewards, "win_title", "scroll_view", "rank_title", "award_title", "rewards_notice", "close_notice");
  const scroll = visible(rankRewards, "scroll_view");
  const rewardRow = visible(scroll, "item");
  scrollRows(scroll, [rewardRow], 596, 748);
  check(rewardRow, "rank_img", "rank_award_0_icon", "rank_award_0", "rank_award_1_icon", "rank_award_1");
  tapAt(360, 100);
  await settle();
  await click(visible(ownerScreen("guildboss_main_window"), "close_btn"));
  await click(visible(owner.windows.layer("bar"), "mainui_tab_1"));
});

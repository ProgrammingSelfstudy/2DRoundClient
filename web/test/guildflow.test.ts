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
const roleName = (rid: number) => rid === 1 ? "罗宾" : "娜美";

test("the original city guild entry drives creation, membership, donations, career training and Boss settlement", {
  skip: !options.releaseDir && "requires the Cocos 3.8.8 bundle, TypeScript, and the guild release",
}, async t => {
  assert.ok(options.engineDir && options.typescriptPath, "Set COCOS_JS_DIR and COCOS_TYPESCRIPT");
  const playback: string[] = [];
  const { cc, canvas, load, tap, tapAt, tapCenter, settle, bounds, setVisibleHeight } = await cocosFixture({
    ...options,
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
  const balances = new Map([[1, { coin: 50000, gold: 500, guild: 0 }], [2, { coin: 50000, gold: 0, guild: 0 }]]);
  const posts = new Map<number, number>();
  const applications = new Set<number>();
  const forms = new Map<number, Msg>();
  const journal: Msg[] = [];
  let guild: Msg | undefined;
  let donated = false, trained = 0, attempts = 2, hp = 1000000, buy = 0, buff = 0, damage = 0;

  const leaderInfo = () => ({ ...guild!, members_num: posts.size, members_max: 15, exp: donated ? 50 : 0, day_exp: donated ? 50 : 0 });
  const portrait = (id: number) => ({ rid: id, srv_id: SERVER, name: roleName(id), lev: 20, face: ZORO, power: 52000, vip_lev: id === 1 ? 2 : 0 });
  const bossState = () => ({
    fid: 1, max_id: 0, count: attempts, buy_count: buy, ref_time: resetAt, worship: 0, coldtime: 0, buff_lev: buff, buff_end_time: buff ? resetAt : 0,
    info: [{ boss_id: FIRST_BOSS, hp }], combat_info: [{ boss_id: FIRST_BOSS, dps: damage ? DAMAGE : 0 }],
  });
  const result = () => ({
    bossid: FIRST_BOSS, all_dps: DAMAGE, best_partner: 100, target_role_name: "海贼1号", award_list: [{ bid: 10, num: 1 }, { bid: 1, num: 150 }],
    hurt_statistics: [{ type: 1, partner_hurts: [{ rid: 1, srvid: SERVER, id: 100, bid: ZORO, star: 5, lev: 1, camp_type: 7, dps: DAMAGE }] }],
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
    const coins = balances.get(rid)!;
    const socket = {
      watchState() { return () => {}; },
      onFrame(_cmd: number, _msg: Msg | null) {},
      push(cmd: number, payload: Msg) { this.onFrame(cmd, decode(recv[cmd], encode(recv[cmd], payload))); },
      assets() { this.push(10302, { lev: 20, coin: String(coins.coin), gold: String(coins.gold), guild: coins.guild }); },
      identity() {
        this.push(10301, { ...portrait(rid), face_id: ZORO, gid: posts.has(rid) ? GUILD_ID : 0,
          position: posts.get(rid) ?? 0, gname: posts.has(rid) ? guild!.name : "" });
      },
      heroes() {
        this.push(11025, { num: 50, partners: [
          rosterHero(rid, rid === 1 ? trained : 0),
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
              assert.equal(rid, 1);
              assert.deepEqual(payload, { name: "远航协会", sign: "共同远航", apply_type: 1, apply_lev: 1, apply_power: 0 });
              assert.equal(coins.gold, 500);
              coins.gold -= 100;
              guild = { ...payload, gid: GUILD_ID, gsrv_id: SERVER, lev: 1, leader_name: roleName(1), rid: 1, srv_id: SERVER };
              posts.set(rid, 1);
              this.assets();
              success("创建成功");
              this.identity();
              this.push(13518, leaderInfo());
              break;
            case 13518: push(leaderInfo()); break;
            case 13519:
              push({ members: Array.from(posts, ([id, post]) => ({ ...portrait(id), post, online: 1, join_time: featureTime,
                login_time: featureTime, donate: id === 1 && donated ? 100 : 0, day_donate: id === 1 && donated ? 100 : 0 })) });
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
            case 13577: push({ guild_log_info_list: journal }); break;
            case 13503:
              assert.equal(rid, 2);
              assert.deepEqual(payload, { gid: GUILD_ID, gsrv_id: SERVER, type: 1 });
              applications.add(rid);
              success("已提交申请", { gid: GUILD_ID, gsrv_id: SERVER, is_apply: 1 });
              users.get(1)!.socket.push(13573, { code: 1 });
              break;
            case 13573: push({ code: Number(applications.size > 0) }); break;
            case 13507:
              push({ page: 1, page_total: 1, num: applications.size,
                guids: Array.from(applications, id => ({ ...portrait(id), is_online: 1 })) });
              break;
            case 13505:
              assert.equal(rid, 1);
              assert.deepEqual(payload, { type: 1, rid: 2, srv_id: SERVER });
              assert.ok(applications.delete(2));
              posts.set(2, 3);
              success("操作成功");
              this.push(13542, { type: 1, members: [{ ...portrait(2), post: 3, online: 1 }] });
              users.get(2)!.socket.identity();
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
                rank: 1, r_rid: 1, r_srvid: SERVER, name: roleName(1), family_name: guild!.name,
                all_dps: damage, face_id: ZORO, lev: 20, power: 52010,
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
    socket.identity(); socket.assets();
    const messages: string[] = [];
    const app = { session, store, windows, query: new URLSearchParams(), log: { record() {} }, ensureConnected: async () => {},
      toast: (s: string) => messages.push(s) };
    return { rid, holder, windows, store, socket, app, messages };
  }

  const owner = user(1), guest = user(2);
  t.after(async () => {
    owner.windows.destroy(); guest.windows.destroy();
    await settle();
  });
  users.set(1, owner); users.set(2, guest);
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
  const click = async node => { tapCenter(node); await settle(); };
  const enter = account => click(visible(account.windows.layer("bar"), "mainui_tab_6"));
  const input = (root, name: string, value: string) => { visible(root, name).getComponent(cc.EditBox).string = value; };
  const payloads = (cmd: number) => requests.filter(row => row.cmd === cmd).map(row => row.payload);
  function enclosed(clip, cells) {
    const view = bounds(visible(clip, "scroll_clip"));
    for (const cell of cells) {
      const rect = bounds(cell);
      assert.ok(rect.left >= view.left - .01 && rect.right <= view.right + .01, JSON.stringify({ view, rect, cell: cell.name }));
      assert.ok(rect.bottom >= view.bottom - .01 && rect.top <= view.top + .01, JSON.stringify({ view, rect, cell: cell.name }));
    }
  }

  await enter(owner);
  assert.ok(ownerScreen("guild_list_panel"));
  await click(ownerScreen("tab_btn_2"));
  const create = ownerScreen("guild_create_panel");
  input(create, "guild_name_input", "远航协会");
  input(create, "guild_sign_input", "共同远航");
  await click(visible(create, "set_right"));
  assert.equal(label(create, "set_value"), "需要验证");
  tap(visible(create, "create_btn"), 23, 110); // Move off the caption and release on the original button.
  await settle();
  await click(ownerScreen("ok_btn"));
  assert.equal(owner.store.assets.gold, 400);
  assert.equal(label(ownerScreen("guild_new_main_window"), "guild_name_value"), "远航协会");
  assert.equal(label(owner.holder, "guild_sign_value"), "共同远航");

  await click(ownerScreen("sign_btn"));
  input(ownerScreen("guild_change_sign_window"), "guild_sign_input", "先看公会公告");
  await click(ownerScreen("confirm_btn"));
  assert.equal(label(owner.holder, "guild_sign_value"), "先看公会公告");
  await click(ownerScreen("guild_icon_8"));
  const donate = ownerScreen("guild_donate_window");
  const donationRows = [1, 2, 3].map(id => visible(donate, "donation_" + id));
  enclosed(visible(donate, "donate_container"), donationRows);
  assert.equal(new Set(donationRows.map(node => bounds(node).left)).size, 1);
  await click(visible(donationRows[0], "donate_btn"));
  assert.equal(owner.store.assets.coin, 30000);
  assert.equal(label(ownerScreen("guild_donate_window"), "exp_value"), "50/3000");
  assert.ok(visible(ownerScreen("donation_1"), "pass_donate"));
  assert.deepEqual(payloads(13524), [{ type: 1 }]);
  await click(visible(owner.windows.layer("popup"), "close_btn"));
  await click(ownerScreen("notice_btn"));
  assert.match(label(ownerScreen("guild_notice_window"), "log_line"), /罗宾进行了贝里捐献/);
  await click(visible(owner.windows.layer("popup"), "close_btn"));

  owner.holder.active = false; guest.holder.active = true;
  await enter(guest);
  const guestList = visible(guest.holder, "guild_list_panel");
  enclosed(guestList, [visible(guestList, "guild_19")]);
  await click(visible(guest.holder, "tab_btn_3"));
  const search = visible(guest.holder, "guild_search_panel");
  input(search, "guild_search_input", "远航协会");
  await click(visible(search, "search_btn"));
  const row = visible(guest.holder, "guild_19");
  assert.equal(label(row, "guild_name"), "远航协会");
  await click(visible(row, "request_btn"));
  assert.equal(label(visible(guest.holder, "request_btn"), "label"), "撤回");

  guest.holder.active = false; owner.holder.active = true;
  await click(ownerScreen("check_member_btn"));
  assert.equal(label(ownerScreen("guild_member_window"), "desc"), "人数：1/15");
  await click(ownerScreen("checkapply_btn"));
  const apply = ownerScreen("application_2");
  enclosed(ownerScreen("item_gods"), [apply]);
  await click(visible(apply, "confirm_btn"));
  assert.equal(findActive(owner.holder, "application_2"), undefined);
  assert.ok(ownerScreen("empty_tips"));
  await click(visible(owner.windows.layer("popup"), "close_btn"));
  const members = ownerScreen("guild_member_window");
  enclosed(members, [visible(members, "member_1"), visible(members, "member_2")]);
  assert.equal(label(members, "desc"), "人数：2/15");
  await click(visible(owner.windows.layer("popup"), "close_btn"));
  guest.holder.active = true; owner.holder.active = false;
  assert.equal(label(guest.holder, "guild_name_value"), "远航协会");
  guest.holder.active = false; owner.holder.active = true;

  setVisibleHeight(1440);
  await click(ownerScreen("guild_icon_2"));
  const skillPane = ownerScreen("guildskill_main_window");
  assert.equal(label(skillPane, "item_lev_1"), "0");
  await click(visible(skillPane, "tab_btn_2"));
  assert.match(label(ownerScreen("guildskill_main_window"), "career_desc"), /法师职业/);
  await click(visible(ownerScreen("guildskill_main_window"), "tab_btn_1"));
  await click(ownerScreen("handle_btn"));
  assert.deepEqual(payloads(23701), [{ skill_id: 10011 }]);
  assert.equal(label(ownerScreen("guildskill_main_window"), "item_lev_1"), "1");
  assert.equal(owner.store.assets.coin, 24000);
  assert.equal(owner.store.heroes[0].power, 565);
  await click(visible(ownerScreen("guildskill_main_window"), "close_btn"));
  setVisibleHeight(1280);

  await click(ownerScreen("guild_icon_4"));
  assert.equal(label(ownerScreen("guildboss_main_window"), "challenge_times_value"), "2");
  const strip = ownerScreen("scroll_container");
  const chapters = [1, 2, 3, 4, 5, 6].map(id => visible(strip, "boss_chapter_" + id));
  enclosed(strip, chapters);
  assert.equal(new Set(chapters.map(node => bounds(node).bottom)).size, 1);
  const challenge = ownerScreen("challenge_btn");
  await click(challenge);
  const form = ownerScreen("formation_panel"), heroes = visible(form, "lay_scrollview");
  assert.equal(findActive(heroes, "hero_10101"), undefined, "an evolved hero whose initial star is below five stays out of the H5 formation");
  const starter = rosterHero(1, trained);
  const summoned = Array.from({ length: 5 }, (_, index) => ({ ...starter, partner_id: 901 + index, power: starter.power - index - 1 }));
  owner.socket.push(11025, { num: 50, partners: [starter, ...summoned] });
  await settle();
  const cells = visible(heroes, "content").children.filter(node => node.name === "hero_70501");
  assert.equal(cells.length, 6);
  const topRow = cells.filter(node => Math.abs(node.worldPosition.y - cells[0].worldPosition.y) < .01);
  assert.equal(topRow.length, 5);
  assert.equal(new Set(topRow.map(node => node.worldPosition.x)).size, 5);
  const view = bounds(heroes);
  for (const cell of topRow) {
    const rect = bounds(cell);
    assert.ok(rect.left >= view.left && rect.right <= view.right && rect.bottom >= view.bottom && rect.top <= view.top);
  }
  const hero = cells[0];
  await click(hero);
  await click(hero);
  await click(visible(form, "fight_btn"));
  assert.equal(payloads(11212).length, 1, JSON.stringify(owner.messages));
  assert.equal(payloads(21308).length, 1, JSON.stringify(owner.messages));
  assert.deepEqual(playback, ["start", "round", "actions"], JSON.stringify(owner.messages));
  const resultWindow = ownerScreen("guildboss_result_window");
  assert.equal(label(resultWindow, "dps_value"), "总伤害：3,600");
  assert.ok(visible(resultWindow, "hero_70501"));
  await click(visible(resultWindow, "harm_btn"));
  assert.match(label(ownerScreen("guildboss_result_dpsrank_window"), "role_name"), /索隆/);
  await click(visible(ownerScreen("guildboss_result_dpsrank_window"), "close_btn"));
  tapAt(0, -480);
  await settle();
  assert.equal(label(ownerScreen("guildboss_main_window"), "challenge_times_value"), "1");

  await click(ownerScreen("mopup_btn"));
  await click(ownerScreen("ok_btn"));
  assert.match(label(ownerScreen("guildboss_result_window"), "fight_text"), /扫荡结算/);
  tapAt(0, -480);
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
  assert.ok(visible(rankRewards, "rank_award_0_icon"));
  tapAt(0, -540);
  await settle();
  await click(visible(ownerScreen("guildboss_main_window"), "close_btn"));
  await click(visible(owner.windows.layer("bar"), "mainui_tab_1"));
});

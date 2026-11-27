import { test } from "node:test";
import assert from "node:assert/strict";
import { decode, encode } from "../src/proto/codec.ts";
import { recv, send } from "../src/proto/schema.ts";
import { H5_GUILD_VIEW, bossActions, donationState, guildForm, guildIdentity, joinOffer, memberActions, type GuildBoss, type Player } from "../../mini/assets/scripts/guildmodel.ts";
import { moneyText } from "../../mini/assets/scripts/money.ts";

const player: Player = { level: 20, power: 52000, vip: 2, coin: 24000, gold: 100, contribution: 90 };
const guild = { gid: 19, gsrv_id: "symlf_1", members_num: 3, members_max: 15, apply_type: 1, apply_lev: 18, apply_power: 50000, is_apply: 0 };

test("H5 guild view extends the binary protocol without occupying a native command", () => {
  const request = { view: 1, career: 3 };
  assert.deepEqual(decode(send[H5_GUILD_VIEW], encode(send[H5_GUILD_VIEW], request)), request);
  const reply = { code: 1, msg: "", data: JSON.stringify({ name: "远航公会", creationGold: 100 }) };
  assert.deepEqual(decode(recv[H5_GUILD_VIEW], encode(recv[H5_GUILD_VIEW], reply)), reply);
  assert.deepEqual(decode(send[13503], encode(send[13503], { gid: 19, gsrv_id: "symlf_1", type: 2 })),
    { gid: 19, gsrv_id: "symlf_1", type: 2 });
});

test("guild membership and permissions match the authoritative role push", () => {
  const id = guildIdentity({ rid: 4, gid: 19, position: 2, gname: "远航公会" });
  assert.deepEqual(id, { rid: 4, guildId: 19, post: 2, name: "远航公会", quitTime: 0 });
  assert.deepEqual(memberActions(id.post, 3, false), { kick: true, promote: false, demote: false, transfer: false });
  assert.deepEqual(memberActions(id.post, 1, false), { kick: false, promote: false, demote: false, transfer: false });
  assert.deepEqual(memberActions(1, 2, false), { kick: true, promote: false, demote: true, transfer: true });
  assert.deepEqual(memberActions(1, 1, true), { kick: false, promote: false, demote: false, transfer: false });
  assert.equal(guildIdentity({ rid: 4, gid: 0, guild_quit_time: 200 }).guildId, 0);
});

test("guild search offers direct join, application, cancellation and current requirements", () => {
  assert.deepEqual(joinOffer(guild, player, 18, false), { label: "申请加入", type: 1, blocked: "" });
  assert.equal(joinOffer({ ...guild, apply_type: 0 }, player, 18, false).label, "直接加入");
  assert.equal(joinOffer({ ...guild, apply_type: 2 }, player, 18, false).blocked, "停止招募");
  assert.equal(joinOffer({ ...guild, members_num: 15 }, player, 18, false).blocked, "人数已满");
  assert.equal(joinOffer(guild, player, 21, false).blocked, "等级不足");
  assert.equal(joinOffer({ ...guild, apply_power: 90000 }, player, 18, false).blocked, "战力不足");
  assert.equal(joinOffer(guild, player, 18, true).blocked, "退会冷却中");
  assert.deepEqual(joinOffer({ ...guild, is_apply: 1, apply_type: 2 }, player, 18, true), { label: "撤回申请", type: 2, blocked: "" });
});

test("guild forms preserve the supported Unicode name and numeric thresholds", () => {
  assert.deepEqual(guildForm("𠮷航  ", " 看公告 ", true, "18", "4294967295"),
    { name: "𠮷航", sign: "看公告", apply_type: 1, apply_lev: 18, apply_power: 4294967295 });
  assert.throws(() => guildForm("一", "", false, "18", "0"), /名称/);
  assert.throws(() => guildForm("A船", "招募\n勿扰", false, "18", "0"), /宣言/);
  assert.throws(() => guildForm("A船", "", false, "201", "0"), /等级/);
  assert.throws(() => guildForm("A船", "", false, "18", "4294967296"), /战力/);
});

test("donation boxes can only be claimed once at the server's threshold", () => {
  const state = { donate_list: [{ num: 1 }], donate_exp: 1500, boxes: [{ box_id: 1 }] };
  assert.deepEqual(donationState(state, 1000, 1), { donated: true, claimed: true, canClaim: false });
  assert.equal(donationState(state, 1500, 2).canClaim, true);
  assert.equal(donationState(state, 2000, 2).canClaim, false);
  assert.equal(donationState({ donate_list: [], donate_exp: 0 }, 1000, 1).donated, false);
});

test("guild skill costs use the original currency units", () => {
  assert.equal(moneyText(6_000), "6,000");
  assert.equal(moneyText(99_999), "99,999");
  assert.equal(moneyText(100_000), "10万");
  assert.equal(moneyText(51_298_613), "5,129万");
  assert.equal(moneyText(100_000_000), "1亿");
  assert.equal(moneyText(159_000_000), "1.5亿");
  assert.equal(moneyText(10_159_000_000), "101亿");
});

test("boss actions depend on today's boss, attempts, sweep damage and price", () => {
  const boss: GuildBoss = {
    guildId: 19, bossId: 101, name: "小小海盗", chapter: 1, maxHp: 1000000, hpScaled: false, minimumLevel: 10,
    buyGold: 20, buyVip: 0, buyIndex: 0, buffGold: 20, buffItem: 10020, buffMax: 10,
    challengeRewards: [[10, 10], [1, 20000]], killRewards: [[10, 200]],
    state: { count: 2, info: [{ boss_id: 101, hp: 1000000 }], combat_info: [{ boss_id: 201, dps: 8000 }] },
  };
  assert.deepEqual(bossActions(boss, player), { hp: 1000000, last: 0, count: 2, canFight: true, canSweep: false, canBuy: false });
  boss.state.combat_info = [{ boss_id: 101, dps: 8000 }];
  assert.equal(bossActions(boss, player).canSweep, true);
  boss.state.count = 0;
  assert.equal(bossActions(boss, player).canBuy, true);
  assert.equal(bossActions(boss, { ...player, gold: 10 }).canBuy, false);
  boss.state.info = [{ boss_id: 101, hp: 0 }];
  assert.equal(bossActions(boss, player).canBuy, false);
});

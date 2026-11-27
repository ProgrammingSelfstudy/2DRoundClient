import { Color, instantiate, Node } from "cc";
import { hasFile, loadJson } from "./cdn";
import { heroCellMaker, type Hero, type PartnerTable } from "./herocell";
import { itemName, place } from "./inventorydialog";
import { uiItem, WHITE } from "./moduleui";
import { art, at, playerHead, socialScroll } from "./socialstyle";
import { spineNode } from "./spine";
import type { Msg } from "./shared/proto/codec";
import { bossActions, int, isH5GuildHero, rows, str, type Amount, type GuildArt, type GuildBoss } from "./guildmodel";
import { numberText } from "./money";
import type { GuildContext, GuildPageApi } from "./guildpage";
import { amountAt, BOSS, button, buttonOutline, captionAt, COMMON, gauge, guildLayout, guildRows, guildWindow,
  image, listItems, looseArt, part, text } from "./guildwidgets";

async function bossFace(parent: Node, name: string, face: number, x: number, y: number, scale: number) {
  const head = await playerHead(parent, name, x, y, scale);
  head.show({ rid: 0, srvId: "", name: "", level: 0, faceId: face });
  return head.holder;
}

async function chapters(parent: Node, ctx: GuildContext, api: GuildPageApi, boss: GuildBoss) {
  const scene = await guildLayout(parent, "guildboss/guildboss_preview_window");
  const scroll = socialScroll(part(scene, "scroll_container"), "x");
  // Only the current chapter accepts challenges. Use the surrounding chapters from the original preview strip.
  const start = Math.max(0, boss.chapter - 3);
  const entries = ctx.art.chapters.slice(start, boss.chapter + 6);
  const built = await Promise.all(entries.map(async (entry, index) => {
    const tile = await guildLayout(scroll.content, "guildboss/guildboss_preview_item");
    tile.root.name = "boss_chapter_" + (start + index + 1);
    tile.root.setPosition(7 + index * 102, -94, 0);
    const chapter = start + index + 1, active = chapter === boss.chapter;
    const face = await bossFace(tile.root, "chapter_face", ctx.art.bosses[entry.boss]?.face ?? 0, 50, 45, .8);
    face.setSiblingIndex(0);
    part(tile, "lock_icon").active = chapter > boss.chapter;
    part(tile, "pass_icon").active = chapter < boss.chapter;
    part(tile, "status_value").active = false;
    text(part(tile, "chapter_value"), entry.title, 94, 26);
    if (active) await art(tile.root, "chapter_selected", BOSS, "guildboss_1018", 50, 45);
    button(tile.root, undefined, () => {
      if (scroll.moved() >= 12 || active) return;
      api.notify(chapter > boss.chapter ? "通关上一章开启" : "该章节已通关");
    });
    return tile.root;
  }));
  built.forEach((node, index) => node.setSiblingIndex(index));
  scroll.resize(7 + entries.length * 102);
  scroll.scrollTo(Math.max(0, (boss.chapter - start - 3) * 102));
}

async function rankRewards(parent: Node, close: () => void, guildArt: GuildArt, bossId: number) {
  const scene = await guildWindow(parent, "guildboss/guildboss_rank_window", close);
  text(part(scene, "win_title"), "排行奖励", 260, 38);
  const scroll = socialScroll(part(scene, "scroll_view"));
  const template = part(scene, "item"), items = await listItems();
  const rewards = (guildArt.rankRewards[bossId] ?? []).slice().sort((a, b) => a.rank1 - b.rank1);
  await Promise.all(rewards.map(async ({ rank1, rank2, award }, index) => {
    const item = instantiate(template);
    scroll.content.addChild(item);
    item.active = true;
    item.setPosition(298, -70 - index * 146, 0);
    const rank = item.getChildByName("rank_img")!, label = item.getChildByName("rank_label")!;
    rank.active = rank2 <= 3;
    label.active = !rank.active;
    if (rank.active) await image(rank, "common_200" + rank2, COMMON);
    else text(label, rank1 + "–" + rank2, 130, 32);
    await Promise.all(award.map((amount, i) => amountAt(item, "rank_award_" + i, items, amount, 235 + i * 165, 70, 38)));
  }));
  scroll.resize(rewards.length * 146);
}

export async function buildGuildBoss(parent: Node, ctx: GuildContext, api: GuildPageApi, boss: GuildBoss, ranking: Msg,
  fight: (boss: GuildBoss) => void, itemCount: (bid: number) => number) {
  const scene = await guildWindow(parent, "guildboss/guildboss_main_window", () => api.open("home"), ["muster_btn", "musterImage", "doubleReward"]);
  const panel = part(scene, "main_panel"), actions = bossActions(boss, ctx.player);
  const items = await listItems();
  const bossArt = ctx.art.bosses[boss.bossId];
  if (bossArt) await image(panel.getChildByName("bg")!, "bg/guildboss/" + bossArt.background + ".webp");
  text(part(scene, "win_title"), "公会副本", 260, 40);
  text(part(scene, "challenge_times_value"), actions.count, 38, 24);
  text(part(scene, "remain_buy"), Math.max(0, ctx.art.buyLimit - boss.buyIndex));
  text(part(scene, "mail_notice"), "击杀奖励通过邮件发放");
  text(part(scene, "chapter_name"), (ctx.art.chapters[boss.chapter - 1]?.title ?? ("第" + boss.chapter + "章")) + " " + boss.name, 390, 30);
  text(part(scene, "monster_name"), boss.name, 216, 26);
  text(part(scene, "hp_value"), boss.maxHp ? (100 * actions.hp / boss.maxHp).toFixed(1) + "%" : "", 95, 22);
  gauge(part(scene, "progress"), actions.hp, boss.maxHp);
  part(scene, "pass_icon").active = !actions.hp;
  await chapters(part(scene, "chapter_boss_container"), ctx, api, boss);
  if (bossArt) {
    await bossFace(part(scene, "monster_container_1"), "boss_face", bossArt.face, 45, 330, .55);
    if (bossArt.model) {
      const [name, scale] = bossArt.model;
      const prefix = "spine/hero/" + name + "/show";
      const actor = part(scene, "monster_model");
      if (hasFile(prefix + ".json")) {
        const skeleton = await spineNode(prefix, "show", actor);
        const zoom = .6 * scale / 1000;
        skeleton.node.setScale(zoom, zoom, 1);
        place(skeleton.node, 90, 0);
      }
    }
  }
  const prizes = (award: Amount[], x: number) => Promise.all(award.map(([id, count], i) =>
    uiItem(panel, id, count, x + i * 74, 118, .5)));
  await Promise.all([prizes(boss.challengeRewards, 130), prizes(boss.killRewards, 445)]);

  const rank = part(scene, "rank_container");
  const top = rows(ranking.rank_list).slice(0, 3);
  top.forEach((person, i) => {
    const y = 187 - i * 62;
    captionAt(rank, "rank_name_" + (i + 1), int(person.rank) + ". " + str(person.name), 8, y, 158, 28, 19, WHITE, 0);
    captionAt(rank, "rank_damage_" + (i + 1), numberText(int(person.all_dps)), 8, y - 24, 158, 26, 18, WHITE, 0);
  });
  button(rank.getChildByName("rank_btn")!, undefined, () => api.open("rank"));
  button(panel.getChildByName("rank_btn")!, "排行奖励", () =>
    api.dialog((stage, close) => rankRewards(stage, close, ctx.art, boss.bossId)));

  const sameBoss = (fresh: GuildBoss) => fresh.bossId === boss.bossId && int(fresh.state.ref_time) === int(boss.state.ref_time);
  function buy() {
    if (actions.count > 0) return api.notify("挑战次数为0时可购买");
    if (!actions.hp) return api.notify("Boss 已被击败");
    if (!boss.buyGold) return api.notify("今日购买次数已用完");
    if (ctx.player.vip < boss.buyVip) return api.notify("需达 VIP" + boss.buyVip + " 才可购买");
    if (ctx.player.gold < boss.buyGold) return api.notify("钻石不足");
    api.confirm("购买挑战次数", "消耗 " + numberText(boss.buyGold) + " 钻石购买 1 次挑战机会？", {
      cmd: 21312, body: { type: 1 }, verify: fresh => sameBoss(fresh) && fresh.buyIndex === boss.buyIndex &&
        fresh.buyGold === boss.buyGold && bossActions(fresh, ctx.player).count === 0,
    });
  }
  button(part(scene, "add_btn"), undefined, buy);
  button(part(scene, "challenge_btn"), undefined, () => {
    if (actions.canFight) return fight(boss);
    if (ctx.player.level < boss.minimumLevel) return api.notify("等级达到" + boss.minimumLevel + "级可挑战");
    buy();
  });
  button(part(scene, "mopup_btn"), undefined, () => {
    if (!actions.last) return api.notify("需要先挑战当前 Boss");
    if (!actions.canSweep) return buy();
    api.confirm("扫荡", "确定消耗 1 次挑战机会，按上次伤害 " + numberText(actions.last) + " 进行扫荡？", {
      cmd: 21317, body: { boss_id: boss.bossId },
      verify: fresh => sameBoss(fresh) && bossActions(fresh, ctx.player).canSweep && bossActions(fresh, ctx.player).last === actions.last,
    });
  });

  const buff = int(boss.state.buff_lev), token = itemCount(boss.buffItem) > 0;
  const buffName = part(scene, "buff_name");
  text(buffName, ctx.art.buffs[buff - 1] ?? "公会攻击加成未激活", 338, 26);
  const activate = await art(panel, "buff_activate_btn", COMMON, "common_1027", 420.04, 742.25, 88, 44, [17, 17, 29, 11]);
  activate.setScale(.9, .9, 1);
  buttonOutline(captionAt(activate, "label", buff > 0 ? "提升" : "激活", 44, 22, 82, 42, 24, WHITE));
  button(activate, undefined, () => {
    if (buff >= boss.buffMax) return api.notify("攻击加成已达最高等级");
    if (!token && ctx.player.gold < boss.buffGold) return api.notify("钻石不足");
    const cost = token ? "1 个" + itemName(items, boss.buffItem) : numberText(boss.buffGold) + " 钻石";
    api.confirm("公会攻击加成", "消耗 " + cost + " 提升全会攻击力？\n" + (ctx.art.buffs[buff] ?? ""), {
      cmd: 21305,
      verify: fresh => sameBoss(fresh) && int(fresh.state.buff_lev) === buff && fresh.buffGold === boss.buffGold &&
        fresh.buffItem === boss.buffItem && (itemCount(fresh.buffItem) > 0) === token,
    });
  });
  button(part(scene, "explain_btn"), undefined, () => api.confirm("公会副本",
    "挑战和扫荡消耗次数。扫荡按上次挑战的伤害结算，击杀和排行奖励通过邮件发放。"));
}

// The original damage ladder uses rank/rank_window.csb and the Lua-built RankItem.
export async function buildGuildBossRank(parent: Node, api: GuildPageApi, ranking: Msg, me: { name: string; faceId: number }) {
  const scene = await guildWindow(parent, "rank/rank_window", () => api.open("boss"));
  const panel = part(scene, "main_container"), mine = part(scene, "my_rank"), rankPanel = part(scene, "rank_panel");
  text(part(scene, "title_label"), "伤害排行", 210, 40);
  await image(part(scene, "top_bg"), "bg/rank/rank_2.webp", "", true);
  const places = rows(ranking.rank_list);
  await Promise.all([1, 2, 3].map(async (rank, i) => {
    const x = [359.5, 133.5, 593.5][i], person = places.find(row => int(row.rank) === rank);
    const medallion = await art(panel, "podium_" + rank, COMMON, "common_300" + rank, x, i ? 930 : 943);
    medallion.setScale(.7, .7, 1);
    if (person) await bossFace(panel, "podium_face_" + rank, int(person.face_id), x, 823, .85);
    buttonOutline(captionAt(panel, "podium_name", person ? str(person.name) : "虚位以待", x, 712 - (i ? 6 : 0), 180, 32, 23, WHITE));
  }));
  captionAt(rankPanel, "rank_header", "排名", 50, 475, 90, 36, 24, WHITE);
  captionAt(rankPanel, "name_header", "玩家名字", 230, 475, 165, 36, 24, WHITE);
  captionAt(rankPanel, "damage_header", "伤害", 505, 475, 155, 36, 24, WHITE);
  const region = at(panel, "rank_viewport", 45, 170, 640, 430, 0, 0), scroll = socialScroll(region);
  await Promise.all(places.map(async (person, i) => {
    const row = await art(scroll.content, "boss_rank_" + int(person.rank), COMMON, "common_1029", 315, -60 - i * 123, 630, 120, [10, 10, 14, 14]);
    const rank = int(person.rank);
    if (rank <= 3) {
      const medal = await art(row, "rank_medal", COMMON, "common_200" + rank, 50, 60);
      medal.setScale(.7, .7, 1);
    } else captionAt(row, "rank_number", String(rank), 50, 60, 74, 42, 30);
    await bossFace(row, "rank_face", int(person.face_id), 132, 60, .8);
    captionAt(row, "rank_role", str(person.name), 190, 60, 200, 44, 24, undefined, 0);
    captionAt(row, "rank_damage", numberText(int(person.all_dps)), 505, 60, 172, 44, 24);
  }));
  scroll.resize(places.length * 123);
  if (!places.length) {
    await looseArt(panel, "rank_empty_art", "bg/bigbg_3.webp", 359.5, 401);
    captionAt(panel, "rank_empty", "当前排行榜暂无数据", 359.5, 330, 310, 36, 26);
  }
  text(part(scene, "rank_id"), int(ranking.rank) ? str(ranking.rank) : "未上榜", 93, 48);
  await bossFace(mine, "my_avatar", me.faceId, 150, 60, .9);
  captionAt(mine, "my_name", me.name, 275, 56, 170, 38, 24);
  captionAt(mine, "my_damage", numberText(int(ranking.mydps)), 485, 50, 176, 38, 24);
}

export async function buildGuildBossResult(parent: Node, close: () => void, api: GuildPageApi, guildArt: GuildArt,
  reply: Msg, swept: boolean, roster: Hero[]) {
  const scene = await guildWindow(parent, "guildboss/guildboss_result_window", close, ["dps_list_btn"]);
  const [table, items] = await Promise.all([loadJson<PartnerTable>("tables/partners.json"), listItems()]);
  const panel = part(scene, "container"), title = part(scene, "title_container");
  const effect = "spine/fx/" + guildArt.resultEffect + "/action";
  if (hasFile(effect + ".json")) await spineNode(effect, "loop2", title);
  text(part(scene, "dps_value"), "总伤害：" + numberText(int(reply.all_dps)), 570, 34);
  captionAt(panel, "fight_text", (swept ? "扫荡结算" : "挑战结算") + " · " + str(reply.target_role_name), 360, 400, 500, 38, 24, WHITE);

  const damage = rows(reply.hurt_statistics).find(side => int(side.type) === 1);
  const hurts = rows(damage?.partner_hurts).map(row => ({
    hero: { partner_id: int(row.id), bid: int(row.bid), star: int(row.star), lev: int(row.lev), power: 0 },
    dps: int(row.dps),
  })).filter(({ hero }) => isH5GuildHero(table, hero)).sort((a, b) => b.dps - a.dps);
  const best = roster.find(hero => hero.partner_id === int(reply.best_partner)) ?? hurts[0]?.hero;
  const makeHero = heroCellMaker(table, panel.layer, undefined, true);
  const mount = (parent: Node, hero: Hero, x: number, y: number) => {
    const cell = makeHero(hero);
    parent.addChild(cell);
    place(cell, x, y);
  };
  part(scene, "Sprite_7").active = !!best && isH5GuildHero(table, best);
  if (best && isH5GuildHero(table, best)) mount(panel, best, 165, 223);
  await Promise.all(rows(reply.award_list).map((award, i) => {
    const id = int(award.bid), y = 251 - i * 50;
    captionAt(panel, "result_reward_name_" + i, "获得" + itemName(items, id) + "：", 266, y, 174, 36, 24, WHITE, 0);
    return amountAt(panel, "result_reward_" + i, items, [id, int(award.num)], 472, y, 42, WHITE);
  }));
  const details = part(scene, "harm_btn");
  details.active = hurts.length > 0;
  part(scene, "harm_lab").active = details.active;
  button(details, undefined, () => api.dialog(async (stage, leave) => {
    const rank = await guildWindow(stage, "guildboss/guildboss_result_dpsrank_window", () => {
      leave();
      api.dialog((host, dismiss) => buildGuildBossResult(host, dismiss, api, guildArt, reply, swept, roster));
    });
    await guildRows(part(rank, "list_container"), "guildboss/guildboss_result_dpsrank_item", hurts, 135, [4, 0], async (row, { hero, dps }, i) => {
      text(part(row, "rank_value"), i + 1, 82, 42);
      text(part(row, "role_name"), table.base[hero.bid]?.[0] ?? "", 230);
      text(part(row, "dps"), "伤害量：" + numberText(dps));
      gauge(part(row, "progress_bar"), dps, int(reply.all_dps));
      part(row, "best_img").active = i === 0;
      mount(row.root, hero, 145, 66);
    });
  }));
}

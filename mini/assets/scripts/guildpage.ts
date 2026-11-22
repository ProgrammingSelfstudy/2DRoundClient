import { BlockInputEvents, Color, HorizontalTextAlignment, Node } from "cc";
import { H, W } from "./design";
import { uiNode, uiScroll } from "./moduleui";
import type { Msg } from "./shared/proto/codec";
import {
  bossActions, careers, donationState, guildForm, int, joinOffer, manager, memberActions, numberText, postName, rows, str,
  type Amount, type GuildBoss, type GuildIdentity, type GuildRules, type GuildSkills, type Player,
} from "./guildmodel";
import { guildBox, guildButton, guildCream, guildDark, guildGold, guildInk, guildInput, guildMuted, guildText, type GuildChoice } from "./guildwidgets";

export type GuildSection = "browse" | "create" | "members" | "applications" | "settings" | "donate" | "skills" | "boss" | "rank";
export interface GuildPageData {
  list?: Msg;
  info?: Msg;
  people?: Msg[];
  donation?: Msg;
  skills?: GuildSkills;
  boss?: GuildBoss;
  ranking?: Msg;
}
export interface GuildAction {
  cmd: number;
  body?: Msg;
  verify?: (boss: GuildBoss) => boolean;
}
interface Callbacks {
  show(section: GuildSection): void;
  refresh(): void;
  search(name: string, page: number): void;
  career(id: number): void;
  act(action: GuildAction): void;
  dialog(title: string, body: string, options?: GuildChoice[]): void;
  fight(boss: GuildBoss): void;
  itemCount(id: number): number;
}

const PALE = new Color(234, 218, 181);
const LINE = new Color(190, 160, 109);
const CENTER = HorizontalTextAlignment.CENTER;
const AMOUNT_NAMES: Record<number, string> = { 1: "贝里", 3: "钻石", 10: "贡献", 16: "公会经验" };
export const amountText = (amounts: Amount[]) => amounts.map(([id, value]) => `${numberText(value)} ${AMOUNT_NAMES[id] ?? `道具 ${id}`}`).join(" · ");

export function buildGuildPage(parent: Node, api: Callbacks) {
  const root = uiNode(parent, "guild_page", 0, 0, W, H);
  const backdrop = guildBox(root, "backdrop", 0, 0, W * 4, H * 4, guildDark);
  backdrop.addComponent(BlockInputEvents);
  guildBox(root, "heading", 0, 455, 670, 152, new Color(34, 67, 67), 14);
  guildBox(root, "board", 0, -68, 670, 898, guildCream, 14, guildGold);
  const title = guildText(root, "title", "公会", -81, 487, 446, 60, 43, guildCream);
  const subtitle = guildText(root, "subtitle", "", -22, 429, 564, 40, 24, guildGold);
  const controls = uiNode(root, "tabs", 0, 371, 634, 70);
  const viewport = uiNode(root, "content", 0, -54, 622, 764);
  const scroll = uiScroll(viewport);
  const status = guildText(root, "status", "", 0, -472, 608, 63, 24, guildMuted, CENTER);
  guildButton(root, "刷新", 244, 491, 130, 60, api.refresh);
  root.active = false;

  const center = 311;
  let top = 0;
  const text = (title: string, size = 27, height = 54, color = guildInk) => {
    guildText(scroll.content, title, title, center, top - height / 2, 606, height, size, color);
    top -= height;
  };
  const space = (height: number) => { top -= height; };
  function rule() {
    guildBox(scroll.content, "rule", center, top - 2, 610, 2, LINE);
    space(8);
  }
  const tap = (fn: () => void) => () => { if (scroll.moved() < 18) fn(); };
  function buttons(items: { label: string; choose?: () => void; style?: "primary" | "danger" | "active" }[]) {
    const width = 610 / items.length;
    items.forEach((item, index) => guildButton(scroll.content, item.label, 6 + width * (index + 0.5), top - 34, width - 9, 64, item.choose && tap(item.choose), item.style));
    space(82);
  }
  function row(title: string, details: string, label?: string, choose?: () => void) {
    const width = label ? 438 : 606;
    guildText(scroll.content, "name", title, 7 + width / 2, top - 28, width, 48, 31);
    guildText(scroll.content, "details", details, 7 + width / 2, top - 69, width, 49, 24, guildMuted);
    if (label) guildButton(scroll.content, label, 533, top - 47, 172, 65, choose && tap(choose), "primary");
    space(99);
    rule();
  }
  function meter(value: number, maximum: number, caption: string) {
    text(caption, 25, 48, guildMuted);
    guildBox(scroll.content, "meter", center, top - 10, 606, 20, PALE, 8);
    const fill = 606 * Math.min(1, Math.max(0, value / Math.max(1, maximum)));
    if (fill > 0) guildBox(scroll.content, "progress", 8 + fill / 2, top - 10, fill, 20, new Color(43, 122, 100), 8);
    space(41);
  }
  function field(label: string, value: string, placeholder: string, limit: number) {
    text(label, 25, 45);
    const input = guildInput(scroll.content, label, value, placeholder, center, top - 34, 607, limit);
    space(77);
    return input;
  }
  const act = (cmd: number, body?: Msg) => api.act({ cmd, body });
  const ask = (title: string, body: string, label: string, choose: () => void, danger = false) =>
    api.dialog(title, body, [{ label, choose, danger }]);
  const checked = (work: () => void) => {
    try { work(); } catch (e) { status.string = (e as Error).message; }
  };

  function browse(list: Msg, search: string, identity: GuildIdentity, player: Player, rules: GuildRules) {
    const input = guildInput(scroll.content, "查找公会", search, "输入公会名称", 224, -41, 434, 24);
    guildButton(scroll.content, "搜索", 534, -41, 172, 63, tap(() => api.search(input.string.trim(), 1)), "primary");
    space(86);
    const cooldown = identity.quitTime + rules.joinCooldownHours * 3600 > Date.now() / 1000;
    if (cooldown) text(`退出公会后 ${rules.joinCooldownHours} 小时内无法加入新公会`, 25, 62, guildMuted);
    const available = rows(list.guilds);
    if (!available.length) text(search ? "没有找到符合条件的公会" : "当前还没有公会", 28, 95);
    for (const guild of available) {
      const offer = joinOffer(guild, player, rules.minimumLevel, cooldown);
      const join = () => {
        const send = () => act(13503, { gid: int(guild.gid), gsrv_id: str(guild.gsrv_id), type: offer.type });
        if (offer.type === 1 && int(guild.apply_type) === 0) ask("加入公会", `加入「${str(guild.name)}」？`, "确认加入", send);
        else send();
      };
      const minimum = Math.max(rules.minimumLevel, int(guild.apply_lev));
      const threshold = int(guild.apply_power) ? ` · 战力 ${numberText(int(guild.apply_power))}` : "";
      row(`${str(guild.name)}  Lv.${int(guild.lev)}`,
        `${int(guild.members_num)}/${int(guild.members_max)} 人　会长 ${str(guild.leader_name)}\n入会 ${minimum} 级${threshold}`,
        offer.blocked || offer.label, offer.blocked ? undefined : join);
    }
    const page = Math.max(1, int(list.page)), last = Math.max(1, int(list.page_total));
    if (page > 1 || last > 1) {
      buttons([
        { label: "上一页", choose: page > 1 ? () => api.search(search, page - 1) : undefined },
        { label: `${page} / ${last}` },
        { label: "下一页", choose: page < last ? () => api.search(search, page + 1) : undefined },
      ]);
    }
  }

  function guildSettings(player: Player, rules: GuildRules, info?: Msg) {
    const name = info ? undefined : field("公会名称", "", "2–6 个汉字、字母或数字", 12);
    const sign = field("公会宣言", str(info?.sign), "最多 60 字", 120);
    if (info) buttons([{ label: "保存宣言", choose: () => checked(() => {
      act(13521, { sign: guildForm("", sign.string, false, "1", "0").sign });
    }) }]);
    let review = int(info?.apply_type) !== 0;
    const method = guildButton(scroll.content, review ? "加入方式　审批加入" : "加入方式　直接加入", center, top - 34, 607, 64, tap(() => {
      review = !review;
      method.string = review ? "加入方式　审批加入" : "加入方式　直接加入";
    }));
    space(82);
    const level = field("最低等级", str(info?.apply_lev ?? 1), "1–200", 3);
    const power = field("最低战力", str(info?.apply_power ?? 0), "0 表示不限", 10);
    const settings = () => guildForm(name?.string ?? "", info ? "" : sign.string, review, level.string, power.string);
    if (info) {
      buttons([{ label: "保存入会条件", style: "primary", choose: () => checked(() => {
        const { apply_type, apply_lev, apply_power } = settings();
        act(13522, { apply_type, apply_lev, apply_power });
      }) }]);
      return;
    }
    const requirement = player.level < rules.minimumLevel ? `需达到 ${rules.minimumLevel} 级`
      : player.vip < rules.creationVip ? `需达到 VIP${rules.creationVip}` : player.gold < rules.creationGold ? "钻石不足" : "";
    text(`创建条件　${rules.minimumLevel} 级 · VIP${rules.creationVip} · ${numberText(rules.creationGold)} 钻石`, 25, 48, guildMuted);
    buttons([{ label: requirement || "创建公会", style: "primary", choose: requirement ? undefined : () => checked(() => {
      const body = settings();
      if (!body.name) throw new Error("请输入公会名称");
      ask("创建公会", `消耗 ${numberText(rules.creationGold)} 钻石创建「${body.name}」？`, "确认创建", () => act(13500, body));
    }) }]);
  }

  function memberControls(section: GuildSection, identity: GuildIdentity) {
    if (!manager(identity.post)) return;
    buttons(([
      ["members", "成员"], ["applications", "申请"], ["settings", "设置"],
    ] as const).map(([id, label]) => ({ label, choose: () => api.show(id), style: section === id ? "active" : undefined })));
  }
  function members(info: Msg, people: Msg[], identity: GuildIdentity, rules: GuildRules) {
    text(`Lv.${int(info.lev)}   ${int(info.members_num)} / ${int(info.members_max)} 人   公会经验 ${numberText(int(info.exp))}`, 31, 61);
    if (str(info.sign)) text(str(info.sign), 26, 88, guildMuted);
    rule();
    for (const person of people) {
      const name = str(person.name), post = int(person.post);
      const isSelf = int(person.rid) === identity.rid;
      const actions = memberActions(identity.post, post, isSelf);
      const target = { rid: int(person.rid), srv_id: str(person.srv_id) };
      const options: GuildChoice[] = [];
      if (actions.promote) options.push({ label: "任命副会长", choose: () => act(13520, { ...target, position: 2 }) });
      if (actions.demote) options.push({ label: "免去副会长", choose: () => act(13520, { ...target, position: 3 }) });
      if (actions.transfer) options.push({ label: "转让会长", choose: () => ask("转让会长",
        `公会创建满 ${rules.transferHours} 小时后可转让。确认将会长移交给「${name}」？`, "确认转让", () => act(13520, { ...target, position: 1 }), true) });
      if (actions.kick) options.push({ label: "移出公会", danger: true, choose: () => ask("移出成员", `移出「${name}」？`, "确认移出", () => act(13513, target), true) });
      const details = `${postName(post)} · Lv.${int(person.lev)} · ${int(person.online) ? "在线" : "离线"}\n战力 ${numberText(int(person.power))}　累计捐献 ${numberText(int(person.donate))}`;
      row(isSelf ? `${name}（我）` : name, details, options.length ? "管理" : undefined, () => api.dialog(name, details, options));
    }
  }
  function applicants(people: Msg[]) {
    if (!people.length) text("当前没有待审申请", 28, 95);
    for (const applicant of people) {
      const name = str(applicant.name);
      const target = { rid: int(applicant.rid), srv_id: str(applicant.srv_id) };
      const details = `Lv.${int(applicant.lev)} · 战力 ${numberText(int(applicant.power))}`;
      row(name, details, "处理", () => api.dialog(name, details, [
        { label: "同意加入", choose: () => act(13505, { ...target, type: 1 }) },
        { label: "拒绝申请", choose: () => act(13505, { ...target, type: 2 }) },
      ]));
    }
  }
  function donate(data: Msg, rules: GuildRules, player: Player) {
    const exp = int(data.donate_exp);
    meter(exp, rules.dayExpMax, `今日公会捐献经验  ${numberText(exp)} / ${numberText(rules.dayExpMax)}`);
    const { donated } = donationState(data, 0, 0);
    for (const offer of rules.donations) {
      const price = amountText(offer.cost);
      const blocked = donated ? "今日已捐" : offer.cost.some(([id, count]) => (id === 1 ? player.coin : player.gold) < count) ? "余额不足" : "";
      row(offer.name, `${price}\n获得 ${amountText(offer.rewards)}`, blocked || "捐献", blocked ? undefined :
        () => ask(offer.name, `消耗 ${price}，获得 ${amountText(offer.rewards)}？`, "确认捐献", () => act(13524, { type: offer.id })));
    }
    text("捐献宝箱", 31, 65);
    for (const box of rules.boxes) {
      const state = donationState(data, box.threshold, box.id);
      row(`公会经验达到 ${numberText(box.threshold)}`, amountText(box.rewards),
        state.claimed ? "已领取" : state.canClaim ? "领取" : "未达成", state.canClaim ? () => act(13574, { box_id: box.id }) : undefined);
    }
  }
  function skills(data: GuildSkills, player: Player) {
    buttons(careers.map(([id, name]) => ({ label: name, choose: () => api.career(id), style: data.career === id ? "active" : undefined })));
    text(`第 ${data.group} / ${data.groups} 重天　已激活 ${data.level} 项`, 32, 68);
    const next = data.skills.find(item => !item.active);
    for (const step of data.skills) {
      const increase = step.attribute === "speed" ? `+${step.increment}` : `+${step.increment / 10}%`;
      const cost = amountText(step.cost);
      const sufficient = step.cost.every(([id, count]) => (id === 1 ? player.coin : player.contribution) >= count);
      const activated = step.active ? "已激活" : step !== next ? "待解锁" : data.guildLevel < step.level ? `公会 ${step.level} 级` : sufficient ? "激活" : "材料不足";
      const choose = activated === "激活" ? () => ask(step.name, `消耗 ${cost}，激活 ${step.name} ${increase}？`, "确认激活", () => act(23701, { skill_id: step.id })) : undefined;
      row(`${step.name}  ${increase}`, step.active ? "本职业英雄生效" : cost, activated, choose);
    }
    if (data.level) buttons([{ label: "重置本职业技能", choose: () => ask("重置公会技能",
      `消耗 ${data.resetGold} 钻石，返还 ${amountText(data.resetRefund)}。`, "确认重置", () => act(23705, { career: data.career }), true) }]);
  }
  function boss(data: GuildBoss, player: Player) {
    const actions = bossActions(data, player);
    text(`第 ${data.chapter} 章　${data.name}`, 39, 80);
    const percent = (actions.hp / Math.max(1, data.maxHp) * 100).toFixed(1);
    meter(actions.hp, data.maxHp, data.hpScaled ? `剩余生命  ${percent}%` : `剩余生命  ${numberText(actions.hp)} / ${numberText(data.maxHp)}`);
    text(`剩余 ${actions.count} 次挑战　上次伤害 ${numberText(actions.last)}`, 27, 60);
    const buffLevel = int(data.state.buff_lev);
    text(`公会攻击增幅  Lv.${buffLevel} / ${data.buffMax}`, 26, 48, guildMuted);
    row("挑战奖励", amountText(data.challengeRewards));
    row("首杀奖励", amountText(data.killRewards));
    if (!actions.hp) text("Boss 已被击败，次日开放下一章", 25, 51, guildMuted);
    else if (player.level < data.minimumLevel) text(`达到 ${data.minimumLevel} 级可挑战`, 25, 51, guildMuted);
    buttons([
      { label: "挑战", style: "primary", choose: actions.canFight ? () => api.fight(data) : undefined },
      { label: "扫荡", choose: actions.canSweep ? () => ask("扫荡公会 Boss", "消耗 1 次挑战机会，结算上次挑战的伤害。", "确认扫荡", () => act(21317, { boss_id: data.bossId })) : undefined },
      { label: "伤害排行", choose: () => api.show("rank") },
    ]);
    if (actions.count === 0 && actions.hp > 0) {
      const title = !data.buyGold ? "今日购买次数已用完" : player.vip < data.buyVip ? `需要 VIP${data.buyVip}` : `购买 1 次 · ${data.buyGold} 钻石`;
      buttons([{ label: title, choose: actions.canBuy ? () => ask("购买挑战次数",
        `消耗 ${data.buyGold} 钻石购买 1 次挑战机会？`, "确认购买", () => api.act({
          cmd: 21312, body: { type: 1 }, verify: fresh => fresh.buyIndex === data.buyIndex && fresh.buyGold === data.buyGold && int(fresh.state.ref_time) === int(data.state.ref_time),
        })) : undefined }]);
    }
    if (actions.hp > 0 && buffLevel < data.buffMax) {
      const item = api.itemCount(data.buffItem) > 0;
      const price = item ? "1 个增幅道具" : `${data.buffGold} 钻石`;
      buttons([{ label: `激活增幅 · ${price}`, choose: item || player.gold >= data.buffGold ? () => ask("激活攻击增幅",
        `消耗 ${price} 提升全会攻击力，持续到今日结束？`, "确认激活", () => api.act({
          cmd: 21305, verify: fresh => int(fresh.state.buff_lev) === buffLevel && (api.itemCount(fresh.buffItem) > 0) === item,
        })) : undefined }]);
    }
  }
  function rank(data: GuildBoss, reply: Msg) {
    buttons([{ label: "返回挑战", choose: () => api.show("boss") }]);
    text(`${data.name}　今日伤害榜`, 34, 69);
    text(int(reply.rank) ? `我的名次 ${int(reply.rank)}　伤害 ${numberText(int(reply.mydps))}` : "我的名次　未上榜", 25, 50, guildMuted);
    const ranking = rows(reply.rank_list);
    if (!ranking.length) text("暂无达到上榜条件的记录", 27, 93);
    for (const record of ranking) row(`${int(record.rank)}. ${str(record.name)}`, `累计伤害 ${numberText(int(record.all_dps))}`);
  }

  return {
    root,
    message(text: string) { status.string = text; },
    render(section: GuildSection, id: GuildIdentity, player: Player, rules: GuildRules | undefined,
      data: GuildPageData, search: string, loading: boolean, message = "") {
      title.string = id.guildId ? id.name || "我的公会" : "公会";
      subtitle.string = id.guildId
        ? `${postName(id.post)}   ·   贝里 ${numberText(player.coin)}   ·   贡献 ${numberText(player.contribution)}   ·   钻石 ${numberText(player.gold)}`
        : `船长 Lv.${player.level}   ·   VIP${player.vip}   ·   钻石 ${numberText(player.gold)}`;
      for (const tab of controls.children.slice()) tab.destroy();
      const tabs: [GuildSection, string][] = id.guildId
        ? [["members", "公会成员"], ["donate", "捐献"], ["skills", "公会技能"], ["boss", "公会 Boss"]]
        : [["browse", "公会列表"], ["create", "创建公会"]];
      const active = section === "settings" || section === "applications" ? "members" : section === "rank" ? "boss" : section;
      const width = 633 / tabs.length;
      tabs.forEach(([key, label], index) => guildButton(controls, label, width * (index + 0.5) - 316.5, 0,
        width - 8, 64, () => api.show(key), key === active ? "active" : "secondary"));
      scroll.clear();
      top = -10;
      status.string = message || (loading ? "正在读取公会数据…" : "");
      if (loading || !rules) return;

      if (section === "browse" && data.list) browse(data.list, search, id, player, rules);
      if (section === "create") guildSettings(player, rules);
      if (section === "members" || section === "applications" || section === "settings") memberControls(section, id);
      if (section === "members" && data.info) {
        members(data.info, data.people ?? [], id, rules);
        const leader = id.post === 1;
        const label = leader ? "解散公会" : "退出公会";
        buttons([{ label, style: "danger", choose: () => ask(label, leader
          ? `解散「${id.name}」将移除全部成员和公会进度。确认解散？`
          : `退出后 ${rules.joinCooldownHours} 小时内无法加入新公会。确认退出？`,
        leader ? "确认解散" : "确认退出", () => act(leader ? 13516 : 13514), true) }]);
      }
      if (section === "applications" && data.people) applicants(data.people);
      if (section === "settings" && data.info) guildSettings(player, rules, data.info);
      if (section === "donate" && data.donation) donate(data.donation, rules, player);
      if (section === "skills" && data.skills) skills(data.skills, player);
      if (section === "boss" && data.boss) boss(data.boss, player);
      if (section === "rank" && data.boss && data.ranking) rank(data.boss, data.ranking);
      scroll.resize(-top + 15);
    },
  };
}

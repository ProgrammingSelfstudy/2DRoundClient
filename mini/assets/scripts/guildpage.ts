import { Color, Mask, Node } from "cc";
import { canvasButton } from "./canvasui";
import { hasFile } from "./cdn";
import { itemIcon, place, sizeOf } from "./inventorydialog";
import { GREEN, plainText, WHITE } from "./moduleui";
import { art, at, outline, playerHead, socialScroll, TAB_OUTLINE, TAB_YELLOW } from "./socialstyle";
import { spineNode } from "./spine";
import type { Msg } from "./shared/proto/codec";
import { donationState, guildForm, int, joinOffer, manager, memberActions, postName, rows, str,
  type GuildAction, type GuildArt, type GuildIdentity, type GuildRules, type GuildSection, type Player } from "./guildmodel";
import { amountAt, button, buttonOutline, captionAt, COMMON, fitGuildBackdrop, gauge, GUILD, guildInput, guildLayout, guildRows, guildShell,
  guildWindow, image, listItems, looseArt, part, rewardText, text, viewport, type GuildDialogs } from "./guildwidgets";
import type { Built } from "./ui";
import { dragScroll } from "./widgets";
import { numberText } from "./money";
import { H, W } from "./design";

export interface GuildPageApi extends GuildDialogs {
  open(section: GuildSection): void;
  redbags(): void;
  act(action: GuildAction): void;
  notify(message: string): void;
}

export interface GuildContext {
  identity: GuildIdentity;
  player: Player;
  rules: GuildRules;
  art: GuildArt;
}

const ENTRY = [["browse", "公会列表"], ["create", "创建公会"], ["search", "查找公会"]] as const;
export type GuildEntry = (typeof ENTRY)[number][0];
const BUTTON_INK = new Color(255, 248, 202);

function selectConditions(scene: Built, rules: GuildRules, initial: Msg = {}) {
  let method = int(initial.apply_type), level = int(initial.apply_lev) || 1, power = int(initial.apply_power);
  function bind(prefix: string, title: string, value: string, choices: number[], initial: number,
    changed: (value: number) => void, display: (value: number) => string) {
    const values = Array.from(new Set([...choices, initial])).sort((a, b) => a - b);
    let index = values.indexOf(initial);
    const label = part(scene, value);
    const draw = () => text(label, display(values[index]), 230, 32);
    button(part(scene, prefix + "_left" + title), undefined, () => {
      index = Math.max(0, index - 1); changed(values[index]); draw();
    });
    button(part(scene, prefix + "_right" + title), undefined, () => {
      index = Math.min(values.length - 1, index + 1); changed(values[index]); draw();
    });
    draw();
  }
  bind("set", "", "set_value", [0, 1, 2], method, value => { method = value; }, value => ["无需验证", "需要验证", "停止招募"][value]);
  bind("condition", "", "condition_value", [1, 10, 20, 30, 40, 50, 60], level, value => { level = value; }, value => value + "级");
  bind("condition", "_2", "condition_value_2", rules.powerChoices ?? [0], power, value => { power = value; }, numberText);
  text(part(scene, "condition_title_2"), "战力要求：");
  return () => ({ apply_type: method, apply_lev: level, apply_power: power });
}

async function createGuild(scene: Built, ctx: GuildContext, api: GuildPageApi) {
  const { player, rules } = ctx;
  const panel = part(scene, "container"), submit = part(scene, "create_btn");
  const title = part(scene, "Sprite_4");
  title.setPosition(title.position.x, title.position.y - 10, 0); // GuildCreatePanel.ctor
  const [name, sign, items] = await Promise.all([
    guildInput(panel, "guild_name_input", 185, 554, 403, 50, 12, "请输入公会名字"),
    guildInput(panel, "guild_sign_input", 185, 471, 403, 146, 120, "请输入公会宣言内容", "", true),
    listItems(),
  ]);
  const conditions = selectConditions(scene, rules);
  if (hasFile(itemIcon(items, 3))) await looseArt(submit, "creation_gold", itemIcon(items, 3), 27, 32, 32, 32);
  const cost = (rules.creationGold ? numberText(rules.creationGold) + " " : "") + "创建公会";
  buttonOutline(captionAt(submit, "label", cost, 133, 32, 192, 40, 24, WHITE));
  text(part(scene, "name_desc"), "长度限制：2–6 个字符");
  const requirement = player.level < rules.minimumLevel ? "等级达到" + rules.minimumLevel + "级才可创建公会"
    : player.vip < rules.creationVip ? "需达VIP" + rules.creationVip + "才可创建公会" : "";
  text(part(scene, "desc_vip"), requirement);
  button(submit, undefined, () => {
    if (requirement) return api.notify(requirement);
    if (player.gold < rules.creationGold) return api.notify("钻石不足");
    try {
      const policy = conditions();
      const body = guildForm(name.string, sign.string, policy.apply_type, String(policy.apply_lev), String(policy.apply_power));
      if (!body.name) return api.notify("请输入公会名字");
      api.confirm("创建公会", "消耗 " + numberText(rules.creationGold) + " 钻石创建「" + body.name + "」？", { cmd: 13500, body });
    } catch (error) { api.notify((error as Error).message); }
  });
}

interface GuildListView {
  list?: Msg;
  keyword: string;
  onlyOpen: boolean;
  offset: number;
  search(name: string): void;
  filter(): void;
  more(offset: number): void;
}

async function guildList(view: Node, ctx: GuildContext, api: GuildPageApi, state: GuildListView, searching: boolean) {
  const guilds = rows(state.list?.guilds).filter(guild => searching || !state.onlyOpen || int(guild.members_num) < int(guild.members_max));
  const cooldown = ctx.identity.quitTime > 0 && Date.now() / 1000 < ctx.identity.quitTime + ctx.rules.joinCooldownHours * 3600;
  const stride = searching ? 131 : 140;
  const scroll = await guildRows(view, "guild/guild_list_item", guilds, stride, [4, 0], async (scene, guild, _, tapped) => {
    const name = str(guild.name);
    scene.root.name = "guild_" + int(guild.gid);
    text(part(scene, "guild_name"), name, 153);
    text(part(scene, "guild_lev"), "(" + int(guild.lev) + "级)");
    text(part(scene, "leader_value"), "会长：" + str(guild.leader_name), 282);
    text(part(scene, "member_value"), int(guild.members_num) + "/" + int(guild.members_max));
    text(part(scene, "limit_level"), "等级：" + int(guild.apply_lev) + "级", 140);
    text(part(scene, "limit_power"), "战力：" + numberText(int(guild.apply_power)), 140);
    const offer = joinOffer(guild, ctx.player, ctx.rules.minimumLevel, cooldown);
    const request = part(scene, "request_btn");
    text(part(scene, "condition_desc"), offer.blocked, 150);
    const frame = offer.type === 2 ? "common_1098" : offer.blocked ? "common_1027" : "common_1018";
    await image(request, frame, COMMON);
    text(request.getChildByName("label")!, offer.type === 2 ? "撤回" : offer.label, 101, 32);
    button(request, undefined, tapped(() => {
      if (offer.blocked) return api.notify(offer.blocked);
      api.act({ cmd: 13503, body: { gid: int(guild.gid), gsrv_id: str(guild.gsrv_id), type: offer.type } });
    }));
  });
  scroll.scrollTo(state.offset);
  if (int(state.list?.page) >= int(state.list?.page_total)) return;
  const length = guilds.length ? (guilds.length - 1) * stride + 134 : 0;
  const loadMore = () => {
    if (scroll.offset() + sizeOf(view).height >= length - 2) state.more(scroll.offset());
  };
  view.on(Node.EventType.TOUCH_END, loadMore, undefined, true);
  view.on(Node.EventType.MOUSE_WHEEL, loadMore);
}

export async function buildGuildEntry(parent: Node, section: GuildEntry, ctx: GuildContext, api: GuildPageApi, state: GuildListView) {
  const shell = await guildWindow(parent, "common/common_window_tab", () => {}, ["close_btn"], true);
  const bg = part(shell, "background");
  await image(bg, "bg/bigbg_2.webp");
  fitGuildBackdrop(shell.root, bg);
  text(part(shell, "win_title"), ENTRY.find(([key]) => key === section)![1], 280, 40);
  ENTRY.forEach(([key, title], index) => {
    const tab = part(shell, "tab_btn_" + (index + 1));
    const label = text(tab.getChildByName("title")!, title, 157, 35);
    label.color = key === section ? Color.WHITE : TAB_YELLOW;
    outline(label, TAB_OUTLINE);
    tab.getChildByName("select_bg")!.active = key === section;
    button(tab, undefined, () => api.open(key));
  });
  part(shell, "tab_btn_4").active = false;
  const body = part(shell, "container");
  if (section === "create") {
    await createGuild(await guildLayout(body, "guild/guild_create_panel"), ctx, api);
    return;
  }
  if (section === "browse") {
    const scene = await guildLayout(body, "guild/guild_list_panel");
    const check = part(scene, "checkbox");
    check.setScale(.8, .8, 1);
    await image(check, "common_1044", COMMON);
    if (state.onlyOpen) await art(check, "checked", COMMON, "common_1043", 23.5, 23.5);
    button(check, undefined, state.filter);
    await guildList(viewport(part(scene, "background"), 5), ctx, api, state, false);
    const hasGuild = rows(state.list?.guilds).some(guild => !state.onlyOpen || int(guild.members_num) < int(guild.members_max));
    part(scene, "empty_tips").active = !hasGuild;
    text(part(scene, "desc"), "暂无任何公会信息");
    return;
  }
  const scene = await guildLayout(body, "guild/guild_search_panel");
  const search = part(scene, "search_container"), list = part(scene, "list_container"), empty = part(scene, "notice_container");
  search.active = !state.keyword;
  list.active = !!state.keyword && rows(state.list?.guilds).length > 0;
  empty.active = !!state.keyword && !list.active;
  if (state.keyword) {
    const paper = sizeOf(part(scene, "background"));
    paper.setContentSize(paper.width, sizeOf(list).height);
  }
  const input = await guildInput(search, "guild_search_input", 147.5, 113, 327, 50, 24, "请输入需要查找的内容");
  button(part(scene, "search_btn"), undefined, () => {
    const keyword = input.string.trim();
    if (keyword) state.search(keyword);
    else api.notify("请输入完整的公会名");
  });
  button(part(scene, "return_btn"), undefined, () => state.search(""));
  button(part(scene, "notice_btn"), undefined, () => state.search(""));
  if (list.active) await guildList(list, ctx, api, state, true);
}

export async function buildGuildHome(parent: Node, ctx: GuildContext, api: GuildPageApi, info: Msg) {
  const scene = await guildWindow(parent, "guild/guild_new_main_window", () => {}, ["rank_btn"], true);
  const backdrop = part(scene, "bg");
  await image(backdrop, "bg/guild/guild_bg_1.webp", "", true);
  const drag = dragScroll(backdrop, backdrop, "x");
  const top = part(scene, "top_bg"), bottom = part(scene, "bottom_bg");
  fitGuildBackdrop(scene.root, backdrop, (scale, extraY) => {
    const reach = Math.max(0, (sizeOf(backdrop).width * scale - W) / 2);
    drag.range(W / 2 - reach, W / 2 + reach);
    backdrop.setPosition(Math.max(W / 2 - reach, Math.min(W / 2 + reach, backdrop.position.x)), H / 2, 0);
    place(top, W / 2, H + extraY);
    place(bottom, W / 2, -extraY);
  });
  const panel = part(scene, "info_panel"), arrow = part(scene, "arrow_img"), mask = part(scene, "mask_panel");
  // Align the mask's left edge to the design area so the expanded panel is fully visible.
  mask.setPosition(0, mask.position.y, 0);
  mask.addComponent(Mask).type = Mask.Type.GRAPHICS_RECT;
  place(panel, 0, 100);
  mask.active = panel.active = true;
  arrow.setScale(1, -1, 1);
  button(part(scene, "guild_panel"), undefined, () => {
    panel.active = !panel.active;
    arrow.setScale(1, panel.active ? -1 : 1, 1);
  });
  text(part(scene, "guild_name_value"), str(info.name), 195);
  text(part(scene, "guild_leader_title"), "会长：");
  text(part(scene, "guild_leader_value"), str(info.leader_name), 152);
  text(part(scene, "guild_lev_value"), "Lv." + int(info.lev), 66);
  text(part(scene, "guild_sign_value"), str(info.sign), 250, 126);
  const next = ctx.art.levels[int(info.lev) - 1]?.exp;
  text(part(scene, "progress_num"), next ? int(info.exp) + "/" + next : "满级", 185);
  gauge(part(scene, "progress"), next ? int(info.exp) : 1, next || 1);
  button(part(scene, "check_member_btn"), "公会管理", () => api.open("members"));
  button(part(scene, "notice_btn"), "公会日志", () => api.open("notice"));
  canvasButton(bottom, "guild_redbags", "公会红包", 204, 146, 148, 48, api.redbags);
  const edit = part(scene, "sign_btn"), rename = part(scene, "change_name_btn");
  edit.active = manager(ctx.identity.post);
  rename.active = ctx.identity.post === 1;
  button(edit, undefined, () => api.dialog((stage, close) => editGuildText(stage, close, ctx, info, api, false)));
  button(rename, undefined, () => api.dialog((stage, close) => editGuildText(stage, close, ctx, info, api, true)));
  for (const [id, target] of [[2, "skills"], [4, "boss"], [8, "donate"]] as const) {
    const icon = ctx.art.scene[id];
    const [x, y] = icon.pos[0], [dx, dy] = icon.offset_pos;
    const hit = at(backdrop, "guild_icon_" + id, x + dx, y + dy, 183, 180);
    await art(hit, "entrance", GUILD, "guild_icon_" + icon.icon, 91.5 - dx, 90 - dy);
    await art(hit, "name_plate", GUILD, "guild_1028", 91.5 - dx, 73 - dy, 74, 22, [18, 8, 18, 5]);
    buttonOutline(captionAt(hit, "label", icon.name, 91.5 - dx, 73 - dy, 94, 24, 18, BUTTON_INK));
    button(hit, undefined, () => { if (drag.moved() < 12) api.open(target); });
  }
}

async function editGuildText(parent: Node, close: () => void, ctx: GuildContext, info: Msg, api: GuildPageApi, rename: boolean) {
  const scene = await guildWindow(parent, rename ? "guild/guild_change_name_window" : "guild/guild_change_sign_window", close);
  const panel = part(scene, "container");
  const input = rename
    ? await guildInput(panel, "guild_name_input", 220, 232, 307, 50, 12, "公会名字最多六个字", str(info.name))
    : await guildInput(panel, "guild_sign_input", 174, 271, 390, 130, 120, "请输入公会宣言内容", str(info.sign), true);
  if (rename) {
    await image(part(scene, "item_img"), itemIcon(await listItems(), 3), "", true);
    text(part(scene, "cost_value"), numberText(ctx.art.renameGold));
  }
  button(part(scene, "confirm_btn"), undefined, () => {
    try {
      const form = guildForm(rename ? input.string : "", rename ? "" : input.string, false, "1", "0");
      if (rename && !form.name) return api.notify("请输入公会名字");
      close();
      api.act(rename ? { cmd: 13568, body: { name: form.name } } : { cmd: 13521, body: { sign: form.sign } });
    } catch (error) { api.notify((error as Error).message); }
  });
}

async function recruit(parent: Node, close: () => void, ctx: GuildContext, api: GuildPageApi, info: Msg) {
  const scene = await guildWindow(parent, "guild/guild_apply_set_window", close, ["recruit_btn"]);
  const settings = selectConditions(scene, ctx.rules, info);
  button(part(scene, "confirm_btn"), undefined, () => { close(); api.act({ cmd: 13522, body: settings() }); });
}

async function memberMenu(parent: Node, close: () => void, ctx: GuildContext, api: GuildPageApi, person: Msg) {
  const scene = await guildWindow(parent, "guild/guild_operation_post_window", close);
  const actions = memberActions(ctx.identity.post, int(person.post), int(person.rid) === ctx.identity.rid);
  const name = str(person.name);
  const target = { rid: int(person.rid), srv_id: str(person.srv_id) };
  text(part(scene, "notice"), "你要对【" + name + "】执行的操作是", 554);
  part(scene, "setleader_btn").active = actions.transfer;
  part(scene, "setmember_btn").active = actions.promote || actions.demote;
  part(scene, "kickout_btn").active = actions.kick;
  button(part(scene, "setleader_btn"), "转让会长", () => {
    close();
    api.confirm("转让会长", "公会创建满 " + ctx.rules.transferHours + " 小时后可转让。确认移交给「" + name + "」？",
      { cmd: 13520, body: { ...target, position: 1 } });
  });
  button(part(scene, "setmember_btn"), actions.demote ? "卸任副会长" : "任命副会长", () => {
    close(); api.act({ cmd: 13520, body: { ...target, position: actions.demote ? 3 : 2 } });
  });
  button(part(scene, "kickout_btn"), "移出公会", () => {
    close(); api.confirm("移出公会", "确认移出「" + name + "」？", { cmd: 13513, body: target });
  });
}

export async function buildGuildMembers(parent: Node, ctx: GuildContext, api: GuildPageApi, info: Msg, people: Msg[], hasApplications: boolean) {
  const scene = await guildShell(parent, "成员列表", "guild_member_window", () => api.open("home"));
  const canManage = manager(ctx.identity.post);
  for (const name of ["recruit_btn", "checkapply_btn", "extend_container"]) part(scene, name).active = canManage;
  text(scene.root.getChildByName("desc")!, "人数：" + int(info.members_num) + "/" + int(info.members_max));
  button(part(scene, "recruit_btn"), "公会招募", () => api.dialog((stage, close) => recruit(stage, close, ctx, api, info)));
  const applications = part(scene, "checkapply_btn");
  if (canManage && hasApplications) await art(applications, "tips", COMMON, "common_1014", 144, 59, 23, 23);
  button(applications, undefined, () => api.open("applications"));
  const leader = ctx.identity.post === 1;
  button(part(scene, "exit_btn"), leader ? "解散公会" : "退出公会", () =>
    api.confirm(leader ? "解散公会" : "退出公会", leader ? "确定解散公会？" : "确定退出公会？", { cmd: leader ? 13516 : 13514 }));
  button(part(scene, "explain_btn"), undefined, () => api.confirm("成员列表", "会长和副会长可以处理申请及管理成员。"));
  const paper = part(scene, "background");
  const list = viewport(paper, 7, sizeOf(paper).height - 12); // GuildMemberWindow.updateMemberList
  await guildRows(list, "guild/guild_member_item", people, 132, [4, 0], async (row, person, _, tapped) => {
    row.root.name = "member_" + int(person.rid);
    text(part(row, "role_name"), str(person.name), 320);
    text(part(row, "role_position"), postName(int(person.post)));
    text(part(row, "role_donate"), "贡献：" + numberText(int(person.donate)), 151);
    text(part(row, "role_day_donate"), "今日贡献：" + numberText(int(person.day_donate)), 188);
    text(part(row, "role_action"), "活跃等级：" + int(person.active_lev));
    text(part(row, "role_online"), int(person.online) ? "在线" : "离线");
    const head = await playerHead(part(row, "container"), "member_head", 73, 65, .9, [0, 67]);
    head.show({ rid: int(person.rid), srvId: str(person.srv_id), name: str(person.name), faceId: int(person.face), level: int(person.lev) });
    const actions = memberActions(ctx.identity.post, int(person.post), int(person.rid) === ctx.identity.rid);
    const manage = part(row, "set_post_btn");
    manage.active = Object.values(actions).some(Boolean);
    button(manage, undefined, tapped(() => api.dialog((stage, close) => memberMenu(stage, close, ctx, api, person))));
  });
}

export async function buildGuildApplications(parent: Node, api: GuildPageApi, people: Msg[]) {
  const scene = await guildShell(parent, "申请列表", "guild_apply_window", () => api.open("members"));
  part(scene, "Text_1").active = false;
  part(scene, "empty_tips").active = !people.length;
  text(part(scene, "desc"), "暂无入会申请");
  const list = part(scene, "item_gods");
  await guildRows(viewport(list, 5, sizeOf(list).height), "guild/guild_apply_item", people, 132, [4, 0], async (row, person, _, tapped) => {
    row.root.name = "application_" + int(person.rid);
    text(part(row, "role_name"), str(person.name), 340);
    text(part(row, "role_online"), int(person.is_online) ? "在线" : "离线");
    const head = await playerHead(part(row, "container"), "applicant_head", 70, 63, .9, [0, 67]);
    head.show({ rid: int(person.rid), srvId: str(person.srv_id), name: str(person.name), faceId: int(person.face), level: int(person.lev) });
    const answer = (type: number) => api.act({ cmd: 13505, body: { type, rid: int(person.rid), srv_id: str(person.srv_id) } });
    button(part(row, "confirm_btn"), undefined, tapped(() => answer(1)));
    button(part(row, "cancel_btn"), "拒绝", tapped(() => answer(2)));
  });
}

export async function buildGuildNotice(parent: Node, api: GuildPageApi, log: Msg[]) {
  const scene = await guildShell(parent, "公会日志", "guild_notice_window", () => api.open("home"));
  place(scene.root, 0, 10);
  part(scene, "btn_guild_1").active = false;
  part(scene, "btn_check_detail").active = false;
  const scroll = socialScroll(viewport(scene.root.getChildByName("background")!, 5));
  const marker = part(scene, "img_day_bg"), day = part(scene, "txt_cur_day");
  const checkboxes = [part(scene, "btn_guild_2"), part(scene, "btn_guild_3")];
  const checks = await Promise.all(checkboxes.map(async check => {
    await image(check, "common_1044", COMMON);
    return art(check, "checked", COMMON, "common_1043", 23.5, 23.5);
  }));
  let kind = 0;
  function render() {
    const records = log.filter(entry => !kind || int(entry.type) === kind);
    scroll.clear();
    let y = 6, lastDay = "";
    marker.active = day.active = records.length > 0;
    text(day, records.length ? new Date(int(records[0].time) * 1000).toLocaleDateString("zh-CN") : "");
    records.forEach(entry => {
      const date = new Date(int(entry.time) * 1000).toLocaleDateString("zh-CN");
      if (lastDay && lastDay !== date) {
        y += 31;
        captionAt(scroll.content, "log_day", date, 18, -y, 500, 30, 23, undefined, 0);
      }
      lastDay = date;
      y += 40;
      captionAt(scroll.content, "log_line", str(entry.role_name) + str(entry.msg), 18, -y, 565, 38, 22, undefined, 0);
    });
    scroll.resize(y + 20);
    part(scene, "empty_tips").active = !records.length;
    checks.forEach((check, index) => { check.active = kind === index + 2; });
  }
  checkboxes.forEach((check, index) => button(check, undefined, () => { kind = kind === index + 2 ? 0 : index + 2; render(); }));
  render();
}

export async function buildGuildDonate(parent: Node, ctx: GuildContext, api: GuildPageApi, info: Msg, donation: Msg) {
  const scene = await guildShell(parent, "捐献", "guild_donate_window", () => api.open("home"));
  const { rules, player } = ctx, items = await listItems(), exp = int(donation.donate_exp);
  const level = int(info.lev), next = ctx.art.levels[level];
  text(part(scene, "lev_title"), "公会等级：" + level + "级");
  text(part(scene, "next_lev_title"), next ? "下一等级：" + plainText(next.desc) : "当前已达最大值！");
  text(part(scene, "notice"), "每天只能捐献1次，每天0点重置");
  text(part(scene, "exp_value"), exp + "/" + rules.dayExpMax);
  gauge(part(scene, "progress_bar"), exp, rules.dayExpMax);
  button(part(scene, "explain_btn"), undefined, () => api.confirm("公会捐献", "选择一种方式捐献。公会今日捐献达到目标后可领取奖励。"));
  const sample = part(scene, "awards");
  sample.active = false;
  for (const box of rules.boxes) {
    const state = donationState(donation, box.threshold, box.id);
    const node = at(scene.root, "donation_box_" + box.id, 134 + 474 * box.threshold / rules.dayExpMax, 56, 64, 46);
    captionAt(node, "value", String(box.threshold), 31, -12, 64, 23, 20);
    const base = "spine/fx/" + ctx.art.donateBoxes[box.id - 1] + "/action";
    if (hasFile(base + ".json")) {
      const effect = await spineNode(base, state.claimed ? "action3" : state.canClaim ? "action2" : "action1", node);
      effect.node.setPosition(0, -15, 0);
    }
    button(node, undefined, () => state.canClaim ? api.act({ cmd: 13574, body: { box_id: box.id } })
      : api.confirm(state.claimed ? "已领取" : "捐献奖励", rewardText(items, box.rewards)));
  }
  await guildRows(part(scene, "donate_container"), "guild/guild_donate_item", rules.donations, 187, [4, 4], async (row, offer, _, tapped) => {
    row.root.name = "donation_" + offer.id;
    const [currency, cost] = offer.cost[0];
    await image(part(row, "img"), "txt_cn_guild_100" + offer.id, GUILD, true);
    await image(part(row, "item_img"), itemIcon(items, currency));
    text(part(row, "title_desc"), ctx.art.donations[offer.id - 1] ?? offer.name, 345);
    text(part(row, "donate_value"), numberText(cost), 93);
    await Promise.all(offer.rewards.map((amount, index) =>
      amountAt(row.root, "award_" + index, items, amount, 284, 96 - index * 50, 42)));
    const chosen = rows(donation.donate_list).some(record => int(record.type) === offer.id && int(record.num) > 0);
    const donated = donationState(donation, 0, 0).donated;
    part(row, "pass_donate").active = chosen;
    const donate = part(row, "donate_btn");
    donate.active = !chosen;
    const balance = currency === 1 ? player.coin : player.gold;
    button(donate, donated ? "今日已捐" : "捐献", tapped(() => {
      if (donated) return api.notify("今天已经捐献过了");
      if (balance < cost) return api.notify("余额不足");
      api.act({ cmd: 13524, body: { type: offer.id } });
    }));
  });
}

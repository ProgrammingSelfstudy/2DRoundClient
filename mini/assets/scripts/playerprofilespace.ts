import { Color, EditBox, Label, Node, Sprite } from "cc";
import { attempt, type App } from "./app";
import { atlasFrame } from "./cdn";
import { dungeonImage, dungeonLayout, dungeonScroll, dungeonText, dungeonWindow } from "./dungeonwidgets";
import { dungeonRows } from "./dungeonrules";
import { caption, COMMON, picture, place, sizeOf } from "./inventorydialog";
import { buildPlayerHead } from "./mainpage";
import { ROLE_INFO, type ProfileBadge, type ProfileData, type SpaceTab } from "./playerprofiledata";
import { centerPanel, profileTap, profileText, unavailableControl } from "./playerprofilewidgets";
import { buildCommonAlert } from "./polishui";
import type { Msg } from "./shared/proto/codec";
import { art, at, EMPTY_MARK, socialInput, textAt } from "./socialstyle";

const MESSAGE_INK = new Color(71, 44, 30);
const GROWTH_INK = new Color(24, 138, 214);
const BOARD_ACCESS = ["允许所有人留言", "仅允许好友留言"];
const GROWTH_ITEM = ROLE_INFO + "role_growtn_way_item";
const GROWTH_PAGE = 10;
const BOARD_PAGE = 44;

const when = (value: unknown) => new Date(Number(value) * 1000).toLocaleDateString("zh-CN", {
  timeZone: "Asia/Shanghai", year: "numeric", month: "2-digit", day: "2-digit",
}).replace(/\//g, ".");

export function growthLine(data: Pick<ProfileData, "growth">, row: Msg) {
  const args = new Map(dungeonRows(row.arge).map(arg => [Number(arg.pos), String(arg.val)]));
  let position = 0;
  return data.growth[Number(row.id)]?.replace(/%s/g, () => args.get(++position) ?? "未知") ?? `无记录:${row.id}`;
}

function watchScrollEdge(viewport: Node, check: () => void) {
  viewport.on(Node.EventType.TOUCH_END, check, undefined, true);
  viewport.on(Node.EventType.MOUSE_WHEEL, check);
}

async function emptySpace(viewport: Node, name: string, text?: string) {
  const mark = at(viewport, name, sizeOf(viewport).width / 2, sizeOf(viewport).height / 2, 210, 200);
  mark.active = false;
  await dungeonImage(picture(mark, "empty_mark", 105, 100).node, EMPTY_MARK);
  if (text) textAt(mark, "empty_label", text, 105, 4, 330, 35, 26, MESSAGE_INK);
  return mark;
}

interface SpaceContext {
  app: App;
  target: { rid: number; srv_id: string };
  alive(): boolean;
  cleanup(action: () => void): void;
}

async function showHonor(parent: Node, data: ProfileData, context: SpaceContext) {
  const { app, target, alive } = context;
  const [view, reply] = await Promise.all([
    dungeonLayout(parent, ROLE_INFO + "role_personal_space_tab_honor_wall_panel"), app.session.request(25806, target, 25806),
  ]);
  if (!alive()) return;
  view.root.name = "role_personal_space_tab_honor_wall_panel";
  const node = (name: string) => view.byName.get(name)!;
  await dungeonImage(node("title_img"), "bg/rolepersonalspace/role_honor_wall_bg.webp");
  caption(node("share_btn"), "分享");
  caption(node("show_set_btn"), "展示设置");
  unavailableControl(node("share_btn").getChildByName("img")!, app.toast);
  unavailableControl(node("show_set_btn"), app.toast);
  const point = Number(reply.point);
  const rank = data.ranks.slice().reverse().find(row => row.min <= point);
  dungeonText(node("honor_count"), point, 84);
  dungeonText(node("honor_name"), rank?.name ?? "", 125);
  if (rank) await dungeonImage(node("honor_icon"), rank.art);
  const owned = new Set(dungeonRows(reply.honor_badges).map(row => Number(row.id)));
  const visible = Object.values(data.badges).filter(badge => !badge.hidden || owned.has(badge.id));
  const categories = new Map<number, ProfileBadge[]>();
  visible.sort((left, right) => left.group - right.group || left.id - right.id);
  for (const badge of visible) {
    const list = categories.get(badge.group);
    if (list) list.push(badge);
    else categories.set(badge.group, [badge]);
  }
  const obtained = visible.filter(badge => owned.has(badge.id)).length;
  const percent = visible.length ? Math.floor(obtained * 100 / visible.length) : 0;
  dungeonText(node("reward_count"), obtained, 45);
  dungeonText(node("reward_per"), `${percent}%`, 67);
  const progress = node("progress_node");
  const [back, fill] = await Promise.all([atlasFrame(COMMON, "common_90005.png"), atlasFrame(COMMON, "common_90006.png")]);
  picture(progress, "honor_progress_bg", 0, 0, 315, 19).spriteFrame = back;
  const bar = picture(progress, "honor_progress", 0, 0, 315, 19);
  bar.spriteFrame = fill;
  bar.type = Sprite.Type.FILLED;
  bar.fillType = Sprite.FillType.HORIZONTAL;
  bar.fillRange = percent / 100;
  textAt(progress, "honor_progress_count", `${obtained}/${visible.length}`, 0, 0, 315, 19, 18, Color.WHITE);
  const scroll = dungeonScroll(node("lay_srollview"));
  const rows = Array.from(categories.values()).flatMap(badges => Array.from({ length: Math.ceil(badges.length / 4) }, (_, index) =>
    ({ name: index === 0 ? badges[0].category : "", badges: badges.slice(index * 4, index * 4 + 4) })));
  await Promise.all(rows.map(async (row, index) => {
    const item = await dungeonLayout(scroll.content, ROLE_INFO + "role_honor_wall_item");
    place(item.root, 0, -(index + 1) * 197);
    const heading = item.byName.get("title_name")!;
    heading.active = item.byName.get("title_img")!.active = !!row.name;
    dungeonText(heading, row.name, 198);
    const main = item.byName.get("main_container")!;
    await Promise.all(Array.from({ length: 4 }, async (_, column) => {
      const cell = main.getChildByName(`item_bg_${column + 1}`)!, badge = row.badges[column];
      const name = cell.getChildByName("honor_name")!, lock = cell.getChildByName("lock_img")!;
      name.active = !!badge;
      lock.active = !!badge && !owned.has(badge.id);
      if (!badge) return;
      dungeonText(name, badge.name, 128);
      const icon = picture(cell.getChildByName("item_node")!, `badge_${badge.id}`, 0, 0);
      await dungeonImage(icon.node, badge.art);
      icon.node.setScale(.6, .6, 1);
      icon.grayscale = !owned.has(badge.id);
    }));
  }));
  scroll.resize(rows.length * 197);
}

async function showGrowth(parent: Node, data: ProfileData, context: SpaceContext) {
  const { app, alive } = context;
  const view = await dungeonLayout(parent, ROLE_INFO + "role_personal_space_tab_growth_way_panel");
  if (!alive()) return;
  view.root.name = "role_personal_space_tab_growth_way_panel";
  const node = (name: string) => view.byName.get(name)!;
  await dungeonImage(node("title_img"), "bg/rolepersonalspace/role_growth_way_bg.webp");
  caption(node("share_btn"), "分享");
  unavailableControl(node("share_btn").getChildByName("img")!, app.toast);
  dungeonText(node("player_name"), app.store.role.name, 243);
  const viewport = node("lay_srollview"), scroll = dungeonScroll(viewport);
  const [continued, empty] = await Promise.all([
    atlasFrame("ui/rolegrowthway/rolegrowthway.json", "role_growth_way_06.png"), emptySpace(viewport, "growth_empty"),
  ]);
  const rows = new Map<number, Msg>();
  let busy = false, more = false, oldest = 0;

  async function page(earlier = false) {
    if (!alive() || busy || (earlier && !more)) return;
    busy = true;
    try {
      await app.ensureConnected();
      if (!alive()) return;
      const start = earlier ? Math.max(1, oldest - GROWTH_PAGE) : 0;
      const num = earlier ? oldest - start : GROWTH_PAGE;
      const { msg } = await app.session.requestAny(25830, { start, num }, [25830], (_, reply) => Number(reply.start) === start);
      if (!alive()) return;
      const added = dungeonRows(msg.progress);
      const offset = scroll.offset();
      added.forEach(row => rows.set(Number(row.order), row));
      const sorted = Array.from(rows.values()).sort((left, right) => Number(left.order) - Number(right.order));
      oldest = Number(sorted[0]?.order ?? 0);
      more = added.length > 0 && oldest > 1 && start !== 1;
      empty.active = !sorted.length;
      const height = 101;
      scroll.clear();
      await Promise.all([...sorted, ...(sorted.length ? [null] : [])].map(async (row, index) => {
        const item = await dungeonLayout(scroll.content, GROWTH_ITEM);
        item.root.name = row ? `growth_${row.order}` : "growth_continue";
        place(item.root, 3, -(index + 1) * height);
        const stamp = item.byName.get("time")!;
        stamp.active = item.byName.get("line_1")!.active = !!row;
        if (row) dungeonText(stamp, when(row.time), 172);
        const main = item.byName.get("main_container")!;
        profileText(main, "growth_desc", row ? growthLine(data, row) : "继续记录你的冒险之旅", 85, row ? 58 : 70, 488, 56, 22, GROWTH_INK);
        if (!row) picture(main, "continue_mark", 317, 55).spriteFrame = continued;
      }));
      if (!alive()) return;
      scroll.resize((sorted.length + Number(sorted.length > 0)) * height);
      scroll.scrollTo(earlier ? offset + added.length * height : Infinity);
    } finally { busy = false; }
  }
  watchScrollEdge(viewport, () => { if (scroll.offset() < 30) attempt(app, () => page(true)); });
  await page();
}

interface BoardDialogs {
  reply(row: Msg, limit: number, send: (message: string) => void, alive: () => boolean): Promise<void>;
  closeReply(): void;
  remove(send: () => void, alive: () => boolean): Promise<void>;
}

async function showBoard(parent: Node, data: ProfileData, context: SpaceContext, dialogs: BoardDialogs) {
  const { app, alive, target, cleanup } = context;
  const { store, session } = app;
  const { root, byName } = await dungeonLayout(parent, ROLE_INFO + "role_personal_space_tab_message_board_panel");
  if (!alive()) return;
  root.name = "role_personal_space_tab_message_board_panel";
  const node = (name: string) => byName.get(name)!;
  const main = node("main_container"), menu = node("combobox_panel"), combo = node("combobox_btn");
  const viewport = node("lay_srollview"), scroll = dungeonScroll(viewport);
  menu.setSiblingIndex(main.children.length - 1);
  sizeOf(menu.getChildByName("bg")!).height = 114;
  const input = await socialInput(main, "board_input", "发表留言", COMMON, "common_1021", 236, 118, 348, 48, 20, data.limits.length * 2);
  caption(node("message_btn"), "留 言");
  unavailableControl(node("face_btn"), app.toast);
  const empty = await emptySpace(viewport, "board_empty", "还没有留言信息哦");
  let writing = false, reading = false, dirty = false, loaded = false, total = 0, next = 0;
  const rows = new Map<number, Msg>();
  const [tick, select] = await Promise.all([atlasFrame(COMMON, "common_1043.png"), atlasFrame(COMMON, "common_90058_1.png", [8, 10, 2, 1])]);
  const marks = BOARD_ACCESS.map((text, index) => {
    const option = at(menu, `board_access_${index + 1}`, 148, 159 - index * 42, 280, 42);
    const bg = picture(option, "selected", 140, 22, 280, 40);
    bg.type = Sprite.Type.SLICED;
    bg.spriteFrame = select;
    textAt(option, "access_title", text, 10, 21, 220, 29, 20, new Color(255, 249, 218), 0);
    const mark = picture(option, "checked", 252, 23);
    mark.spriteFrame = tick;
    mark.node.setScale(.8, .8, 1);
    profileTap(option, () => {
      menu.active = false;
      if (store.role.boardAccess !== index + 1) attempt(app, () => write(25839, { type: index + 1 }));
    });
    return { bg: bg.node, mark: mark.node };
  });
  function access() {
    if (!alive()) return;
    dungeonText(combo.getChildByName("label")!, BOARD_ACCESS[store.role.boardAccess - 1], 230);
    marks.forEach(({ bg, mark }, index) => { bg.active = mark.active = index + 1 === store.role.boardAccess; });
  }
  profileTap(combo, () => { menu.active = !menu.active; });
  cleanup(store.watch("role", access));
  access();
  const submit = (text: string, row?: Msg) => attempt(app, async () => {
    const message = text.trim();
    if (!message || Array.from(message).length > data.limits.length || /[\x00-\x1f\x7f]/.test(message)) {
      app.toast(!message ? row ? "请输入回复内容" : "请输入留言内容" : `限制${data.limits.length}字以内`);
      return;
    }
    const body = { ...target, msg: message };
    const sent = await (row ? write(25836, { ...body, bbs_id: Number(row.bbs_id) }) : write(25835, body));
    if (!row && sent && input.string.trim() === message) input.string = "";
  });
  profileTap(node("message_btn"), () => submit(input.string));

  async function write(cmd: number, body: Msg) {
    if (!alive() || writing) return false;
    writing = true;
    try {
      await app.ensureConnected();
      if (!alive()) return false;
      const reply = await session.request(cmd, body, cmd);
      if (!alive()) return false;
      if (Number(reply.result) !== 1) { app.toast(String(reply.msg || "操作失败")); return false; }
      if (cmd !== 25839) {
        if (cmd === 25836) dialogs.closeReply();
        attempt(app, () => page(true));
      } else if (reply.msg) app.toast(String(reply.msg));
      return true;
    } finally { writing = false; }
  }

  async function page(reset = false) {
    if (!alive()) return;
    if (reading) { dirty ||= reset; return; }
    if (!reset && next >= total) return;
    reading = true;
    try {
      await app.ensureConnected();
      if (!alive()) return;
      const start = reset ? 0 : next;
      const { msg } = await session.requestAny(25837, { ...target, start, num: BOARD_PAGE }, [25837],
        (_, reply) => Number(reply.rid) === target.rid && reply.srv_id === target.srv_id && (Number(reply.result) === 0 || Number(reply.start) === start));
      if (!alive()) return;
      if (Number(msg.result) !== 1) { app.toast(String(msg.msg)); return; }
      loaded = true;
      const list = dungeonRows(msg.room_bbs_info);
      next = start + list.length;
      total = list.length ? Number(msg.max_num) : next;
      if (reset) rows.clear();
      list.forEach(row => rows.set(Number(row.bbs_id), row));
      const ordered = Array.from(rows.values()).sort((left, right) => Number(right.bbs_id) - Number(left.bbs_id));
      const offset = reset ? 0 : scroll.offset();
      scroll.clear();
      empty.active = !ordered.length;
      await Promise.all(ordered.map(async (row, index) => {
        const id = Number(row.bbs_id);
        const item = await dungeonLayout(scroll.content, ROLE_INFO + "role_message_board_item");
        item.root.name = `board_message_${id}`;
        place(item.root, 0, -158 - index * 170);
        dungeonText(item.byName.get("name")!, String(row.name), 300);
        dungeonText(item.byName.get("time")!, when(row.time), 205);
        const holder = item.byName.get("main_container")!;
        const value = String(row.msg);
        profileText(holder, "board_message_text", Number(row.bbs_type) === 2 ? `回复${row.reply_name}：${value}` : value,
          36, 56, 510, 50, 22, MESSAGE_INK);
        const head = at(holder, "board_head", 54, 115, 108, 108);
        head.setScale(.7, .7, 1);
        const showFace = await buildPlayerHead(head, false);
        showFace(Number(row.face_id), data.frames[Number(row.avatar_id)]);
        profileTap(item.byName.get("chat_btn")!, () => {
          if (scroll.moved() < 16) attempt(app, () => dialogs.reply(row, data.limits.length, text => submit(text, row), alive));
        });
        profileTap(item.byName.get("remove_btn")!, () => {
          if (scroll.moved() < 16) attempt(app, () => dialogs.remove(() => attempt(app, () => write(25838, { bbs_id: id })), alive));
        });
      }));
      if (!alive()) return;
      scroll.resize(ordered.length * 170);
      scroll.scrollTo(offset);
    } finally {
      reading = false;
      if (dirty && alive()) { dirty = false; await page(true); }
    }
  }
  watchScrollEdge(viewport, () => {
    if (scroll.offset() + sizeOf(viewport).height + 30 >= rows.size * 170) attempt(app, () => page());
  });
  cleanup(session.on(25841, msg => {
    if (alive() && Number(msg.rid) === target.rid && msg.srv_id === target.srv_id) attempt(app, () => page(true));
  }));
  cleanup(() => { if (loaded) { try { session.send(25840, { ...target, bbs_id: 0 }); } catch {} } });
  await page(true);
}

async function buildReply(parent: Node, close: () => void, toast: (message: string) => void) {
  const { root, byName } = await dungeonWindow(parent, ROLE_INFO + "role_message_board_reply_panel", true, close);
  const input = await socialInput(byName.get("main_container")!, "board_reply_input", "回复:", COMMON, "common_99998", 342, 244, 580, 200, 22, 72);
  input.inputMode = EditBox.InputMode.ANY;
  for (const label of [input.textLabel!, input.placeholderLabel!]) { label.verticalAlign = Label.VerticalAlign.TOP; label.lineHeight = 29; }
  dungeonText(byName.get("win_title")!, "留言回复", 165);
  caption(byName.get("comfirm_btn")!, "回 复");
  caption(byName.get("face_btn")!, "添加表情");
  unavailableControl(byName.get("face_btn")!, toast);
  let send: ((message: string) => void) | undefined;
  profileTap(byName.get("close_btn")!, close);
  profileTap(byName.get("comfirm_btn")!, () => send?.(input.string));
  return { root, clear() { send = undefined; root.active = false; }, show(row: Msg, limit: number, submit: (message: string) => void) {
    send = submit;
    input.string = "";
    input.placeholder = `回复${row.name}:`;
    input.maxLength = limit * 2;
    dungeonText(byName.get("limit_count")!, `限制${limit}字以内`, 180);
    root.active = true;
  } };
}

export function profileSections(app: App) {
  const { store, windows } = app;
  const reply = windows.define("popup", parent => buildReply(parent, () => reply.hide(), app.toast), view => view.clear());
  const confirm = windows.define("popup", async parent => {
    const dialog = await buildCommonAlert(parent);
    dialog.root.name = "profile_board_confirm";
    return dialog;
  }, view => view.close());
  const dialogs: BoardDialogs = {
    async reply(row, limit, submit, alive) {
      const dialog = await reply.front();
      if (alive()) dialog.show(row, limit, submit);
    },
    closeReply() { reply.hide(); },
    async remove(remove, alive) {
      const dialog = await confirm.front();
      if (alive()) dialog.open("提示", "确定要删除这条留言吗？", remove);
    },
  };
  let current: Node | undefined, cleanups: (() => void)[] = [];
  function close() {
    const old = current;
    current = undefined;
    reply.hide(); confirm.hide();
    if (old) { old.active = false; old.destroy(); }
    const actions = cleanups;
    cleanups = [];
    for (const action of actions) action();
  }

  return { close, async open(container: Node, tab: Exclude<SpaceTab, 1>, data: ProfileData) {
    close();
    const root = at(container, "profile_section", 0, 0, 676, 900, 0, 0);
    centerPanel(root, container);
    current = root;
    const context: SpaceContext = { app, target: { rid: store.role.rid, srv_id: store.role.srvId },
      alive: () => current === root && root.isValid && root.activeInHierarchy,
      cleanup(action) { if (current === root) cleanups.push(action); else action(); },
    };
    try {
      if (tab === 2) await showHonor(root, data, context);
      else if (tab === 3) await showGrowth(root, data, context);
      else await showBoard(root, data, context, dialogs);
    } catch (err) {
      if (current !== root) return;
      close();
      throw err;
    }
  } };
}

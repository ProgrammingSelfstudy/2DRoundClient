import { Color, Node, Sprite } from "cc";
import { atlasFrame, hasFile, spriteFrame } from "./cdn";
import { dungeonLayout, dungeonScroll, dungeonText } from "./dungeonwidgets";
import { caption, COMMON, picture } from "./inventorydialog";
import { buildPlayerHead } from "./mainpage";
import { FACE, ROLE_INFO, type ProfileData, type ProfileModel } from "./playerprofiledata";
import { centerPanel, dimControl, profileTap, profileText } from "./playerprofilewidgets";
import type { Msg } from "./shared/proto/codec";
import { art, at, socialButton, textAt } from "./socialstyle";
import { spineNode } from "./spine";
import type { Slot } from "./store";

export type PickLook = (id: number, activate?: boolean) => void;
export type LookTab = 2 | 3 | 4 | 5;
const INK = new Color(100, 50, 35);
const TITLE_INK = new Color(144, 93, 56);
const TITLE_ATTR = new Color(40, 155, 20);

interface LookRow { id: number; owned: boolean; activate?: boolean; expire?: number }
interface Choice { row: LookRow; show(selected: boolean, used: boolean): void }

function selection(use: Node, submit: PickLook, allowRemove = false) {
  let choices: Choice[] = [];
  let selected: LookRow | undefined;
  let current = 0;
  function mark() {
    choices.forEach(({ row, show }) => show(row.id === selected?.id, row.id === current));
    const wearing = !!selected?.owned && selected.id === current;
    caption(use, selected?.activate ? "激 活" : wearing && allowRemove ? "卸 下" : selected && !selected.owned ? "前往获取" : "更 换");
    dimControl(use, !selected || (!selected.owned && !selected.activate) || (wearing && !allowRemove));
  }
  profileTap(use, () => {
    if (!selected || (!selected.owned && !selected.activate)) return;
    if (selected.activate) submit(selected.id, true);
    else if (selected.id !== current) submit(selected.id);
    else if (allowRemove) submit(0);
  });
  return {
    select(row: LookRow) { selected = row; mark(); },
    draw(next: Choice[], id: number) {
      choices = next;
      current = id;
      selected = next.find(choice => choice.row.activate)?.row ?? next.find(choice => choice.row.id === id)?.row ?? next[0]?.row;
      mark();
    },
    finish(id: number) { current = id; mark(); },
  };
}

async function panel(parent: Node, name: string, bg: string, insetX: number, insetY: number, submit: PickLook, remove = false) {
  const root = at(parent, name, 0, 0, 624, 660);
  root.active = false;
  centerPanel(root, parent);
  await art(root, "look_bg", COMMON, bg, 312, 330, 624, 660, [15, 15, 15, 15]);
  const viewport = at(root, "look_choices", insetX, insetY, 624 - insetX * 2, 660 - insetY * 2, 0, 0);
  const scroll = dungeonScroll(viewport);
  const use = await socialButton(root, `use_${name}`, "更 换", "common_1017", 312, -36, 161, 62, 26);
  const used = await atlasFrame(FACE, "txt_cn_face_use.png");
  return { root, scroll, used, selection: selection(use, submit, remove) };
}

export async function buildFrameLooks(parent: Node, data: ProfileData, submit: PickLook) {
  const { root, scroll, used, selection: choice } = await panel(parent, "avatar_frame", "common_90024", 15, 6, submit);
  const [cellBg, selected, glow, plaque] = await Promise.all([
    atlasFrame(COMMON, "common_1032.png"), atlasFrame(FACE, "txt_cn_face_using.png"),
    atlasFrame(FACE, "face_05.png"), atlasFrame(COMMON, "common_90003.png", [15, 15, 8, 8]),
  ]);
  return { root, finish: choice.finish, async draw(rows: Msg[], current: number) {
    const ids = rows.map(row => Number(row.base_id)).filter(id => data.frames[id] && hasFile(data.frames[id].art));
    ids.sort((left, right) => Number(right === current) - Number(left === current) || left - right);
    scroll.clear();
    const choices = await Promise.all(ids.map(async (id, index) => {
      const row = { id, owned: true }, cfg = data.frames[id];
      const tile = at(scroll.content, `avatar_frame_${id}`, (index % 4 + .5) * 148.5, -72 - Math.floor(index / 4) * 172, 138, 165);
      const focus = picture(tile, "selected_light", 69, 83);
      focus.spriteFrame = glow;
      picture(tile, "frame_bg", 69, 87).spriteFrame = cellBg;
      picture(tile, "frame_art", 69, 88).spriteFrame = await spriteFrame(cfg.art);
      const nameBg = picture(tile, "name_bg", 69, 15, 109, 33);
      nameBg.type = Sprite.Type.SLICED;
      nameBg.spriteFrame = plaque;
      textAt(tile, "frame_name", cfg.name, 67, 15, 108, 30, 22, Color.WHITE);
      const wearing = picture(tile, "in_use", 69, 83);
      wearing.spriteFrame = selected ?? used;
      profileTap(tile, () => { if (scroll.moved() < 16) choice.select(row); });
      return { row, show(active: boolean, worn: boolean) { focus.node.active = active; wearing.node.active = worn; } };
    }));
    scroll.resize(Math.ceil(ids.length / 4) * 172);
    choice.draw(choices, current);
  } };
}

export async function buildBackdropLooks(parent: Node, data: ProfileData, submit: PickLook) {
  const { root, scroll, used, selection: choice } = await panel(parent, "space_background", "common_90024", 6, 5, submit);
  const selected = await atlasFrame(COMMON, "common_90019.png", [15, 15, 15, 15]);
  return { root, finish: choice.finish, async draw(rows: Msg[], current: number) {
    const ids = rows.map(row => Number(row.backdrop_id)).filter(id => data.backdrops[id] && hasFile(data.backdrops[id]));
    ids.sort((left, right) => Number(right === current) - Number(left === current) || left - right);
    scroll.clear();
    const choices = await Promise.all(ids.map(async (id, index) => {
      const row = { id, owned: true };
      const tile = at(scroll.content, `backdrop_${id}`, 306, -95 - 190 * index, 612, 190);
      const icon = picture(tile, "backdrop_art", 306, 95);
      icon.spriteFrame = await spriteFrame(data.backdrops[id]);
      icon.node.setScale(.95, .95, 1);
      const focus = picture(tile, "selected", 306, 95, 598, 187);
      focus.type = Sprite.Type.SLICED;
      focus.spriteFrame = selected;
      const wearing = picture(tile, "in_use", 557, 23);
      wearing.spriteFrame = used;
      profileTap(tile, () => { if (scroll.moved() < 16) choice.select(row); });
      return { row, show(active: boolean, worn: boolean) { focus.node.active = active; wearing.node.active = worn; } };
    }));
    scroll.resize(ids.length * 190);
    choice.draw(choices, current);
  } };
}

function titleExpiry(end: number | undefined) {
  if (end === undefined) return "未激活";
  if (!end) return "永久";
  const minutes = Math.max(0, Math.ceil((end * 1000 - Date.now()) / 60000));
  if (minutes >= 1440) return `${Math.floor(minutes / 1440)}天${Math.floor(minutes % 1440 / 60)}小时`;
  if (minutes >= 60) return `${Math.floor(minutes / 60)}小时${minutes % 60}分钟`;
  return `${minutes}分钟`;
}

export async function buildTitleLooks(parent: Node, data: ProfileData, submit: PickLook) {
  const { root, scroll, used, selection: choice } = await panel(parent, "role_title", "common_1034", 6, 5, submit, true);
  const [cell, active, available] = await Promise.all([
    atlasFrame(COMMON, "common_1029.png", [15, 15, 15, 15]), atlasFrame(COMMON, "common_1020.png", [15, 15, 15, 15]),
    atlasFrame(COMMON, "txt_cn_common_30017.png"),
  ]);
  return { root, finish: choice.finish, async draw(owned: Msg[], current: number, items: Slot[]) {
    const expires = new Map(owned.map(entry => [Number(entry.base_id), Number(entry.expire_time)]));
    const count = new Map<number, number>();
    for (const item of items) count.set(item.base_id, (count.get(item.base_id) ?? 0) + item.quantity);
    const rows = Object.values(data.titles).map(title => ({ title, id: title.id, owned: expires.has(title.id), expire: expires.get(title.id),
      activate: !expires.has(title.id) && title.loss.length > 0 && title.loss.every(([id, amount]) => amount > 0 && (count.get(id) ?? 0) >= amount) }))
      .filter(row => hasFile(row.title.art) && (!row.title.hidden || row.owned || row.activate));
    const priority = (row: LookRow) => row.activate ? 0 : row.owned && row.id === current ? 1 : row.owned ? 2 : 3;
    rows.sort((left, right) => priority(left) - priority(right) || left.id - right.id);
    scroll.clear();
    const choices = await Promise.all(rows.map(async (row, index) => {
      const tile = at(scroll.content, `title_${row.id}`, 306, -63.5 - index * 127, 605, 127);
      const background = picture(tile, "title_row_bg", 302.5, 63.5, 605, 127);
      background.type = Sprite.Type.SLICED;
      background.spriteFrame = cell;
      const title = picture(tile, "title_art", 110, 75);
      title.spriteFrame = await spriteFrame(row.title.art);
      const attrs = row.title.attrs.map(([key, value]) => `${data.attrs[key] ?? key}: ${data.percentAttrs.includes(key) ? `${value / 10}%` : value}`);
      if (row.title.exp) attrs.push(`挂机经验: ${row.title.exp / 10}%`);
      const lines = Array.from({ length: Math.ceil(attrs.length / 2) }, (_, i) => attrs.slice(i * 2, i * 2 + 2).join("       "));
      profileText(tile, "title_stats", lines.join("\n") || "无", 252.5, 104, 320, 58, 22, TITLE_ATTR);
      profileText(tile, "title_condition", `获得条件：${row.title.desc}`, 252.5, 46, 320, 41, 20, TITLE_INK);
      textAt(tile, "title_expiry", titleExpiry(row.expire), 105, 35, 200, 28, 24, INK);
      const wearing = picture(tile, "in_use", 35, 105);
      wearing.spriteFrame = used;
      const activate = picture(tile, "can_activate", 35, 105);
      activate.spriteFrame = available;
      activate.node.setScale(.7, .7, 1);
      activate.node.active = row.activate;
      profileTap(tile, () => { if (scroll.moved() < 16) choice.select(row); });
      return { row, show(selected: boolean, worn: boolean) { background.spriteFrame = selected ? active : cell; wearing.node.active = worn; } };
    }));
    scroll.resize(rows.length * 127);
    choice.draw(choices, current);
  } };
}

function modelArt(model: ProfileModel) { return `spine/hero/${model.model}/show`; }

export async function buildModelLooks(parent: Node, data: ProfileData, submit: PickLook) {
  const { root, byName } = await dungeonLayout(parent, ROLE_INFO + "role_decorate_tab_body_panel", ["tab_btn_4"]);
  root.name = "adventure_looks";
  root.active = false;
  centerPanel(root, parent);
  const panel = byName.get("main_container")!;
  const viewport = byName.get("scrollCon")!;
  const scroll = dungeonScroll(viewport);
  const use = byName.get("comfirm_btn")!;
  caption(use, "更 换");
  dungeonText(byName.get("att_label")!, "形象属性", 110);
  dungeonText(byName.get("lock_label")!, "解锁条件", 110);
  textAt(panel, "no_attributes", "当前形象无属性加成", 448, 544, 256, 35, 20, TITLE_INK);
  const unlock = textAt(panel, "model_unlock", "当前形象已解锁", 448, 406, 256, 36, 20, TITLE_ATTR);
  const stage = at(panel, "look_preview", 150, 420, 0, 0);
  const [used, selected] = await Promise.all([atlasFrame(FACE, "txt_cn_face_use.png"), atlasFrame(COMMON, "common_1060.png")]);
  const stars = [5, 6, 10];
  let rows: ProfileModel[] = [], current = 0, group = 5, chosen = 0, preview = 0, render = 0;
  const marks = new Map<number, { focus: Node; wearing: Node }>();
  const tabs = stars.map((star, index) => {
    const tab = byName.get(`tab_btn_${index + 1}`)!;
    dungeonText(tab.getChildByName("label")!, ["1~5星", "6星", "10星"][index], 110);
    profileTap(tab, () => { if (star !== group) void showGroup(star).catch(console.warn); });
    return tab.getChildByName("select_img")!;
  });
  function mark() {
    marks.forEach(({ focus, wearing }, id) => { focus.active = id === chosen; wearing.active = id === current; });
    dimControl(use, !chosen || chosen === current);
  }
  function select(model?: ProfileModel) {
    chosen = model?.id ?? 0;
    mark();
    unlock.node.active = !!model;
    if (preview === chosen) return;
    preview = chosen;
    for (const child of stage.children.slice()) child.destroy();
    if (!model) return;
    const holder = at(stage, `look_model_${model.id}`, 0, 0, 0, 0);
    holder.setScale(.5, .5, 1);
    void spineNode(modelArt(model), "show", holder).catch(() => {});
  }
  async function showGroup(star: number) {
    group = star;
    const atRender = ++render;
    tabs.forEach((tab, i) => { tab.active = stars[i] === star; });
    scroll.clear();
    marks.clear();
    const shown = rows.filter(model => model.star === star);
    select(shown.find(model => model.id === current) ?? shown[0]);
    await Promise.all(shown.map(async (model, index) => {
      const tile = at(scroll.content, `model_${model.id}`, 74 + index % 4 * 147.5, -65 - Math.floor(index / 4) * 112, 130, 106);
      const head = at(tile, "model_head", 65, 60, 108, 108);
      head.setScale(.8, .8, 1);
      const setFace = await buildPlayerHead(head, false);
      if (render !== atRender || !tile.isValid) return;
      setFace(model.bid);
      const focus = picture(tile, "selected", 65, 60);
      focus.spriteFrame = selected;
      const wearing = picture(tile, "in_use", 60, 32);
      wearing.spriteFrame = used;
      textAt(tile, "model_name", model.name, 65, 4, 128, 26, 22, INK);
      marks.set(model.id, { focus: focus.node, wearing: wearing.node });
      profileTap(tile, () => { if (scroll.moved() < 16) select(model); });
    }));
    if (render !== atRender) return;
    scroll.resize(Math.ceil(shown.length / 4) * 112);
    mark();
  }
  profileTap(use, () => { if (chosen && chosen !== current) submit(chosen); });
  return { root, finish(id: number) { current = id; mark(); }, async draw(owned: Msg[], id: number) {
    const ids = new Set(owned.map(row => Number(row.id)));
    rows = data.models.filter(model => (ids.has(model.id) || model.id === id) && hasFile(`${modelArt(model)}.json`)
      && hasFile(`icons/head/${model.bid}.webp`));
    rows.sort((left, right) => Number(right.id === id) - Number(left.id === id) || left.id - right.id);
    current = id;
    await showGroup(rows.find(model => model.id === id)?.star ?? rows[0]?.star ?? 5);
  } };
}

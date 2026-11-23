import { Node } from "cc";
import { arenaLayout, arenaTap, arenaText, arenaWindow } from "./arenawidgets";
import { child, chinaDate, plusFrame, plusHeroes, plusImage, plusList, plusModal, RECORDING_BLUE, RECORDING_RED } from "./arenapluswidgets";
import { CHAMPION_COMBAT, LADDER_COMBAT, PUBLIC_REPLAY_TABS, WEEKLY_COMBAT, type Recording } from "./arenaplusdata";
import { place } from "./inventorydialog";

const VEDIO = "ui/vedio/vedio.json";
const SLOT_LEFT = [9, 6, 3, 8, 5, 2, 7, 4, 1], SLOT_RIGHT = [3, 6, 9, 2, 5, 8, 1, 4, 7];
const COMBAT_NAMES: Record<number, string> = { 2: "竞技场", [CHAMPION_COMBAT]: "冠军赛", [LADDER_COMBAT]: "天梯争霸", [WEEKLY_COMBAT]: "周冠军赛" };

export interface RecordingsActions {
  close(): void;
  select(type: number): void;
  personal(type: 1 | 99): void;
  more(): void;
  like(row: Recording): void;
  collect(row: Recording): void;
  share(row: Recording): void;
  replay(row: Recording): void;
}

async function recordingList(viewport: Node, actions: RecordingsActions) {
  const [template, heroCard] = await Promise.all([
    arenaLayout(viewport, "vedio/vedio_item", ["tree_lv_left", "tree_lv_right", "info_btn"]), plusHeroes(viewport.layer),
  ]);
  const list = plusList(viewport, template.root, 5, 5);
  return (entries: Recording[], keepPosition: boolean, own = false) => list.draw(entries, (root, row) => {
    const body = child(root, "container"), images = child(body, "image_panel");
    arenaText(child(body, "name_left"), row.a.name, 128);
    arenaText(child(body, "name_right"), row.b.name, 110);
    arenaText(child(body, "level_left"), `${row.a.level}级`, 56);
    arenaText(child(body, "level_right"), `${row.b.level}级`, 56);
    arenaText(child(body, "atk_label_left"), row.a.power, 79);
    arenaText(child(body, "atk_label_right"), row.b.power, 79);
    arenaText(child(body, "rank_label_left"), row.a.rank || "暂无", 78);
    arenaText(child(body, "rank_label_right"), row.b.rank || "暂无", 78);
    arenaText(child(body, "challenge_left"), "挑战方", 60).color = RECORDING_RED;
    arenaText(child(body, "challenge_right"), "防守方", 60).color = RECORDING_BLUE;
    arenaText(child(body, "type_txt"), COMBAT_NAMES[row.combat] ?? "战斗录像", 130);
    arenaText(child(body, "round_txt"), row.round ? `${row.round}回合` : "", 100);
    arenaText(child(body, "time_txt"), chinaDate(row.time, true), 155);
    arenaText(child(body, "play_num"), row.plays, 55);
    arenaText(child(body, "share_num"), row.shares, 49);
    arenaText(child(body, "like_num"), row.likes, 49);
    child(images, "result_win").active = child(images, "result_loss").active = row.result === 1 || row.result === 2;
    if (row.result === 2) {
      const win = child(images, "result_win"), loss = child(images, "result_loss");
      const position = win.position.clone();
      win.setPosition(loss.position);
      loss.setPosition(position);
    }
    const paintSide = (side: "left" | "right", source: Recording["a"], slots: number[]) => {
      const holder = child(body, `panel_role_${side}`);
      slots.forEach((pos, index) => {
        const hero = source.heroes.find(unit => unit.pos === pos + (side === "right" ? 10 : 0));
        if (hero) heroCard(holder, hero, 30 + index % 3 * 68, 170 - Math.floor(index / 3) * 70, .49);
      });
    };
    paintSide("left", row.a, SLOT_LEFT);
    paintSide("right", row.b, SLOT_RIGHT);
    const collect = child(images, "collect_btn"), like = child(images, "like_btn");
    void plusFrame(collect, VEDIO, row.collected ? "txt_cn_vedio_un_collect.png" : "txt_cn_vedio_collect.png");
    void plusFrame(like, VEDIO, row.liked ? "txt_cn_vedio_like_2.png" : "txt_cn_vedio_like.png");
    arenaTap(collect, () => actions.collect(row));
    if (!own && !row.liked) arenaTap(like, () => actions.like(row));
    arenaTap(child(images, "share_btn"), () => actions.share(row));
    arenaTap(child(images, "play_btn"), () => actions.replay(row));
  }, keepPosition);
}

export async function buildRecordings(parent: Node, actions: RecordingsActions) {
  const window = await arenaWindow(parent, "vedio/vedio_main_window", "vedio_main_window", actions.close,
    ["filt_bg", "filt_lv_btn", "share_panel"]);
  const tabs = await Promise.all(PUBLIC_REPLAY_TABS.map(async ({ type, name }, index) => {
    const tab = await arenaLayout(window.node("tab_container"), "common/common_tab_btn", ["tab_tips", "red_num"]);
    tab.root.name = `vedio_tab_${type}`;
    place(tab.root, 1 + 155 * index, 0);
    arenaText(tab.node("title"), name, 130);
    arenaTap(tab.node("container"), () => actions.select(type));
    return { type, tab };
  }));
  const [draw] = await Promise.all([recordingList(window.node("scrollCon"), actions), plusImage(window.node("background"), "bg/bigbg_2.webp")]);
  window.node("Image_2_0").setScale(-1, 1, 1);
  arenaTap(window.node("collect_btn"), () => actions.personal(99));
  arenaTap(window.node("myself_btn"), () => actions.personal(1));
  arenaTap(window.node("arrow"), actions.more);
  return { ...window, set(type: number, entries: Recording[], likes: number, more: boolean, status = "", keepPosition = false) {
    tabs.forEach(({ type: tabType, tab }) => {
      tab.node("select_bg").active = tabType === type;
      tab.node("unselect_bg").active = tabType !== type;
    });
    window.node("arrow").active = more;
    arenaText(window.node("like_limit_num"), `今日点赞：${likes}/10`, 195);
    window.node("no_vedio_image").active = !entries.length;
    arenaText(child(window.node("no_vedio_image"), "label"), status || "暂无录像信息", 440);
    draw(entries, keepPosition);
  } };
}

export async function buildPersonalRecordings(parent: Node, actions: RecordingsActions) {
  const window = await plusModal(parent, "vedio/vedio_collect_window", actions.close, ["share_panel"]);
  const draw = await recordingList(window.node("vedio_list"), actions);
  arenaTap(window.node("txt_cn_common_notice"), actions.close);
  return { ...window, set(type: 1 | 99, entries: Recording[], status = "", keepPosition = false) {
    arenaText(window.node("win_title"), type === 99 ? "个人收藏" : "个人记录", 190);
    arenaText(window.node("num_txt"), `${type === 99 ? "收藏数" : "录像数"}：${entries.length}`, 176);
    window.node("no_vedio_image").active = !entries.length;
    arenaText(child(window.node("no_vedio_image"), "label"), status || (type === 99 ? "暂无录像收藏" : "暂无个人记录"), 440);
    draw(entries, keepPosition, type === 1);
  } };
}

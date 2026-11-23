import { Color, HorizontalTextAlignment, Node, Sprite } from "cc";
import { dungeonTap } from "./dungeonwidgets";
import { activityRows, scheduledAims, sevenLoginStatus, type FestivalConfig, type FestivalState, type ScheduleAim } from "./festivalactivitydata";
import { activityWindow, button, centeredNote, frame, image, list, note, panel, part, rewards, tabbedWindow, text } from "./festivalwidgets";
import { place, sizeOf } from "./inventorydialog";
import { uiNode } from "./moduleui";

export interface FestivalActions {
  close(): void;
  select(tab: number): void;
  choose(id: number): void;
  claim(id: number): void;
  notice(message: string): void;
  rule(title: string, description: string): void;
  shortcut(target: string): void;
}

export interface FestivalSurface {
  root: Node;
  paint(state: FestivalState): void;
  clock(text: string): void;
}

const ACTION_BG = "bg/action/";
const SEVEN_ART = "ui/actionsevenlogin/actionsevenlogin.json";
const DAYS = "一二三四五六七";

export async function buildSevenLogin(parent: Node, config: FestivalConfig, actions: FestivalActions): Promise<FestivalSurface> {
  const built = await activityWindow(parent, "action/action_seven_login_window", actions.close);
  const cards = await Promise.all(config.login.map(async (_row, index) => {
    const day = index + 1;
    const card = await panel(part(built, `day${day}`), "action/action_seven_login_item");
    card.root.name = `seven_login_day_${day}`;
    text(part(card, "title"), `第${DAYS[index]}天`);
    await frame(part(card, "icon"), SEVEN_ART, `txt_cn_seven_login_item_${day}.png`);
    dungeonTap(part(card, "main_container"), () => actions.choose(day));
    return card;
  }));
  const goods = part(built, "goods_con"), take = part(built, "btn");
  const { width, height } = sizeOf(goods);
  const status = note(built.root, "login_status", "", 360, 1100, 490, 48, 25, Color.WHITE);
  const portrait = part(built, "model_icon"), title = part(built, "title");
  let day = 0, variant = 0;
  const previews = config.login.map((items, index) => {
    const holder = uiNode(goods, `seven_login_rewards_${index + 1}`, 0, 0, width, height);
    place(holder, width / 2, height / 2);
    holder.active = false;
    return { holder, items, built: false };
  });
  take.name = "get_btn";
  dungeonTap(take, () => actions.claim(day));
  return {
    root: built.root,
    paint(model) {
      const current = model.selection;
      const selected = sevenLoginStatus(model.info, current);
      const open = Number(model.info?.type) === 0;
      status.string = model.loaded && !open ? "七天登陆暂未开放" : "";
      cards.forEach((card, index) => {
        const cardDay = index + 1, received = sevenLoginStatus(model.info, cardDay);
        part(card, "select").active = cardDay === current;
        part(card, "get").active = received === 3;
        text(part(card, "title"), received === 2 ? "可领取" : `第${DAYS[index]}天`);
      });
      button(take, selected === 3 ? "已领取" : "领取");
      const sprite = take.getComponent(Sprite);
      if (sprite) sprite.grayscale = model.busy || selected !== 2;
      text(part(built, "day_label"), current ? `第${DAYS[current - 1]}天` : "");
      if (day === current) return;
      day = current;
      const next = day <= 2 ? 1 : 2;
      if (next !== variant) {
        variant = next;
        void Promise.all([image(portrait, `${ACTION_BG}action_seven_bg${next}.webp`),
          image(title, `${ACTION_BG}txt_cn_action_seven_login_title${next}.webp`)]).catch(console.warn);
      }
      previews.forEach(({ holder }, index) => { holder.active = index + 1 === day; });
      const preview = previews[day - 1];
      if (preview && !preview.built) {
        preview.built = true;
        void rewards(preview.holder, preview.items, 1, 15, 10, actions.notice, "left").catch(console.warn);
      }
    },
    clock() {},
  };
}

export async function buildFestivalLogin(parent: Node, entry: Extract<FestivalState["entry"], { kind: "festival" }>,
  actions: FestivalActions): Promise<FestivalSurface> {
  const built = await activityWindow(parent, "action/action_festval_login_window", actions.close);
  const timer = part(built, "festval_time"), close = part(built, "close_btn"), viewport = part(built, "good_cons");
  place(close, 620, 1230);
  if (entry.icon === 908) {
    place(timer, 360, 944);
    text(timer, "").color = new Color(53, 255, 20, 255);
  } else if (entry.icon === 1102) {
    place(timer, 360, 942);
    text(timer, "").color = new Color(255, 214, 220, 255);
  }
  const background = part(built, "background");
  await Promise.all([
    image(background, entry.banner ? `${ACTION_BG}${entry.banner}.webp` : ""),
    frame(close, "ui/festvallogin/festvallogin.json", entry.icon === 1101 ? "10004.png" : "10003.png"),
  ]);
  if (!background.getComponent(Sprite)?.spriteFrame) {
    note(part(built, "bg"), "festival_title", entry.title, 360, 1000, 430, 42, 30, Color.WHITE);
  }
  const empty = centeredNote(viewport, "暂无开放的活动");
  let timeText = "";
  const draw = list<ScheduleAim>(viewport, 176, "action/action_festval_item", async (row, aim) => {
    row.root.name = `festival_aim_${aim.id}`;
    const name = note(row.root, "aim_name", aim.title, 15, 149, 632, 36, 26);
    sizeOf(name.node).setAnchorPoint(0, .5);
    name.horizontalAlign = HorizontalTextAlignment.LEFT;
    const claim = part(row, "btn_get"), tips = part(row, "tips_label");
    button(claim, "领取");
    text(tips, "未满足条件");
    claim.active = aim.status === 1;
    tips.active = aim.status === 0;
    part(row, "has_bg").active = aim.status === 2;
    dungeonTap(claim, () => actions.claim(aim.id));
    await rewards(part(row, "goods_con"), aim.rewards, .85, 15, 3, actions.notice, "left");
  }, 8, 11);
  return {
    root: built.root,
    paint(model) {
      const items = scheduledAims(model.info);
      timeText = String(activityRows(model.info, "args").find(arg => Number(arg.args_key) === 24)?.args_str ?? model.schedule[0]?.time ?? "");
      empty.node.active = model.loaded && !items.length;
      draw(items);
    },
    clock(value) { text(timer, value === "已结束" ? value : timeText || value, 570); },
  };
}

export async function buildScheduledActivities(parent: Node, actions: FestivalActions): Promise<FestivalSurface> {
  const shell = await tabbedWindow(parent, "welfare/welfare_main_view", actions.close, actions.select);
  const built = await panel(shell.body, "action/action_hero_expedit_panel", -40, -66);
  const timer = part(built, "label_time"), heading = part(built, "title_con"), rule = part(built, "btn_rule");
  const title = note(heading, "activity_title", "", 352, 78, 500, 56, 30, Color.WHITE);
  const empty = centeredNote(built.root, "暂无开放的活动");
  ["rank_btn", "reward_btn"].forEach(name => { part(built, name).active = false; });
  text(part(built, "label_time_key"), "剩余时间：", 98);
  let latest: FestivalState, banner = "";
  dungeonTap(rule, () => {
    const tab = latest.schedule.find(row => row.id === latest.tab);
    if (tab?.rule) actions.rule(tab.title, tab.rule);
  });
  const draw = list<ScheduleAim>(part(built, "charge_con"), 150, "welfare/luxury_item", async (row, aim) => {
    row.root.name = `scheduled_aim_${aim.id}`;
    const container = part(row, "main_container"), claim = part(row, "btn_get"), locked = part(row, "btn_goto");
    const label = note(container, "aim_name", aim.title, 14, 127, 546, 34, 24);
    sizeOf(label.node).setAnchorPoint(0, .5);
    label.horizontalAlign = HorizontalTextAlignment.LEFT;
    text(part(row, "text_tesk"), "");
    button(claim, "领取", "Text_7");
    button(locked, "未达成", "Text_7_0");
    if (locked.getComponent(Sprite)) locked.getComponent(Sprite)!.grayscale = true;
    claim.active = aim.status === 1;
    locked.active = aim.status === 0;
    part(row, "has_get").active = aim.status === 2;
    dungeonTap(claim, () => actions.claim(aim.id));
    await rewards(part(row, "good_cons"), aim.rewards, .8, 5, 3, actions.notice, "left");
  }, 0);
  return {
    root: shell.root,
    paint(model) {
      latest = model;
      shell.paint(model.schedule.map(({ id, title, icon }) => ({ id, title, icon })), model.tab, model.attention);
      const selected = model.schedule.find(row => row.id === model.tab);
      const next = selected ? selected.banner || "txt_cn_welfare_banner11" : "";
      if (next !== banner) {
        banner = next;
        const asset = /^[\w-]+$/.test(next) ? `ui/welfare/welfare_banner/${next}.webp` : "";
        void image(part(built, "title_img"), asset).catch(console.warn);
      }
      title.string = selected?.title ?? "";
      rule.active = Boolean(selected?.rule);
      const aims = scheduledAims(model.info);
      empty.node.active = model.loaded && !aims.length;
      empty.string = selected ? "暂无活动奖励" : "暂无开放的活动";
      draw(aims);
    },
    clock(value) { text(timer, value, 305); },
  };
}

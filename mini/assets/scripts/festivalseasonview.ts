import { Color, Node, Sprite } from "cc";
import { dungeonTap } from "./dungeonwidgets";
import type { FestivalActions, FestivalSurface } from "./festivalactivityview";
import { activityWindow, button, centeredNote, image, list, panel, part, rewards, text } from "./festivalwidgets";
import type { FestivalState } from "./festivalactivitydata";
import { growthLevelReached, growthLevelStatus, growthShortcut, growthTasks,
  type GrowthLevel, type GrowthPeriod, type GrowthTask } from "./growthactivitydata";
import { place } from "./inventorydialog";
import { uiNode } from "./moduleui";

const ROOT = "orderaction/";
const ART = "bg/orderaction/";
type Level = GrowthLevel & { status: number };

export async function buildSeasonActivity(parent: Node, entry: Extract<FestivalState["entry"], { kind: "season" }>,
  period: GrowthPeriod | undefined, actions: FestivalActions): Promise<FestivalSurface> {
  const built = await activityWindow(parent, ROOT + "orderaction_main_window1", actions.close);
  const body = part(built, "main_container");
  const [levels, tasks] = await Promise.all([
    panel(body, ROOT + "reward_panel1", (706 - 651) / 2, 394 - 558 / 2),
    panel(body, ROOT + "tesk_panel1", (706 - 651) / 2, 394 - 558 / 2),
  ]);
  const footer = part(built, "banner_botton"), header = part(built, "title_barner");
  place(header, 353, 678);
  place(footer, 353, entry.period === 7 ? -30 : entry.period === 8 || entry.period === 9 ? -57 : entry.period === 10 ? -13 : 5);
  await Promise.all([
    image(header, `${ART}orderaction_top${entry.period}.webp`),
    image(footer, `${ART}orderaction_buttom${entry.period}.webp`),
  ]);
  text(part(built, "Text_1"), entry.title, 235);
  text(part(built, "Text_21"), "战令等级", 108);
  text(part(built, "Text_4"), "剩余时间：", 146);
  text(part(built, "activity_time"), "完成任务提升等级，领取奖励", 360);
  text(part(levels, "Text_1"), "等级");
  text(part(levels, "Text_1_0"), "奖励");
  text(part(levels, "Text_1_1"), "进阶奖励");
  text(part(levels, "Text_2"), "奖励预览");
  const lock = part(levels, "lock_image"), all = part(built, "all_get");
  part(levels, "btn_change_advance").active = false;
  ["btn_open_lock", "btn_untie_reward", "advance_card_buy", "btn_buy_lev", "btn_rule"].forEach(name => { part(built, name).active = false; });
  button(all, "一键领取", "Text_6");
  dungeonTap(all, () => actions.claim(0));

  const tabs = [1, 2].map((id, index) => {
    const tab = part(built, `tab_${id}`);
    button(tab, index === 0 ? "奖励" : "任务", "name");
    dungeonTap(tab, () => actions.select(id));
    return tab;
  });
  const groups = ["每日任务", "每周任务", "周期任务"].map((title, index) => {
    const tab = part(tasks, `tab_task_${index + 1}`);
    text(tab.getChildByName("title_name")!, title, 118);
    dungeonTap(tab, () => actions.choose(index + 1));
    return tab;
  });
  const drawLevels = list<Level>(part(levels, "goods_item"), 116, ROOT + "reward_item1", async (row, level) => {
    row.root.name = `season_level_${level.level}`;
    text(part(row, "lev_num"), level.level, 85);
    part(row, "mark").active = level.status === 2;
    const free = uiNode(part(row, "main_container"), "free_reward", 0, 0, 204, 110);
    place(free, 263, 58);
    const tap = (message: string) => level.status === 1 ? actions.claim(level.level) : actions.notice(message);
    await Promise.all([rewards(free, level.free, .8, 10, 0, tap),
      rewards(part(row, "goods_item"), level.premium, .8, 10, 0, tap)]);
  }, 0);
  const drawTasks = list<GrowthTask>(part(tasks, "task_item"), 116, ROOT + "tesk_item1", async (row, task) => {
    row.root.name = `season_task_${task.id}`;
    text(part(row, "big_title_head"), "");
    const title = part(row, "big_title");
    place(title, 132, 77);
    text(title, task.desc || task.title, 351);
    text(part(row, "small_title"), `${task.value}/${task.target}`, 310);
    const claim = part(row, "btn_get"), next = part(row, "btn_goto"), target = growthShortcut(task);
    button(claim, "领取", "Text_3");
    button(next, target ? "前往" : "未达成", "Text_3");
    claim.active = task.status === 1;
    next.active = task.status === 0;
    part(row, "spr_get").active = task.status === 2;
    dungeonTap(claim, () => actions.claim(task.id));
    if (target) dungeonTap(next, () => actions.shortcut(target));
    else if (next.getComponent(Sprite)) next.getComponent(Sprite)!.grayscale = true;
    const award = uiNode(part(row, "main_container"), "task_reward", 0, 0, 98, 98);
    place(award, 59, 57);
    await rewards(award, task.rewards, .8, 10, 0, actions.notice);
  }, 0);

  let preview = 0;
  const previewPort = part(levels, "slide_goods_item");
  const empty = centeredNote(part(built, "Image_3"), "本期活动暂未开放");
  const fill = part(built, "bar").getComponent(Sprite);
  return {
    root: built.root,
    paint(model) {
      const state = model.order;
      const open = state?.period === entry.period && !!period;
      const isLevels = model.tab === 1;
      empty.node.active = model.loaded && !open;
      levels.root.active = open && isLevels;
      tasks.root.active = open && !isLevels;
      tabs.forEach((tab, index) => {
        tab.getChildByName("select")!.active = index === model.tab - 1;
        tab.active = open;
      });
      const rank = open ? state.level : 0;
      text(part(built, "level_num"), open ? rank : "", 100);
      const goal = open ? period.levels.find(row => !growthLevelReached(state, row)) : undefined;
      const reached = open ? period.levels.find(row => row.level === rank)?.exp ?? 0 : 0;
      if (fill) fill.fillRange = open ? goal ? Math.max(0, Math.min(1, (state.exp - reached) / Math.max(1, goal.exp - reached))) : 1 : 0;
      text(part(built, "bar_num"), open ? goal ? `${state.exp}/${goal.exp}` : `${state.exp}` : "", 222);
      const rows = open ? period.levels.map(level => ({ ...level, status: growthLevelStatus(state, level) })) : [];
      all.active = open && isLevels;
      const allSprite = all.getComponent(Sprite);
      if (allSprite) allSprite.grayscale = model.busy || !rows.some(row => row.status === 1);
      if (!open) return;
      lock.active = !state.premium;
      if (isLevels) {
        drawLevels(rows);
        const next = goal ?? rows[rows.length - 1];
        text(part(levels, "lev_num"), next ? `${next.level}级` : "", 100);
        if (next && next.level !== preview) {
          preview = next.level;
          previewPort.children.slice().forEach(node => { node.active = false; node.destroy(); });
          const holder = uiNode(previewPort, "preview_rewards", 0, 0, 258, 109);
          place(holder, 129, 54.5);
          void rewards(holder, next.premium, .8, 10, 0, actions.notice).catch(console.warn);
        }
      } else {
        const allTasks = growthTasks(state, period);
        groups.forEach((tab, index) => {
          tab.getChildByName("select")!.active = index + 1 === model.selection;
          tab.getChildByName("redpoint")!.active = allTasks.some(task => task.category === index + 1 && task.status === 1);
        });
        drawTasks(allTasks.filter(task => task.category === model.selection));
      }
    },
    clock(value) { text(part(built, "time_text"), value, 250).color = Color.WHITE; },
  };
}

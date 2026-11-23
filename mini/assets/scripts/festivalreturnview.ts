import { Color, HorizontalTextAlignment, Node, Sprite } from "cc";
import { dungeonTap } from "./dungeonwidgets";
import { activityRows, type ReturnConfig } from "./festivalactivitydata";
import type { FestivalActions, FestivalSurface } from "./festivalactivityview";
import { button, centeredNote, image, list, note, panel, part, resizeLabel, rewards, tabbedWindow, text } from "./festivalwidgets";
import { itemIcon, loadInventoryArt, place, sizeOf } from "./inventorydialog";
import { INK, plainText, uiNode } from "./moduleui";

const ROOT = "returnaction/returnaction_";
const ART = "bg/returnaction/";
type Row = { id: number; status: number; value: number; target: number };

export async function buildReturnActivity(parent: Node, config: ReturnConfig, actions: FestivalActions): Promise<FestivalSurface> {
  const shell = await tabbedWindow(parent, ROOT + "main_window", actions.close, actions.select);
  const [gift, wish, tasks, sign, art] = await Promise.all([
    panel(shell.body, ROOT + "privilege_panel", -40, -81), panel(shell.body, ROOT + "summon_panel", -40, -82),
    panel(shell.body, ROOT + "task_panel", -40, -66), panel(shell.body, ROOT + "task_panel", -40, -66), loadInventoryArt(),
  ]);
  sign.root.name = "returnaction_signin_panel";
  const panels = new Map([[101, gift.root], [102, wish.root], [103, tasks.root], [104, sign.root]]);
  const timers = new Map([[101, part(gift, "remain_time")], [102, part(wish, "time_num")],
    [103, part(tasks, "label_time")], [104, part(sign, "label_time")]]);
  const empty = centeredNote(shell.body, "暂无回归活动或未满足回归条件");
  const receiveGift = part(gift, "btn_buy"), giftBody = part(gift, "main_container");
  const intro = resizeLabel(part(gift, "Text_1"), 330, 70);
  intro.string = "我们准备了一些特权和奖励\n可以帮你更快地融入游戏";
  const details = note(giftBody, "return_description", plainText(config.tabs[101].tips), 100, 480, 530, 170, 20, new Color(112, 109, 183));
  sizeOf(details.node).setAnchorPoint(0, 1);
  details.horizontalAlign = HorizontalTextAlignment.LEFT;
  text(part(gift, "Text_4"), "剩余时间：", 106);
  dungeonTap(receiveGift, () => actions.claim(0));
  [tasks, sign].forEach((built, index) => {
    const tab = config.tabs[103 + index], summary = part(built, "desc_txt");
    place(summary, index === 0 ? 56 : 100, 56);
    text(summary, tab.tips, 475);
    text(part(built, "label_time_key"), "剩余时间：", 98);
    ["icon_count", "icon", "btn_rule"].forEach(name => { part(built, name).active = false; });
  });

  const [ticket, price] = config.drawCost;
  const single = part(wish, "summon_btn_1"), multi = part(wish, "summon_btn_10");
  dungeonTap(single, () => actions.claim(1));
  dungeonTap(multi, () => actions.claim(10));
  ["preview_btn", "award_btn"].forEach(name => { part(wish, name).active = false; });
  text(part(wish, "time_txt"), "剩余时间：", 110);
  text(part(wish, "cur_num_txt"), "已祈愿：", 94);
  const wishTimers = [single, multi].map(node => note(node, "draw_cost", "", 120.5, 22, 174, 29, 18, Color.WHITE));

  await Promise.all([
    image(part(gift, "load_bg"), `${ART}${config.tabs[101].panel_res}.webp`),
    image(part(tasks, "title_img"), `${ART}${config.tabs[103].panel_res}.webp`),
    image(part(sign, "title_img"), `${ART}${config.tabs[104].panel_res}.webp`),
    image(part(wish, "item_icon"), itemIcon(art.items, ticket)),
    rewards(part(gift, "goods_item"), config.gift, .9, 10, 0, actions.notice),
    rewards(part(wish, "award_panel"), config.drawShowcase.flat(), .9, 10, 0, actions.notice),
  ]);

  const taskList = list<Row>(part(tasks, "goods_item"), 144, ROOT + "task_item", async (row, task) => {
    row.root.name = `return_task_${task.id}`;
    const original = config.tasks.find(item => item.id === task.id);
    text(part(row, "title_name"), original?.title ?? `任务 ${task.id}`, 365);
    text(part(row, "title_desc"), `${original?.desc ?? ""} (${task.value}/${task.target})`, 365);
    text(part(row, "time_lab"), "");
    const claim = part(row, "btn_get"), locked = part(row, "btn_goto");
    button(claim, "领取", "Text_8");
    button(locked, "未达成", "Text_8");
    if (locked.getComponent(Sprite)) locked.getComponent(Sprite)!.grayscale = true;
    claim.active = task.status === 1;
    locked.active = task.status === 0;
    part(row, "get_spr").active = task.status === 2;
    dungeonTap(claim, () => actions.claim(task.id));
    const item = uiNode(part(row, "main_container"), "task_reward", 0, 0, 110, 110);
    place(item, 71, 69);
    await rewards(item, original?.award ?? [], .9, 10, 0, actions.notice);
  }, 4);

  const signList = list<Row>(part(sign, "goods_item"), 156, ROOT + "signin_item", async (row, day) => {
    row.root.name = `return_signin_${day.id}`;
    const body = part(row, "main_container");
    const name = note(body, "signin_day", `累计登陆${day.id}天`, 20, 124, 400, 32, 24, INK);
    sizeOf(name.node).setAnchorPoint(0, .5);
    name.horizontalAlign = HorizontalTextAlignment.LEFT;
    note(body, "signin_progress", `(${day.value}/${day.id})`, 596, 124, 130, 32, 24, INK);
    const claim = part(row, "btn_get"), stamp = part(row, "spr_get");
    button(claim, "领取", "Text_1");
    claim.active = day.status !== 2;
    stamp.active = day.status === 2;
    if (claim.getComponent(Sprite)) claim.getComponent(Sprite)!.grayscale = day.status !== 1;
    dungeonTap(claim, () => actions.claim(day.id));
    await rewards(part(row, "goods_con"), config.signin.find(item => item.day === day.id)?.rewards ?? [], .8, 10, 0, actions.notice, "left");
  }, 4);

  let current = 0;
  return {
    root: shell.root,
    paint(model) {
      current = model.tab;
      shell.paint(model.tabs, current, model.attention);
      panels.forEach((node, id) => { node.active = id === current; });
      empty.node.active = model.loaded && !model.tabs.length;
      const info = model.info;
      if (current === 101) {
        receiveGift.active = !!info;
        button(receiveGift, Number(info?.flag) === 0 ? "领取" : "已领取", "Text_6");
        const sprite = receiveGift.getComponent(Sprite);
        if (sprite) sprite.grayscale = model.busy || Number(info?.flag) !== 0;
      } else if (current === 102) {
        const draws = Number(info?.draw_time || 0), cap = Number(info?.limit_draw_time || 0), free = Number(info?.free_time) > 0;
        text(part(wish, "cur_num"), `${draws}/${cap}`, 76);
        text(part(wish, "item_num_txt"), model.balance, 98);
        [single, multi].forEach(node => { node.active = !!info && draws < cap; });
        button(single, "祈愿1次");
        button(multi, "祈愿10次");
        wishTimers[0].string = free ? "免费" : `${price} 英雄祈愿券`;
        wishTimers[1].string = `${price * Math.min(10, Math.max(0, cap - draws))} 英雄祈愿券`;
      } else if (current === 103) {
        taskList(activityRows(info, "quest_list").map(row => ({ id: Number(row.id), status: Number(row.finish),
          value: Number(row.value), target: Number(row.target_val) })));
      } else if (current === 104) {
        signList(activityRows(info, "status_list").map(row => ({ id: Number(row.day), status: Number(row.status),
          value: Math.min(Number(row.day), model.returnDay), target: Number(row.day) })));
      }
    },
    clock(value) { const timer = timers.get(current); if (timer) text(timer, value, current === 101 ? 136 : 305); },
  };
}

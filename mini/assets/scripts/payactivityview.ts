import { BlockInputEvents, Color, Node } from "cc";
import { dungeonRewardGrid, dungeonScroll, dungeonTap, dungeonText, fitDungeonBackground } from "./dungeonwidgets";
import { itemName, loadInventoryArt, place, sizeOf } from "./inventorydialog";
import { uiNode } from "./moduleui";
import { availableFunds, availableLimited, rowById, rows, STONE_ACTIVITY, STONE_PACK, stoneRemaining, value, yuan,
  type Fund, type LimitedGift } from "./paydata";
import { payButton, payCountdown, payFrame, payImage, payLayout, payList, payNote, payRewards, payWindow, type PayView } from "./paywidgets";
import type { Msg } from "./shared/proto/codec";

interface WelfareTab { id: number; title: string; icon?: number; ready?: boolean }

async function welfareWindow(parent: Node, view: PayView, items: WelfareTab[], id: number) {
  const { root, byName } = await payWindow(parent, "welfare/welfare_main_view", view.close);
  const get = (name: string) => byName.get(name)!;
  const background = get("background");
  await Promise.all([payImage(background, "bg/welfare/welfare_bg.webp"),
    payImage(get("tab_sprite_bg"), "bg/welfare/welfare_bg_1.webp"),
    payImage(get("sprite_tab"), "bg/welfare/welfare_tab.webp")]);
  fitDungeonBackground(root, background);
  place(get("main_container"), 360, 1084);
  const panel = get("scroll_container"), scroll = dungeonScroll(panel, "x");
  await Promise.all(items.map(async (item, index) => {
    const { root: tab, byName: nodes } = await payLayout(scroll.content, "welfare/welfare_tab");
    const selected = item.id === id;
    place(tab, 50 + index * 128, 79 - sizeOf(panel).height - sizeOf(tab).height / 2);
    dungeonText(nodes.get("name")!, item.title, 120);
    nodes.get("red_point")!.active = Boolean(item.ready);
    const icon = nodes.get("icon")!, highlight = nodes.get("select")!;
    icon.active = Boolean(item.icon);
    if (icon.active) await payImage(icon, `ui/welfare/action_icon/welfare_icon_${item.icon}.webp`);
    highlight.active = selected;
    if (selected) await payFrame(highlight, "ui/welfaretab/welfaretab.json", "welfaretab_1.png");
    if (!selected) dungeonTap(tab, () => view.select(item.id));
  }));
  scroll.resize(100 + items.length * 128);
  scroll.scrollTo(Math.max(0, items.findIndex(item => item.id === id) * 128 - 256));
  ["top_sprite1", "top_sprite2"].forEach(name => get(name).setSiblingIndex(panel.children.length - 1));
  return get("container");
}

export async function buildFunds(parent: Node, view: PayView) {
  const list = view.state(24700), funds = availableFunds(view.tables, list);
  const current = funds.find(fund => fund.id === view.selected) ?? funds[0];
  const body = await welfareWindow(parent, view, funds.map(fund => ({ id: fund.id, title: fund.name, icon: fund.icon,
    ready: value(rowById(list, "ids", fund.id)?.status) === 1 })), current?.id ?? 0);
  if (!current) { payNote(body, "empty", "暂无开放的基金", 320, 365, 580, 70, 30, Color.WHITE); return; }
  await fundPanel(body, view, current);
}

async function fundPanel(body: Node, view: PayView, fund: Fund) {
  const { root, byName } = await payLayout(body, "action/action_fund_panel");
  const get = (name: string) => byName.get(name)!;
  place(root, -40, -81);
  const detail = view.fund(fund.id), status = value(detail?.status);
  const group = fundRewards(view, fund.id);
  const product = view.tables.products.find(item => item.id === fund.charge_id);
  await payImage(get("image_bg"), `bg/action/txt_cn_action_fund_bg_${fund.id === 101 ? 1 : 2}.webp`);
  const preview = get("btn_award");
  preview.active = group.length > 0;
  dungeonTap(preview, () => view.fundAwards(fund.id));
  get("not_buy_panel").active = Boolean(detail) && status === 0;
  get("buy_panel").active = Boolean(detail) && status !== 0;
  if (!detail) payNote(get("main_container"), "unknown", "暂无基金状态", 360, 70, 470, 55, 26, Color.WHITE);
  else if (status === 0) payButton(get("buy_btn"), product ? yuan(product.cents) : "暂不可买", product ? () => view.order(product.id) : undefined);
  else {
    const end = value(detail.endtime);
    dungeonText(get("total_day_txt"), `当前累计：${value(detail.current_day)}天`, 290);
    dungeonText(get("txt_time"), end ? `剩余 ${payCountdown(end, view.now)}` : "", 230);
    payButton(get("get_btn"), status === 1 ? "领取" : status === 2 ? "今日已领" : "暂不可领",
      status === 1 ? () => view.claim(24702, { id: fund.id }) : undefined);
  }
  const seen = new Map<number, number>();
  group.forEach(day => day.forEach(([item, count]) => seen.set(item, Math.max(seen.get(item) ?? 0, count))));
  await dungeonRewardGrid(get("goods_list"), Array.from(seen.entries()).slice(0, 10), 5, 103, .72);
}

function fundRewards(view: PayView, id: number) {
  return view.tables.fund_awards[value(view.fund(id)?.group_id) - 1] ?? [];
}

export async function buildFundAwards(parent: Node, view: PayView, id: number, close: () => void) {
  const { byName } = await payWindow(parent, "action/action_fund_award_window");
  const shade = byName.get("background")!;
  sizeOf(shade).setContentSize(2160, 3840);
  dungeonTap(shade, close);
  byName.get("main_panel")!.addComponent(BlockInputEvents);
  const scroll = dungeonScroll(byName.get("list_panel")!);
  const awards = fundRewards(view, id);
  await Promise.all(awards.map(async (day, index) => {
    const { root, byName: nodes } = await payLayout(scroll.content, "action/action_fund_item");
    place(root, (index % 5) * 124, -12 - Math.floor(index / 5) * 154 - sizeOf(root).height);
    dungeonText(nodes.get("txt_time")!, `累计${index + 1}天`, 106);
    await payFrame(nodes.get("image_bg")!, "ui/actionfund/actionfund.json", "actionfund_1002.png");
    const slot = uiNode(root, "fund_reward", 57.5, 78, 103, 98);
    await payRewards(slot, day, .75, view.toast);
  }));
  scroll.resize(Math.ceil(awards.length / 5) * 154 + 12);
}

export async function buildLimited(parent: Node, view: PayView) {
  const frame = view.state(21210);
  const gifts = availableLimited(view.tables, frame);
  const gift = gifts.find(item => item.pos === view.selected) ?? gifts[0];
  const items = gifts.map(item => ({ id: item.pos, title: item.name, icon: item.icon }));
  const body = await welfareWindow(parent, view, gift ? items : [{ id: 0, title: "限时礼包" }], gift?.pos ?? 0);
  const { root, byName } = await payLayout(body, "action/action_limit_gift_main_panel");
  place(root, -40, -82);
  const state = rowById(frame, "gifts", gift?.pos ?? 0);
  if (gift && state) {
    await limitedOffer(view, byName, gift, state);
  } else {
    ["title_img", "level_img", "time_val", "value", "comfirm_btn"].forEach(name => { byName.get(name)!.active = false; });
    payNote(byName.get("main_container")!, "empty", "暂无可购买的限时礼包", 360, 390, 580, 80, 32, Color.WHITE);
  }
}

async function limitedOffer(view: PayView, nodes: Map<string, Node>, gift: LimitedGift, state: Msg) {
  const get = (name: string) => nodes.get(name)!;
  const end = value(state.end_time), count = value(state.num);
  const live = end > view.now && count > 0;
  const product = view.tables.products.find(item => item.id === gift.charge_id);
  dungeonText(get("time_val"), `${gift.name}　${live ? `剩余 ${payCountdown(end, view.now)}` : "已结束"}`, 596);
  dungeonText(get("value"), `剩余：${count}`, 135);
  payButton(get("comfirm_btn"), live && product ? yuan(product.cents) : "不可购买",
    live && product ? () => view.order(product.id) : undefined);
  await Promise.all([payImage(get("title_img"), `bg/limit_gift/${gift.banner}.webp`),
    payImage(get("level_img"), `bg/limit_gift/${gift.level_art}.webp`),
    payRewards(get("item_scrollview"), gift.items, .84, view.toast)]);
}

export async function buildStoneShop(parent: Node, view: PayView) {
  const activity = rows(view.state(16601), "holiday_list").find(row => value(row.bid) === STONE_ACTIVITY);
  const visible = activity && value(activity.remain_sec) > 0;
  const title = "海楼石商城";
  const config = view.tables.stone;
  const body = await welfareWindow(parent, view, [{ id: STONE_ACTIVITY, title, icon: value(activity?.ico) || 78 }], STONE_ACTIVITY);
  const { root, byName } = await payLayout(body, "action/action_hero_expedit_panel", ["rank_btn", "reward_btn", "Sprite_3"]);
  const get = (name: string) => byName.get(name)!;
  place(root, -40, -66);
  await payImage(get("title_img"), "ui/welfare/welfare_banner/txt_cn_welfare_banner24.webp");
  const rule = get("btn_rule");
  place(rule, 670, 120);
  dungeonTap(rule, () => view.message(title, "活动开放时可消耗背包里的海楼石进行兑换。海楼石礼包使用扫码订单，由后台确认发货。",
    { label: "海楼石礼包", action: () => view.order(STONE_PACK) }));
  dungeonText(get("label_time"), visible ? payCountdown(view.now + value(activity.remain_sec), view.now) : "未开放", 285);
  payNote(get("title_con"), "stone_balance", `持有：${view.balance(config.item)}`, 579, 21, 228, 32, 22, Color.WHITE);
  const data = view.state(16688), area = get("charge_con");
  if (!visible || !data) { payNote(area, "empty", visible ? "暂无兑换数据" : "海楼石商城暂未开放", 347, 448, 600, 64, 30, Color.WHITE); return; }
  const art = await loadInventoryArt();
  await payList(area, config.goods, 150, "action/action_mysterious_store_item", async ({ byName: nodes }, offer) => {
    const remaining = stoneRemaining(offer, data);
    const label = offer.award.map(([item]) => itemName(art.items, item)).join("、");
    const cost = offer.expend.map(([item, count]) => `${itemName(art.items, item)} × ${count}`).join("、");
    const sufficient = offer.expend.every(([item, count]) => view.balance(item) >= count);
    dungeonText(nodes.get("txt_title")!, label, 405);
    dungeonText(nodes.get("txt_task")!, Number.isFinite(remaining) ? `剩余：${remaining}` : "不限", 160);
    nodes.get("img_has_get")!.active = remaining <= 0;
    const button = nodes.get("btn_exchange")!;
    button.active = remaining > 0;
    payButton(button, sufficient ? "兑换" : "海楼石不足", remaining > 0 && sufficient ? () => view.spend(16689, { id: offer.id, num: 1 },
      `消耗 ${cost} 兑换 ${label}？`) : undefined, "txt_exchange");
    await Promise.all([payRewards(nodes.get("cost_good_cons")!, offer.expend, .72, view.toast),
      payRewards(nodes.get("get_good_cons")!, offer.award, .72, view.toast)]);
  });
}

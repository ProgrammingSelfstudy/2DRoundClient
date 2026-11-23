import { BlockInputEvents, Color, Node } from "cc";
import { dungeonEffect, dungeonTap, dungeonText, fitDungeonBackground } from "./dungeonwidgets";
import { place, sizeOf } from "./inventorydialog";
import { dayChargeRewards, FIRST_DAY_HEROES, FIRST_HEROES, firstChargeAction, firstChargeEntries, firstTierTitle,
  rowById, rows, value, yuan, YUAN_PACK, type FirstChargeEntry, type Reward } from "./paydata";
import { payButton, payCountdown, payDigits, payFrame, payImage, payList, payNote, payRewards, payWindow, type PayView } from "./paywidgets";

export async function buildDayCharge(parent: Node, view: PayView) {
  const { root, byName } = await payWindow(parent, "action/action_day_charge_window");
  const state = view.state(21010), daily = view.tables.daily;
  const status = value(state?.status);
  const shade = byName.get("background")!, body = byName.get("main_container")!;
  sizeOf(shade).setAnchorPoint(.5, .5);
  place(shade, 360, 640);
  fitDungeonBackground(root, shade);
  dungeonTap(shade, view.close);
  byName.get("Sprite_8")!.addComponent(BlockInputEvents);
  const charge = byName.get("btn_charge")!, claim = byName.get("btn_get")!;
  charge.active = Boolean(state) && status === 0;
  claim.active = Boolean(state) && status === 1;
  if (charge.active) {
    dungeonTap(charge, () => view.open("recharge"));
    await dungeonEffect(body, "E24131", "action", 360, 305, true).catch(() => payButton(charge, "前往充值"));
  }
  if (claim.active) dungeonTap(claim, () => view.claim(21011));
  if (!charge.active && !claim.active) payNote(body, "status", state ? "今日已领取" : "暂无首充状态", 360, 304, 310, 64, 30, Color.WHITE);
  const remain = Math.max(0, daily.goal - value(state?.num));
  const [width] = await Promise.all([
    payDigits(body, "charge_num", remain, 5, 241, 614),
    dungeonEffect(body, "E24130", "action", 360, 673, true).catch(() => undefined),
    payRewards(byName.get("good_cons")!, dayChargeRewards(daily, value(view.state(10906)?.open_day)), 0.9, view.toast),
  ]);
  place(byName.get("Sprite_9")!, 241 + width, 583);
}

export async function buildFirstCharge(parent: Node, view: PayView, entry: FirstChargeEntry) {
  const config = firstChargeEntries[entry];
  const { byName } = await payWindow(parent, config.layout, view.close);
  const get = (name: string) => byName.get(name)!;
  const tier = view.selected === 2 ? 2 : 1;
  const first = view.tables.first[config.table];
  const gifts = first.filter(item => item.fid === tier);
  const state = view.state(config.read);
  const legacy = entry === "firstCharge";
  const selecting = entry === "firstChargeNew";
  const preview = byName.get("battle_preview_btn"), extra = byName.get("battle_preview_btn_0");
  if (extra) extra.active = false;
  if (entry === "firstCharge3") {
    get("bg1").active = tier === 1;
    get("bg2").active = tier === 2;
    await payImage(get(tier === 1 ? "bg1" : "bg2"), `bg/action/txt_cn_action_bigbg_${tier === 1 ? 4 : 6}.webp`);
  } else if (!legacy) await payImage(get("bg"), `bg/action/txt_cn_action_bigbg_${config.art}.webp`);
  if (preview) {
    preview.active = entry === "firstCharge3";
    if (preview.active) {
      const bid = FIRST_DAY_HEROES[tier - 1];
      place(preview, tier === 1 ? 130 : 110, tier === 1 ? 520 : 588);
      dungeonText(preview.getChildByName("preview_btn_label")!, "五星预览", 108);
      dungeonTap(preview, () => view.hero(bid, preview));
    }
  }
  if (legacy) {
    const toggle = get("btn_return");
    const atlas = "ui/firstcharge/firstcharge.json";
    await Promise.all([payFrame(get("title_img"), atlas, `txt_cn_firstcharge_${3 + tier}.png`),
      payFrame(toggle.getChildByName("Sprite_2")!, atlas, `txt_cn_firstcharge_${1 + tier}.png`)]);
    dungeonTap(toggle, () => view.select(3 - tier));
  } else {
    [1, 2].forEach(index => {
      const tab = get(`btn_grade_${index}`);
      tab.getChildByName("normal")!.active = index !== tier;
      tab.getChildByName("select")!.active = index === tier;
      dungeonText(tab.getChildByName("title")!, firstTierTitle(index, first.find(item => item.fid === index)?.need_exp ?? 0), 187);
      const banner = byName.get(`title_img_${index}`);
      if (banner) banner.active = index === tier;
      dungeonTap(tab, () => view.select(index));
    });
  }
  const need = gifts[0]?.need_exp ?? 0;
  const total = value(view.state(16712)?.charge_sum);
  get("remain_charge").active = true;
  dungeonText(get("remain_charge"), state && need ? `档位 ${firstTierTitle(tier, need)} · 已累计${yuan(total * 10)}` : "暂无首充状态", selecting ? 236 : 476);
  const action = firstChargeAction(gifts, state, total);
  payButton(get("btn"), action.label, action.claim ? () => view.claim(config.claim, { id: action.claim })
    : action.recharge ? () => view.open("recharge") : undefined);
  await Promise.all(gifts.map(async gift => {
    const item = get(`item_${gift.day}`);
    const status = value(rowById(state, "first_gift", gift.id)?.status);
    let title = `第${gift.day}天`;
    if (entry === "firstCharge3" && gift.day === 1) title += ` · ${view.tables.hero_names[FIRST_DAY_HEROES[tier - 1]]}（五星）`;
    dungeonText(item.getChildByName("title")!, title, 188);
    const got = item.getChildByName("finish_icon")!;
    got.active = status === 2;
    await payRewards(item.getChildByName("scroll")!, gift.items, .70, view.toast);
    if (got.active) got.setSiblingIndex(item.children.length - 1);
  }));
  if (!selecting) return;
  const choice = value(state?.choosen_status), chosen = value(state?.has_choosen_id);
  for (const node of get("container").children) {
    if (node.name.startsWith("Text_2") || ["Sprite_2", "Sprite_2_0", "Sprite_2_1"].includes(node.name)) node.active = false;
  }
  FIRST_HEROES.forEach((bid, index) => {
    const button = get(`btn_${index + 1}`), name = view.tables.hero_names[bid];
    const text = choice === 2 && index + 1 === chosen ? "已选" : choice === 1 ? "选" : "预览";
    payButton(button, `${text}${name}`, choice === 1 ? () => view.message("选择五星英雄",
      `免费领取五星${name}？只可选择一次。`, { label: "领取", action: () => view.claim(21014, { id: index + 1 }) })
      : () => view.hero(bid, button), "Text_1");
  });
}

export async function buildSmallGift(parent: Node, view: PayView) {
  const { byName } = await payWindow(parent, "action/action_one_cent_gift_window", view.close);
  const get = (name: string) => byName.get(name)!;
  const frame = view.state(16651), yuanGift = view.entry === "yuanGift";
  const state = yuanGift && value(frame?.period) === 1 ? frame : undefined;
  const bought = value(state?.is_buy) === 1;
  const end = value(state?.end_time), open = Boolean(state) && (!end || end > view.now);
  ["price_img", "original_price", "original_price_val", "scribing", "time_text", "time_text_val"].forEach(name => { get(name).active = false; });
  await payImage(get("image_bg"), "ui/onecent/onecent_bg.webp");
  const product = view.tables.products.find(item => item.id === YUAN_PACK);
  payButton(get("btn_buy"), !yuanGift ? "0.1元暂未开放" : bought ? "已购买" : open && product ? `${yuan(product.cents)}购买` : "暂未开放",
    open && !bought && product ? () => view.order(product.id) : undefined);
  if (end) {
    get("time_text").active = get("time_text_val").active = true;
    dungeonText(get("time_text_val"), payCountdown(end, view.now), 250);
  }
  const area = get("goods_item");
  if (!state) {
    payNote(area, "unavailable", yuanGift ? "暂无活动数据" : "服务器尚未开放 0.1 元礼包。", 360, 220, 564, 70, 28, Color.WHITE);
    return;
  }
  await payList(area, view.tables.small, 115, "action/action_one_cent_gift_item", async ({ byName: nodes }, reward) => {
    const finish = value(rowById(state, "list", reward.id)?.finish);
    dungeonText(nodes.get("condition_txt")!, reward.power ? `战力达到 ${reward.power}` : "购买后领取", 270);
    nodes.get("pic_has")!.active = finish === 2;
    nodes.get("select_group")!.active = finish === 1;
    const button = nodes.get("btn_get")!;
    button.active = finish !== 2;
    payButton(button, finish === 1 ? "领取" : bought ? "未达成" : "待购买", finish === 1 ? () => view.claim(16652, { id: reward.id }) : undefined);
    await payRewards(nodes.get("item_scrollview")!, reward.items, .75, view.toast);
  });
}

export async function buildDealGift(parent: Node, view: PayView) {
  const personal = view.entry === "personalGift";
  const path = personal ? "rfmpersonalgift/rfm_personal_gift_window" : "limit_time/limit_time_gift_window";
  const { byName } = await payWindow(parent, path, view.close);
  const get = (name: string) => byName.get(name)!;
  await payImage(get("image_bg"), personal ? "ui/personalgift/rfmpersonalgift_bg.webp" : "bg/festivalaction/personalgift_bg1.webp");
  const gifts = personal ? rows(view.state(28900), "gift_list") : rows(view.state(28000), "gifts");
  const index = Math.min(view.selected, gifts.length - 1);
  const gift = gifts[index];
  ["Sprite_1", "Panel_10", "bubble_img"].forEach(name => { const item = byName.get(name); if (item) item.active = false; });
  get("tab_page").active = gifts.length > 1;
  get("btn_buy").active = Boolean(gift);
  if (!gift) {
    get("time").active = false;
    dungeonText(get("limit_buy_text"), "暂无可购买的钜惠礼包", 545);
    return;
  }
  const offer = view.tables.timed[value(gift.award_id)];
  const end = value(personal ? gift.over_time : gift.end_time);
  const rewards: Reward[] = personal ? rows(gift, "award").map(item => [value(item.id), value(item.num)]) : offer?.award ?? [];
  const left = Math.max(0, personal ? value(gift.limit_count) - value(gift.buy_count) : value(offer?.limit_count) - value(gift.count));
  dungeonText(get("limit_buy_text"), `剩余：${left}${gifts.length > 1 ? `　${index + 1}/${gifts.length}` : ""}`, 310);
  dungeonText(get("time"), end ? `剩余时间：${payCountdown(end, view.now)}` : "", 500);
  payButton(get("btn_buy"), "暂不可购买", undefined, "Text_1");
  if (personal && gift.desc) payNote(get("main_container"), "gift_desc", String(gift.desc), 300, 600, 400, 82, 22, Color.WHITE);
  await payRewards(get("item_scroll"), rewards, .75, view.toast);
  ["page_icon_group", "page_icon_1", "page_icon_2", "page_icon_3", "page_icon_4", "page_icon_5"].forEach(name => {
    const node = byName.get(name); if (node) node.active = false;
  });
  const leftButton = get("btn_left"), rightButton = get("btn_right");
  leftButton.active = index > 0;
  rightButton.active = index + 1 < gifts.length;
  dungeonTap(leftButton, () => view.select(index - 1));
  dungeonTap(rightButton, () => view.select(index + 1));
}

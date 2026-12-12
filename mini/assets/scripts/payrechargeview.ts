import { BlockInputEvents, Color, Label, Node, Sprite } from "cc";
import { dungeonScroll, dungeonTap, dungeonText, fitDungeonBackground } from "./dungeonwidgets";
import { place, sizeOf } from "./inventorydialog";
import { uiNode } from "./moduleui";
import { rangeRewards, rechargeTabs, rowById, rows, value, yuan, YUAN_PACK } from "./paydata";
import { payButton, payCountdown, payDigits, payFrame, payImage, payLayout, payList, payNote, payRewards, payWindow, VIP_ART,
  type PayView } from "./paywidgets";

let tabOffset = 0;

export async function buildRecharge(parent: Node, view: PayView) {
  const { root, byName } = await payWindow(parent, "vip/vip_main_window", view.close);
  const get = (name: string) => byName.get(name)!;
  const background = get("background");
  await payImage(background, "bg/bigbg_23.webp");
  fitDungeonBackground(root, background);
  const tabParent = get("tab_container");
  const tabs = dungeonScroll(tabParent, "x");
  await Promise.all(rechargeTabs.map(async (tab, index) => {
    const { root: button, byName: nodes } = await payLayout(tabs.content, "vip/vip_tab_btn", ["tab_tips", "red_num"]);
    const active = tab.entry === view.entry;
    place(button, 98 + index * 160 - sizeOf(button).width / 2, 89 - sizeOf(tabParent).height - sizeOf(button).height / 2);
    nodes.get("select_bg")!.active = nodes.get("title_img")!.active = active;
    nodes.get("unselect_bg")!.active = nodes.get("title")!.active = !active;
    dungeonText(nodes.get(active ? "title_img" : "title")!, tab.title, 145);
    await payFrame(nodes.get(active ? "select_bg" : "unselect_bg")!, VIP_ART, `vip_tab${tab.frame}${active ? "" : "0"}.png`);
    dungeonTap(button, () => { tabOffset = tabs.offset(); view.open(tab.entry); });
  }));
  // VipMainWindow builds the strip once (inner width: tabs × 155) and never scrolls it on a tab change; this window is rebuilt
  // on every change, so it keeps where the player left the strip instead of centring the chosen tab
  tabs.resize(Math.max(sizeOf(tabParent).width, rechargeTabs.length * 155));
  tabs.scrollTo(tabOffset);

  const isVip = view.entry === "vip";
  const title = get("titleCon"), banner = get("banner_image");
  const vipBody = get("container"), body = get("container_1");
  title.active = isVip || view.entry === "recharge";
  banner.active = view.entry === "privilege" || view.entry === "dailyGift";
  vipBody.active = isVip;
  body.active = !isVip;
  if (title.active) await vipHeader(title, view);
  if (banner.active) await payImage(banner, `bg/txt_cn_bigbg_${view.entry === "privilege" ? 23 : 24}.webp`);
  switch (view.entry) {
    case "recharge": await diamondTiers(body, view); break;
    case "klb": await klbProducts(body, view); break;
    case "vip": await vipLevels(vipBody, get("tabLayer"), view); break;
    case "dailyGift": await dailyGifts(body, view); break;
    case "privilege": await privileges(body, view); break;
  }
}

async function vipHeader(title: Node, view: PayView) {
  const levels = view.tables.vip;
  const next = levels[Math.min(view.vip + 1, levels.length - 1)];
  if (!next) return;
  const capped = view.vip >= next.level;
  const [width] = await Promise.all([
    capped ? 0 : payDigits(title, "charge_num", Math.max(0, next.exp - view.exp), 21, 95, 172),
    payDigits(title, "now_vip", view.vip, 22, 36, 130, true),
  ]);
  if (capped) {
    ["Sprite_3", "yuan", "Sprite_6", "Sprite_6_0"].forEach(name => { title.getChildByName(name)!.active = false; });
    payNote(title, "max_vip", "VIP 等级已满", 320, 172, 430, 38, 28, Color.WHITE);
  } else {
    let left = 95 + width + 10;
    ["yuan", "Sprite_6", "Sprite_6_0"].forEach(name => {
      const node = title.getChildByName(name)!;
      place(node, left, node.position.y + sizeOf(title).height * sizeOf(title).anchorY);
      left += sizeOf(node).width + 6;
    });
    await Promise.all([payDigits(title, "next_vip", next.level, 22, left, 172),
      payImage(uiNode(title, "next_vip_desc", -25, -2, 0, 0), `bg/vip/txt_cn_vip_lev_${next.level}.webp`)]);
  }
  const bar = title.getChildByName("loadingbar")!.getComponent(Sprite);
  if (bar) bar.fillRange = next.exp ? Math.min(1, view.exp / next.exp) : 1;
  dungeonText(title.getChildByName("exp")!, `${Math.min(view.exp, next.exp)}/${next.exp}`, 350);
}

async function diamondTiers(body: Node, view: PayView) {
  const { root, byName } = await payLayout(body, "vip/charge_panel");
  place(root, 0, 0);
  const tiers = rows(view.state(16700), "list");
  const scroll = byName.get("scrollCon")!;
  sizeOf(scroll).height -= 38;
  if (tiers.length) await payList(scroll, tiers, 167, "vip/charge_item", async ({ byName: nodes }, tier) => {
    const get = (name: string) => nodes.get(name)!;
    dungeonText(get("title"), "档位含", 110);
    dungeonText(get("price"), value(tier.get_gold), 154);
    get("first").active = value(tier.is_first) === 1;
    const bonus = value(tier.add_gold);
    get("extra_bg").active = bonus > 0;
    if (bonus) payNote(get("extra_bg"), "bonus", `+${bonus}`, 30, 0, 140, 44, 27, Color.WHITE);
    else place(get("price_container"), 334, 80);
    payButton(get("charge_btn"), yuan(value(tier.need_rmb)),
      () => view.order(value(tier.id), { name: String(tier.name || `${value(tier.get_gold)}钻石`), cents: value(tier.need_rmb) }));
    await payFrame(get("icon"), VIP_ART, `vip_icon${value(tier.pic)}.png`);
  });
  else payNote(root, "unavailable", "暂无可展示的钻石档位", 330, 440, 600, 60);
  payNote(root, "tier_note", "扫码付款后由后台确认到账", view.reopenOrder ? 200 : 330, 16, 380, 36, 21, Color.WHITE);
  if (view.reopenOrder) {
    const link = payNote(root, "reopen_order", "找回已有订单", 536, 16, 210, 48, 23, new Color(255, 226, 142));
    link.isUnderline = true;
    dungeonTap(link.node, view.reopenOrder);
  }
}

async function klbProducts(body: Node, view: PayView) {
  const { root, byName } = await payLayout(body, "vip/klb_panel");
  place(root, 0, 0);
  const scroll = byName.get("scrollCon")!;
  sizeOf(scroll).height = 640;
  const items = view.tables.products.filter(product => product.id >= 30001 && product.id <= 30020 && product.id !== 30017)
    .sort((left, right) => left.order - right.order);
  await payList(scroll, items, 167, "vip/klb_item", async ({ root: row, byName: nodes }, item) => {
    const get = (name: string) => nodes.get(name)!;
    ["extra_bg", "first", "icon", "coin", "title"].forEach(name => { get(name).active = false; });
    place(get("price_container"), 210, 80);
    dungeonText(get("price"), item.name, 294).fontSize = 28;
    const viewport = uiNode(row, "pack_contents", 110, 79, 164, 119);
    await payRewards(viewport, item.items, 0.76, view.toast);
    payButton(get("charge_btn"), yuan(item.cents), () => view.order(item.id));
  });
  payNote(root, "klb_balance", `快乐币：${view.balance(41)}｜扫码付款后由后台确认`, 306, 12, 648, 36, 23, Color.WHITE);
}

async function vipLevels(body: Node, tabs: Node, view: PayView) {
  const levels = view.tables.vip;
  const level = levels[view.selected] ?? levels[view.vip] ?? levels[0];
  if (!level) return;
  const known = view.state(16710);
  const owned = new Set(rows(known, "list").map(row => value(row.lev)));
  await payList(tabs, levels, 84, "vip/vip_panel_item", ({ root, byName }, item) => {
    const selected = item.level === level.level;
    byName.get("normal")!.active = !selected;
    byName.get("select")!.active = selected;
    dungeonText(byName.get("VIP")!, `VIP${item.level}`, 130);
    dungeonText(byName.get("text_reward")!, item.desc, 143);
    dungeonTap(root, () => view.select(item.level));
  }, Math.max(0, level.level - 3) * 84);
  const { root, byName } = await payLayout(body, "vip/vip_panel", ["Sprite_1", "red"]);
  place(root, 0, -4);
  dungeonText(byName.get("title")!, `VIP${level.level}特权`, 370);
  payNote(byName.get("main_container")!, "vip_requirement", `所需 VIP 经验：${level.exp}`, 250, 450, 450, 32);
  const perks = dungeonScroll(byName.get("giftCon")!);
  level.perks.forEach((perk, index) => {
    const label = payNote(perks.content, `perk_${index}`, perk.trim().replace(/<div>--<\/div>/g, ""), 204, -22 - index * 36, 412, 35, 22);
    label.horizontalAlign = Label.HorizontalAlign.LEFT;
  });
  perks.resize(level.perks.length * 36);
  await payRewards(byName.get("goods_scroll")!, level.items, 0.68, view.toast);
  const buy = byName.get("buy_btn")!, done = owned.has(level.level);
  byName.get("buy_complete")!.active = done;
  buy.active = !done;
  if (done) return;
  const price = level.price.find(([id]) => id === 3)?.[1] ?? 0;
  const label = !known ? "等待服务器" : level.level > view.vip ? `需VIP${level.level}` : price ? `${price}钻石购买` : "免费领取";
  payButton(buy, label, known && level.level <= view.vip ? () => {
    if (view.balance(3) < price) { view.toast("钻石不足"); return; }
    const payload = { lev: level.level };
    if (price) view.spend(16711, payload, `花费 ${price} 钻石购买 VIP${level.level} 特权礼包？`);
    else view.claim(16711, payload);
  } : undefined, "buy_btn_label");
}

async function privileges(body: Node, view: PayView) {
  const { root, byName } = await payLayout(body, "vip/privilege_panel");
  place(root, -6, 0);
  const list = view.state(24502);
  const privileges = view.tables.privileges.slice().sort((left, right) => left.sort - right.sort);
  await payList(byName.get("scrollCon")!, privileges, 177, "vip/privilege_item", async ({ byName: nodes }, offer) => {
    const get = (name: string) => nodes.get(name)!;
    const state = rowById(list, "list", offer.id);
    const active = value(state?.status) === 1;
    const product = view.tables.products.find(item => item.id === offer.charge_id);
    const unlock = offer.limit_lev > view.level;
    const end = value(state?.expire_time);
    dungeonText(get("title_txt"), offer.name, 140);
    dungeonText(get("limit_txt"), active ? offer.limit_day ? payCountdown(end, view.now) : "永久生效"
      : offer.limit_day === 7 ? "每周限购" : offer.limit_day ? `${offer.limit_day}天` : "永久", 90);
    get("image_sell_out").active = false;
    const details = payNote(get("container"), "privilege_desc", offer.desc, 344, 142, 350, 43, 20);
    details.horizontalAlign = Label.HorizontalAlign.LEFT;
    const buy = get("buy_btn");
    payButton(buy, active ? "已生效" : !state ? "暂无状态" : unlock ? `需${offer.limit_lev}级`
      : product ? yuan(product.cents) : `${offer.loss}钻石`, !state || active || unlock ? undefined : () => {
      if (product) { view.order(product.id); return; }
      if (offer.pay_type !== 2) { view.toast("该特权暂不可购买"); return; }
      if (view.balance(3) < offer.loss) { view.toast("钻石不足"); return; }
      view.spend(24501, { id: offer.id }, `花费 ${offer.loss} 钻石开通${offer.name}？`);
    });
    await Promise.all([
      payFrame(get("image_title"), VIP_ART, `vip_image_${offer.title === 1 ? 1 : offer.title === 2 ? 3 : 7}.png`),
      payFrame(get("image_icon"), VIP_ART, `vip_icon${offer.icon}.png`),
      payRewards(get("good_list"), rangeRewards(offer.awards, view.level), 0.65, view.toast),
    ]);
  });
}

async function dailyGifts(body: Node, view: PayView) {
  const { root, byName } = await payLayout(body, "vip/daily_gift_panel", ["sp_arrow", "redpoint", "label_yuanjia", "img_line"]);
  place(root, -12, 0);
  dungeonTap(byName.get("daily_btn")!, () => view.open("dayCharge"));
  const list = view.state(21006), catalog = view.tables.daily_gift;
  const eligible = (gift: typeof catalog.gifts[number]) => list && view.vip >= gift.limit_vip &&
    value(rowById(list, "first_gift", gift.id)?.count) < gift.limit && rangeRewards(catalog.award[gift.id], view.level).length;
  const pack = catalog.gifts.find(gift => gift.id === 205);
  const button = byName.get("btn_buy")!;
  const price = view.tables.products.find(product => product.id === pack?.charge_id);
  dungeonText(byName.get("label_youhuijia")!, price ? yuan(price.cents) : "", 125);
  payButton(button, pack && view.vip < pack.limit_vip ? `需VIP${pack.limit_vip}` : pack && eligible(pack) ? "一键购买" : "暂不可买",
    pack && price && eligible(pack) ? () => view.order(price.id) : undefined);
  await payList(byName.get("scrollCon")!, catalog.gifts.filter(gift => gift.id !== 205), 214, "vip/daily_gift_item",
    async ({ byName: nodes }, gift) => {
      nodes.get("zhe_panel")!.active = false;
      const left = Math.max(0, gift.limit - value(rowById(list, "first_gift", gift.id)?.count));
      const one = gift.charge_id === YUAN_PACK;
      const product = view.tables.products.find(item => item.id === gift.charge_id);
      const allowed = !one && product && eligible(gift);
      dungeonText(nodes.get("title_txt")!, one ? "1元礼包" : gift.name, 148);
      dungeonText(nodes.get("left_num")!, one ? "活动礼包" : !list ? "待更新" : `剩余:${left}`, 92);
      payButton(nodes.get("buy_btn")!, one ? "查看" : view.vip < gift.limit_vip ? `需VIP${gift.limit_vip}`
        : allowed ? yuan(product.cents) : "暂不可买", one ? () => view.open("yuanGift") : allowed ? () => view.order(product.id) : undefined);
      await payRewards(nodes.get("good_list")!, one ? [] : rangeRewards(catalog.award[gift.id], view.level), 0.66, view.toast);
    });
}

export async function buildSpecialVip(parent: Node, view: PayView) {
  const { byName } = await payWindow(parent, "action/action_special_vip_window");
  const body = byName.get("main_container")!, shade = byName.get("backgroud")!;
  body.addComponent(BlockInputEvents);
  sizeOf(shade).setContentSize(2160, 3840);
  dungeonTap(shade, view.close);
  const button = uiNode(body, "vip_support", 0, 0, 0, 0);
  place(button, 200, 275);
  await Promise.all([payImage(byName.get("image_bg")!, "bg/specialvip/txt_cn_specialvip_2_bg.webp"),
    payImage(button, "bg/specialvip/txt_cn_specialvip_2.webp")]);
  dungeonTap(button, () => view.message("VIP特权", "原平台的 VIP 客服入口未接入 H5。", { label: "特权商城", action: () => view.open("privilege") }));
}

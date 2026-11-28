// 伟大召唤处 (the city's seer palace, bid 8): the original's SeerpalaceMainWindow with its two tabs, 伟大召唤处
// (SeerpalaceSummonPanel: four books, 23213 with a seer crystal) and 英雄转换 (SeerpalaceChangePanel: 23214/23215 turn a
// water, fire or wind hero into another of its camp), plus 星象占卜 (SeerpalaceSummonScoreWindow: 23213 groups 10000–50000
// with star cards, VIP5), the books' prizes (SeerpalacePreviewWindow) and 声望商城 (the shop's prestige tab).
// Tables: tables/seerpalace_ui.json (pipeline/build_seer_ui.py, from recruit_high_data.lua). Opens at level 20
// (data_seerpalace_const common_limit). H5 offers only five-star heroes to change.
import { Color, HorizontalTextAlignment, Label, Node, sp, Sprite, type EventTouch } from "cc";
import { adventureImage, adventureSpine } from "./adventurepage";
import { attempt, type App } from "./app";
import { atlasFrame, hasFile, loadJson } from "./cdn";
import { H, W } from "./design";
import { buildDungeonConfirm, buildDungeonGains, buildDungeonRuleTip } from "./dungeonresults";
import { isDungeonHero } from "./dungeonrules";
import { dungeonLayout, dungeonScroll, dungeonTap, dungeonText, dungeonWindow, fitDungeonBackground, rewardCell } from "./dungeonwidgets";
import { heroCellMaker, type Hero, type PartnerTable } from "./herocell";
import { clearGrowthNodes, drawGrowthStars } from "./herogrowthpanel";
import { itemIcon, itemName, loadInventoryArt, place, sizeOf, type InventoryArt } from "./inventorydialog";
import { uiLabel, uiNode } from "./moduleui";
import type { Msg } from "./shared/proto/codec";
import { playSpine, setModel, spineData } from "./spine";
import { blockInput, solidSprite } from "./ui";

export const SEER_TABLE = "tables/seerpalace_ui.json";
const LAYOUT = "seerpalace/seerpalace_";
const ATLAS = "ui/seerpalace/seerpalace.json";
const CRYSTAL = 14001, ESSENCE = 14002, POINTS = 24, STAR_CARDS = 39; // SeerpalaceConst.Good_*
const BOOKS = [3000, 1000, 2000, 4000]; // Index_To_GroupId: wind, water, fire, light/dark
const SCORE_GROUPS = [30000, 10000, 20000, 40000, 50000]; // Score_Index_To_GroupId
const BOOK_EFFECT: Record<number, number> = { 2000: 635, 1000: 634, 3000: 633, 4000: 636 };
const BOOK_POS: Record<number, [number, number]> = { 1000: [90, 240], 2000: [-87, 240], 3000: [268, 240], 4000: [-269, 240] };
const CAMP_ICON: Record<number, string> = { 1: "common_90067", 2: "common_90068", 3: "common_90069" };

interface SeerArt {
  const: Record<string, unknown>;
  rules: string[];
  groups: Record<string, { name: string; cost: [number, number]; gain: number[][] }>;
  awards: Record<string, { desc: string; star: number; items: number[][] }[]>;
  effects: Record<string, string>;
}
type Close = () => void;
type Cast = (current: () => boolean) => Promise<void>;

function discard(node: Node | null | undefined) {
  if (!node) return;
  node.removeFromParent();
  node.destroy();
}

// a spine of resource/effect that can be switched to another animation (setAnimation): it is built again
function effect(parent: Node, model: string | undefined, animation: string, x: number, y: number, loop = true) {
  if (!model) return undefined;
  return adventureSpine(parent, model, animation, x, y, loop);
}

// <img src=item scale=0.3 /> n 召唤 / 转换: an icon before a white outlined label, centred in the button
function costLabel(parent: Node, items: InventoryArt["items"], cost: [number, number] | undefined, word: string, size: number) {
  discard(parent.getChildByName("cost_label"));
  const box = uiNode(parent, "cost_label", 0, 0, 0, 0);
  place(box, sizeOf(parent).width / 2, sizeOf(parent).height / 2);
  const text = uiLabel(box, "text", cost ? `${cost[1]} ${word}` : word, 0, 0, 300, size + 10, size, Color.WHITE);
  text.overflow = Label.Overflow.NONE;
  text.horizontalAlign = HorizontalTextAlignment.LEFT;
  text.enableOutline = true;
  text.outlineColor = new Color(2, 0, 25);
  text.outlineWidth = 2;
  sizeOf(text.node).setAnchorPoint(0, 0.5);
  text.updateRenderData(true);
  const width = (cost ? 36 : 0) + sizeOf(text.node).width;
  text.node.setPosition(-width / 2 + (cost ? 36 : 0), 0, 0);
  if (cost) {
    const icon = uiNode(box, "icon", -width / 2 + 16, 0, 32, 32);
    void adventureImage(icon, itemIcon(items, cost[0]), false);
  }
}

interface MainActions { close: Close; tab(index: number): void; shop(): void; gift(): void; score(): void; rules(node: Node, event: EventTouch): void }

async function buildSeerMain(parent: Node, art: SeerArt, items: InventoryArt["items"], actions: MainActions) {
  const { root, byName } = await dungeonWindow(parent, LAYOUT + "main_window", false);
  root.name = "seerpalace_main_window";
  const shade = uiNode(root, "seer_backdrop", W / 2, H / 2, W * 3, H * 3);
  shade.setSiblingIndex(0);
  solidSprite(shade, Color.BLACK);
  blockInput(shade, W * 3, H * 3);
  const at = (name: string) => byName.get(name)!;
  const background = at("background");
  fitDungeonBackground(root, background);
  dungeonText(at("btn_shop").getChildByName("label")!, "声望商城", 110);
  dungeonText(at("btn_gift").getChildByName("label")!, "特权商店", 110);
  dungeonText(at("tips_label"), "随机召唤4~5星英雄或其英雄碎片", 400);
  void adventureImage(at("btn_score_summons").getChildByName("icon")!, itemIcon(items, STAR_CARDS));
  at("btn_score_summons").getChildByName("icon")!.setScale(0.35, 0.35, 1);
  const scoreLabel = at("btn_score_summons").getChildByName("label")!.getComponent(Label)!;
  const res = at("res_layout");
  const counts = [CRYSTAL, ESSENCE, POINTS].map((bid, i) => {
    const row = res.getChildByName(`score_bg_${i + 1}`)!;
    void adventureImage(row.getChildByName("score_image")!, itemIcon(items, bid));
    row.getChildByName("score_image")!.setScale(0.35, 0.35, 1);
    return row.getChildByName("score_label")!.getComponent(Label)!;
  });
  const tabs = [1, 2].map(i => {
    const tab = at("tab_container").getChildByName(`tab_btn_${i}`)!;
    dungeonText(tab.getChildByName("title")!, i === 1 ? "伟大召唤处" : "英雄转换", 130);
    tab.getChildByName("select_bg")!.active = false;
    dungeonTap(tab, () => actions.tab(i));
    return tab;
  });
  dungeonTap(at("close_btn"), actions.close);
  dungeonTap(at("btn_shop"), actions.shop);
  dungeonTap(at("btn_gift"), actions.gift);
  dungeonTap(at("btn_score_summons"), actions.score);
  dungeonTap(at("explain_btn"), event => actions.rules(at("explain_btn"), event));
  return {
    root,
    container: at("container"),
    select(index: number) {
      tabs.forEach((tab, i) => { tab.getChildByName("select_bg")!.active = i + 1 === index; });
      at("tips_label").active = index === 1;
      at("btn_score_summons").active = index === 1;
      void adventureImage(background, index === 1 ? "bg/bigbg_66.webp" : "bg/bigbg_67.webp", false);
    },
    counts(crystal: number, essence: number, points: number, cards: number) {
      counts[0].string = String(crystal);
      counts[1].string = String(essence);
      counts[2].string = String(points);
      scoreLabel.string = String(cards);
    },
  };
}

// SeerpalaceSummonPanel: the seer (effect 630) and four books; a book is picked (raised 30, its effect action2), 召唤
// plays the seer and the summon effect (632) before 23213
async function buildSummonPanel(parent: Node, art: SeerArt, items: InventoryArt["items"],
  actions: { summon(group: number, play: Cast): void; preview(group: number): void }) {
  const built = await dungeonLayout(parent, LAYOUT + "summon_panel");
  built.root.name = "seerpalace_summon_panel";
  place(built.root, 0, 0);
  const at = (name: string) => built.byName.get(name)!;
  let npc = effect(at("pos_npc"), art.effects["630"], "action1", 0, -145);
  const button = at("btn_summon");
  let picked = 0;
  let stopCast: Close | undefined;
  built.root.on(Node.EventType.ACTIVE_IN_HIERARCHY_CHANGED, () => { if (!built.root.activeInHierarchy) stopCast?.(); });
  const cards: { group: number; root: Node; fx?: Node }[] = [];
  const paintButton = () => costLabel(button, items, picked ? art.groups[String(picked)]?.cost : undefined, "召唤", 30);
  for (let i = 0; i < BOOKS.length; i++) {
    const group = BOOKS[i];
    const item = await dungeonLayout(at("pos_node_" + (i + 1)), LAYOUT + "summon_item");
    item.root.name = `seer_book_${i + 1}`;
    item.root.setPosition(-90, -98, 0);
    const node = (name: string) => item.byName.get(name)!;
    const card: { group: number; root: Node; fx?: Node } = { group, root: item.root };
    const [x, y] = BOOK_POS[group];
    card.fx = effect(node("effect_node"), art.effects[String(BOOK_EFFECT[group])], "action1", x, y);
    dungeonTap(node("summon_layer"), () => {
      if (stopCast || picked === group) return;
      cards.forEach(other => {
        const on = other.group === group;
        other.root.getChildByName("container")!.getChildByName("summon_layer")!.setPosition(0, on ? 30 : 0, 0);
        other.root.getChildByName("container")!.getChildByName("check_layer")!.setPosition(0, on ? 30 : 0, 0);
        const holder = other.root.getChildByName("container")!.getChildByName("effect_node")!;
        other.fx?.destroy();
        const [ox, oy] = BOOK_POS[other.group];
        other.fx = effect(holder, art.effects[String(BOOK_EFFECT[other.group])], on ? "action2" : "action1", ox, oy);
      });
      picked = group;
      paintButton();
    });
    dungeonTap(node("check_layer"), () => actions.preview(group));
    cards.push(card);
  }
  paintButton();
  async function cast(current: () => boolean) {
    const data = await spineData(`spine/fx/${art.effects["632"]}/action`);
    if (!current()) return;
    const ball = uiNode(at("pos_ball"), "seer_cast", 4, -44, 0, 0);
    npc?.destroy();
    npc = effect(at("pos_npc"), art.effects["630"], "action2", 0, -145, false);
    try {
      const skeleton = ball.addComponent(sp.Skeleton);
      setModel(skeleton, data);
      await new Promise<void>(resolve => {
        stopCast = resolve;
        skeleton.setCompleteListener(() => resolve());
        playSpine(skeleton, "action");
      });
    } finally {
      stopCast = undefined;
      ball.destroy();
      npc?.destroy();
      if (built.root.isValid) npc = effect(at("pos_npc"), art.effects["630"], "action1", 0, -145);
    }
  }
  dungeonTap(button, () => actions.summon(picked, cast));
  return { root: built.root };
}

// SeerpalacePreviewWindow: the book's pools (5 stars, then 4), four items a row with their odds
async function buildSeerPreview(parent: Node, art: SeerArt, group: number, close: Close) {
  const { root, byName } = await dungeonWindow(parent, LAYOUT + "preview_window", true, close);
  root.name = "seerpalace_preview_window";
  root.active = true;
  dungeonText(byName.get("win_title")!, "奖励预览", 200);
  const line = byName.get("line");
  if (line) line.angle = 90; // the layout's rotation is not exported
  const inventory = await loadInventoryArt();
  const host = byName.get("list_panel")!, scroll = dungeonScroll(host);
  let top = 0;
  const pools = art.awards[String(group)] ?? [];
  for (let p = 0; p < pools.length; p++) {
    const pool = pools[p];
    top += 40;
    const title = uiLabel(scroll.content, `pool_${pool.star}`, pool.desc, 0, 0, 560, 30, 22, new Color(234, 181, 80));
    title.horizontalAlign = HorizontalTextAlignment.LEFT;
    sizeOf(title.node).setAnchorPoint(0, 0.5);
    title.node.setPosition(22, -top + 20, 0);
    for (let i = 0; i < pool.items.length; i++) {
      const [bid, num, odds] = pool.items[i];
      const col = i % 4, row = Math.floor(i / 4);
      const x = 35 + col * (119 * 0.9 + 30) + 119 * 0.45, y = -(top + row * (119 * 0.9 + 35) + 119 * 0.45 + 5);
      const cell = uiNode(scroll.content, `prize_${bid}`, x, y, 0, 0);
      await rewardCell(cell, inventory, [bid, num], 0, 0, 0.9);
      const rate = uiLabel(cell, "odds", `${odds}%`, 0, -62, 120, 24, 18, new Color(255, 238, 172));
      rate.enableOutline = true;
    }
    top += Math.ceil(pool.items.length / 4) * (119 * 0.9 + 35) + 20;
  }
  scroll.resize(top + 20);
  return { root };
}

// SeerpalaceSummonScoreWindow: five cards (wind, water, fire, light, dark), star cards and VIP5 to summon
async function buildScoreWindow(parent: Node, art: SeerArt, items: InventoryArt["items"], cards: () => number, vip: () => number,
  actions: { summon(group: number): void; notify(text: string): void }, close: Close) {
  const { root, byName } = await dungeonWindow(parent, LAYOUT + "summon_score_panel", true, close);
  root.name = "seerpalace_summon_score_panel";
  root.active = true;
  const at = (name: string) => byName.get(name)!;
  dungeonTap(at("close_btn"), close);
  dungeonText(at("win_title"), "星象占卜", 200);
  const need = Number(art.const.recruit_vip ?? 5);
  const cardName = itemName(items, STAR_CARDS);
  dungeonText(at("desc_label"), `消耗${cardName}可任选一系进行召唤，必出五星传说英雄`, 560);
  const vipLabel = at("vip_label").getComponent(Label)!;
  vipLabel.overflow = Label.Overflow.NONE;
  vipLabel.fontSize = 24;
  vipLabel.color = new Color(255, 238, 172);
  vipLabel.string = `VIP${need}方可召唤`;
  void adventureImage(at("score_panel").getChildByName("icon")!, itemIcon(items, STAR_CARDS));
  at("score_panel").getChildByName("icon")!.setScale(0.35, 0.35, 1);
  const total = at("score_panel").getChildByName("label")!.getComponent(Label)!;
  const summon = at("summon_btn");
  dungeonText(summon.getChildByName("label")!, "召唤", 100);
  let picked = 0;
  const slots: { group: number; select: Node }[] = [];
  const paint = () => {
    total.string = String(cards());
    vipLabel.node.active = vip() < need && !picked;
    const ready = !!picked;
    summon.getComponentsInChildren(Sprite).forEach(sprite => { sprite.grayscale = !ready; });
    slots.forEach(slot => { slot.select.active = slot.group === picked; });
  };
  for (let i = 0; i < SCORE_GROUPS.length; i++) {
    const group = SCORE_GROUPS[i], cost = art.groups[String(group)]?.cost;
    const item = await dungeonLayout(at("pos_node_" + (i + 1)), LAYOUT + "summon_score_item");
    item.root.name = `seer_star_${i + 1}`;
    item.root.setPosition(-90, -98, 0);
    const node = (name: string) => item.byName.get(name)!;
    void atlasFrame(ATLAS, `seerpalace_brand_${i + 1}.png`).then(frame => {
      if (!item.root.isValid) return;
      const sprite = node("brand").getComponent(Sprite) ?? node("brand").addComponent(Sprite);
      sprite.sizeMode = Sprite.SizeMode.RAW;
      sprite.spriteFrame = frame;
    }, () => {});
    void adventureImage(node("icon"), itemIcon(items, STAR_CARDS));
    node("icon").setScale(0.35, 0.35, 1);
    node("label").getComponent(Label)!.string = String(cost?.[1] ?? 0);
    node("select").active = false;
    slots.push({ group, select: node("select") });
    dungeonTap(node("container"), () => {
      picked = 0;
      if (vip() < need) actions.notify(`VIP${need}方可召唤`);
      else if (cost && cards() < cost[1]) actions.notify(`${cardName}不足`);
      else picked = group;
      paint();
    });
  }
  dungeonTap(summon, () => { if (picked) actions.summon(picked); else actions.notify("请先选择一种卡牌"); });
  paint();
  return { root, paint };
}

// SeerpalaceChangePanel: a water, fire or wind hero is picked from the list (英雄转换 costs hero_change5 essences), 23215
// action 1 shows what it turns into (23214 new_partner_bid), then 保存 (action 2) or 取消 (action 0)
async function buildChangePanel(parent: Node, art: SeerArt, items: InventoryArt["items"], partners: PartnerTable,
  models: { p: Record<string, string> }, actions: { change(hero: Hero): void; save(): void; cancel(): void; notify(text: string): void }) {
  const built = await dungeonLayout(parent, LAYOUT + "change_panel");
  built.root.name = "seerpalace_change_panel";
  place(built.root, 0, 0);
  const at = (name: string) => built.byName.get(name)!;
  dungeonText(at("cancel_btn").getChildByName("label")!, "取消", 100);
  dungeonText(at("save_btn").getChildByName("label")!, "保存", 100);
  at("cancel_btn").active = at("save_btn").active = at("change_btn").active = false;
  at("left_panel").active = at("right_panel").active = false;
  const list = uiNode(at("role_layout"), "seer_heroes", 0, 0, sizeOf(at("role_layout")).width - 80, 108);
  sizeOf(list).setAnchorPoint(0, 0);
  place(list, 40, 128);
  const scroll = dungeonScroll(list, "x");
  const makeHero = heroCellMaker(partners, built.root.layer, undefined, true);
  let camp = 1, picked: Hero | undefined, heroes: Hero[] = [], locked = new Set<number>(), turning = 0, into = 0;
  let leftFx: Node | undefined, rightFx: Node | undefined;
  const campOf = (bid: number) => Number(partners.base[String(bid)]?.[1] ?? 0);
  const nameOf = (bid: number) => String(partners.base[String(bid)]?.[0] ?? "");
  const camps = [1, 2, 3, 4].map(i => {
    const button = at("role_layout").getChildByName(`camp_btn_${i}`)!;
    button.getChildByName("select_image")!.active = false;
    dungeonTap(button, () => { camp = i; drawList(); });
    return button;
  });

  function model(panel: Node, bid: number, star: number) {
    discard(panel.getChildByName("seer_model"));
    const key = models.p[`${bid}_${star}`];
    if (!key) return;
    const holder = uiNode(panel, "seer_model", 0, 0, 0, 0);
    place(holder, 100, 95);
    holder.setScale(0.45, 0.45, 1);
    const pose = hasFile(`spine/hero/${key}/show.json`) ? "show" : "stand2";
    void spineData(`spine/hero/${key}/${pose}`).then(data => {
      if (!holder.isValid) return;
      const skeleton = holder.addComponent(sp.Skeleton);
      setModel(skeleton, data);
      playSpine(skeleton, pose, true);
    }).catch(() => {});
  }
  function nameplate(panel: Node, bid: number, text: string) {
    discard(panel.getChildByName("seer_name"));
    const plate = uiNode(panel, "seer_name", 0, 0, 0, 0);
    place(plate, 100, 372);
    const icon = uiNode(plate, "camp", -60, 0, 0, 0);
    void atlasFrame("ui/common/common.json", `${CAMP_ICON[campOf(bid)] ?? "common_90067"}.png`).then(frame => {
      if (!icon.isValid) return;
      const sprite = icon.addComponent(Sprite);
      sprite.sizeMode = Sprite.SizeMode.RAW;
      sprite.spriteFrame = frame;
      icon.setScale(0.5, 0.5, 1);
    }, () => {});
    const label = uiLabel(plate, "label", text, 15, 0, 200, 28, 20, Color.WHITE);
    label.enableOutline = true;
    label.outlineColor = Color.BLACK;
  }
  function stars(panel: Node, star: number) {
    discard(panel.getChildByName("seer_stars"));
    const row = uiNode(panel, "seer_stars", 0, 0, 0, 0);
    place(row, 100, 338);
    drawGrowthStars(row, star, 30);
  }

  function drawPair() {
    const hero = turning ? heroes.find(h => h.partner_id === turning) : picked;
    at("left_panel").active = at("right_panel").active = !!hero;
    at("change_btn").active = !!hero && !turning;
    leftFx?.destroy(); rightFx?.destroy(); leftFx = rightFx = undefined;
    if (!hero) { leftFx = effect(at("left_effect_node"), art.effects["620"], "action", 0, 0); return; }
    if (!turning) rightFx = effect(at("right_effect_node"), art.effects["621"], "action", 0, 0);
    model(at("left_panel"), hero.bid, hero.star);
    nameplate(at("left_panel"), hero.bid, nameOf(hero.bid));
    at("left_lv_label").getComponent(Label)!.string = String(hero.lev);
    at("right_lv_label").getComponent(Label)!.string = String(hero.lev);
    stars(at("left_panel"), hero.star);
    stars(at("right_panel"), hero.star);
    if (into) { model(at("right_panel"), into, hero.star); nameplate(at("right_panel"), into, nameOf(into)); }
    else { discard(at("right_panel").getChildByName("seer_model")); nameplate(at("right_panel"), hero.bid, "????"); }
    const cost = art.const[`hero_change${hero.star}`] as number[][] | undefined;
    costLabel(at("change_btn"), items, cost?.[0] as [number, number] | undefined, "转换", 26);
  }

  function drawList() {
    camps.forEach((button, i) => { button.getChildByName("select_image")!.active = i + 1 === camp; });
    clearGrowthNodes(scroll.content);
    const want = camp === 1 ? 0 : camp - 1; // Change_Index_Camp: all, water, fire, wind
    const shown = heroes.filter(h => {
      const c = campOf(h.bid);
      return c >= 1 && c <= 3 && (!want || c === want);
    }).sort((a, b) => Number(locked.has(a.partner_id)) - Number(locked.has(b.partner_id)) || b.star - a.star || campOf(a.bid) - campOf(b.bid) || b.lev - a.lev);
    const pitch = 119 * 0.9 + 15;
    shown.forEach((hero, i) => {
      const cell = makeHero(hero);
      cell.name = `seer_hero_${hero.partner_id}`;
      scroll.content.addChild(cell);
      cell.setScale(0.85, 0.85, 1);
      cell.setPosition(i * pitch + 119 * 0.45, -54, 0);
      if (picked?.partner_id === hero.partner_id) {
        const mark = uiNode(cell, "selected", 0, 0, 0, 0);
        void atlasFrame("ui/common/common.json", "common_90019.png").then(frame => {
          if (!mark.isValid) return;
          const sprite = mark.addComponent(Sprite);
          sprite.sizeMode = Sprite.SizeMode.RAW;
          sprite.spriteFrame = frame;
        }, () => {});
      }
      dungeonTap(cell, () => {
        if (hero.locked || locked.has(hero.partner_id)) { actions.notify("该英雄已锁定"); return; }
        picked = hero;
        drawList();
        drawPair();
      });
    });
    scroll.resize(shown.length * pitch);
  }

  dungeonTap(at("change_btn"), () => { if (picked) actions.change(picked); else actions.notify("请先选择一位英雄"); });
  dungeonTap(at("save_btn"), actions.save);
  dungeonTap(at("cancel_btn"), actions.cancel);

  return {
    root: built.root,
    // 23214: the hero being changed (0 none) and what it turns into
    info(msg: Msg, list?: Hero[]) {
      if (list) heroes = list;
      turning = Number(msg.partner_id);
      into = Number(msg.new_partner_bid);
      locked = new Set(((msg.partner_ids as Msg[] | undefined) ?? []).map(row => Number(row.id)));
      at("role_layout").active = !turning;
      at("cancel_btn").active = at("save_btn").active = !!turning;
      if (!turning) { picked = undefined; drawList(); }
      drawPair();
    },
    changed() { // Change_Role_Success: effect 622 over the new hero
      const fx = effect(at("right_effect_node"), art.effects["622"], "action", 0, 0, false);
      if (fx) setTimeout(() => { if (fx.isValid) fx.destroy(); }, 1500);
    },
  };
}

export function seerFeature(app: App, openShopPrestige: () => void, openPrivilege: () => void) {
  const { windows, session, store } = app;
  const request = (command: number, body: Msg = {}) => session.request(command, body, command);
  const tap = (task: () => Promise<unknown>) => attempt(app, task);
  let serial = 0, tab = 0, art: SeerArt | undefined, items: InventoryArt["items"] | undefined;
  let summoning = false, changing = false, dialogSerial = 0;
  let summonPanel: Awaited<ReturnType<typeof buildSummonPanel>> | undefined;
  let changePanel: Awaited<ReturnType<typeof buildChangePanel>> | undefined;
  let score: Awaited<ReturnType<typeof buildScoreWindow>> | undefined;
  const page = windows.define("popup", async parent => buildSeerMain(parent, art!, items!, {
    close,
    tab: index => tap(() => select(index)),
    shop: () => openShopPrestige(),
    gift: () => openPrivilege(),
    score: () => tap(openScore),
    rules: (node, event) => tap(async () => (await rule.front()).open(art!.rules[tab - 1] ?? "", node, event, 560)),
  }), window => { window.root.active = false; });
  const dialog = windows.define("popup", async parent => {
    const root = new Node("seer_dialogs");
    root.layer = parent.layer;
    parent.addChild(root);
    return { root };
  }, window => { ++dialogSerial; score = undefined; clearGrowthNodes(window.root); });
  const rule = windows.define("popup", buildDungeonRuleTip, window => { window.root.active = false; });
  const confirm = windows.define("popup", buildDungeonConfirm, window => window.close());
  const gains = windows.define("popup", buildDungeonGains, window => window.close());

  const bagCount = (bid: number) => store.items.reduce((sum, item) => sum + (item.base_id === bid ? item.quantity : 0), 0);
  const asset = (field: string) => Number(session.last.get(10302)?.[field] ?? 0);
  const fiveStars = (table: PartnerTable) => store.heroes.filter(h => h.star === 5 && isDungeonHero(table, h));
  function paint() {
    const view = page.ready();
    if (!view?.root.activeInHierarchy) return;
    view.counts(bagCount(CRYSTAL), bagCount(ESSENCE), asset("recruithigh_hero"), asset("predict_point"));
    score?.root.isValid && score.root.activeInHierarchy && score.paint();
  }
  const stops = [store.follow("bag", paint), store.follow("assets", paint)];
  windows.layer("popup").once(Node.EventType.NODE_DESTROYED, () => stops.forEach(stop => stop()));

  async function open(index = 1) {
    if (!hasFile(SEER_TABLE)) { app.toast("伟大召唤处：暂未开放"); return; }
    const current = ++serial;
    [art, { items }] = await Promise.all([loadJson<SeerArt>(SEER_TABLE), loadInventoryArt()]);
    if (current !== serial) return;
    const limit = Number(art.const.common_limit ?? 20);
    if (store.role.lev < limit) { app.toast(`${limit}级开启伟大召唤处`); return; }
    const view = await page.front();
    if (current !== serial) return;
    view.root.active = true;
    tab = 0;
    await select(index);
    paint();
  }

  async function select(index: number) {
    const view = page.ready();
    if (!view || tab === index) return;
    const current = ++serial;
    tab = index;
    view.select(index);
    summonPanel?.root.isValid && (summonPanel.root.active = index === 1);
    changePanel?.root.isValid && (changePanel.root.active = index === 2);
    if (index === 1) {
      void request(23234).catch(() => {}); // requestSummonOpen: today's star reading red point
      if (!summonPanel?.root.isValid) {
        const panel = await buildSummonPanel(view.container, art!, items!, {
          summon: (group, play) => tap(() => summon(group, play)),
          preview: group => tap(() => preview(group)),
        });
        if (current !== serial) { panel.root.destroy(); return; }
        summonPanel = panel;
      }
    } else {
      const partners = await loadJson<PartnerTable>("tables/partners.json");
      if (current !== serial) return;
      if (!changePanel?.root.isValid) {
        const models = await loadJson<{ p: Record<string, string> }>("tables/battle_models.json");
        const panel = await buildChangePanel(view.container, art!, items!, partners, models, {
          change: hero => tap(() => changeOnce(() => change(hero))),
          save: () => tap(() => changeOnce(() => finish(2))),
          cancel: () => tap(() => changeOnce(() => finish(0))),
          notify: app.toast,
        });
        if (current !== serial) { panel.root.destroy(); return; }
        changePanel = panel;
      }
      const [info] = await Promise.all([request(23214), store.refreshHeroes()]);
      if (current !== serial) return;
      changePanel.info(info, fiveStars(partners));
    }
  }

  // _onClickSummonBtn: a book must be picked; with the crystal the seer plays first
  async function summon(group: number, play?: Cast) {
    if (summoning) return;
    if (!group) { app.toast("请先选择一种卡牌"); return; }
    const cost = art!.groups[String(group)]?.cost;
    if (!cost) return;
    if (cost[0] === STAR_CARDS && store.role.vipLev < Number(art!.const.recruit_vip)) {
      app.toast(`VIP${art!.const.recruit_vip}方可召唤`); return;
    }
    const balance = () => cost[0] === STAR_CARDS ? asset("predict_point") : bagCount(cost[0]);
    if (balance() < cost[1]) { app.toast(`${itemName(items!, cost[0])}不足`); return; }
    const opened = serial, source = play ? summonPanel?.root : score?.root;
    const current = () => opened === serial && !!source?.activeInHierarchy;
    summoning = true;
    try {
      if (play) await play(current);
      if (!current()) return;
      if (balance() < cost[1]) { app.toast(`${itemName(items!, cost[0])}不足`); return; }
      const reply = await request(23213, { group_id: group });
      const loot = ((reply.rewards as Msg[] | undefined) ?? []).map(row => [Number(row.base_id), Number(row.num)] as [number, number]);
      if (current() && loot.length) await (await gains.front()).open(loot, current);
    } finally { summoning = false; }
  }

  async function openDialog<T>(build: (parent: Node, dismiss: Close) => Promise<T>) {
    const opened = serial, id = ++dialogSerial;
    const host = await dialog.front();
    const content = new Node("seer_dialog_content");
    content.layer = host.root.layer;
    try {
      const view = await build(content, () => dialog.hide());
      if (serial !== opened || id !== dialogSerial) { content.destroy(); return; }
      clearGrowthNodes(host.root);
      host.root.addChild(content);
      return view;
    } catch (err) {
      content.destroy();
      throw err;
    }
  }

  function preview(group: number) {
    return openDialog((parent, dismiss) => buildSeerPreview(parent, art!, group, dismiss));
  }

  async function openScore() {
    const view = await openDialog((parent, dismiss) => buildScoreWindow(parent, art!, items!,
      () => asset("predict_point"), () => store.role.vipLev, { summon: group => tap(() => summon(group)), notify: app.toast }, dismiss));
    if (view) { score = view; score.paint(); }
  }

  async function changeOnce(task: () => Promise<void>) {
    if (changing) return;
    changing = true;
    try { await task(); } finally { changing = false; }
  }

  // requestSeerpalaceChangeRole: action 1 turns the hero (the essences are spent), 2 keeps the new hero, 0 keeps the old one
  async function change(hero: Hero) {
    const cost = (art!.const[`hero_change${hero.star}`] as number[][] | undefined)?.[0];
    if (cost && bagCount(cost[0]) < cost[1]) { app.toast(`${itemName(items!, cost[0])}不足`); return; }
    if (cost && !await (await confirm.front()).open(`是否消耗${cost[1]}个${itemName(items!, cost[0])}转换该英雄？`)) return;
    const reply = await request(23215, { partner_id: hero.partner_id, action: 1 });
    if (reply.msg) app.toast(String(reply.msg));
    if (Number(reply.code) !== 1) return;
    changePanel?.info(await request(23214));
    changePanel?.changed();
  }

  async function finish(action: number) {
    const info = await request(23214);
    const id = Number(info.partner_id);
    if (!id) { changePanel?.info(info); return; }
    const reply = await request(23215, { partner_id: id, action });
    if (reply.msg) app.toast(String(reply.msg));
    await store.refreshHeroes();
    const partners = await loadJson<PartnerTable>("tables/partners.json");
    changePanel?.info(await request(23214), fiveStars(partners));
  }

  function close() { serial++; tab = 0; confirm.hide(); rule.hide(); gains.hide(); dialog.hide(); page.hide(); }

  return { open: (index?: number) => tap(() => open(index)), close };
}

import { Color, Node, sp, type EventTouch } from "cc";
import { adventureImage, adventureSpine } from "./adventurepage";
import { altarCamps, altarGrid, altarMark } from "./altarwidgets";
import { dungeonLayout, dungeonScroll, dungeonTap, dungeonText, dungeonWindow, fitDungeonBackground, rewardCell } from "./dungeonwidgets";
import type { DungeonReward } from "./dungeonrules";
import { heroCellMaker, type Hero, type PartnerTable } from "./herocell";
import { growthFrame } from "./herogrowthpanel";
import { loadInventoryArt, place, sizeOf } from "./inventorydialog";
import { uiLabel, uiNode } from "./moduleui";
import { playSpine } from "./spine";

const LIMIT = 100;
interface OfferActions {
  roster(): Hero[];
  protectedIds(): ReadonlySet<number>;
  busy(): boolean;
  notice(text: string): void;
  rules(button: Node, event: EventTouch): void;
  preview(heroes: Hero[], confirm: boolean): void;
}

export async function buildAltarOffer(parent: Node, partners: PartnerTable, actions: OfferActions) {
  const built = await dungeonLayout(parent, "hero/hero_sacrifice_panel", ["reset_container", "item_bg_1"]);
  const { root } = built;
  root.name = "hero_sacrifice_panel";
  place(root, 0, 0);
  const at = (name: string) => built.byName.get(name)!;
  const body = at("disband_container"), box = at("img_box_0");
  const viewport = uiNode(body, "altar_hero_list", box.position.x, box.position.y, 640, 330);
  const make = heroCellMaker(partners, root.layer, undefined, true);
  const selected = new Set<number>();
  let pool: Hero[] = [], camp = 0, four = false;
  const available = (h: Hero) => !h.locked && !h.resonating && !h.temporary && !actions.protectedIds().has(h.partner_id);
  const grid = altarGrid<Hero>(viewport, 122, h => {
    const cell = make(h);
    cell.name = "altar_offer_" + h.partner_id;
    altarMark(cell).active = selected.has(h.partner_id);
    if (!available(h)) growthFrame(cell, "common_90009", 0, 0);
    dungeonTap(cell, () => {
      if (actions.busy()) return;
      if (!available(h)) { actions.notice(h.locked ? "已锁定的英雄不能献祭" : "该英雄正在使用中"); return; }
      if (selected.has(h.partner_id)) selected.delete(h.partner_id);
      else if (selected.size < LIMIT) selected.add(h.partner_id);
      else { actions.notice("每次最多可献祭100个英雄"); return; }
      update();
    });
    return cell;
  });
  void adventureImage(at("background"), "bg/hero/hero_reset_bg.webp");
  fitDungeonBackground(root, at("background"));
  const effect = adventureSpine(at("spine_node"), "E24121", "action1", 360, 701);
  const check = at("res_btn_4");
  growthFrame(check, "common_1044", 0, 0);
  const mark = growthFrame(check, "common_1043", 0, 0);
  const label = uiLabel(check, "four_star_label", "献祭4星英雄", 108, 0, 169, 36, 22, Color.WHITE);
  const toggle = () => { if (!actions.busy()) { four = !four; mark.active = four; } };
  dungeonTap(check, toggle);
  dungeonTap(label.node, toggle);
  const empty = uiLabel(viewport, "altar_empty", "暂无此类型英雄", 0, 0, 220, 36, 24, Color.WHITE);
  const ring = altarCamps(at("camp_node"), id => { if (!actions.busy()) show(id); });
  function update() {
    dungeonText(at("lab_put_count"), "已放入英雄:" + selected.size + "/" + LIMIT);
    dungeonText(at("lab_have_count"), "可献祭英雄:" + pool.length);
    at("putin_btn").active = !selected.size;
    at("cancel_btn").active = !!selected.size;
    grid.update((node, h) => { node.getChildByName("selected")!.active = selected.has(h.partner_id); });
  }
  function show(id = 0) {
    selected.clear();
    camp = id;
    ring(id);
    pool = actions.roster().filter(h => partners.base[h.bid] && !partners.removed?.includes(h.bid) &&
      !h.resonating && !h.temporary && (!camp || camp === partners.base[h.bid][1]))
      .sort((a, b) => Number(available(b)) - Number(available(a)) || a.star - b.star || a.lev - b.lev || a.partner_id - b.partner_id);
    grid.set(pool);
    empty.node.active = !pool.length;
    mark.active = four;
    update();
  }
  function request(confirm: boolean) {
    if (actions.busy()) return;
    const snapshot = pool.filter(h => selected.has(h.partner_id) && available(h));
    if (!snapshot.length) { actions.notice("没有选中英雄"); return; }
    actions.preview(snapshot, confirm);
  }
  dungeonTap(at("look_btn"), () => request(false));
  dungeonTap(at("disband_btn"), () => request(true));
  dungeonTap(at("cancel_btn"), () => { if (!actions.busy()) { selected.clear(); update(); } });
  dungeonTap(at("putin_btn"), () => {
    if (actions.busy()) return;
    for (const hero of pool) {
      if (available(hero) && hero.star <= (four ? 4 : 3)) selected.add(hero.partner_id);
      if (selected.size === LIMIT) break;
    }
    if (!selected.size) actions.notice(four ? "暂无可快速放入的1~4星英雄" : "快速放入只能放入1~3星英雄");
    update();
  });
  dungeonTap(at("tip_btn"), event => actions.rules(at("tip_btn"), event));
  dungeonTap(at("partner_btn"), () => actions.notice("英雄商店暂未开放"));
  dungeonText(at("disband_btn").getChildByName("label")!, "献 祭");
  dungeonText(at("cancel_btn").getChildByName("label")!, "取消放入");
  dungeonText(at("putin_btn").getChildByName("label")!, "快速放入");
  return { root, show, refresh() { show(camp); }, play() {
    const skeleton = effect?.getComponent(sp.Skeleton);
    if (skeleton) {
      skeleton.setCompleteListener(() => {
        skeleton.setCompleteListener(null);
        if (skeleton.isValid) playSpine(skeleton, "action1", true);
      });
      playSpine(skeleton, "action2", false);
    }
  } };
}

export async function buildAltarPreview(parent: Node, offer: boolean) {
  let done: ((yes: boolean) => void) | undefined;
  let visit = 0;
  function close(yes = false) {
    ++visit;
    root.active = false;
    done?.(yes);
    done = undefined;
  }
  const [{ root, byName }, art] = await Promise.all([
    dungeonWindow(parent, "hero/" + (offer ? "hero_reset_offer_panel" : "hero_reset_return_panel"), true, () => close()),
    loadInventoryArt(),
  ]);
  const at = (name: string) => byName.get(name)!;
  const body = at("container");
  dungeonText(at("win_title"), "英雄献祭");
  const ok = at("confirm_btn");
  dungeonText(ok.getChildByName("label")!, offer ? "献 祭" : "确 定");
  dungeonTap(ok, () => close(offer));
  dungeonTap(at("close_btn"), () => close());
  if (offer) {
    const cancel = at("cancel_btn");
    dungeonTap(cancel, () => close());
    dungeonText(cancel.getChildByName("label")!, "取 消");
    const tip = uiLabel(body, "offer_description", "献祭英雄将返还培养材料及身上的装备。本次献祭所得如下：", 0, 0, 580, 104, 23, new Color(71, 44, 30));
    place(tip.node, 337, 439);
  }
  const view = at("list_view"), scroll = dungeonScroll(view);
  const empty = uiLabel(view, "no_refund", "本次没有可返还的材料", 0, 0, 440, 34, 23, new Color(93, 58, 34));
  place(empty.node, sizeOf(view).width / 2, sizeOf(view).height / 2);
  return { root, close,
    async open(gains: DungeonReward[], current: () => boolean) {
      close();
      const atVisit = visit;
      scroll.clear();
      empty.node.active = !gains.length;
      const stride = sizeOf(view).width / 4;
      await Promise.all(gains.map((row, i) => rewardCell(scroll.content, art, row, (i % 4 + 0.5) * stride, -66 - Math.floor(i / 4) * 138, 0.82, true)));
      if (!current() || atVisit !== visit) return false;
      scroll.resize(Math.ceil(gains.length / 4) * 138);
      scroll.scrollTo(0);
      root.active = true;
      return new Promise<boolean>(resolve => { done = resolve; });
    },
  };
}

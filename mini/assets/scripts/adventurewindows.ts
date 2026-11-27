// The sky island's popups: AdventureFormWindow (who goes on the round) and AdventureEvtChallengeWindow (a guard).
import { Color, Node, Sprite } from "cc";
import { ADVENTURE_LAYOUT, type AdventureArt, type AdventureHero, type AdventureRoom, eventOf } from "./adventuredata";
import { adventureFrame, adventureHpBar } from "./adventurepage";
import { atlasFrame, hasFile } from "./cdn";
import { isDungeonHero } from "./dungeonrules";
import { COMMON, dungeonLayout, dungeonScroll, dungeonTap, dungeonText, dungeonWindow, rewardCell } from "./dungeonwidgets";
import { heroCellMaker, type Hero, type PartnerTable } from "./herocell";
import { loadInventoryArt, place, sizeOf } from "./inventorydialog";
import { numberText } from "./money";
import { uiLabel, uiNode } from "./moduleui";

const FORM_MAX = 5; // data_explain: 可选择5个英雄进行冒险
const CAMPS = [0, 1, 2, 3, 4, 5]; // all, then HeroConst.CampType water, fire, wind, light, dark (camp_btn0-5)

const hpBar = (cell: Node, share: number) => adventureHpBar(cell, share);

function selectedMark(cell: Node) {
  void adventureFrame(uiNode(cell, "selected", 0, 0, 0, 0), atlasFrame(COMMON, "common_90019.png"));
}

// AdventureFormWindow: the H5 heroes (five stars and up) by camp, up to five picked, 一键布阵 and 进入冒险 (20605).
export async function buildAdventureForm(parent: Node, partners: PartnerTable, all: Hero[], save: (ids: number[]) => void, close: () => void) {
  const { root, byName } = await dungeonWindow(parent, ADVENTURE_LAYOUT + "form_window", true, close);
  root.name = "adventure_form_window";
  const at = (name: string) => byName.get(name)!;
  dungeonText(at("win_title"), "冒险出战", 200);
  dungeonText(at("no_vedio_image").getChildByName("label")!, "暂无该类型英雄", 220);
  dungeonText(at("pos_tips"), "从列表中选择英雄", 260).color = new Color(144, 93, 56);
  dungeonText(at("fight_btn").getChildByName("label")!, "进入冒险", 140);
  dungeonText(at("key_up_btn").getChildByName("label")!, "一键布阵", 140);
  const power = uiLabel(at("power_click"), "power_value", "0", 0, 0, 160, 32, 24, Color.WHITE);
  place(power.node, 103, 28);
  const heroes = all.filter(hero => isDungeonHero(partners, hero)).sort((a, b) => b.power - a.power || b.star - a.star);
  const make = heroCellMaker(partners, root.layer, undefined, true);
  const list = at("lay_scrollview"), scroll = dungeonScroll(list);
  const slots = uiNode(at("bottom_panel"), "adventure_form_slots", 0, 0, 0, 0);
  place(slots, 0, 0);
  let camp = 0;
  const picked: number[] = [];

  function drawSlots() {
    slots.removeAllChildren();
    picked.forEach((id, i) => {
      const hero = heroes.find(h => h.partner_id === id);
      if (!hero) return;
      const cell = make(hero);
      cell.name = `form_slot_${i + 1}`;
      slots.addChild(cell);
      cell.setScale(0.9, 0.9, 1);
      place(cell, 104 + i * 128, 229);
      dungeonTap(cell, () => { picked.splice(picked.indexOf(id), 1); redraw(); });
    });
    at("pos_tips").active = picked.length === 0;
    power.string = numberText(picked.reduce((sum, id) => sum + (heroes.find(h => h.partner_id === id)?.power ?? 0), 0));
  }

  function drawList() {
    scroll.content.removeAllChildren();
    const shown = heroes.filter(hero => camp === 0 || partners.base[hero.bid]?.[1] === camp);
    at("no_vedio_image").active = shown.length === 0;
    const width = sizeOf(list).width, columns = 5, pitch = width / columns, row = 128;
    shown.forEach((hero, i) => {
      const cell = make(hero);
      cell.name = `form_hero_${hero.partner_id}`;
      scroll.content.addChild(cell);
      cell.setScale(0.9, 0.9, 1);
      cell.setPosition(pitch * (i % columns + 0.5), -row * (Math.floor(i / columns) + 0.5) - 4, 0); // the content's origin is its top left
      if (picked.includes(hero.partner_id)) selectedMark(cell);
      dungeonTap(cell, () => {
        const at = picked.indexOf(hero.partner_id);
        if (at >= 0) picked.splice(at, 1);
        else if (picked.length < FORM_MAX) picked.push(hero.partner_id);
        redraw();
      });
    });
    scroll.resize(Math.ceil(shown.length / columns) * row + 8);
  }

  function redraw() { drawSlots(); drawList(); }

  const pick = (index: number) => {
    const button = at(`camp_btn${index}`);
    camp = index;
    at("img_select").setPosition(button.position.x - 0.5, button.position.y + 1, 0);
  };
  CAMPS.forEach(index => dungeonTap(at(`camp_btn${index}`), () => { pick(index); drawList(); }));
  pick(0); // openRootWnd: onClickBtnShowByIndex(0)
  dungeonTap(at("key_up_btn"), () => {
    picked.length = 0;
    heroes.slice(0, FORM_MAX).forEach(hero => picked.push(hero.partner_id));
    redraw();
  });
  dungeonTap(at("fight_btn"), () => save(picked.slice()));
  redraw();
  root.active = true; // dungeonWindow builds its window hidden
  return { root };
}

// AdventureEvtChallengeWindow: our hero and the guard with what is left of each, the heroes to fight with, 进入战斗.
export async function buildAdventureChallenge(parent: Node, art: AdventureArt, partners: PartnerTable, room: AdventureRoom,
  heroes: AdventureHero[], selected: number, actions: { select(hero: AdventureHero): void; fight(): void; close(): void }) {
  const { root, byName } = await dungeonWindow(parent, ADVENTURE_LAYOUT + "evt_challenge_window", true, actions.close);
  root.name = "adventure_challenge_window";
  const at = (name: string) => byName.get(name)!;
  const box = at("container");
  dungeonText(at("win_title"), "挑战守卫", 200);
  dungeonText(at("change_title"), "选择英雄", 120);
  dungeonText(at("self_title"), "我方", 54);
  dungeonText(at("other_title"), "守卫", 54);
  dungeonText(at("challenge_btn").getChildByName("label")!, "进入战斗", 140);
  at("checkbox_skip").active = at("checkbox_series").active = false;
  const power = uiLabel(at("power_click"), "power_value", "0", 0, 0, 160, 32, 24, Color.WHITE);
  place(power.node, 103, 30);
  const make = heroCellMaker(partners, root.layer, undefined, true);
  const event = eventOf(art, room.evt);
  const unit = event ? art.units[String(event.unit_id)] : undefined;
  dungeonText(at("other_name"), unit?.group ?? "", 260);

  // the guard
  const guard = make({ partner_id: 0, bid: unit?.head ?? 0, lev: unit?.lev ?? 1, star: 5, power: 0 },
    { headId: unit?.head && hasFile(`icons/head/${unit.head}.webp`) ? unit.head : undefined, camp: unit?.camp });
  guard.name = "adventure_guard";
  box.addChild(guard);
  place(guard, 560, 447);
  const guardHp = hpBar(guard, 1);

  let current: Node | undefined, list: Node | undefined;
  function draw(chosen: number) {
    current?.destroy();
    list?.destroy();
    const hero = heroes.find(h => h.partner_id === chosen) ?? heroes.find(h => h.nowHp > 0);
    if (hero) {
      current = make(hero);
      current.name = "adventure_fighter";
      box.addChild(current);
      place(current, 158, 447);
      hpBar(current, hero.nowHp / hero.hp);
      power.string = numberText(hero.power);
    }
    list = uiNode(box, "adventure_challenge_heroes", 0, 0, 0, 0);
    place(list, 0, 0);
    heroes.forEach((h, i) => {
      const cell = make(h);
      cell.name = `challenge_hero_${h.partner_id}`;
      list!.addChild(cell);
      cell.setScale(0.9, 0.9, 1);
      place(cell, 110 + i * 124, 206);
      hpBar(cell, h.nowHp / h.hp);
      if (h.nowHp <= 0) uiLabel(cell, "dead", "已阵亡", 0, 0, 110, 30, 24, new Color(255, 80, 60));
      if (hero && h.partner_id === hero.partner_id) selectedMark(cell);
      dungeonTap(cell, () => {
        actions.select(h); // refuses a fallen hero with the original's line
        if (h.nowHp > 0) draw(h.partner_id);
      });
    });
  }
  draw(selected);
  dungeonTap(at("challenge_btn"), actions.fight);
  root.active = true;
  return {
    root,
    hp: (percent: number) => guardHp(percent / 100),
  };
}

// The H5 entry in 海贼试炼: the original 冒险 list item (adventureactivity_item, CrossGroundData.data_adventure_activity[1]). Its
// banner bigbg/adventrueactivity/txt_cn_adventrueactivity_1 is downloaded at run time by the original and is not in the
// recovered package, so the picture slot stays empty.
export async function buildAdventureEntry(parent: Node, art: AdventureArt, level: number, open: () => void) {
  const { root, byName } = await dungeonLayout(parent, "adventureactivity/adventureactivity_item");
  root.name = "adventure_entry";
  const at = (name: string) => byName.get(name)!;
  const entry = (art as AdventureArt & { entry?: { desc: string; itemDesc: string; award: number[][] } }).entry;
  const locked = level < 50;
  dungeonText(at("join_desc"), entry?.itemDesc ?? "神界冒险每2天重置1次", 230);
  dungeonText(at("open_desc"), entry?.desc ?? "50级开启", 240).string = locked ? (entry?.desc ?? "50级开启") : "";
  at("open_desc_2").active = false;
  at("lock_layer").active = locked;
  const items = await loadInventoryArt();
  const awards = at("award_list");
  const awardList = entry?.award ?? [];
  await Promise.all(awardList.map(async ([bid], i) => {
    const cell = await rewardCell(awards, items, [bid, 0], 42 + i * 90, 42, 0.7); // award_list is anchored at its lower left
    cell.name = `adventure_entry_award_${bid}`;
  }));
  dungeonTap(at("main_container"), open);
  return root;
}

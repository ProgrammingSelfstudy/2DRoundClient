import { Color, Graphics, Label, Node, Sprite, UITransform } from "cc";
import { loadJson } from "./cdn";
import { H, W } from "./design";
import { heroCellMaker, type Hero, type PartnerTable } from "./herocell";
import {
  matchesMaterial, materialSlots, materialSoul, starRequest,
  type AdvanceOffer, type Cost, type MaterialPicks, type StarRecipe, type StarRequest,
} from "./herogrowthrules";
import { uiLabel, uiNode, uiScroll } from "./moduleui";
import { blockInput } from "./ui";

const PANEL = new Color(53, 36, 28);
const INSET = new Color(38, 26, 22);
const LINE = new Color(154, 114, 71);
const TEXT = new Color(255, 240, 209);
const MUTED = new Color(220, 191, 156);
const GOLD = new Color(255, 215, 136);
const WARNING = new Color(255, 161, 139);
const ACCENT = new Color(135, 73, 32);
const SELECTED = new Color(98, 65, 35);
const CAMP: Record<number, string> = { 0: "任意阵营", 1: "海贼新星", 2: "草帽联盟", 3: "强者", 4: "海军", 5: "五皇团", 7: "传奇" };

type Available = (id: number) => number;
interface Stock { heroes(): Hero[]; available: Available }

function paint(node: Node, color: Color, border?: Color) {
  const g = node.getComponent(Graphics) ?? node.addComponent(Graphics);
  const { width, height } = node.getComponent(UITransform)!;
  g.clear();
  g.fillColor = color;
  g.roundRect(-width / 2, -height / 2, width, height, 12);
  g.fill();
  if (border) {
    g.strokeColor = border;
    g.lineWidth = 2;
    g.roundRect(-width / 2, -height / 2, width, height, 12);
    g.stroke();
  }
}

function text(parent: Node, name: string, value: string, x: number, y: number, w: number, h: number, size = 24, color = TEXT): Label {
  return uiLabel(parent, name, value, x, y, w, h, size, color);
}

export async function buildHeroGrowthDialog(parent: Node) {
  const [table, items] = await Promise.all([
    loadJson<PartnerTable>("tables/partners.json"),
    loadJson<Record<number, [string, number]>>("tables/items.json"),
  ]);
  const nameOf = (bid: number) => table.base[bid]?.[0] ?? String(bid);
  const itemName = (id: number) => items[id]?.[0] ?? String(id);
  const root = uiNode(parent, "hero_growth_dialog", -W / 2, -H / 2, W, H);
  blockInput(root, W, H);
  const shade = root.getChildByName("block")!.addComponent(Graphics);
  shade.fillColor = new Color(0, 0, 0, 176);
  shade.rect(-W * 1.5, -H * 1.5, W * 3, H * 3);
  shade.fill();
  const cell = heroCellMaker(table, root.layer, undefined, true);
  let body: Node | undefined;
  let pending = false;
  let refresh = () => {};

  function close() {
    root.active = false;
    body?.destroy();
    body = undefined;
    pending = false;
    refresh = () => {};
  }
  close();

  function button(parent: Node, name: string, value: string, x: number, y: number, w: number, h: number, tap: () => void) {
    const node = uiNode(parent, name, x, y, w, h);
    const label = text(node, "label", value, 0, 0, w - 12, h - 6);
    node.on(Node.EventType.TOUCH_END, () => { if (!pending) tap(); });
    return {
      node,
      state(value: string, enabled = true, accent = false) {
        label.string = value;
        label.color = enabled ? TEXT : MUTED;
        paint(node, enabled ? (accent ? ACCENT : SELECTED) : PANEL, enabled ? GOLD : LINE);
      },
    };
  }

  function show(title: string, subtitle: string, height: number) {
    close();
    const panel = uiNode(root, "panel", W / 2, H / 2, 664, height);
    body = panel;
    paint(panel, PANEL, LINE);
    text(panel, "title", title, 0, height / 2 - 56, 430, 52, 36, GOLD);
    text(panel, "subtitle", subtitle, 0, height / 2 - 109, 574, 40, 26, MUTED);
    button(panel, "close", "返回", 262, height / 2 - 58, 96, 78, close).state("返回");
    root.active = true;
    return panel;
  }

  const enough = (cost: readonly Cost[], available: Available) => cost.every(([id, amount]) => available(id) >= amount);

  function costText(cost: readonly Cost[], available: Available): string {
    return cost.map(([id, amount]) => `${itemName(id)} ${available(id).toLocaleString("zh-CN")}/${amount.toLocaleString("zh-CN")}`).join("　");
  }

  function openAdvance(hero: Hero, offer: AdvanceOffer, available: Available, submit: () => void) {
    const panel = show("英雄进阶", nameOf(hero.bid), 532);
    text(panel, "level_cap", `等级上限  ${offer.from} → ${offer.to}`, 0, 65, 550, 50, 36, GOLD);
    text(panel, "stage", `进阶至第 ${offer.stage} 阶`, 0, 8, 550, 45);
    const costs = text(panel, "cost", "", 0, -75, 580, 68, 27);
    const go = button(panel, "submit_advance", "确认进阶", 0, -186, 258, 82, () => {
      if (enough(offer.cost, available)) submit();
    });
    refresh = () => {
      const affordable = enough(offer.cost, available);
      costs.string = costText(offer.cost, available) || "本次进阶无需消耗";
      costs.color = affordable ? TEXT : WARNING;
      go.state(pending ? "进阶中…" : affordable ? "确认进阶" : "材料不足", affordable && !pending, true);
    };
    refresh();
  }

  function openStar(hero: Hero, recipe: StarRecipe, stock: Stock, submit: (request: () => StarRequest | null) => void) {
    const { available } = stock;
    const panel = show("英雄升星", `${nameOf(hero.bid)}　${hero.star} → ${hero.star + 1} 星`, 1040);
    const slots = materialSlots(recipe);
    const picks: MaterialPicks[] = slots.map(() => ({ heroes: [], souls: 0 }));
    const groupTitle = slots.map(s => `${s.kind === "specific" ? nameOf(s.id) : CAMP[s.id] ?? `阵营 ${s.id}`} · ${s.star}星`);
    let group = 0;
    const groups = slots.map((_, i) => button(panel, `material_group_${i}`, "", 0, 335 - i * 82, 586, 74, () => {
      if (group === i) return;
      group = i;
      drawGrid();
      refresh();
    }));
    const top = 335 - (slots.length - 1) * 82 - 50;
    const height = top + 295;
    const viewport = uiNode(panel, "materials", 0, top - height / 2, 592, height);
    paint(viewport, INSET);
    const scroll = uiScroll(viewport);
    const empty = text(panel, "empty_materials", slots.length ? "当前没有符合条件的英雄" : "无需选择英雄材料", 0, viewport.position.y, 520, 100, 26, MUTED);
    const soulCaption = text(panel, "soul", "", -74, -344, 395, 68, 24);
    const subtract = button(panel, "soul_remove", "−", 164, -344, 78, 78, () => changeSoul(-1));
    const add = button(panel, "soul_add", "+", 252, -344, 78, 78, () => changeSoul(1));
    text(panel, "confirm_note", "选中的英雄会被消耗，培养材料和装备会返还", 0, -400, 590, 34, 22, MUTED);
    const info = text(panel, "cost", "", 0, -430, 590, 30, 22);
    const cost = recipe[2];
    const payload = () => enough(cost, available) ? starRequest(hero.partner_id, slots, picks, stock.heroes(), table, available) : null;
    const go = button(panel, "submit_star", "确认升星", 0, -473, 260, 80, () => {
      if (payload()) submit(payload);
    });
    const cards: { hero: Hero; border: Node; badge: Label; badgeBg: Node }[] = [];

    function usedElsewhere(id: number) {
      return picks.some((p, i) => i !== group && p.heroes.includes(id));
    }

    function soulRoom() {
      const id = materialSoul(slots[group]);
      const already = picks.reduce((sum, p, i) => sum + (materialSoul(slots[i]) === id ? p.souls : 0), 0);
      return id ? Math.max(0, available(id) - already) : 0;
    }

    function changeSoul(delta: number) {
      const pick = picks[group];
      if (delta < 0 && pick.souls > 0) pick.souls--;
      if (delta > 0 && soulRoom() > 0 && pick.heroes.length + pick.souls < slots[group].count) pick.souls++;
      refresh();
    }

    function toggle(h: Hero) {
      if (pending || h.locked || usedElsewhere(h.partner_id) || scroll.moved() >= 10) return;
      const pick = picks[group], at = pick.heroes.indexOf(h.partner_id);
      if (at >= 0) pick.heroes.splice(at, 1);
      else if (pick.heroes.length + pick.souls < slots[group].count) pick.heroes.push(h.partner_id);
      refresh();
    }

    function drawGrid() {
      scroll.clear();
      cards.length = 0;
      const found = slots[group] ? stock.heroes().filter(h => matchesMaterial(slots[group], h, hero.partner_id, table)) : [];
      found.sort((a, b) => Number(!!a.locked) - Number(!!b.locked) || a.lev - b.lev || a.partner_id - b.partner_id);
      empty.node.active = found.length === 0;
      found.forEach((h, i) => {
        const x = 74 + 148 * (i % 4), y = -70 - Math.floor(i / 4) * 144;
        const outer = uiNode(scroll.content, `material_${h.partner_id}`, x, y, 132, 138);
        const border = uiNode(outer, "selection", 0, 9, 112, 111);
        paint(border, INSET, GOLD);
        const portrait = cell(h);
        portrait.setPosition(0, 9, 0);
        portrait.setScale(.86, .86, 1);
        outer.addChild(portrait);
        if (h.locked) portrait.getComponentsInChildren(Sprite).forEach(s => { s.grayscale = true; });
        const badgeBg = uiNode(outer, "state", 0, 9, 108, 35);
        paint(badgeBg, INSET);
        const badge = text(badgeBg, "label", "", 0, 0, 103, 35, 21);
        text(outer, "hero_name", nameOf(h.bid), 0, -53, 132, 29, 21);
        outer.on(Node.EventType.TOUCH_END, (event: { getUILocation(): { x: number; y: number }; getUIStartLocation(): { x: number; y: number } }) => {
          const a = event.getUILocation(), b = event.getUIStartLocation();
          if (Math.abs(a.x - b.x) + Math.abs(a.y - b.y) < 10) toggle(h);
        });
        cards.push({ hero: h, border, badge, badgeBg });
      });
      scroll.resize(Math.ceil(found.length / 4) * 144);
    }

    refresh = () => {
      for (let i = 0; i < groups.length; i++) {
        const p = picks[i], count = p.heroes.length + p.souls;
        groups[i].state(`${groupTitle[i]}　${count}/${slots[i].count}`, !pending, i === group);
      }
      const pick = picks[group];
      const soul = slots[group] ? materialSoul(slots[group]) : 0;
      const room = pick ? soulRoom() : 0;
      const showSoul = !!soul && !!(room || pick.souls);
      soulCaption.node.active = showSoul;
      if (showSoul) soulCaption.string = `${itemName(soul)}　已选 ${pick.souls} · 剩余 ${room}`;
      subtract.state("−", !!soul && !!pick.souls && !pending);
      add.state("+", !!room && pick.heroes.length + pick.souls < slots[group].count && !pending);
      subtract.node.active = showSoul;
      add.node.active = showSoul;
      cards.forEach(({ hero: h, border, badge, badgeBg }) => {
        const chosen = pick.heroes.includes(h.partner_id);
        badge.string = chosen ? "已选" : h.locked ? "已锁定" : usedElsewhere(h.partner_id) ? "其他组已选" : "";
        badgeBg.active = !!badge.string;
        badge.color = chosen ? GOLD : TEXT;
        border.active = chosen;
      });
      const affordable = enough(cost, available);
      const complete = !!payload();
      info.string = costText(cost, available);
      info.color = affordable ? MUTED : WARNING;
      go.state(pending ? "升星中…" : !affordable ? "材料不足" : complete ? "确认升星" : "请选择材料", complete && !pending, true);
    };
    drawGrid();
    refresh();
  }

  function showRefund(hero: Hero, gains: readonly Cost[]) {
    const height = 312 + Math.min(gains.length, 7) * 58;
    const panel = show("升星成功", `${nameOf(hero.bid)}　${hero.star} 星`, height);
    text(panel, "refund_heading", "返还材料", 0, height / 2 - 165, 510, 44, 26, GOLD);
    const listHeight = height - 254;
    const view = uiNode(panel, "refund_list", 0, -64, 540, listHeight);
    paint(view, INSET);
    const scroll = uiScroll(view);
    gains.forEach(([id, amount], i) => {
      text(scroll.content, `refund_${id}`, `${itemName(id)}  ×${amount.toLocaleString("zh-CN")}`, 270, -29 - i * 58, 500, 58);
    });
    scroll.resize(gains.length * 58);
  }

  return {
    root, close, openAdvance, openStar, showRefund,
    isOpen() { return root.activeInHierarchy; },
    setPending(value: boolean) { pending = value; refresh(); },
    refresh() { refresh(); },
  };
}

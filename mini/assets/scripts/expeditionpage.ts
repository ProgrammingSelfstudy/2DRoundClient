// The 244xx expedition's map, difficulty selector, guard preview and friend support list.
import { Color, Label, Node, Sprite, type EventTouch } from "cc";
import { atlasFrame, spriteFrame } from "./cdn";
import { W } from "./design";
import { dungeonPartners, type DungeonArt, type ExpeditionPoint } from "./dungeondata";
import { dungeonHero, dungeonRewards, dungeonRows, isDungeonHero, readExpeditionState, type DungeonReward } from "./dungeonrules";
import {
  EXPEDITION, dungeonEffect, dungeonImage, dungeonLayout, dungeonScroll, dungeonTap, dungeonText, dungeonWindow,
  expeditionBadge, fitDungeonBackground, rewardCell,
} from "./dungeonwidgets";
import { CELL, heroCellMaker, type Hero } from "./herocell";
import { itemIcon, loadInventoryArt, place, sizeOf } from "./inventorydialog";
import { buildPlayerHead } from "./mainpage";
import { uiLabel, uiNode } from "./moduleui";
import type { Msg } from "./shared/proto/codec";
import { dragScroll } from "./widgets";

const MODE_TITLE = ["普通", "困难", "地狱"];

interface ExpeditionActions {
  back(): void;
  point(point: ExpeditionPoint): void;
  help(): void;
  shop(): void;
  rules(button: Node, event: EventTouch): void;
}

export async function buildExpeditionMap(parent: Node, art: DungeonArt, actions: ExpeditionActions) {
  const { root, byName } = await dungeonWindow(parent, "heroexpedit/hero_expedit_window", true);
  const map = byName.get("bg")!;
  await dungeonImage(map, "bg/heroexpedit/heroexpedit_bg.webp");
  const transform = sizeOf(map);
  const scroll = dragScroll(map, map, "x");
  let minX = 0, maxX = 0, scale = 1;
  let guard = 0;
  function focus() {
    const x = art.points.find(point => point.id === guard)?.pos[0] ?? transform.width;
    const offset = guard <= 3 ? maxX : W / 2 + (transform.width / 2 - x) * scale;
    map.setPosition(Math.max(minX, Math.min(maxX, offset)), map.position.y, 0);
  }
  fitDungeonBackground(root, map, ratio => {
    scale = ratio;
    maxX = transform.width * ratio / 2;
    minX = W - maxX;
    scroll.range(minX, maxX);
    focus();
  });

  dungeonTap(byName.get("btn_return")!, actions.back);
  dungeonTap(byName.get("btn_employ")!, actions.help);
  dungeonTap(byName.get("btn_shop")!, actions.shop);
  const rules = byName.get("btn_rule")!;
  dungeonTap(rules, event => actions.rules(rules, event));
  dungeonText(byName.get("Text_1")!, "好友助阵", 120);
  dungeonText(byName.get("Text_1_0")!, "远征商城", 120);
  const [pin, passed, current] = await Promise.all([6, 7, 8].map(id => atlasFrame(EXPEDITION, `heroexpedit_${id}.png`)));
  const points = await Promise.all(art.points.map(async point => {
    const [x, y] = point.pos;
    const spot = uiNode(map, `expedition_point_${point.id}`, 0, 0, point.floor ? 38 : 62, point.floor ? 40 : 44);
    if (point.floor) sizeOf(spot).setAnchorPoint(.5, 0);
    place(spot, x, y);
    dungeonTap(spot, () => { if (scroll.moved() < 16) actions.point(point); });
    if (!point.floor) {
      const chest = await dungeonEffect(spot, "E51087", "action1", 31, 15, true);
      let action = "action1";
      return (state: ReturnType<typeof readExpeditionState>) => {
        const next = state.taken.has(point.id) ? "action3" : point.id < state.guard ? "action2" : "action1";
        if (action !== next) chest.setAnimation(0, (action = next), true);
      };
    }
    const image = uiNode(spot, "pin", 0, 0, 38, 40).addComponent(Sprite);
    place(image.node, 19, 20);
    image.spriteFrame = pin;
    const badge = uiNode(spot, "progress", 0, 0, 0, 0).addComponent(Sprite);
    badge.sizeMode = Sprite.SizeMode.RAW;
    sizeOf(badge.node).setAnchorPoint(0, 0);
    place(badge.node, 0, 40);
    return (state: ReturnType<typeof readExpeditionState>) => {
      image.grayscale = !state.mode || point.id > state.guard;
      badge.node.active = !!state.mode && point.id <= state.guard;
      if (badge.node.active) badge.spriteFrame = point.id === state.guard ? current : passed;
      sizeOf(spot).setContentSize(38, badge.node.active ? 100 : 40);
    };
  }));
  const rewardPanel = byName.get("get_reward_bg")!;
  const inventory = await loadInventoryArt();
  const rewardLines = [72, 33].map(y => {
    const pic = uiNode(rewardPanel, "reward_icon", 0, 0, 41, 41).addComponent(Sprite);
    pic.sizeMode = Sprite.SizeMode.CUSTOM;
    place(pic.node, 55, y);
    const text = uiLabel(rewardPanel, "reward_amount", "", 0, 0, 125, 34, 24, new Color(255, 246, 199));
    sizeOf(text.node).setAnchorPoint(0, .5);
    text.horizontalAlign = Label.HorizontalAlign.LEFT;
    place(text.node, 82, y);
    return { pic, text };
  });
  let renderedRewards = "";
  return {
    root,
    render(state: ReturnType<typeof readExpeditionState>) {
      dungeonText(byName.get("model_name")!, state.mode ? `（${MODE_TITLE[state.mode - 1]}）` : "", 105);
      points.forEach(draw => draw(state));
      if (guard !== state.guard) { guard = state.guard; focus(); }
      const key = JSON.stringify(state.rewards);
      if (renderedRewards === key) return;
      renderedRewards = key;
      rewardLines.forEach(({ pic, text }, i) => {
        const reward = state.rewards[i];
        pic.node.active = text.node.active = !!reward;
        if (!reward) return;
        text.string = String(reward[1]);
        void spriteFrame(itemIcon(inventory.items, reward[0])).then(frame => {
          if (pic.isValid && renderedRewards === key) pic.spriteFrame = frame;
        }, err => console.warn("expedition reward:", err));
      });
    },
  };
}

export async function buildExpeditionModes(parent: Node, art: DungeonArt, cancel: () => void, choose: (id: number) => void) {
  const { root, byName } = await dungeonWindow(parent, "heroexpedit/mode_choose", true, cancel);
  const scroll = dungeonScroll(byName.get("item_cons")!);
  const items = await loadInventoryArt();
  const modes = await Promise.all(art.modes.map(async (mode, i) => {
    const { root: row, byName: nodes } = await dungeonLayout(scroll.content, "heroexpedit/mode_choose_item", ["btn_clear"]);
    row.name = `expedition_mode_${mode.id}`;
    row.setPosition(5, -170 - 175 * i, 0);
    await dungeonImage(nodes.get("item_bg")!, `ui/heroexpedit/banner/${mode.image}.webp`);
    const select = nodes.get("btn_choose")!;
    select.name = `expedition_choose_${mode.id}`;
    dungeonTap(select, () => choose(mode.id));
    dungeonText(select.getChildByName("Text_1")!, "选择");
    const desc = nodes.get("open_desc")!;
    dungeonText(desc, i ? `通关${MODE_TITLE[i - 1]}模式后开启` : "", 245);
    dungeonText(nodes.get("power_text")!, mode.power, 88);
    const rewards = nodes.get("good_cons")!;
    await Promise.all(mode.items.map((item, index) => rewardCell(rewards, items, item, 41.65 + index * 93.3, 46.35, .7)));
    return { mode, select, desc, power: nodes.get("power_bg")! };
  }));
  scroll.resize(170 + (modes.length - 1) * 175);
  return {
    root,
    render(maxMode: number, power: number) {
      modes.forEach(view => {
        const locked = view.mode.id > 1 && (maxMode < view.mode.id - 1 || power < view.mode.power);
        view.select.active = !locked;
        view.desc.active = view.power.active = locked;
      });
      root.active = true;
    },
  };
}

export async function buildExpeditionGuard(parent: Node, dismiss: () => void, fight: (id: number) => void, video: () => void) {
  const { root, byName } = await dungeonWindow(parent, "heroexpedit/level_message", true, dismiss);
  const node = (name: string) => byName.get(name)!;
  const body = node("main_container");
  const head = uiNode(body, "guard_player_head", 0, 0, 108, 108);
  place(head, 166, 541);
  const [setFace, table, badge, items] = await Promise.all([buildPlayerHead(head, false), dungeonPartners(), expeditionBadge(), loadInventoryArt()]);
  const makeHero = heroCellMaker(table, parent.layer, undefined, true);
  const enemy = node("enemy_panel"), rewards = node("reward_panel");
  // The original places 119 px pitches on a horizontal scroll view with a (-5, 10) offset.
  const viewport = uiNode(enemy, "guard_lineup_viewport", 0, 0, 596, 130);
  place(viewport, 293, 75);
  const scroll = dungeonScroll(viewport, "x");
  const fightButton = node("btn_fight");
  let activeId = 0;
  dungeonTap(fightButton, () => { if (activeId) fight(activeId); });
  dungeonTap(node("btn_video"), video);
  return {
    root,
    async draw(point: ExpeditionPoint, reply: Msg, canFight: boolean) {
      root.active = false;
      activeId = canFight ? point.id : 0;
      dungeonText(node("Text_7"), `第${point.floor}关`, 170);
      dungeonText(node("text_name"), String(reply.name ?? ""), 270);
      dungeonText(node("text_fight_power"), Number(reply.power), 178);
      setFace(Number(reply.face));
      const level = head.getChildByName("guard_level")?.getComponent(Label)
        ?? uiLabel(head, "guard_level", "", 0, -54, 66, 30, 20, Color.WHITE);
      level.string = String(reply.lev ?? "");
      dungeonText(node("Text_6"), "战斗");
      fightButton.getComponent(Sprite)!.grayscale = !canFight;
      scroll.clear();
      const guards = dungeonRows(reply.guards).filter(row => isDungeonHero(table, dungeonHero(row)));
      guards.forEach((row, index) => {
        const cell = makeHero(dungeonHero(row));
        scroll.content.addChild(cell);
        cell.setPosition(CELL / 2 + index * CELL, -CELL / 2 - 4, 0);
        cell.setScale(.8, .8, 1);
        badge(cell, Number(row.hp_per), false);
      });
      scroll.resize(guards.length * CELL);
      for (const child of rewards.children.slice()) child.destroy();
      const loot = dungeonRewards(reply.rewards);
      const xs = loot.length === 2 ? [108, 365] : [108, 238, 365];
      await Promise.all(loot.map((reward, i) => rewardCell(rewards, items, reward,
        xs[i] + CELL * .45, 55, .9)));
    },
  };
}

export async function buildExpeditionBox(parent: Node, dismiss: () => void) {
  const { root, byName } = await dungeonWindow(parent, "heroexpedit/browse_reward_panel", true, dismiss);
  const items = await loadInventoryArt();
  const viewport = byName.get("good_con")!;
  const scroll = dungeonScroll(viewport, "x");
  dungeonTap(byName.get("btn_con")!, dismiss);
  return {
    root,
    async draw(loot: DungeonReward[]) {
      scroll.clear();
      const xs = loot.length === 2 ? [108, 365] : [108, 238, 365];
      await Promise.all(loot.map((reward, i) => rewardCell(scroll.content, items, reward, xs[i] + CELL / 2, -78, 1)));
      scroll.resize(sizeOf(viewport).width);
    },
  };
}

export interface SupportRow { hero: Hero; player?: string; chosen: boolean; select(): void }

export async function buildExpeditionSupport(parent: Node, dismiss: () => void, change: (own: boolean) => void) {
  const { root, byName } = await dungeonWindow(parent, "heroexpedit/empoly_panel", true, dismiss);
  const viewport = byName.get("good_cons")!;
  const scroll = dungeonScroll(viewport);
  const table = await dungeonPartners();
  const cell = heroCellMaker(table, parent.layer, undefined, true);
  dungeonText(byName.get("Text_7")!, "好友助阵");
  const count = byName.get("Text_2")!;
  const tabs = [byName.get("btn_1")!, byName.get("btn_2")!];
  tabs.forEach((tab, i) => {
    const title = dungeonText(tab.getChildByName("title")!, i ? "我的支援" : "支援我的", 118);
    title.enableOutline = true;
    title.outlineColor = new Color(42, 22, 14);
    title.outlineWidth = 2;
    dungeonTap(tab, () => change(i === 1));
  });
  const empty = uiNode(viewport, "empoly_empty", 0, 0, 0, 0);
  await dungeonImage(empty, "bg/bigbg_3.webp");
  place(empty, sizeOf(viewport).width / 2, sizeOf(viewport).height / 2);
  const hint = uiLabel(empty, "empoly_empty_text", "", 0, 0, 570, 48, 24, new Color(92, 66, 47));
  place(hint.node, sizeOf(empty).width / 2, -10);

  function selectTab(own: boolean) {
    tabs.forEach((tab, i) => {
      const selected = (i === 1) === own;
      tab.getChildByName("select")!.active = selected;
      tab.getChildByName("title")!.getComponent(Label)!.color = selected ? new Color(255, 237, 214) : new Color(207, 181, 147);
    });
  }

  return {
    root,
    status(message: string) {
      scroll.clear();
      scroll.resize(0);
      selectTab(false);
      count.active = false;
      empty.active = true;
      hint.string = message;
    },
    async draw(rows: SupportRow[], own: boolean, hired: number, limit: number, reset: boolean) {
      const offset = scroll.offset();
      scroll.clear();
      selectTab(own);
      count.active = !own;
      dungeonText(count, `今日已雇佣： ${hired}/${limit}`, 220);
      empty.active = !rows.length;
      hint.string = own ? "暂无可派遣英雄" : "暂无可雇佣英雄，快去叫好友派遣英雄吧~~~";
      await Promise.all(rows.map(async (row, i) => {
        const built = await dungeonLayout(scroll.content, "heroexpedit/empoly_panel_item");
        const { hero, player, chosen, select } = row;
        built.root.name = `expedition_support_${i + 1}`;
        built.root.setPosition(2, -149 - i * 154, 0);
        const part = (name: string) => built.byName.get(name)!;
        const portrait = cell(hero);
        part("main_container").addChild(portrait);
        place(portrait, 72, 72);
        dungeonText(part("text_name"), table.base[hero.bid][0], 320);
        dungeonText(part("text_power"), hero.power, 192);
        part("text_firend").active = part("text_power_0").active = !own;
        dungeonText(part("text_firend"), player ?? "", 188);
        part("btn_config").active = !chosen;
        part("btn_enpoly").active = chosen;
        dungeonText(part("Text_1"), "选择");
        dungeonText(part("Text_1_0"), own ? "已派遣" : "已雇佣");
        part("btn_config").name = `expedition_support_choose_${i + 1}`;
        dungeonTap(part("btn_config"), () => { if (scroll.moved() < 16) select(); });
      }));
      scroll.resize(rows.length ? (rows.length - 1) * 154 + 149 : 0);
      scroll.scrollTo(reset ? 0 : offset);
    },
  };
}

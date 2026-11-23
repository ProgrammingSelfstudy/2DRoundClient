// EsecsiceWindow and StoneDungeonWindow, with the native repeated rows positioned by their Lua scroll settings.
import { Color, Node, RichText, Sprite, SpriteAtlas, type EventTouch } from "cc";
import { atlasFrame, spriteFrame } from "./cdn";
import type { DungeonArt, TrainingEntry } from "./dungeondata";
import { readStoneState, stoneAttempts, stoneGate, stonePreview, type StoneKind, type StoneStage } from "./dungeonrules";
import {
  ACTIVITY, dungeonEffect, dungeonImage, dungeonLayout, dungeonScroll, dungeonTap, dungeonText, dungeonWindow, fitDungeonBackground, rewardCell,
} from "./dungeonwidgets";
import { itemIcon, loadInventoryArt, place, sizeOf } from "./inventorydialog";
import { uiNode } from "./moduleui";
import type { Role } from "./store";
import { blockInput } from "./ui";
import { H, W } from "./design";

const ACTIVITY_BIG = "ui/activity/activity_big";
const TRAINING_ROW = 305, TRAINING_GAP = 18, TRAINING_TOP = 20;
const STAGE_ROW = 125;
const TAB_STEP = 140;

export async function buildTrainingPage(parent: Node, art: DungeonArt, open: (entry: TrainingEntry) => void,
  buildExtras: ((parent: Node) => Promise<Node | undefined>)[] = [], endlessAvailable = () => false, planesAfk = false) {
  const { root, byName } = await dungeonWindow(parent, "esercise/esercise_window", false);
  blockInput(root, W, H);
  const background = byName.get("bg")!;
  await dungeonImage(background, "bg/bigbg_63.webp");
  fitDungeonBackground(root, background);
  dungeonText(byName.get("Text_1")!, "海贼试炼", 180);
  const scroll = dungeonScroll(byName.get("scoreView")!);
  const items = await loadInventoryArt();
  const cards = await Promise.all(art.entries.map(async (entry, i) => {
    const card = await dungeonLayout(scroll.content, "esercise/esercise_item", ["redPoint"]);
    const image = card.byName.get("itemBG")!;
    const body = card.byName.get("main_container")!;
    card.root.name = `training_entry_${entry.id}`;
    // Lua's scroll widget is 690×235, centered on a 658×305 banner.
    card.root.setPosition(29 + 658 / 2 - 345, -TRAINING_TOP - i * (TRAINING_ROW + TRAINING_GAP) - TRAINING_ROW / 2 - 117.5, 0);
    await dungeonImage(image, `${ACTIVITY_BIG}/${entry.image}.webp`);
    const caption = card.byName.get("textTimeStart")!;
    place(card.byName.get("Image_1")!, 75, 126);
    place(caption, 80, 126);
    caption.active = true;
    dungeonText(caption, entry.target === 3 && !planesAfk ? "英雄远征 · " + entry.desc : entry.desc, 480);
    const loot = Array.from(new Set(entry.items.map(id => id === 29904 ? 29905 : id)));
    await Promise.all(loot.map((bid, index) => rewardCell(body, items, [bid, 0], 108 + 98 * index, 59, .7)));
    dungeonTap(image, () => open(entry));
    return { entry, mask: card.byName.get("limitMask")!, label: card.byName.get("textLimitLev")! };
  }));
  const extras = await Promise.all(buildExtras.map(build => build(scroll.content)));
  let end = TRAINING_TOP + cards.length * (TRAINING_ROW + TRAINING_GAP);
  extras.forEach(extra => {
    if (!extra) return;
    const scale = 658 / sizeOf(extra).width;
    const height = sizeOf(extra).height * scale;
    extra.setScale(scale, scale, 1);
    extra.setPosition(29, -end - height, 0);
    end += height + TRAINING_GAP;
  });
  scroll.resize(end - TRAINING_GAP + TRAINING_TOP);
  return {
    root,
    render(level: number) {
      cards.forEach(({ entry, mask, label }) => {
        const available = entry.target === 2 || entry.target === 3 || entry.target === 1 && endlessAvailable();
        mask.active = label.active = !available || level < entry.level;
        dungeonText(label, available ? entry.lock : "暂未开放", 290);
      });
    },
  };
}

interface StoneActions {
  back(): void;
  kind(index: number): void;
  run(kind: StoneKind, stage: StoneStage, sweep: boolean): void;
  rules(button: Node, event: EventTouch): void;
}

export async function buildStonePage(parent: Node, art: DungeonArt, actions: StoneActions) {
  const { root, byName } = await dungeonWindow(parent, "stonedungeon/stone_dungeon_window", true);
  const node = (name: string) => byName.get(name)!;
  fitDungeonBackground(root, node("bg"));
  await dungeonImage(node("Image_3"), `${ACTIVITY_BIG}/activity_top.webp`);
  dungeonTap(node("close_btn"), actions.back);
  dungeonTap(node("btnRule"), event => actions.rules(node("btnRule"), event));
  const count = node("textCount");
  const sprite = node("banner").addComponent(Sprite);
  sprite.sizeMode = Sprite.SizeMode.RAW;
  const tabView = node("tab_container");
  const tabs = dungeonScroll(tabView, "x");
  const tabCards = await Promise.all(art.stone.map(async (kind, i) => {
    const card = await dungeonLayout(tabs.content, "stonedungeon/stone_dungeon_tab");
    const box = card.byName.get("main_container")!;
    card.root.name = `stone_tab_${kind.id}`;
    card.root.setPosition(i * TAB_STEP, -136, 0);
    await dungeonImage(card.byName.get("normal")!, `ui/activity/activity_tab/activity_tab_${kind.id}.webp`);
    const title = card.byName.get("title")!;
    place(title, 60, 22);
    dungeonText(title, kind.name, 120);
    const selected = await dungeonEffect(box, "E20997", "action", 63, 50, true);
    card.byName.get("select")!.active = false;
    dungeonTap(card.root, () => actions.kind(i));
    return { card, selected };
  }));
  tabs.resize(120 + (tabCards.length - 1) * TAB_STEP);

  const score = node("scoreView");
  const view = uiNode(score, "stone_stage_viewport", 0, 0, sizeOf(score).width, sizeOf(score).height - 10);
  place(view, sizeOf(score).width / 2, sizeOf(score).height / 2);
  const stages = dungeonScroll(view);
  const items = await loadInventoryArt();
  const diamond = await spriteFrame(itemIcon(items.items, 3));
  const costIcons = new SpriteAtlas();
  costIcons.spriteFrames = { diamond };
  const loaded = new Map<number, Awaited<ReturnType<typeof buildStages>>>();
  const banners = await Promise.all(art.stone.map(kind => spriteFrame(`${ACTIVITY_BIG}/txt_cn_activity_banner_${kind.id}.webp`)));
  let selected = -1;

  async function buildStages(kind: StoneKind) {
    const group = uiNode(stages.content, `stone_stages_${kind.id}`, 0, 0, 0, 0);
    group.active = false;
    try {
      const cards = await Promise.all(kind.stages.map(async (stage, i) => {
        const card = await dungeonLayout(group, "stonedungeon/stone_dungeon_item");
        card.root.name = `stone_stage_${stage.id}`;
        card.root.setPosition(7, -(i + 1) * STAGE_ROW, 0);
        const ribbon = card.byName.get("diff_lev")!.getComponent(Sprite)!;
        ribbon.spriteFrame = await atlasFrame(ACTIVITY, stage.ribbon + ".png");
        const title = dungeonText(card.byName.get("Text_1")!, stage.name);
        title.color = new Color(...stage.color);
        const loot = dungeonScroll(card.byName.get("item_scrollview")!, "x");
        const first = stonePreview(stage.first);
        const regular = stonePreview(stage.rewards);
        const cells = await Promise.all(first.concat(regular).map((reward, index) => rewardCell(loot.content, items, reward,
          4 + 119 * .4 + 113 * index, -54, .8)));
        first.forEach((_, index) => {
          const cell = cells[index];
          const mark = uiNode(cell, "first_clear", 38, 38, 0, 0).addComponent(Sprite);
          mark.sizeMode = Sprite.SizeMode.RAW;
          void atlasFrame("ui/common/common.json", "txt_cn_common_90018.png").then(frame => { if (mark.isValid) mark.spriteFrame = frame; });
        });
        loot.resize(4 + (cells.length - 1) * 113 + 119 * .8);
        const action = (name: string, sweep: boolean) => {
          const button = card.byName.get(name)!;
          button.name = `stone_${sweep ? "sweep" : "challenge"}_${stage.id}`;
          const text = uiNode(button, "action_text", 0, 0, 137, 39).addComponent(RichText);
          text.handleTouchEvent = false;
          text.fontSize = 24;
          text.lineHeight = 32;
          text.imageAtlas = costIcons;
          dungeonTap(button, () => actions.run(kind, stage, sweep));
          return { button, text };
        };
        return {
          stage, first, regular, cells, loot, badge: card.byName.get("Sprite_1")!, number: card.byName.get("textNumber")!,
          change: action("btnChange", false), sweep: action("btnClear", true),
        };
      }));
      return { group, cards };
    } catch (err) { group.destroy(); throw err; }
  }

  return {
    root,
    async select(index: number) {
      const kind = art.stone[index];
      const rows = loaded.get(index) ?? await buildStages(kind);
      loaded.set(index, rows);
      const previous = loaded.get(selected);
      if (previous) previous.group.active = false;
      selected = index;
      rows.group.active = true;
      sprite.spriteFrame = banners[index];
      stages.resize(kind.stages.length * STAGE_ROW);
      stages.scrollTo(0);
    },
    render(role: Role, state?: ReturnType<typeof readStoneState>, focus = false) {
      tabCards.forEach(({ card, selected: effect }, i) => {
        const kind = art.stone[i], locked = role.lev < kind.level;
        effect.node.active = i === selected;
        card.byName.get("condite")!.active = locked;
        card.byName.get("redpoint")!.active = !!state && !locked && (state.used.get(kind.id) ?? 0) < art.free;
      });
      const category = loaded.get(selected);
      if (!category) return;
      const kind = art.stone[selected];
      const used = state?.used.get(kind.id) ?? 0;
      const attempts = stoneAttempts(kind, used, role.vipLev, art.free);
      dungeonText(count, !state ? "读取中…" : attempts.free ? `今日免费次数: ${attempts.free}`
        : attempts.nextVip === undefined ? "今日已无次数" : `今日剩余次数: ${attempts.remaining}`, 195);
      const cleared = state?.cleared ?? new Set<number>();
      const recommendation = kind.stages.filter(stage => !stoneGate(kind, stage, role.lev, role.power, cleared)).pop();
      category.cards.forEach(({ stage, first, regular, cells, loot, badge, number, change, sweep }) => {
        const passed = cleared.has(stage.id);
        const gate = stoneGate(kind, stage, role.lev, role.power, cleared);
        change.button.active = !!state && (!passed || !!gate);
        sweep.button.active = !!state && passed && !gate;
        const operation = sweep.button.active ? sweep : change;
        const label = gate ? (role.lev < Math.max(kind.level, stage.level) ? gate : "未开启") : passed ? "扫荡" : "挑战";
        operation.button.getComponent(Sprite)!.grayscale = !!gate;
        operation.text.string = (!gate && attempts.cost ? `<img src="diamond" width=23 height=23/>${attempts.cost} ` : "") + label;
        number.active = !!state && role.power < stage.power;
        dungeonText(number, `战力${stage.power}开启`, 216);
        badge.active = !!state && stage === recommendation;
        cells.forEach((cell, i) => {
          cell.active = i >= first.length || !passed;
          if (first.length && cell.active) cell.setPosition(4 + 113 * (i - (passed ? first.length : 0)), cell.position.y, 0);
        });
        if (first.length) loot.resize(4 + (regular.length + (passed ? 0 : first.length) - 1) * 113 + 119 * .8);
      });
      if (focus && recommendation) stages.scrollTo(kind.stages.indexOf(recommendation) * STAGE_ROW);
    },
  };
}

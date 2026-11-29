import { heroSkillInfo } from "./publishedskills";
import { BlockInputEvents, Color, Label, Node, Sprite, UITransform, sp } from "cc";
import { atlasFrame, hasFile, loadJson, spriteFrame } from "./cdn";
import { H, W } from "./design";
import { CELL, heroCellMaker, type Hero, type PartnerTable } from "./herocell";
import { clearGrowthNodes, COST_RED, GROWTH_COMMON, growthFrame, growthImage, growthItem, growthSkill,
  type Available, type GrowthItems, type StarPicker } from "./herogrowthpanel";
import type { AdvanceOffer, Cost } from "./herogrowthrules";
import { fillPicker, GROWTH_UI_DATA, pickerIds, pickerResult, REFUND_NOTE, type GrowthViewData } from "./herogrowthview";
import { uiLabel, uiNode, uiScroll } from "./moduleui";
import type { SkillInfo } from "./skillcatalog";
import { playSpine, setModel, spineData } from "./spine";
import { blockInput, buildLayout, solidSprite, type LNode } from "./ui";

const BROWN = new Color(144, 93, 56);
const IVORY = new Color(255, 246, 228);
const BREAK_ATTRS: Record<string, [string, string]> = {
  hp_max: ["生命", "common_90022"], atk: ["攻击", "common_90021"], def: ["防御", "common_90023"], speed: ["速度", "common_90038"],
};
type Attrs = Record<string, unknown>;
type SkillTap = Parameters<typeof growthSkill>[3];

export async function buildHeroGrowthDialog(parent: Node, notice: (message: string) => void) {
  const [partners, items, data, base, skills, selectTree, advanceTree, refundTree] = await Promise.all([
    loadJson<PartnerTable>("tables/partners.json"), loadJson<GrowthItems>("tables/items.json"), loadJson<GrowthViewData>(GROWTH_UI_DATA),
    loadJson<{ base: Record<number, [number, number, string]> }>("tables/hero_growth.json"),
    heroSkillInfo().catch(() => null),
    loadJson<LNode>("layouts/hero/hero_upgrade_star_select_panel.json"),
    loadJson<LNode>("layouts/hero/hero_break_panel.json"), loadJson<LNode>("layouts/mainui/item_exhibition_view.json"),
  ]);
  const root = uiNode(parent, "hero_growth_dialog", -W / 2, -H / 2, W, H);
  root.active = false;
  blockInput(root, W, H);
  const [select, advance, refund] = await Promise.all([selectTree, advanceTree, refundTree].map(tree =>
    buildLayout(tree, root, { panelImages: true })));
  const selectNode = (name: string) => select.byName.get(name)!;
  const advanceNode = (name: string) => advance.byName.get(name)!;
  const refundNode = (name: string) => refund.byName.get(name)!;
  const makeHero = heroCellMaker(partners, root.layer, undefined, true);
  let current: Node | undefined;
  let pending = false;
  let refresh = () => {};
  let cleanup = () => {};

  function close() {
    root.active = false;
    if (current) current.active = false;
    current = undefined;
    pending = false;
    refresh = () => {};
    cleanup();
    cleanup = () => {};
  }

  for (const window of [select, advance, refund]) {
    window.root.active = false;
    const bg = window.byName.get("background")!;
    bg.setScale(3, 3, 1);
    bg.on(Node.EventType.TOUCH_END, () => { if (!pending) close(); });
    window.byName.get("main_container")!.addComponent(BlockInputEvents);
  }

  function show(window: Node) {
    close();
    current = window;
    current.active = true;
    root.active = true;
  }

  const label = (node: Node) => node.getComponent(Label)!;
  const buttonLabel = (node: Node) => label(node.getChildByName("label")!);
  const selectScroll = uiScroll(selectNode("lay_scrollview"));
  const selectionCount = label(selectNode("label_select"));
  label(selectNode("win_title")).string = "请选择材料英雄";
  label(selectNode("label_tip")).string = REFUND_NOTE;
  const auto = selectNode("select_btn"), confirm = selectNode("right_btn");
  const selectWidth = selectNode("main_container").getComponent(UITransform)!.width;
  auto.setPosition(selectWidth * (0.2 - 0.5), auto.position.y, 0);
  confirm.active = true;
  buttonLabel(auto).string = "一键选取";
  buttonLabel(confirm).string = "确 定";
  let autoPick = () => {};
  let acceptPick = () => {};
  auto.on(Node.EventType.TOUCH_END, () => autoPick());
  confirm.on(Node.EventType.TOUCH_END, () => acceptPick());

  function openPicker(hero: Hero, picker: StarPicker) {
    show(select.root);
    let ids = pickerIds(picker.initial);
    let lastGrid = "";
    let marks: { id: number; selected: Node; self?: Node }[] = [];
    const { slot } = picker;
    const displaySelection = () => {
      selectionCount.string = `已选择:${ids.size}/${slot.count}`;
      for (const mark of marks) {
        const checked = ids.has(mark.id);
        mark.selected.active = checked;
        if (mark.self) mark.self.active = !checked;
      }
    };
    cleanup = () => {
      selectScroll.clear();
      autoPick = acceptPick = () => {};
    };

    refresh = () => {
      const choices = [
        ...Array.from({ length: picker.soulCount() }, (_, index) => ({ id: -1 - index, hero: undefined, locked: false })),
        ...picker.heroes().map(candidate => ({ id: candidate.partner_id, hero: candidate, locked: !!candidate.locked })),
      ];
      const allowed = new Set(choices.filter(choice => !choice.locked).map(choice => choice.id));
      ids = new Set(Array.from(ids).filter(id => allowed.has(id)));
      autoPick = () => {
        ids = fillPicker(ids, choices, slot.count);
        displaySelection();
      };
      acceptPick = () => { picker.commit(pickerResult(ids)); close(); };

      const grid = JSON.stringify(choices.map(({ id, hero, locked }) => [id, hero?.bid, hero?.lev, locked]));
      if (grid !== lastGrid) {
        lastGrid = grid;
        selectScroll.clear();
        marks = [];
        const position = (index: number) => [64 + (index % 5) * 128, -65 - Math.floor(index / 5) * 140] as const;
        choices.forEach((choice, index) => {
          const [centerX, centerY] = position(index);
          const soul = items[picker.soul];
          const card = makeHero(choice.hero ?? { partner_id: choice.id, bid: 0, lev: 0, star: slot.star, power: 0 },
            choice.hero ? undefined : { itemIcon: soul?.[1], camp: slot.id });
          selectScroll.content.addChild(card);
          card.setPosition(centerX, centerY, 0);
          card.setScale(0.9, 0.9, 1);
          const name = choice.hero ? partners.base[choice.hero.bid]?.[0] : soul?.[0];
          if (!choice.hero) card.getChildByName("lev")!.active = false;
          uiLabel(card, "name", name ?? "", 0, -CELL / 2 - 20, 133, 30, 22, BROWN);
          if (choice.locked) {
            for (const part of ["head", "camp"]) {
              const sprite = card.getChildByName(part)?.getComponent(Sprite);
              if (sprite) sprite.grayscale = true;
            }
            growthFrame(card, "common_90009", 0, 0);
          }
          const self = choice.hero?.bid === hero.bid ? growthImage(card, "self_mark", "ui/hero/txt_cn_hero_temp_01.webp", 0, 0) : undefined;
          const selected = uiNode(card, "selected", 0, 0, CELL, CELL);
          solidSprite(selected, new Color(0, 0, 0, 150));
          growthFrame(selected, "common_1043", 0, 0);
          marks.push({ id: choice.id, selected, self });
          card.on(Node.EventType.TOUCH_END, (event: Parameters<typeof tapped>[0]) => {
            if (!tapped(event) || selectScroll.moved() >= 10) return;
            if (choice.locked) { notice("英雄已锁定"); return; }
            if (ids.has(choice.id)) ids.delete(choice.id);
            else if (ids.size < slot.count) ids.add(choice.id);
            else { notice("选择数量已满"); return; }
            displaySelection();
          });
        });
        if (picker.hasSource) {
          const [centerX, centerY] = position(choices.length);
          const source = uiNode(selectScroll.content, "material_source", centerX, centerY, CELL, CELL);
          source.setScale(0.9, 0.9, 1);
          growthFrame(source, "common_1005", 0, 0);
          growthFrame(source, "common_90026", 0, 0);
          source.on(Node.EventType.TOUCH_END, (event: Parameters<typeof tapped>[0]) => {
            if (tapped(event) && selectScroll.moved() < 10) notice("材料获取途径暂未开放");
          });
        } else if (!choices.length) {
          growthImage(selectScroll.content, "empty", "bg/bigbg_3.webp", 320, -108);
          uiLabel(selectScroll.content, "empty_label", "空空如也", 320, -188, 240, 34, 22, BROWN);
        }
        selectScroll.resize(Math.ceil((choices.length + Number(picker.hasSource)) / 5) * 140 + 5);
      }
      displaySelection();
    };
    refresh();
  }

  const breakBtn = advanceNode("break_btn");
  const unlockPanel = advanceNode("skill_panel");
  const unlockSize = unlockPanel.getComponent(UITransform)!;
  const unlockBox = uiNode(unlockPanel, "unlock", (0.5 - unlockSize.anchorX) * unlockSize.width,
    (0.5 - unlockSize.anchorY) * unlockSize.height, 0, 0);
  label(advanceNode("win_title")).string = "进阶";
  label(advanceNode("label_title")).string = "解锁技能";
  buttonLabel(breakBtn).string = "进阶";
  let breakConfirm = () => {};
  breakBtn.on(Node.EventType.TOUCH_END, () => { if (!pending) breakConfirm(); });

  function openAdvance(hero: Hero, offer: AdvanceOffer, available: Available, before: Attrs, after: Attrs, onSkill: SkillTap, submit: () => void) {
    show(advance.root);
    const [career, branch] = base.base[hero.bid] ?? [];
    const next = data.breaks[`${career}_${branch}_${offer.stage}`];
    const prior = data.breaks[`${career}_${branch}_${offer.stage - 1}`];
    const unlock = prior && next && next[1] > prior[1] ? data.stars[`${hero.bid}_${hero.star}`]?.[1].find(([slot]) => slot === next[1])?.[1] : undefined;
    const skill = unlock && growthSkill(unlockBox, unlock, skills, onSkill);
    advanceNode("label_title").active = !!skill;
    label(advanceNode("label_name")).string = skill ? skills!.k[unlock!][0] : "什么都没有";
    if (!skill) growthImage(unlockBox, "empty", "bg/bigbg_3.webp", 0, 0, 0.6);
    cleanup = () => { clearGrowthNodes(unlockBox); breakConfirm = () => {}; };

    const read = (value: unknown) => value === undefined ? "—" : String(value);
    for (let row = 1; row <= 5; row++) {
      const key = next?.[0][row - 2];
      const enabled = row === 1 || !!key;
      const icon = advanceNode(`attr_icon${row}`), arrow = advanceNode(`arrow_icon${row}`);
      const name = advanceNode(`attr_label_key${row}`), left = advanceNode(`attr_label_left${row}`), right = advanceNode(`attr_label_right${row}`);
      icon.active = arrow.active = name.active = left.active = right.active = enabled;
      if (row === 1) {
        label(name).string = "等级上限:";
        label(left).string = String(offer.from);
        label(right).string = String(offer.to);
      } else if (key) {
        const nameAndIcon = BREAK_ATTRS[key];
        const attr = key === "hp_max" ? "hp" : key;
        label(name).string = `${nameAndIcon?.[0] ?? key}:`;
        label(left).string = read(before[attr]);
        label(right).string = read(after[attr]);
        const sprite = icon.getComponent(Sprite)!;
        void atlasFrame(GROWTH_COMMON, `${nameAndIcon?.[1] ?? "common_90037"}.png`).then(frame => {
          if (sprite.isValid && breakConfirm === confirmAdvance) sprite.spriteFrame = frame;
        }, err => console.warn("hero advance attr:", (err as Error).message));
      }
    }

    function confirmAdvance() {
      if (offer.cost.every(([id, amount]) => available(id) >= amount)) submit();
      else notice("所需材料不足");
    }
    breakConfirm = confirmAdvance;
    const costs = [1, 2].map((index) => {
      const panel = advanceNode(`item_cost_panel${index}`);
      const cost = offer.cost[index - 1];
      panel.active = !!cost;
      if (!cost) return null;
      const [id, amount] = cost;
      const icon = panel.getChildByName("item_icon")!;
      const sprite = icon.getComponent(Sprite) ?? icon.addComponent(Sprite);
      sprite.sizeMode = Sprite.SizeMode.RAW;
      sprite.spriteFrame = null;
      icon.setScale(0.4, 0.4, 1);
      const asset = items[id] && `icons/item/${items[id][1]}.webp`;
      if (asset && hasFile(asset)) void spriteFrame(asset).then(frame => {
        if (sprite.isValid && breakConfirm === confirmAdvance) sprite.spriteFrame = frame;
      }, err => console.warn("hero advance cost:", (err as Error).message));
      const count = buttonLabel(panel);
      return { id, amount, count };
    });
    refresh = () => {
      for (const cost of costs) if (cost) {
        const owned = available(cost.id);
        cost.count.string = `${owned}/${cost.amount}`;
        cost.count.color = owned < cost.amount ? COST_RED : IVORY;
      }
      breakBtn.getComponent(Sprite)!.grayscale = pending;
    };
    refresh();
  }

  const refundScroll = uiScroll(refundNode("scroll_view"));
  const refundView = refundNode("scroll_view").getComponent(UITransform)!;
  const refundTitle = refundNode("title_container");
  const titleEffect = uiNode(refundTitle, "title_effect", 0, -refundTitle.getComponent(UITransform)!.height / 2, 0, 0);
  refundNode("close_btn").active = false;
  refundNode("fun_btn").active = false;
  refundNode("confirm_btn").on(Node.EventType.TOUCH_END, close);

  function playEffect(parent: Node, model: string, reveal?: () => void, delay = 0) {
    const effect = uiNode(parent, model, 0, 0, 0, 0);
    const skeleton = effect.addComponent(sp.Skeleton);
    void spineData(`spine/fx/${model}/action`).then(data => {
      if (!effect.isValid || !effect.activeInHierarchy) return;
      setModel(skeleton, data);
      if (!skeleton.findAnimation("action3")) { reveal?.(); effect.destroy(); return; }
      if (reveal) {
        skeleton.setEventListener((_track, event) => {
          if (typeof event !== "number" && event.data.name === "appear") reveal();
        });
        skeleton.setCompleteListener(() => { reveal(); effect.destroy(); });
      }
      if (delay) skeleton.scheduleOnce(() => playSpine(skeleton, "action3"), delay);
      else playSpine(skeleton, "action3");
    }).catch(err => {
      if (effect.isValid && effect.activeInHierarchy) { reveal?.(); effect.destroy(); }
      console.warn("hero refund effect:", (err as Error).message);
    });
  }

  function showRefund(gains: readonly Cost[]) {
    show(refund.root);
    cleanup = () => { refundScroll.clear(); clearGrowthNodes(titleEffect); };
    playEffect(titleEffect, "E51020");
    const columns = Math.min(gains.length, 4), stride = CELL + 50, rows = Math.ceil(gains.length / 4);
    const left = (refundView.width - (columns * stride - 50)) / 2 + CELL / 2;
    gains.forEach(([id, amount], index) => {
      const centerX = left + (index % 4) * stride;
      const centerY = rows === 1 ? -refundView.height / 2 : -20 - CELL / 2 - Math.floor(index / 4) * stride;
      const effect = uiNode(refundScroll.content, "reward_effect", centerX, centerY, 0, 0);
      const item = growthItem(refundScroll.content, items, id, amount.toLocaleString("zh-CN"), centerX, centerY + 15);
      item.node.active = false;
      playEffect(effect, "E50104", () => { if (item.node.isValid) item.node.active = true; }, (index + 1) * 0.1);
      const name = items[id]?.[0] ?? String(id);
      const caption = uiLabel(item.node, "name", name, 0, -CELL / 2 - 20, 150, 30, 22, IVORY);
      caption.enableOutline = true;
      caption.outlineColor = new Color(40, 20, 10);
      caption.outlineWidth = 2;
    });
    refundScroll.resize(20 + rows * stride);
  }

  return {
    root, close, openPicker, openAdvance, showRefund,
    isOpen() { return root.activeInHierarchy; },
    setPending(value: boolean) { pending = value; refresh(); },
    refresh() { refresh(); },
  };
}

function tapped(event: { getUILocation(): { x: number; y: number }; getUIStartLocation(): { x: number; y: number } }): boolean {
  const current = event.getUILocation(), start = event.getUIStartLocation();
  return Math.abs(current.x - start.x) + Math.abs(current.y - start.y) < 10;
}

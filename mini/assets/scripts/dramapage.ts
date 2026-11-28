// Campaign panel from the original layout and runtime positioning, over the server-provided idle battle.
import { Color, HorizontalTextAlignment, Label, Mask, Node, Sprite, UITransform, VerticalTextAlignment, view } from "cc";
import { atlasFrame, loadJson, spriteFrame } from "./cdn";
import { LNode, buildLayout, blockInput } from "./ui";
import { dragScroll } from "./widgets";
import { buildHookBattle } from "./hookbattle";
import { buildHookCollect } from "./hookcollect";
import { buildCampaignHud } from "./campaignhud";
import { W, H, FIRST_STAGE, hookFieldSize } from "./design";
import { battleCell } from "./skillplan";
import type { Msg } from "./shared/proto/codec";

// id -> [name, unit id, shown rewards [item, count], per-minute rewards [item, count], level limit, next stage], from tables/dungeons.json
type StageTable = { [id: string]: [string, number, number[][], number[][], number, number, number[][]] };
type ItemTable = { [id: string]: [string, number, number, number] };
// what the boss button asks for: "next" goes to the next chapter (status 3), "fight" challenges the boss, "level" is short of the level limit
export type BossAction = "next" | "fight" | "level";
export interface DramaPage { root: Node; bossButton: Node; hud: Awaited<ReturnType<typeof buildCampaignHud>>; setDrama(d: Msg | undefined, roleLev: number): void; show(on: boolean): void; onShow(f: (on: boolean) => void): void; setHook(data: Msg): void; setIncome(seconds: number): void; onCollect(f: () => Promise<void>): void; onNotice(f: (message: string) => void): void; pauseHook(on: boolean): void; onBoss(f: (a: BossAction) => void): void; onQuick(f: () => void): void; onStronger(f: () => void): void; maxDunId(): number }



export async function buildDramaPage(canvas: Node): Promise<DramaPage> {
  const [layout, stages, items, models] = await Promise.all([
    loadJson<LNode>("layouts/battle/battle_button_list.json"),
    loadJson<StageTable>("tables/dungeons.json"),
    loadJson<ItemTable>("tables/items.json"),
    loadJson<{ b: { [unit: string]: number } }>("tables/battle_models.json"), // b: stage unit -> head_icon of its boss
  ]);
  // panelImages: the boss button is a Panel carrying its own picture (battledrama_1044); no other visible Panel of this layout has one
  const built = await buildLayout(layout, canvas, { hide: ["next_battle_time", "tips"], panelImages: true });
  const by = built.byName;
  const root = built.root;
  root.active = false;
  const hookBattle = await buildHookBattle(canvas);
  const hud = await buildCampaignHud(canvas);
  // Keep the income column and its upgrade control above the enemy ranks as the viewport changes.
  const rewardLayout = by.get("reward_layout")!;
  const upgrade = by.get("encounter_btn")!;
  const upgradeOffset = upgrade.position.clone().subtract(rewardLayout.position);
  const rewardSize = rewardLayout.getComponent(UITransform)!;
  rewardLayout.setParent(hud.incomeAnchor);
  rewardLayout.setPosition(-rewardSize.width / 2, -rewardSize.height, 0);
  upgrade.setParent(rewardLayout);
  upgrade.setPosition(upgradeOffset);
  const collect = await buildHookCollect(root, upgrade);
  // The original button panel starts 33 units below the visible bottom.
  const panelInset = 33;
  const lowestRow = battleCell(1)![1] * H / 80;
  const fitScreen = () => {
    const { width, height } = view.getVisibleSize();
    const { ground, scale } = hookFieldSize(width, height);
    root.setPosition(-W / 2, -height / 2 - panelInset, 0);
    collect.fitBelowFormation(ground + lowestRow * scale + panelInset);
  };
  fitScreen();
  view.on("design-resolution-changed", fitScreen);
  root.on(Node.EventType.NODE_DESTROYED, () => view.off("design-resolution-changed", fitScreen));
  root.on(Node.EventType.NODE_DESTROYED, () => hud.root.destroy());
  collect.show(false);
  hookBattle.root.setSiblingIndex(root.getSiblingIndex());
  blockInput(hookBattle.root, W, H);
  let visibility = (_on: boolean) => {};
  const text = (n: string) => by.get(n)?.getComponent(Label);
  const label = (parent: Node, str: string, x: number, y: number, size: number, color: Color) => {
    const n = new Node("label");
    n.layer = parent.layer;
    const ut = n.addComponent(UITransform);
    ut.setContentSize(180, size + 8);
    ut.setAnchorPoint(0, 0.5); // x is the text's left edge
    const l = n.addComponent(Label);
    l.string = str;
    l.fontSize = size;
    l.lineHeight = size + 4;
    l.horizontalAlign = HorizontalTextAlignment.LEFT;
    l.verticalAlign = VerticalTextAlignment.CENTER;
    l.color = color;
    l.enableOutline = true;
    l.outlineColor = new Color(17, 17, 17, 255);
    l.outlineWidth = 2;
    n.setPosition(x, y, 0);
    parent.addChild(n);
    return l;
  };
  // the description is a Text of the layout's scroll_view; the layout has none, so it is added: the original shows "《ONE PIECE》" when the stage has none
  const desc = by.get("scroll_view")!;
  const descLabel = label(desc, "《ONE PIECE》", -170 + 5, 0, 20, new Color(81, 55, 59, 255));
  const descTransform = descLabel.node.getComponent(UITransform)!;
  descTransform.setAnchorPoint(0, 1);
  descTransform.setContentSize(330, 110);
  descLabel.verticalAlign = VerticalTextAlignment.TOP;
  descLabel.enableOutline = false;
  text("title_pass")!.horizontalAlign = HorizontalTextAlignment.LEFT;
  text("title_reward")!.fontSize = 20;
  text("title_reward")!.lineHeight = 22;


  const hook: Node[] = []; // what the last fill added to the reward column
  const scroll = by.get("item_scrollview")!;
  const icons: Node[] = [];
  // the shown rewards sit in a clipped strip that drags sideways when they do not fit
  scroll.addComponent(Mask).type = Mask.Type.GRAPHICS_RECT;
  const strip = new Node("strip");
  strip.layer = scroll.layer;
  strip.addComponent(UITransform).setContentSize(0, 0);
  scroll.addChild(strip);
  const drag = dragScroll(scroll, strip, "x");

  const addItem = (id: number, count: number, parent: Node, x: number, y: number) => {
    const n = new Node(`item_${id}`);
    n.layer = parent.layer;
    n.addComponent(UITransform).setContentSize(119, 119);
    n.setScale(0.5, 0.5, 1);
    n.setPosition(x, y, 0);
    parent.addChild(n);
    const row = items[String(id)];
    const bg = n.addComponent(Sprite);
    bg.sizeMode = Sprite.SizeMode.CUSTOM;
    atlasFrame("ui/common/common.json", `common_${1005 + Math.min(5, row?.[3] ?? 0)}.png`)
      .then(sf => { if (bg.isValid) bg.spriteFrame = sf; }, e => console.warn("reward frame:", e));
    const icon = new Node("icon");
    icon.layer = parent.layer;
    icon.addComponent(UITransform);
    n.addChild(icon);
    const s = icon.addComponent(Sprite);
    s.sizeMode = Sprite.SizeMode.RAW;
    if (row) spriteFrame(`icons/item/${row[1]}.webp`).then(sf => { if (s.isValid) s.spriteFrame = sf; }, e => console.warn("reward icon:", e));
    // BackPackItem.setSelfNum hides a quantity of one.
    if (count > 1) {
      const amount = label(n, String(count), 50, -37, 22, new Color(255, 255, 255, 255));
      amount.node.getComponent(UITransform)!.setAnchorPoint(1, 0.5);
      amount.horizontalAlign = HorizontalTextAlignment.RIGHT;
    }
    return n;
  };

  const bossPic = by.get("image_boss")!;
  const boss = by.get("guildsign_battle_boss_btn")!;
  const bossNotice = text("notice_label")!;
  const bossChallenge = by.get("challenge_item")!;
  by.get("guidesign_battle_quick_btn")!.getChildByName("tips")!.active = false;

  let fillGeneration = 0;
  const fill = (stageId: number) => {
    const mine = ++fillGeneration;
    const st = stages[String(stageId)] ?? stages[String(FIRST_STAGE)];
    text("title_pass")!.string = st[0];
    descLabel.string = "《ONE PIECE》";
    const head = models.b[String(st[1])];
    const oldPortrait = bossPic.getComponent(Sprite);
    if (oldPortrait) oldPortrait.spriteFrame = null;
    if (head !== undefined) {
      let sp = bossPic.getComponent(Sprite);
      if (!sp) { sp = bossPic.addComponent(Sprite); sp.sizeMode = Sprite.SizeMode.CUSTOM; } // the layout's picture has no texture, so no Sprite was built
      const pic = sp;
      spriteFrame(`icons/head/b${head}.webp`).then(sf => { if (bossPic.isValid && mine === fillGeneration) pic.spriteFrame = sf; }, () => {});
    }
    hook.forEach(n => n.destroy());
    hook.length = 0;
    // per-minute hook rewards, listed from the bottom up as "<icon> N/m"
    st[3].forEach(([id, n], i) => {
      const row = items[String(id)];
      const y = 2 + i * 40 + 17; // the original's rich label sits at (13, i * 40 + 2) with its origin bottom-left
      if (row) {
        const ic = new Node("icon");
        ic.layer = rewardLayout.layer;
        ic.addComponent(UITransform);
        ic.setScale(0.28, 0.28, 1);
        const s = ic.addComponent(Sprite);
        s.sizeMode = Sprite.SizeMode.RAW;
        spriteFrame(`icons/item/${row[1]}.webp`).then(sf => { if (s.isValid) s.spriteFrame = sf; }, () => {});
        ic.setPosition(27, y, 0);
        rewardLayout.addChild(ic);
        hook.push(ic);
      }
      const l = label(rewardLayout, `${n}/m`, 46, y, 20, new Color(255, 255, 255, 255));
      hook.push(l.node);
    });
    icons.forEach(n => n.destroy());
    icons.length = 0;
    // the shown rewards in the scroll view, at half size with 10 between
    const w = scroll.getComponent(UITransform)!;
    st[2].forEach(([id, n], i) => {
      icons.push(addItem(id, n, strip, 5 + 29.75 + i * (59.5 + 10), w.height / 2));
    });
    drag.range(Math.min(0, w.width - (st[2].length * 69.5 - 10 + 5)), 0);
    strip.setPosition(0, 0, 0);
  };

  let action: BossAction = "fight";
  let handler = (_a: BossAction) => {};
  boss.on(Node.EventType.TOUCH_END, () => handler(action));
  let quickHandler = () => {};
  by.get("guidesign_battle_quick_btn")!.on(Node.EventType.TOUCH_END, () => quickHandler());
  let strongerHandler = () => {};
  upgrade.active = true;
  upgrade.on(Node.EventType.TOUCH_END, () => strongerHandler());
  let maxDun = 0; // max_dun_id of the last 13000/13001: the quick battle window lists the drops of that stage

  return {
    root,
    bossButton: boss,
    hud,
    show(on) {
      const changed = root.active !== on;
      root.active = on; hookBattle.show(on); collect.show(on); hud.show(on);
      if (changed) visibility(on);
    },
    onShow(f) { visibility = f; },
    setHook(data) { hookBattle.setData(data); },
    setIncome(seconds) { collect.setIncome(seconds); },
    onCollect(f) { collect.onCollect(f); },
    onNotice(f) { collect.onNotice(f); },
    pauseHook(on) { hookBattle.pause(on); collect.show(!on && root.active); hud.show(!on && root.active); },
    onBoss(f) { handler = f; },
    onQuick(f) { quickHandler = f; },
    onStronger(f) { strongerHandler = f; },
    maxDunId() { return maxDun; },
    setDrama(d, roleLev) {
      const maxId = Number(d?.max_dun_id ?? 0);
      maxDun = maxId;
      fill(maxId === 0 ? FIRST_STAGE : Number(d?.dun_id ?? FIRST_STAGE));
      // status 2 with no cool-down: the boss can be challenged (or needs a level); 3: this chapter is done; 1 with a cool-down: waiting
      const status = Number(d?.status ?? 0), cool = Number(d?.cool_time ?? 0);
      const st = stages[String(d?.dun_id ?? FIRST_STAGE)];
      const need = st?.[4] ?? 0;
      boss.active = (status === 2 && cool === 0) || status === 3;
      by.get("next_battle_time")!.active = status === 1 && cool !== 0;
      if (status === 3) {
        action = "next";
        bossNotice.node.active = true; bossChallenge.active = false; bossNotice.string = "前往下一章";
      } else if (need > roleLev) {
        action = "level";
        bossNotice.node.active = true; bossChallenge.active = false; bossNotice.string = `${need}级可挑战`;
      } else {
        action = "fight";
        bossNotice.node.active = false; bossChallenge.active = true;
      }
    },
  };
}

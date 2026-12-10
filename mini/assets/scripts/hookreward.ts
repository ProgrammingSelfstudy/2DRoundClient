// The reward window of a hook claim or a quick battle: the original `battledrama/battle_drama_hook_reward_windows` (BattlDramaHookRewardWindow), opened by
// the server's 13007. It shows the role's level, the exp bar filling from the old to the new exp, the time the reward covers and the items.
import { Color, Graphics, HorizontalTextAlignment, Label, Mask, Node, Sprite, Tween, UIOpacity, UITransform, Vec3, VerticalTextAlignment, tween } from "cc";
import { atlasFrame, hasFile, loadJson, spriteFrame } from "./cdn";
import { LNode, buildLayout, blockInput } from "./ui";
import { dragScroll } from "./widgets";
import { playSpine, spineNode } from "./spine";
import { uiLabel, WHITE } from "./moduleui";
import { W, H } from "./design";
import type { Msg } from "./shared/proto/codec";

type ItemTable = { [id: string]: [string, number, number, number] };
export interface HookReward { root: Node; open(m: Msg): void; close(): void }

const CELL_W = 120, CELL_H = 145, START_X = 94, SPACE_X = 20, SPACE_Y = 10; // CommonScrollViewLayout: 4 columns, item 120x145
const BAR_W = 345; // progress_container's width
const TITLE_EFFECT = "spine/fx/E51024/action";

const clock = (sec: number) => [Math.floor(sec / 3600), Math.floor(sec / 60) % 60, sec % 60].map(v => String(v).padStart(2, "0")).join(":");

export async function buildHookReward(canvas: Node, faceId: () => number): Promise<HookReward> {
  const [layout, items, expMax] = await Promise.all([
    loadJson<LNode>("layouts/battledrama/battle_drama_hook_reward_windows.json"),
    loadJson<ItemTable>("tables/items.json"),
    loadJson<number[]>("tables/role_exp.json"), // exp_max of level 1, 2, ...
  ]);
  const built = await buildLayout(layout, canvas, { panelImages: true });
  const by = built.byName;
  const root = built.root;
  root.setPosition(-W / 2, -H / 2, 0);
  blockInput(root, W, H);
  root.active = false;
  const main = by.get("main_container")!;
  const mainOpacity = main.addComponent(UIOpacity);
  // The CSB's opening timeline ends at y=640, not its saved frame-0 position y=540.
  main.setPosition(360, 640, 0);
  const dim = by.get("background")!.addComponent(Graphics);
  dim.fillColor = new Color(0, 0, 0, 197); // PanelOptions.bgColorOpacity in the original CSB
  dim.rect(-W * 1.5, -H * 1.5, W * 3, H * 3);
  dim.fill();
  by.get("background")!.getComponent(UITransform)!.setContentSize(W * 3, H * 3);
  // The shipped atlas replaced the CSB's old 241x313 picture with a 479x357 portrait.
  by.get("Sprite_11")!.getComponent(Sprite)!.sizeMode = Sprite.SizeMode.RAW;
  const titleHost = by.get("title_container")!;
  const title = hasFile(`${TITLE_EFFECT}.json`) ? await spineNode(TITLE_EFFECT, "action1", titleHost).catch(error => {
    console.warn("reward title effect:", error);
    return undefined;
  }) : undefined;
  const staticTitle = title ? undefined : uiLabel(titleHost, "reward_title", "", 0, -39, 360, 70, 34, WHITE);
  if (title) {
    title.node.setPosition(0, -39, 0); // centre of the 360x78 container, whose anchor is (0.5, 1)
    title.clearTracks();
  }

  const head = new Node("player_head");
  head.layer = root.layer;
  head.addComponent(UITransform).setContentSize(108, 108);
  head.setPosition(183 - 360, 404 - 264, 0);
  head.setScale(0.8, 0.8, 1);
  main.addChild(head);
  const clip = new Node("head_mask");
  clip.layer = root.layer;
  clip.addComponent(UITransform).setContentSize(82, 82);
  clip.addComponent(Mask).type = Mask.Type.GRAPHICS_ELLIPSE;
  clip.setPosition(0, -2, 0);
  head.addChild(clip);
  const portrait = new Node("portrait");
  portrait.layer = root.layer;
  portrait.addComponent(UITransform).setContentSize(82, 82);
  const portraitSprite = portrait.addComponent(Sprite);
  portraitSprite.sizeMode = Sprite.SizeMode.CUSTOM;
  portrait.setPosition(0, 2, 0);
  clip.addChild(portrait);
  const ring = new Node("head_frame");
  ring.layer = root.layer;
  ring.addComponent(UITransform);
  const ringSprite = ring.addComponent(Sprite);
  ringSprite.sizeMode = Sprite.SizeMode.RAW;
  ringSprite.spriteFrame = await atlasFrame("ui/common/common.json", "common_1031.png");
  head.addChild(ring);

  const label = (name: string) => by.get(name)!.getComponent(Label)!;
  const style = (name: string, size: number, color: Color, left = false) => {
    const l = label(name);
    l.fontSize = size;
    l.lineHeight = size + 4;
    l.color = color;
    l.enableOutline = false;
    l.overflow = Label.Overflow.NONE;
    l.horizontalAlign = left ? HorizontalTextAlignment.LEFT : HorizontalTextAlignment.CENTER;
    return l;
  };
  const cream = new Color(255, 232, 183, 255);
  style("level", 24, cream, true);
  style("time_title", 24, cream, true);
  style("time_value", 24, new Color(20, 255, 50, 255), true);
  style("get_title", 22, new Color(255, 180, 0, 255));
  style("label", 20, new Color(255, 211, 115, 255));
  const expLabel = style("progress_val", 18, new Color(255, 255, 255, 255));
  expLabel.enableOutline = true;
  expLabel.outlineWidth = 1;
  expLabel.outlineColor = new Color(0, 0, 0, 255);
  const bar = by.get("progress")!.getComponent(Sprite)!;
  const barKnob = by.get("progress_bar")!;
  const knobY = barKnob.position.y;
  const barBackground = by.get("progress_container")!.addComponent(Graphics);
  barBackground.fillColor = new Color(0, 0, 0, 102);
  barBackground.rect(-BAR_W / 2, -12, BAR_W, 24);
  barBackground.fill();

  // the item list: a clipped list_view whose strip drags
  const list = by.get("list_view")!;
  const lw = list.getComponent(UITransform)!.width, lh = list.getComponent(UITransform)!.height;
  // list_view remains at y=604. The main-container timeline puts "获得物品" at y=632.
  list.addComponent(Mask).type = Mask.Type.GRAPHICS_RECT;
  const strip = new Node("strip");
  strip.layer = list.layer;
  strip.addComponent(UITransform).setContentSize(0, 0);
  list.addChild(strip);
  const scroll = dragScroll(list, strip, "y");
  const text = (parent: Node, str: string, y: number, size: number, color: Color, outline: boolean) => {
    const n = new Node("label");
    n.layer = parent.layer;
    n.addComponent(UITransform).setContentSize(CELL_W, size + 8);
    const l = n.addComponent(Label);
    l.string = str;
    l.fontSize = size;
    l.lineHeight = size + 4;
    l.horizontalAlign = HorizontalTextAlignment.CENTER;
    l.verticalAlign = VerticalTextAlignment.CENTER;
    l.overflow = Label.Overflow.SHRINK;
    l.color = color;
    if (outline) l.enableOutline = true;
    n.setPosition(0, y, 0);
    parent.addChild(n);
    return l;
  };
  const fillItems = (rows: { bid: number; num: number }[]) => {
    for (const child of strip.children.slice()) child.destroy();
    rows.forEach(({ bid, num }, i) => {
      const cell = new Node(`item_${bid}`);
      cell.layer = list.layer;
      cell.addComponent(UITransform).setContentSize(CELL_W, CELL_H);
      const row = items[String(bid)];
      const item = new Node("item");
      item.layer = list.layer;
      item.addComponent(UITransform).setContentSize(119, 119);
      item.setPosition(0, 85 - CELL_H / 2, 0);
      cell.addChild(item);
      const frame = item.addComponent(Sprite);
      frame.sizeMode = Sprite.SizeMode.CUSTOM;
      atlasFrame("ui/common/common.json", `common_${1005 + Math.max(0, Math.min(5, row?.[3] ?? 0))}.png`)
        .then(sf => { if (frame.isValid) frame.spriteFrame = sf; }, e => console.warn("reward quality frame:", e));
      const icon = new Node("icon");
      icon.layer = list.layer;
      icon.addComponent(UITransform);
      const sp = icon.addComponent(Sprite);
      sp.sizeMode = Sprite.SizeMode.RAW;
      if (row) spriteFrame(`icons/item/${row[1]}.webp`).then(sf => { if (icon.isValid) sp.spriteFrame = sf; }, () => {});
      item.addChild(icon);
      if (num > 1) {
        // Original quantities abbreviate at 100,000, leaving values such as 67045 intact.
        const amount = num >= 1e8 ? `${Math.floor(num / 1e7) / 10}亿` : num >= 1e5 ? `${Math.floor(num / 1e4)}万` : String(num);
        const width = Math.max(21, amount.length * 13) + 6;
        const numBg = new Node("num_bg");
        numBg.layer = list.layer;
        numBg.addComponent(UITransform).setContentSize(width, 22);
        numBg.setPosition(52.5 - width / 2, -39.5, 0);
        const g = numBg.addComponent(Graphics);
        g.fillColor = new Color(0, 0, 0, 140);
        g.rect(-width / 2, -11, width, 22);
        g.fill();
        item.addChild(numBg);
        const count = text(item, amount, -37.5, 24, new Color(255, 255, 255, 255), false);
        count.node.setPosition(49.5, -37.5, 0);
        count.node.getComponent(UITransform)!.setAnchorPoint(1, 0.5);
        count.horizontalAlign = HorizontalTextAlignment.RIGHT;
      }
      const name = text(cell, row?.[0] ?? "", -CELL_H / 2, 24, new Color(255, 232, 135, 255), false);
      name.node.getComponent(UITransform)!.setAnchorPoint(0.5, 0);
      const col = i % 4, line = Math.floor(i / 4);
      cell.setPosition(START_X + CELL_W / 2 + col * (CELL_W + SPACE_X) - lw / 2, -CELL_H / 2 - line * (CELL_H + SPACE_Y), 0); // list_view's anchor is (0.5, 1): y runs down from its top edge
      strip.addChild(cell);
      cell.setScale(2, 2, 1);
      const opacity = cell.addComponent(UIOpacity);
      opacity.opacity = 0;
      tween(cell).to(0.1, { scale: new Vec3(1, 1, 1) }).start();
      tween(opacity).to(0.1, { opacity: 255 }).start();
    });
    scroll.range(0, Math.max(0, Math.ceil(rows.length / 4) * (CELL_H + SPACE_Y) - SPACE_Y - lh));
    strip.setPosition(0, 0, 0);
  };

  const setBar = (pct: number, exp: number, max: number) => {
    bar.fillRange = pct / 100;
    barKnob.setPosition(pct * 0.01 * BAR_W + 5 - BAR_W / 2, knobY, 0);
    label("progress_val").string = `${exp}/${max}`;
  };
  // the exp bar fills 1% per 10 ms from the old exp, runs through full for each level gained, and stops at the new exp
  let timer: ReturnType<typeof setInterval> | undefined;
  const runBar = (oldLev: number, oldExp: number, newLev: number, newExp: number) => {
    clearInterval(timer);
    let lev = oldLev;
    let pct = oldExp / expMax[lev - 1] * 100;
    let end = lev === newLev ? newExp / expMax[lev - 1] * 100 : 100;
    setBar(pct, oldExp, expMax[lev - 1]);
    timer = setInterval(() => {
      pct += 1;
      if (pct < end) return setBar(pct, Math.round(pct * 0.01 * expMax[lev - 1]), expMax[lev - 1]);
      if (lev === newLev) {
        setBar(end, newExp, expMax[newLev - 1]);
        clearInterval(timer);
        return;
      }
      lev += 1;
      pct = 0;
      end = lev === newLev ? newExp / expMax[lev - 1] * 100 : 100;
    }, 10);
  };

  let canClose = false;
  let closeDelay: ReturnType<typeof setTimeout> | undefined;
  let opening = 0;
  const close = () => {
    opening++;
    clearInterval(timer);
    clearTimeout(closeDelay);
    Tween.stopAllByTarget(main);
    Tween.stopAllByTarget(mainOpacity);
    title?.clearTracks();
    root.active = false;
  };
  root.on(Node.EventType.NODE_DESTROYED, () => { clearInterval(timer); clearTimeout(closeDelay); opening++; });
  const tryClose = () => { if (canClose) close(); };
  by.get("background")!.on(Node.EventType.TOUCH_END, tryClose);
  by.get("guidesign_rewards_quick_btn")!.on(Node.EventType.TOUCH_END, tryClose);
  return {
    root,
    open(m) {
      const mine = ++opening;
      clearTimeout(closeDelay);
      canClose = false;
      closeDelay = setTimeout(() => { canClose = true; }, 300); // the original ignores taps for the first 0.3 s
      const face = faceId();
      portrait.active = false;
      if (face) spriteFrame(`icons/head/${face}.webp`).then(sf => {
        if (portrait.isValid && mine === opening) { portraitSprite.spriteFrame = sf; portrait.active = true; }
      }, e => console.warn("reward head:", e));
      const quickBattle = Number(m.type) === 2;
      if (title) {
        title.setToSetupPose();
        playSpine(title, quickBattle ? "action2" : "action1", false);
      } else if (staticTitle) {
        staticTitle.string = quickBattle ? "快速作战奖励" : "挂机奖励";
      }
      Tween.stopAllByTarget(main);
      Tween.stopAllByTarget(mainOpacity);
      main.setPosition(360, 540, 0);
      mainOpacity.opacity = 0;
      tween(main).to(7 / 60, { position: new Vec3(360, 650, 0) }).to(6 / 60, { position: new Vec3(360, 640, 0) }).start();
      tween(mainOpacity).to(7 / 60, { opacity: 200 }).to(6 / 60, { opacity: 255 }).start();
      label("time_title").string = quickBattle ? "快速作战：" : "挂机收益：";
      label("time_value").string = clock(Number(m.time ?? 0));
      const newLev = Number(m.new_lev ?? 1), oldLev = Number(m.old_lev ?? newLev);
      label("level").string = `LV.${newLev}`;
      const vip = by.get("guidesign_rewards_quick_btn")!.getChildByName("label")!.getComponent(Label)!;
      vip.string = Number(m.vip_buff ?? 0) === 0 ? "vip可获额外收益加成" : Number(m.honor_buff ?? 0) !== 0 ? "获得来自vip、称号的收益加成" : "获得来自vip的收益加成";
      fillItems((m.items ?? []) as { bid: number; num: number }[]);
      if (expMax[oldLev - 1] && expMax[newLev - 1]) runBar(oldLev, Number(m.old_exp ?? 0), newLev, Number(m.new_exp ?? 0));
      root.setSiblingIndex(root.parent!.children.length - 1);
      root.active = true;
    },
    close,
  };
}

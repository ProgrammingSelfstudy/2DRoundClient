// The main city page: the original `mainui/mainui_view` (top bar with head, level, power and currencies; bottom tab bar) built from its
// layout in the release, filled from the main-city data the server sent. The city scene behind it and the tabs' pages come later.
import { Color, HorizontalTextAlignment, Label, Mask, Node, Sprite, UITransform, view } from "cc";
import type { SpriteFrame } from "cc";
import { atlasFrame, hasFile, loadJson, spriteFrame } from "./cdn";
import { LNode, buildLayout } from "./ui";
import { W, H } from "./design";
import { isTap } from "./formdialogs";
import { IconBar, buildIconBar } from "./iconbar";
import { profileData, type ProfileFrame } from "./playerprofiledata";
import { spineNode } from "./spine";
import type { Assets, Role } from "./store";

const num = (v: unknown) => {
  const n = Number(v ?? 0);
  return n >= 1e8 ? `${(n / 1e8).toFixed(1)}亿` : n >= 1e4 ? `${Math.floor(n / 1e4)}万` : String(n);
};

const COMMON_ATLAS = "ui/common/common.json";
const VIP_ATLAS = "ui/num/battle_num.json";
const DEFAULT_FACE = "icons/head/1001.webp";
const DEFAULT_BORDER = "ui/headcircle/txt_cn_headcircle_0.webp";

function addSprite(parent: Node, name: string, frame?: SpriteFrame): Sprite {
  const node = new Node(name);
  node.layer = parent.layer;
  node.addComponent(UITransform);
  const sprite = node.addComponent(Sprite);
  sprite.sizeMode = Sprite.SizeMode.RAW;
  if (frame) sprite.spriteFrame = frame;
  parent.addChild(node);
  return sprite;
}

export async function buildPlayerHead(holder: Node, withAvatarBorder = true, style?: { matte: SpriteFrame; rim: SpriteFrame },
  allowFallback = true): Promise<(faceId: number, decoration?: ProfileFrame) => void> {
  const [matte, border] = await Promise.all([
    style?.matte ?? atlasFrame(COMMON_ATLAS, "common_1032.png"),
    withAvatarBorder && hasFile(DEFAULT_BORDER) ? spriteFrame(DEFAULT_BORDER).catch(() => null) : null,
  ]);
  const head = new Node("player_head");
  head.layer = holder.layer;
  head.addComponent(UITransform).setContentSize(108, 108);
  holder.addChild(head); // PlayerHead at (40, 40) in the centred 80 × 80 head_container
  addSprite(head, "avatar_background", matte);

  const clip = new Node("avatar_mask");
  clip.layer = holder.layer;
  clip.addComponent(UITransform).setContentSize(matte.originalSize);
  clip.setPosition(0, -2, 0);
  const stencil = clip.addComponent(Mask);
  stencil.type = Mask.Type.SPRITE_STENCIL;
  stencil.spriteFrame = matte;
  stencil.alphaThreshold = 1 / 255;
  head.addChild(clip);
  const portrait = addSprite(clip, "portrait");
  portrait.node.setPosition(0, 2, 0); // PlayerHead offsets the icon back up inside the clip

  const defaultRim = style?.rim ?? border ?? await atlasFrame(COMMON_ATLAS, "common_1031.png");
  const rim = addSprite(head, "avatar_border", defaultRim);
  if (border) rim.node.setScale(100 / 117, 100 / 117, 1); // PlayerHead.showBg scale for a loose headcircle image

  let facePath = "", rimPath = "";
  return (faceId, decoration) => {
    const nextRim = decoration && hasFile(decoration.art) ? decoration.art : "";
    if (nextRim !== rimPath) {
      rimPath = nextRim;
      rim.spriteFrame = defaultRim;
      rim.node.setPosition(0, 0, 0);
      if (nextRim) void spriteFrame(nextRim).then(frame => {
        if (rim.isValid && rimPath === nextRim) {
          rim.spriteFrame = frame;
          rim.node.setPosition(0, decoration!.offset, 0);
        }
      }, () => { if (rimPath === nextRim) rimPath = ""; });
    }
    const id = faceId > 10000000 ? Math.floor(faceId / 10000) : faceId;
    const requested = `icons/head/${id}.webp`;
    const path = id && id !== 30000 && hasFile(requested) ? requested : allowFallback ? DEFAULT_FACE : "";
    if (path === facePath) return;
    facePath = path;
    if (!allowFallback) portrait.spriteFrame = null;
    if (!path) return;
    const image = allowFallback && path !== DEFAULT_FACE ? spriteFrame(path).catch(() => spriteFrame(DEFAULT_FACE)) : spriteFrame(path);
    void image.then(frame => {
      if (!portrait.isValid || facePath !== path) return;
      portrait.spriteFrame = frame;
      const scale = Math.min(matte.originalSize.width / frame.originalSize.width, matte.originalSize.height / frame.originalSize.height);
      portrait.node.setScale(scale, scale, 1);
    }, () => {
      if (!portrait.isValid || facePath !== path) return;
      facePath = "";
      portrait.spriteFrame = null;
    });
  };
}

async function buildVipNumber(info: Node): Promise<(level: number) => void> {
  const vip = new Node("vip_lev");
  vip.layer = info.layer;
  const transform = vip.addComponent(UITransform);
  // CommonNum is anchored halfway up its 19 px box. The original places its digit centres at the box's bottom edge.
  vip.setPosition(22 - W / 2, 56 - 19 / 2, 0);
  info.addChild(vip);

  const digits = hasFile(VIP_ATLAS)
    ? await Promise.all(Array.from({ length: 10 }, (_, digit) => atlasFrame(VIP_ATLAS, `type19_${digit}.png`))).catch(() => null)
    : null;
  if (!digits) {
    transform.setAnchorPoint(0, 0.5);
    const label = vip.addComponent(Label);
    label.fontSize = 19;
    label.lineHeight = 21;
    label.color = new Color(255, 211, 72, 255);
    label.horizontalAlign = HorizontalTextAlignment.LEFT;
    label.overflow = Label.Overflow.NONE;
    return level => { label.string = String(level); };
  }

  let displayed = -1;
  return level => {
    if (level === displayed) return;
    displayed = level;
    for (const child of vip.children.slice()) child.destroy();
    let x = 0;
    for (const digit of String(level)) {
      const frame = digits[Number(digit)];
      const sprite = addSprite(vip, `vip_${digit}`, frame);
      sprite.node.getComponent(UITransform)!.setAnchorPoint(0, 0.5);
      sprite.node.setPosition(x, 0, 0);
      x += frame.originalSize.width - 2;
    }
  };
}

export interface MainPage {
  root: Node;
  icons: IconBar;
  tabButton(tab: number): Node;
  setTabAttention(tab: number, on: boolean): void;
  setRole(r: Role): void;
  setAssets(a: Assets): void;
  select(tab: number): void;
  onTab(f: (tab: number) => void): void;
  onAvatar(f: () => void): void;
  onRecharge(f: (target: "recharge" | "klb") => void): void;
}

export async function buildMainPage(canvas: Node): Promise<MainPage> {
  const layout = await loadJson<LNode>("layouts/mainui/mainui_view.json");
  const built = await buildLayout(layout, canvas, {
    hide: ["hide_container", "prompt_container", "icon_container", "tips_point", "selected", "notice"],
    panelImages: true,
  });
  const by = built.byName;
  built.root.setPosition(-W / 2, -H / 2, 0); // the layout's origin is its bottom-left corner
  // the original's adaptScreen: top_container hangs from the visible top edge, bottom_container from the visible bottom edge. This HUD stays in the centred
  // W x H design area (a taller FIXED_WIDTH screen shows extra room outside it), so the two bars move out by half of the extra height; W x H and wider keep the layout's own Y
  const topBar = by.get("top_container")!;
  const bottomBar = by.get("bottom_container")!;
  const topY = topBar.position.y;
  const bottomY = bottomBar.position.y;
  const fitScreen = () => {
    const extra = Math.max(0, (view.getVisibleSize().height - H) / 2);
    topBar.setPosition(topBar.position.x, topY + extra, topBar.position.z);
    bottomBar.setPosition(bottomBar.position.x, bottomY - extra, bottomBar.position.z);
  };
  fitScreen();
  view.on("design-resolution-changed", fitScreen); // a window resize changes the visible height
  built.root.on(Node.EventType.NODE_DESTROYED, () => view.off("design-resolution-changed", fitScreen));
  const label = (n: string) => by.get(n)?.getComponent(Label);
  const tabs = [1, 2, 3, 4, 5, 6, 7].map(i => by.get(`mainui_tab_${i}`)!);
  const tabY = tabs.map(n => n.position.y);
  const icons = await buildIconBar(built.root, by.get("handle_btn")!);
  // Keep the original bottom tabs above the city shortcuts for drawing and hit testing.
  icons.root.setSiblingIndex(bottomBar.getSiblingIndex());
  let handler = (_t: number) => {};
  // the centre button's picture is a Spine effect (E51130) the original puts into its empty `icon` node: action1 idle, action2 selected
  let tabNow = 1;
  let centre: Awaited<ReturnType<typeof spineNode>> | null = null;
  spineNode("spine/fx/E51130/action", "action1", by.get("mainui_tab_4")!.getChildByName("icon")!).then(s => {
    centre = s;
    s.node.setPosition(0, 5, 0); // the original puts it at (5, 10) of the 10x10 icon node, whose own anchor is its centre
    s.node.setScale(1.3, 1.3, 1);
    s.setAnimation(0, tabNow === 4 ? "action2" : "action1", true);
  }, e => console.warn(`centre button: ${(e as Error).message}`));
  const select = (t: number) => {
    tabNow = t;
    centre?.setAnimation(0, t === 4 ? "action2" : "action1", true);
    icons.show(t === 1); // the function icons belong to the main city (tab 1); the pages cover it
    tabs.forEach((n, i) => {
      const sel = n.getChildByName("selected");
      if (sel) sel.active = i + 1 === t;
      const normal = n.getChildByName("normal");
      if (normal) normal.active = i + 1 !== t;
      n.setPosition(n.position.x, tabY[i] + (i + 1 === t ? 10 : 0), n.position.z);
    });
  };
  tabs.forEach((n, i) => {
    n.on(Node.EventType.TOUCH_END, () => handler(i + 1));
  });
  select(1); // the first tab is the main city; the centre one is the stage page

  const head = by.get("head_container")!;
  const [setFace, setVip] = await Promise.all([
    buildPlayerHead(head),
    buildVipNumber(by.get("info_container")!),
  ]);
  let avatar = () => {};
  let recharge = (_target: "recharge" | "klb") => {};
  for (const [name, target] of [["gold_touch", "recharge"], ["klb_touch", "klb"]] as const) {
    by.get(name)?.on(Node.EventType.TOUCH_END, event => { if (isTap(event, 16)) recharge(target); });
  }
  let roleFrame: ProfileFrame | undefined;
  let frameLookup = 0;
  let currentFace = 0;
  head.getChildByName("player_head")!.on(Node.EventType.TOUCH_END, event => {
    if (isTap(event, 16)) avatar();
  });
  const level = label("lev_label")!;
  level.fontSize = 18;
  level.lineHeight = 22;
  level.color = new Color(255, 246, 199, 255);
  level.enableOutline = false;
  level.overflow = Label.Overflow.NONE; // the CSB's 20 px bounds describe the sample '99'
  return {
    root: built.root,
    select,
    icons,
    tabButton: t => tabs[t - 1],
    setTabAttention(t, on) {
      const dot = tabs[t - 1]?.getChildByName("tips_point");
      if (dot?.getComponent(Sprite)?.spriteFrame) dot.active = on;
    },
    onTab: f => { handler = f; },
    onAvatar: f => { avatar = f; },
    onRecharge: listener => { recharge = listener; },
    setRole(r) {
      if (label("name_label")) label("name_label")!.string = r.name;
      level.string = String(r.lev);
      if (label("fight_label")) label("fight_label")!.string = num(r.power);
      setVip(r.vipLev);
      currentFace = r.faceId;
      setFace(currentFace, roleFrame?.id === r.avatarFrameId ? roleFrame : undefined);
      if (r.avatarFrameId !== frameLookup) {
        frameLookup = r.avatarFrameId;
        if (frameLookup && frameLookup !== 1000) void profileData().then(data => {
          if (!head.isValid || frameLookup !== r.avatarFrameId) return;
          roleFrame = data?.frames[frameLookup];
          setFace(currentFace, roleFrame);
        }).catch(() => { if (frameLookup === r.avatarFrameId) frameLookup = 0; });
      }
      const bar = by.get("exp_bar")?.getComponent(Sprite);
      if (bar && r.expMax > 0) bar.fillRange = Math.min(1, r.exp / r.expMax);
    },
    setAssets(a) {
      label("wealth_label_1")!.string = num(a.coin);
      label("wealth_label_2")!.string = num(a.gold);
      label("wealth_label_3")!.string = num(a.klb);
    },
  };
}

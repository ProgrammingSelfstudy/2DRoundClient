// The H5 summon screen opens recruit group 300 directly.
import {
  BlockInputEvents, Color, HorizontalTextAlignment, Label, Node, Sprite, SpriteFrame,
  UITransform, Vec2, VerticalTextAlignment, view,
} from "cc";
import { atlasFrame, loadJson, spriteFrame } from "./cdn";
import { H, W } from "./design";
import { INK, plainText, uiImage, uiItem, uiLabel, uiNode, uiScroll, uiWindow } from "./moduleui";
import { playSpine, spineNode } from "./spine";
import { toast } from "./toast";
import { buildLayout, LNode, opaqueBase } from "./ui";

export interface SummonOffer {
  kind: 1 | 3 | 4 | 5;
  itemId: number;
  amount: number;
}
export interface SummonPageState {
  single: SummonOffer;
  ten: SummonOffer;
  tickets: number;
  points: number;
  pointTarget: number;
  freeEnd: number;
  rareRemaining: number;
  busy: boolean;
}
export interface SummonPageActions {
  draw(times: 1 | 10): void;
  close(): void;
  lineup(): void;
  popup?: Node;
}
export interface SummonPage {
  root: Node;
  render(state: SummonPageState): void;
  show(on: boolean): void;
  confirm(message: string, accept: () => void): void;
  skipAnimation(): boolean;
}

type SummonConfig = {
  group: {
    item_once: number[][];
    ext_item_once: number[][];
    exchange_once: number[][];
    recruit_hero_gain: number[][];
  };
  rules: { id: number; title: string; desc: string }[];
  preview: { base_id: number; summon_desc: string; tier: string }[];
};
type ItemTable = Record<number, [string, number, number, number]>;
type Shell = Awaited<ReturnType<typeof uiWindow>>;

const SUMMON = "ui/newpartnersummon/newpartnersummon.json";
const COMMON = "ui/common/common.json";
const WHITE = new Color(255, 255, 255);
const GOLD = new Color(234, 181, 80);
const BLACK = new Color(22, 15, 13);
const TITLE_OUTLINE = new Color(62, 42, 32);
const RULE_INK = new Color(104, 69, 42);
const SKIP_KEY = "2dround.summon.skipAnimation";

function paint(node: Node, frame: SpriteFrame, naturalSize = false): Sprite {
  const sprite = node.getComponent(Sprite) ?? node.addComponent(Sprite);
  sprite.sizeMode = Sprite.SizeMode.CUSTOM;
  sprite.spriteFrame = frame;
  if (naturalSize) node.getComponent(UITransform)!.setContentSize(frame.originalSize);
  return sprite;
}

function styleLabel(n: Node, value: string, width: number, height: number, size: number, color = WHITE, outline = BLACK) {
  const l = n.getComponent(Label)!;
  n.getComponent(UITransform)!.setContentSize(width, height);
  l.string = value;
  l.fontSize = size;
  l.lineHeight = size + 4;
  l.color = color;
  l.enableOutline = true;
  l.outlineWidth = 2;
  l.outlineColor = outline;
  return l;
}

function textLine(parent: Node, name: string, value: string, x: number, y: number, w: number, h: number, size: number, color = WHITE, outline = BLACK) {
  const l = uiLabel(parent, name, value, x, y, w, h, size, color);
  l.enableOutline = true;
  l.outlineWidth = 2;
  l.outlineColor = outline;
  return l;
}

function clockString(seconds: number) {
  const two = (v: number) => String(v).padStart(2, "0");
  return [Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60, seconds % 60].map(two).join(":");
}

function choiceButton(button: Node, times: 1 | 10, frames: Map<number, SpriteFrame>, submit: () => void) {
  styleLabel(button.getChildByName("Text_1")!, `招募${times}次`, 180, 34, 26, WHITE, TITLE_OUTLINE);
  const icon = uiNode(button, "cost_icon", 0, -16, 32, 32);
  const count = textLine(button, "cost", "", 0, -16, 160, 30, 20);
  const hit = uiNode(button, "draw_hit", 0, 0, button.getComponent(UITransform)!.width, 100);
  hit.on(Node.EventType.TOUCH_END, submit);
  return (offer: SummonOffer) => {
    const free = offer.kind === 1;
    const frame = frames.get(offer.itemId);
    icon.active = !free && !!frame;
    count.string = free ? "免费召唤" : String(offer.amount);
    const hasIcon = icon.active && !!frame;
    if (hasIcon) {
      const width = frame.originalSize.width * .3;
      const textWidth = String(offer.amount).length * 12;
      paint(icon, frame);
      icon.getComponent(UITransform)!.setContentSize(width, frame.originalSize.height * .3);
      icon.setPosition(-(textWidth + 4) / 2, -16, 0);
      count.node.setPosition((width + 4) / 2, -16, 0);
    } else {
      count.node.setPosition(0, -16, 0);
    }
  };
}

async function buildAnimationToggle(node: Node) {
  const [box, tick] = await Promise.all([
    atlasFrame(COMMON, "common_1044.png"), uiImage(node, "tick", COMMON, "common_1043.png", 0, 0, 38, 40),
  ]);
  paint(node, box);
  tick.active = false;
  try { tick.active = localStorage.getItem(SKIP_KEY) === "1"; } catch { /* optional persistence */ }
  const label = textLine(node, "label", "跳过招募动画", 27, 0, 148, 36, 23, WHITE, TITLE_OUTLINE);
  label.node.getComponent(UITransform)!.setAnchorPoint(0, .5);
  label.horizontalAlign = HorizontalTextAlignment.LEFT;
  label.enableWrapText = false;
  const hit = uiNode(node, "toggle", 75, 0, 208, 100);
  hit.on(Node.EventType.TOUCH_END, () => {
    tick.active = !tick.active;
    try { localStorage.setItem(SKIP_KEY, tick.active ? "1" : "0"); } catch { /* optional persistence */ }
  });
  return () => tick.active;
}

function windowTitle(shell: Shell, title: string) {
  styleLabel(shell.byName.get("win_title")!, title, 350, 42, 28, WHITE, TITLE_OUTLINE);
}

// Cover the letterbox margins as well as the design rectangle with the original tap-to-dismiss target.
function fullBackdrop(shell: Shell, name = "background") {
  shell.byName.get(name)!.getComponent(UITransform)!.setContentSize(W * 3, H * 3);
}

// CSB stores panel backgrounds as a nine-slice. buildLayout has no cap-inset metadata for Panels.
async function panelSkin(node: Node, image: string, cap: number[]) {
  const s = paint(node, await atlasFrame(COMMON, image, cap));
  s.type = Sprite.Type.SLICED;
}

async function buildRules(parent: Node, config: SummonConfig, preview: () => void) {
  const w = await uiWindow(parent, "common/common_explain_view");
  fullBackdrop(w);
  windowTitle(w, "规则说明");
  const panel = w.byName.get("container")!;
  panel.addComponent(BlockInputEvents);
  await panelSkin(panel, "common_1039.png", [23, 21, 50, 54]);
  const scroll = uiScroll(w.byName.get("scroll_view")!);
  let top = 8;
  for (const rule of config.rules) {
    const title = await uiImage(scroll.content, "header_" + rule.id, COMMON, "common_90025.png", 311, -top - 22, 607, 44, [5, 12, 1, 18]);
    const name = uiLabel(title, "name", rule.title, -295, 0, 400, 40, 26, RULE_INK);
    name.node.getComponent(UITransform)!.setAnchorPoint(0, .5);
    name.horizontalAlign = HorizontalTextAlignment.LEFT;
    top += 52;
    if (rule.id === 4) {
      const more = uiNode(title, "preview", 221, 0, 150, 44);
      await uiImage(more, "icon", COMMON, "common_1093.png", -52, 0, 33, 37);
      uiLabel(more, "label", "查看详情", 16, 0, 98, 36, 22, RULE_INK);
      more.on(Node.EventType.TOUCH_END, () => { if (scroll.moved() < 14) preview(); });
      for (const line of plainText(rule.desc).split("\n")) {
        const parts = line.trim().split(/\s{2,}/);
        const name = uiLabel(scroll.content, "rarity", parts[0], 12, -top - 16, 230, 34, 24, RULE_INK);
        name.node.getComponent(UITransform)!.setAnchorPoint(0, .5);
        name.horizontalAlign = HorizontalTextAlignment.LEFT;
        const odds = uiLabel(scroll.content, "odds", parts[1] ?? "", 598, -top - 16, 160, 34, 24, RULE_INK);
        odds.node.getComponent(UITransform)!.setAnchorPoint(1, .5);
        odds.horizontalAlign = HorizontalTextAlignment.RIGHT;
        top += 34;
      }
    } else {
      const body = uiLabel(scroll.content, "explanation", plainText(rule.desc), 9, -top, 598, 180, 24, RULE_INK);
      body.node.getComponent(UITransform)!.setAnchorPoint(0, 1);
      body.horizontalAlign = HorizontalTextAlignment.LEFT;
      body.verticalAlign = VerticalTextAlignment.TOP;
      body.lineHeight = 31;
      body.overflow = Label.Overflow.RESIZE_HEIGHT;
      body.updateRenderData(true);
      top += body.node.getComponent(UITransform)!.height;
    }
    top += 30;
  }
  scroll.resize(top);
  return w;
}

async function buildPreview(parent: Node, config: SummonConfig, items: ItemTable) {
  const w = await uiWindow(parent, "seerpalace/seerpalace_preview_window");
  fullBackdrop(w);
  windowTitle(w, "奖励预览");
  const panel = w.byName.get("main_panel")!;
  panel.addComponent(BlockInputEvents);
  await panelSkin(panel, "common_1092.png", [17, 15, 15, 13]);
  // The CSB line is rotated 90 degrees. The JSON layout reader does not export rotation.
  w.byName.get("line")!.angle = 90;
  const scroll = uiScroll(w.byName.get("list_panel")!);
  const rows = config.preview.slice().sort((a, b) => a.base_id - b.base_id);
  const size = 119 * .9, pitch = size + 30;
  await Promise.all(rows.map(async (record, i) => {
    const n = await uiItem(scroll.content, record.base_id, 1, 30 + size / 2 + i % 4 * pitch, -size / 2 - Math.floor(i / 4) * pitch, .9);
    const percentage = Number(record.summon_desc).toFixed(4).replace(/\.?0+$/, "") + "%";
    uiLabel(n, "chance", percentage, 2, -74, 135, 28, 22, GOLD);
    n.on(Node.EventType.TOUCH_END, () => {
      if (scroll.moved() < 14) toast(parent, [items[record.base_id][0], record.tier, percentage].filter(Boolean).join("  "));
    });
  }));
  scroll.resize(40 + pitch * Math.ceil(rows.length / 4));
  return w;
}

async function buildPrompt(parent: Node) {
  const w = await uiWindow(parent, "common/common_alert", ["line", "close_btn"]);
  fullBackdrop(w, "background_panel");
  w.byName.get("main_panel")!.addComponent(BlockInputEvents);
  const ok = w.byName.get("ok_btn")!, cancel = w.byName.get("cancel_btn")!;
  const okX = ok.position.x;
  const title = w.byName.get("title_label")!;
  const body = uiLabel(w.byName.get("main_container")!, "message", "", 0, -5, 552, 148, 25, INK);
  styleLabel(ok.getChildByName("label")!, "确定", 130, 36, 26, WHITE, new Color(108, 43, 0));
  styleLabel(cancel.getChildByName("label")!, "取消", 130, 36, 26, WHITE, new Color(43, 97, 13));
  let accept: (() => void) | undefined;
  const close = () => { accept = undefined; w.close(); };
  cancel.on(Node.EventType.TOUCH_END, close);
  w.byName.get("background_panel")!.on(Node.EventType.TOUCH_END, close);
  ok.on(Node.EventType.TOUCH_END, () => {
    const chosen = accept;
    close();
    chosen?.();
  });
  return {
    ...w, close,
    open(heading: string, message: string, callback?: () => void) {
      styleLabel(title, heading, 260, 42, 28, WHITE, TITLE_OUTLINE);
      body.string = plainText(message);
      cancel.active = !!callback;
      ok.setPosition(callback ? okX : 0, ok.position.y, 0);
      accept = callback;
      w.show(true);
    },
  };
}

export async function buildSummonPage(parent: Node, actions: SummonPageActions): Promise<SummonPage> {
  const page = uiNode(parent, "summon_page", 0, 0, W, H);
  page.active = false;
  const popupLayer = actions.popup ?? parent.parent?.getChildByName("layer_popup") ?? parent;
  const dialogs = uiNode(popupLayer, "summon_dialogs", 0, 0, W, H);
  dialogs.active = false;
  try {
    const [layout, config, items, sky, cast] = await Promise.all([
      loadJson<LNode>("layouts/newpartnersummon/newpartnersummon_window.json"),
      loadJson<SummonConfig>("tables/summon_ui.json"),
      loadJson<ItemTable>("tables/items.json"),
      spriteFrame("ui/newpartnersummon/newpartnersummon_bg2.webp"),
      spriteFrame("ui/newpartnersummon/partnersummon_role2.webp"),
    ]);
    const container = layout.children.find(n => n.name === "main_container")!;
    const omitted = ["touch_layer", "touch_rect", "Sprite_2", "Sprite_3", "res_check_3", "res_check_4"];
    container.children = container.children.filter(n => !omitted.includes(n.name));
    const { root, byName } = await buildLayout(layout, page, { panelImages: true });
    root.setPosition(-W / 2, -H / 2, 0);
    opaqueBase(root, W, H);
    const get = (name: string) => byName.get(name)!;
    const main = get("main_container"), bg = get("background"), role = get("sprite_role");
    paint(bg, sky, true);
    paint(role, cast, true);
    role.setPosition(350 - W / 2, 301 - H / 2, 0);
    role.setScale(1.04, 1.04, 1);
    // The controls share a bottom anchor with the HUD, with room below the single draw for its cooldown.
    const footer = uiNode(root, "summon_actions", W / 2, 0, W, 0);
    const column = W / 4, drawY = 220, optionsY = drawY + 108, titleY = optionsY + 116;
    const place = (name: string, x: number, y: number) => {
      const node = get(name);
      node.setParent(footer);
      node.setPosition(x, y, 0);
      return node;
    };
    place("Sprite_4", 0, titleY);
    // Keep the original brush-lettered heading. Its lower third contains the old 3–5 star subtitle.
    const heading = place("summon_type_txt", 0, titleY).getComponent(Sprite)!;
    heading.type = Sprite.Type.FILLED;
    heading.fillType = Sprite.FillType.VERTICAL;
    heading.fillStart = .38;
    heading.fillRange = .62;
    const pity = textLine(footer, "rare_guarantee", "", 0, titleY - 46, 640, 44, 28, new Color(255, 224, 157), TITLE_OUTLINE);
    const until = textLine(footer, "free_countdown", "", -column, drawY - 67, 270, 28, 20, new Color(255, 225, 164));
    const ticketId = config.group.item_once[0][0];
    const feeItems = [ticketId, ...config.group.ext_item_once.map(r => r[0]), ...config.group.exchange_once.map(r => r[0])];
    const fees = new Map<number, SpriteFrame>(await Promise.all(feeItems.map(async (id): Promise<[number, SpriteFrame]> => [
      id, await spriteFrame(`icons/item/${items[id][1]}.webp`),
    ])));
    place("item_bg", -column, optionsY).setScale(.82, .82, 1);
    const ticketFrame = fees.get(ticketId)!;
    const ticketW = ticketFrame.originalSize.width * .4;
    const ticket = uiNode(footer, "ticket_icon", -column - 83, optionsY, ticketW, ticketFrame.originalSize.height * .4);
    paint(ticket, ticketFrame);
    const tickets = textLine(footer, "ticket_count", "", -column - 56, optionsY, 175, 36, 23, WHITE, TITLE_OUTLINE);
    tickets.node.getComponent(UITransform)!.setAnchorPoint(0, .5);
    tickets.horizontalAlign = HorizontalTextAlignment.LEFT;
    tickets.enableWrapText = false;

    const progress = await uiImage(main, "progress_bg", SUMMON, "newpartnersummon_9.png", 657 - W / 2, 1100 - H / 2);
    const ring = (await uiImage(progress, "score_progress", SUMMON, "newpartnersummon_8.png", 0, 0)).getComponent(Sprite)!;
    ring.type = Sprite.Type.FILLED;
    ring.fillType = Sprite.FillType.RADIAL;
    ring.fillCenter = new Vec2(.5, .5);
    ring.fillStart = .25;
    ring.fillRange = 0;
    get("score_bg").setSiblingIndex(main.children.length - 1);
    const score = styleLabel(get("Text_2"), "", 120, 32, 18);
    styleLabel(get("Text_3"), "推荐阵容", 115, 32, 20);

    let state: SummonPageState | undefined;
    const choose = (times: 1 | 10) => { if (page.active && state && !state.busy) actions.draw(times); };
    const one = place("btn_summon_1", -column, drawY), ten = place("btn_summon_10", column, drawY);
    const updateOne = choiceButton(one, 1, fees, () => choose(1));
    const updateTen = choiceButton(ten, 10, fees, () => choose(10));
    const [skipAnimation, chest, prompt] = await Promise.all([
      buildAnimationToggle(place("btn_skip_ani", column - 75, optionsY)),
      spineNode("spine/fx/E51087/action", "action1", progress),
      buildPrompt(dialogs),
      spineNode("spine/fx/E24756/action", "action", one),
      spineNode("spine/fx/E24756/action", "action", ten),
    ]);
    chest.node.setPosition(0, 28 - progress.getComponent(UITransform)!.height / 2, 0);
    let chestFull = false;
    let modalEpoch = 0;
    let ruleShell: Shell | undefined, previewShell: Shell | undefined;
    let pendingRules: Promise<Shell> | undefined, pendingPreview: Promise<Shell> | undefined;
    function frontDialog() {
      dialogs.active = true;
      dialogs.setSiblingIndex(popupLayer.children.length - 1);
    }
    function showShell(shell: Shell) {
      frontDialog();
      shell.root.setSiblingIndex(dialogs.children.length - 1);
      shell.show(true);
    }
    function showPrompt(title: string, message: string, accept?: () => void) {
      ++modalEpoch;
      frontDialog();
      prompt.root.setSiblingIndex(dialogs.children.length - 1);
      prompt.open(title, message, accept);
    }
    function dialogError(error: unknown, epoch: number) {
      if (page.active && epoch === modalEpoch) toast(popupLayer, "界面加载失败，请重试");
      console.warn("summon dialog", error);
    }
    async function openPreview() {
      const epoch = ++modalEpoch;
      try {
        pendingPreview ??= buildPreview(dialogs, config, items);
        previewShell = await pendingPreview;
        if (epoch === modalEpoch && page.active && ruleShell?.root.active) showShell(previewShell);
      } catch (e) {
        pendingPreview = undefined;
        dialogError(e, epoch);
      }
    }
    async function openRules() {
      const epoch = ++modalEpoch;
      try {
        pendingRules ??= buildRules(dialogs, config, () => { void openPreview(); });
        ruleShell = await pendingRules;
        if (epoch === modalEpoch && page.active) showShell(ruleShell);
      } catch (e) {
        pendingRules = undefined;
        dialogError(e, epoch);
      }
    }
    get("btn_rule").on(Node.EventType.TOUCH_END, () => { void openRules(); });
    get("btn_lineup").on(Node.EventType.TOUCH_END, actions.lineup);
    get("score_btn").on(Node.EventType.TOUCH_END, () => {
      if (!state) return;
      const gain = config.group.recruit_hero_gain[0][1];
      showPrompt("召唤积分", `每次高级召唤获得${gain}点积分。\n当前积分　${state.points}/${state.pointTarget}`);
    });

    const fit = () => {
      const visible = view.getVisibleSize();
      const extra = Math.max(0, (visible.height - H) / 2);
      const zoom = Math.max(1, visible.width / W, visible.height / H);
      bg.setScale(zoom, zoom, 1);
      footer.setPosition(W / 2, -extra, 0);
      main.setPosition(W / 2, H / 2 - extra + (zoom > 1 ? 20 : 0), 0);
      // Keep the original vertical offsets for the lineup, score and rules.
      for (const [node, y] of [[get("btn_lineup"), 1104], [progress, 1100], [get("score_bg"), 1045], [get("score_btn"), 1101], [get("btn_rule"), 985]] as const) {
        node.setPosition(node.position.x, y - H / 2 + extra, 0);
      }
    };
    const clock = () => {
      if (!state) return;
      const remainingSecs = Math.max(0, Math.ceil(state.freeEnd - Date.now() / 1000));
      until.node.active = state.single.kind !== 1 && remainingSecs > 0;
      if (until.node.active) until.string = `${clockString(remainingSecs)} 后免费`;
    };
    let timer: ReturnType<typeof setInterval> | undefined;
    function closeDialogs() {
      ++modalEpoch;
      prompt.close();
      previewShell?.close();
      ruleShell?.close();
      dialogs.active = false;
    }
    const onKey = (e: KeyboardEvent) => {
      if (!page.active || e.defaultPrevented || e.key !== "Escape") return;
      // A different popup (such as the summons result) handles its own input.
      const owned = [prompt, previewShell, ruleShell].find(w => w?.root.activeInHierarchy);
      const visiblePopups = popupLayer.children.filter(n => n.activeInHierarchy && n !== dialogs);
      const last = visiblePopups[visiblePopups.length - 1];
      if (last && (!owned || last.getSiblingIndex() > dialogs.getSiblingIndex())) return;
      if (owned) owned.close();
      else {
        if (parent.children.some(n => n.activeInHierarchy && n.getSiblingIndex() > page.getSiblingIndex())) return;
        actions.close();
      }
      e.preventDefault();
      e.stopPropagation();
    };
    fit();
    view.on("design-resolution-changed", fit);
    // Creator handles keyboard events on GameCanvas and stops them before they bubble to window.
    globalThis.addEventListener?.("keydown", onKey, true);
    page.on(Node.EventType.NODE_DESTROYED, () => {
      clearInterval(timer);
      ++modalEpoch;
      view.off("design-resolution-changed", fit);
      globalThis.removeEventListener?.("keydown", onKey, true);
      if (dialogs.isValid) dialogs.destroy();
    });
    return {
      root: page,
      skipAnimation,
      confirm: (message, accept) => showPrompt("提示", message, accept),
      render(next) {
        state = next;
        updateOne(next.single);
        updateTen(next.ten);
        tickets.string = `${items[ticketId][0]} ×${next.tickets}`;
        score.string = `${next.points}/${next.pointTarget}`;
        ring.fillRange = next.pointTarget > 0 ? -Math.min(1, Math.max(0, next.points / next.pointTarget)) : 0;
        const full = next.pointTarget > 0 && next.points >= next.pointTarget;
        if (full !== chestFull) {
          chestFull = full;
          playSpine(chest, full ? "action2" : "action1", true);
        }
        pity.string = next.rareRemaining === 1 ? "下一抽必出珍稀五星" : next.rareRemaining > 1
          ? `再招募 ${next.rareRemaining} 次必出珍稀五星` : "每次招募获得一名五星英雄";
        clock();
      },
      show(on) {
        if (!on) {
          page.active = false;
          clearInterval(timer); timer = undefined;
          closeDialogs();
          return;
        }
        fit();
        clock();
        page.active = true;
        timer ??= setInterval(clock, 1000);
      },
    };
  } catch (error) {
    page.destroy();
    dialogs.destroy();
    throw error;
  }
}

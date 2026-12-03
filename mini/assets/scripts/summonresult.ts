// PartnerSummonGainWindow is built in Lua. Only the individual hero reveal uses a CSB.
import { BlockInputEvents, Color, EventTouch, Graphics, Label, Node, Sprite, SpriteFrame, Tween, UIOpacity, UITransform, Vec3, sp, tween, view } from "cc";
import { atlasFrame, hasFile, loadJson, spriteFrame } from "./cdn";
import { W, H } from "./design";
import { CELL, PartnerTable, heroCellMaker } from "./herocell";
import { buildHeroDetail, HeroDetail } from "./herodetail";
import { INK, WHITE, uiLabel, uiNode } from "./moduleui";
import { playSpine, setModel, spineData } from "./spine";
import { buildLayout, Built, LNode } from "./ui";
import { buildSkillPreview, SkillPreview } from "./skillpreview";
import { toast } from "./toast";
import type { Msg } from "./shared/proto/codec";
import { ADVANCED_SUMMON, POINT_SUMMON } from "./summonrules";

const COMMON = "ui/common/common.json";
const SUMMON = "ui/partnersummon/partnersummon.json";
const CAMP: Record<number, string> = { 1: "common_90067", 2: "common_90068", 3: "common_90069", 4: "common_90070", 5: "common_90079", 7: "common_900072" };
type ItemTable = Record<string, [string, number, number, number, number?]>;
interface SummonTable {
  group: { action_name: string };
  heroes: Record<string, { show_effect: number; hero_pos: string; voice_str: string; model: string; scale?: number }>;
}
interface Drop { bid: number; star: number; itemId: number; count: number; isNew: boolean }
type Current = () => boolean;
type Stage = "closed" | "cast" | "reveal" | "grid";

function resultDrops(reply: Msg, partners: PartnerTable, owned?: ReadonlySet<number>): Drop[] {
  const rewards = (Array.isArray(reply.rewards) ? reply.rewards : []).map(r => ({ itemId: Number(r.base_id), count: Number(r.num) }));
  const bids = Array.isArray(reply.partner_bids) ? reply.partner_bids : [];
  const seen = new Set(owned);
  const drops = bids.map(row => {
    const bid = Number(row.partner_bid), star = Number(row.init_star);
    const camp = partners.base[bid]?.[1];
    // The server omits the item row when an awarded hero has no corresponding card item.
    // Match returned items rather than moving the next hero's card into that empty slot.
    const cardId = (23 + camp) * 1000 + (star - 1) * 100 + bid % 100 - 1;
    const index = rewards.findIndex(r => r.itemId === cardId);
    const reward = index < 0 ? { itemId: 0, count: 1 } : rewards.splice(index, 1)[0];
    const isNew = !!owned && !seen.has(bid);
    seen.add(bid);
    return { bid, star, ...reward, isNew };
  });
  return drops.concat(rewards.map(r => ({ bid: 0, star: 0, isNew: false, ...r })));
}

function discard(node: Node): void {
  node.active = false;
  node.removeFromParent();
  node.destroy();
}

function outlined(label: Label, size = 2): Label {
  label.enableOutline = true;
  label.outlineWidth = size;
  label.outlineColor = new Color(29, 18, 26, 255);
  return label;
}

// Create the controls in draw order. An image arriving later must never change their sibling order.
const latestArt = new WeakMap<Sprite, Promise<SpriteFrame>>();
function paint(node: Node, image: Promise<SpriteFrame>, natural = false): void {
  const sprite = node.getComponent(Sprite) ?? node.addComponent(Sprite);
  sprite.sizeMode = Sprite.SizeMode.CUSTOM;
  latestArt.set(sprite, image);
  void image.then(frame => {
    if (!sprite.isValid || latestArt.get(sprite) !== image) return;
    sprite.spriteFrame = frame;
    if (natural) node.getComponent(UITransform)!.setContentSize(frame.originalSize);
  }, error => console.warn("summon result artwork", error));
}
function img(parent: Node, name: string, image: Promise<SpriteFrame>, x: number, y: number, w?: number, h?: number): Node {
  const node = uiNode(parent, name, x, y, w ?? 0, h ?? 0);
  paint(node, image, w === undefined);
  return node;
}
const common = (name: string) => atlasFrame(COMMON, name + ".png");
const summon = (name: string, cap?: number[]) => atlasFrame(SUMMON, name + ".png", cap);
function tap(node: Node, action: () => void): void {
  node.on(Node.EventType.TOUCH_END, (e: EventTouch) => { e.propagationStopped = true; action(); });
}

export async function buildSummonResult(parent: Node, again: (times: 1 | 10) => unknown, dismissed: () => void) {
  const [partners, items, config] = await Promise.all([
    loadJson<PartnerTable>("tables/partners.json"), loadJson<ItemTable>("tables/items.json"), loadJson<SummonTable>("tables/summon_ui.json"),
  ]);
  const root = uiNode(parent, "partnersummon_gain_window", 0, 0, W, H);
  root.active = false;
  const base = uiNode(root, "background", 0, 0, W * 3, H * 3);
  base.addComponent(BlockInputEvents);
  const black = base.addComponent(Graphics);
  black.fillColor = Color.BLACK; black.rect(-W * 1.5, -H * 1.5, W * 3, H * 3); black.fill();
  const background = uiNode(root, "image_bg", 0, 0, W, H);
  const ambient = uiNode(root, "draw_effect", 0, 0, W, H);
  const panels = uiNode(root, "result_panels", 0, 0, W, H);
  const panelArt = spriteFrame("bg/bigbg_12.webp");
  img(panels, "image_top_bg", panelArt, 0, 165, W + 100, 220);
  img(panels, "image_bottom_bg", panelArt, 0, -55, W + 100, 220).setScale(1, -1, 1);
  img(panels, "title_bg", spriteFrame("bg/txt_cn_bigbg_18.webp"), 0, 320).setScale(1.5, 1.5, 1);

  const grid = uiNode(root, "item_container", 0, 0, W, 440);
  const buttons = uiNode(root, "result_buttons", 0, 0, W, H);
  function button(parent: Node, name: string, frame: string, title: string, x: number, y: number, w: number, h: number, size: number) {
    const node = img(parent, name, summon(frame), x, y, w, h);
    const label = outlined(uiLabel(node, "label", title, 0, 0, w - 16, h - 8, size, Color.WHITE));
    return { node, label };
  }
  const repeat = button(buttons, "again_btn", "partnersummon_btn_2", "", -195, -275, 220, 77, 34);
  const confirm = button(buttons, "guildsign_summon_comfirm_btn", "partnersummon_btn", "确定", 200, -275, 220, 77, 30);
  const repeatOpacity = repeat.node.addComponent(UIOpacity);
  const costIcon = uiNode(repeat.node, "cost_icon", -50, 62, 45, 45);
  const costLabel = outlined(uiLabel(repeat.node, "item_label", "", 0, 62, 205, 44, 30, Color.WHITE));
  const costNeeded = outlined(uiLabel(repeat.node, "item_needed", "", 0, 62, 120, 44, 30, Color.WHITE));
  let costItem = 0;
  const detail = uiNode(root, "hero_reveal", 0, 0, W, H);
  const actor = uiNode(detail, "hero_spine", 0, 0, W, H);
  const info = uiNode(detail, "hero_info", 0, 0, W, H);
  const decoration = uiNode(detail, "star_and_rare", 0, 0, W, H);
  const effects = uiNode(root, "effect_container", 0, 0, W, H);
  const skip = button(root, "skip_btn", "partnersummon_btn", "跳过", 275, 0, 128, 52, 25);
  const maker = heroCellMaker(partners, root.layer);
  const library = uiNode(root, "summon_hero_library", 0, 0, W * 3, H * 3);
  library.active = false; library.addComponent(BlockInputEvents);
  const libraryLoading = outlined(uiLabel(library, "loading", "正在载入英雄图鉴", 0, 0, 420, 54, 27, WHITE));
  let layout: Promise<Built> | undefined, libraryPromise: Promise<HeroDetail> | undefined, previewPromise: Promise<SkillPreview> | undefined;
  let libraryPage: HeroDetail | undefined, previewPage: SkillPreview | undefined, libraryVisit = 0;
  let step = 0, stage: Stage = "closed", isCurrent: Current = () => false;
  let times: 1 | 10 = 1, entries: Drop[] = [], heroes: Drop[] = [], heroIndex = 0;
  let lastFive = false, presented = false, readyToAdvance = false, requested = false, busy = false;
  let showCurrent: (() => void) | undefined, overlay: Node | undefined;
  const timers = new Set<ReturnType<typeof setTimeout>>();

  function current(): boolean { return root.isValid && root.activeInHierarchy && isCurrent(); }
  function later(ms: number, callback: () => void, active: Current): void {
    const timer = setTimeout(() => { timers.delete(timer); if (active()) callback(); }, ms);
    timers.add(timer);
  }
  function clear(node: Node): void { for (const child of node.children.slice()) discard(child); }
  function cleanup(): void {
    ++step;
    for (const t of timers) clearTimeout(t);
    timers.clear();
    clear(ambient); clear(actor); clear(decoration); clear(effects); clear(grid);
    if (overlay === library) closeLibrary();
    else if (overlay) { discard(overlay); overlay = undefined; }
    showCurrent = undefined;
  }
  function enter(next: Stage): Current {
    cleanup();
    stage = next;
    background.active = next !== "cast" && next !== "closed";
    panels.active = grid.active = buttons.active = next === "grid";
    detail.active = next === "reveal";
    info.active = false;
    skip.node.active = next === "cast" || next === "reveal";
    const id = step;
    return () => id === step && current();
  }
  function close(): void {
    enter("closed");
    root.active = false; isCurrent = () => false;
    entries = []; heroes = []; busy = false; requested = false;
  }
  root.on(Node.EventType.NODE_DESTROYED, () => { ++step; for (const timer of timers) clearTimeout(timer); timers.clear(); });

  async function animation(parent: Node, path: string, action: string, loop: boolean, active: Current, x = 0, y = 0, scale = 1, appear?: () => void) {
    const done = () => { if (active()) appear?.(); };
    if (!hasFile(path + ".json")) { done(); return; }
    let node: Node | undefined;
    try {
      const data = await spineData(path);
      if (!active()) return;
      node = uiNode(parent, action, x, y, 0, 0);
      node.setScale(scale, scale, 1);
      const spine = node.addComponent(sp.Skeleton);
      setModel(spine, data);
      if (!spine.findAnimation(action)) { discard(node); done(); return; }
      let finished = false;
      const advance = () => { if (!finished && active()) { finished = true; done(); } };
      if (appear) {
        spine.setEventListener((_track, event) => { if (typeof event !== "number" && event.data.name === "appear") advance(); });
        spine.setCompleteListener(advance);
        later((spine.findAnimation(action)!.duration + 0.35) * 1000, advance, active);
      }
      playSpine(spine, action, loop);
    } catch (error) {
      if (node?.isValid) discard(node);
      if (active()) { console.warn("summon animation", path, error); done(); }
    }
  }
  function fx(parent: Node, model: string, action: string, loop: boolean, active: Current, x = 0, y = 0, scale = 1, appear?: () => void) {
    return animation(parent, "spine/fx/" + model + "/action", action, loop, active, x, y, scale, appear);
  }
  function backdrop(five: boolean, active: Current) {
    const art = spriteFrame("bg/partnersummon/partnersummon_call_bg_" + (five ? "400" : "300") + ".webp");
    paint(background, art, true);
    void art.then(frame => {
      if (!active()) return;
      const size = view.getVisibleSize(), k = Math.max(1, size.width / frame.originalSize.width, size.height / frame.originalSize.height);
      background.setScale(k, k, 1);
    }, () => {});
    void fx(ambient, "E24751", five ? "action2" : "action1", true, active, 0, 0, five ? 1 : 1.2);
  }
  function setCost(text: string, itemId?: number): void {
    const row = itemId && items[itemId];
    const ratio = /^(\d+)\s*\/\s*(\d+)$/.exec(text);
    costLabel.string = ratio ? ratio[1] : text;
    costNeeded.string = ratio ? "/" + ratio[2] : "";
    costNeeded.node.active = !!ratio;
    costLabel.color = ratio ? (Number(ratio[1]) >= Number(ratio[2]) ? new Color(53, 255, 20) : new Color(225, 71, 55)) : Color.WHITE;
    const width = (part: string) => Array.from(part).reduce((n, c) => n + (c.charCodeAt(0) > 255 ? 30 : 17), 0);
    const have = width(costLabel.string), need = width(costNeeded.string), center = row ? 24 : 0;
    costIcon.active = !!row;
    costIcon.setPosition(-(have + need) / 2 - 2, 62, 0);
    costLabel.node.setPosition(center - need / 2, 62, 0);
    costNeeded.node.setPosition(center + have / 2, 62, 0);
    if (row && itemId !== costItem) paint(costIcon, spriteFrame("icons/item/" + row[1] + ".webp"));
    costItem = itemId ?? 0;
  }
  function setBusy(value: boolean) { busy = value; repeatOpacity.opacity = busy || requested ? 145 : 255; }
  tap(confirm.node, () => { if (stage === "grid" && current()) { close(); dismissed(); } });
  tap(repeat.node, async () => {
    if (stage !== "grid" || busy || requested || !current()) return;
    const id = step;
    requested = true; setBusy(busy);
    try { await again(times); }
    finally { if (id === step) { requested = false; setBusy(busy); } }
  });

  function showCard(parent: Node, drop: Drop): void {
    const row = items[drop.itemId];
    if (!row && drop.bid) {
      const head = maker({ bid: drop.bid, partner_id: 0, star: drop.star, lev: 1, power: 0 });
      head.getChildByName("lev")!.active = false; parent.addChild(head);
      return;
    }
    const card = img(parent, "item_" + drop.itemId, common("common_" + (1005 + Math.min(5, row?.[3] ?? 0))), 0, 0, CELL, CELL);
    if (row) img(card, "icon", spriteFrame("icons/item/" + row[1] + ".webp"), 0, 0);
    const camp = partners.base[drop.bid]?.[1];
    if (camp) img(card, "camp", common(CAMP[camp] ?? "common_90071"), -38.5, 37.5).setScale(0.7, 0.7, 1);
    const stars = Math.min(5, drop.star);
    for (let i = 0; i < stars; i++) img(card, "star", common("common_90074"), (i - (stars - 1) / 2) * 12, -44.5);
    if (drop.count > 1) outlined(uiLabel(card, "count", String(drop.count), 37, -39, 40, 30, 23, WHITE));
  }

  function closeLibrary(): void {
    if (overlay !== library) return;
    ++libraryVisit; overlay = undefined; library.active = false;
    if (previewPage?.root.active) previewPage.close();
    if (libraryPage?.root.active) libraryPage.close();
  }
  function loadLibrary(): Promise<HeroDetail> {
    return libraryPromise ??= buildHeroDetail(library).then(page => {
      libraryPage = page;
      page.onClose(closeLibrary);
      page.onNotice(message => { if (overlay === library && current()) toast(library, message); });
      page.onPreview(async hero => {
        const visit = libraryVisit;
        const active = () => current() && overlay === library && visit === libraryVisit;
        if (!active()) return;
        try {
          const preview = await (previewPromise ??= buildSkillPreview(library).then(w => (previewPage = w))
            .catch(error => { previewPromise = undefined; throw error; }));
          if (active() && !preview.root.active) await preview.open(hero.bid, hero.star);
        } catch (error) { if (active()) toast(library, (error as Error).message); }
      });
      return page;
    }).catch(error => { libraryPromise = undefined; throw error; });
  }
  async function inspectHero(drop: Drop): Promise<void> {
    if (!current() || overlay) return;
    const visit = ++libraryVisit;
    overlay = library; library.active = true; libraryLoading.node.active = true;
    const active = () => current() && overlay === library && visit === libraryVisit;
    try {
      // The hero list uses this same read-only library mode. Its roster and network handlers are absent.
      const model = config.heroes[drop.bid]?.model;
      const pose = model && "spine/hero/" + model + "/show";
      const [page] = await Promise.all([loadLibrary(), pose && hasFile(pose + ".json") ? spineData(pose).catch(() => undefined) : undefined]);
      if (!active()) return;
      page.openCatalog(drop.bid, drop.star);
      libraryLoading.node.active = false;
    } catch (error) {
      if (active()) { closeLibrary(); toast(root, (error as Error).message); }
    }
  }
  function inspectCard(drop: Drop): void {
    if (!current() || overlay) return;
    const title = partners.base[drop.bid]?.[0] ?? items[drop.itemId]?.[0] ?? String(drop.itemId || drop.bid);
    const box = uiNode(root, "gain_info_popup", 0, 0, W * 3, H * 3);
    overlay = box; box.addComponent(BlockInputEvents);
    const dim = box.addComponent(Graphics);
    dim.fillColor = new Color(0, 0, 0, 180); dim.rect(-W * 1.5, -H * 1.5, W * 3, H * 3); dim.fill();
    const panel = img(box, "panel", atlasFrame(COMMON, "common_1039.png", [23, 21, 50, 54]), 0, 0, 570, 370);
    panel.getComponent(Sprite)!.type = Sprite.Type.SLICED;
    uiLabel(panel, "title", title, 0, 136, 484, 52, 32, INK);
    const dismissPopup = () => { if (overlay === box) { overlay = undefined; discard(box); } };
    tap(box, dismissPopup); tap(panel, () => {});
    const done = img(panel, "close", atlasFrame(COMMON, "common_1017.png", [17, 20, 29, 11]), 0, -129, 162, 64);
    done.getComponent(Sprite)!.type = Sprite.Type.SLICED;
    outlined(uiLabel(done, "label", "确定", 0, 0, 136, 52, 26, WHITE));
    tap(done, dismissPopup);
    showCard(uiNode(panel, "card", 0, 17, CELL, CELL), drop);
    const text = drop.bid ? [drop.star + "星", config.heroes[drop.bid]?.hero_pos].filter(Boolean).join("  ") : "数量 " + drop.count;
    uiLabel(panel, "description", text, 0, -65, 472, 34, 23, INK);
  }

  function showGrid(animate: boolean): void {
    const active = enter("grid");
    backdrop(lastFive, active);
    repeat.label.string = times === 10 ? "再抽十次" : "再抽一次";
    requested = false; setBusy(false);
    const columns = Math.min(5, entries.length);
    entries.forEach((drop, index) => {
      const x = (index % 5 - (columns - 1) / 2) * (CELL + 20);
      const y = (entries.length <= 5 ? 65 : 140.5) - Math.floor(index / 5) * (CELL + 40);
      const card = uiNode(grid, "reward_" + (index + 1) + "_" + (drop.bid || drop.itemId), x, y, CELL, CELL);
      showCard(card, drop);
      tap(card, () => inspectCard(drop));
      if (!animate) return;
      const opacity = card.addComponent(UIOpacity);
      opacity.opacity = 0; card.setScale(1.2, 1.2, 1);
      later(200 + (index + 1) * 100, () => {
        tween(opacity).to(0.1, { opacity: 255 }).start();
        tween(card).to(0.1, { scale: new Vec3(1, 1, 1) }).start();
        void fx(card, "E50104", "action3", false, active);
      }, active);
    });
  }

  function layoutReady(): Promise<Built> {
    return layout ??= loadJson<LNode>("layouts/partnersummon/partnersummon_hero_info.json")
      .then(tree => buildLayout(tree, info, { hide: ["comment_btn", "share_btn", "share_bg"], panelImages: true }))
      .then(built => {
        const size = built.root.getComponent(UITransform)!;
        built.root.setPosition((size.anchorX - 0.5) * size.width, (size.anchorY - 0.5) * size.height, 0);
        tap(built.byName.get("skill_btn")!, () => { if (stage === "reveal" && readyToAdvance) void inspectHero(heroes[heroIndex - 1]); });
        return built;
      }).catch(error => { layout = undefined; throw error; });
  }
  function originalPosition(node: Node, x: number, y: number) {
    const parentSize = node.parent!.getComponent(UITransform)!;
    node.setPosition(x - parentSize.width * parentSize.anchorX, y - parentSize.height * parentSize.anchorY, 0);
  }
  async function showHero(drop: Drop, active: Current): Promise<void> {
    if (presented || !active()) return;
    presented = true;
    clear(effects);
    const row = partners.base[drop.bid], hero = config.heroes[drop.bid], five = drop.star >= 5;
    if (row?.[6] && hero.model) {
      const path = "spine/hero/" + hero.model + "/";
      const action = hasFile(path + "show.json") ? "show" : "stand2";
      const scale = 1.2 * (hero.scale ?? 1);
      const role = uiNode(actor, "body_and_shadow", 0, -65, 0, 0);
      role.setScale(scale, scale, 1);
      const shadow = img(role, "shadow", common("common_90095"), -50, -50);
      shadow.getComponent(UITransform)!.setAnchorPoint(0, 0);
      void animation(role, path + action, action, true, active);
    }
    void fx(decoration, "E24752", five ? "action2" : "action1", false, active, 0, 522);
    if (row?.[5] === 1) void fx(decoration, "E24754", "action", false, active, 180, 560);
    try {
      const built = await layoutReady();
      if (!active()) return;
      const nodes = built.byName, suffix = five ? "_s" : "";
      const name = nodes.get("hero_name_txt")!, nameLabel = name.getComponent(Label)!;
      nameLabel.string = row?.[0] ?? String(drop.bid);
      nameLabel.fontSize = 36; nameLabel.lineHeight = 43;
      nameLabel.color = new Color(232, 230, 223); nameLabel.outlineColor = new Color(46, 47, 55);
      nameLabel.overflow = Label.Overflow.NONE; nameLabel.enableWrapText = false;
      nameLabel.updateRenderData(true);
      originalPosition(name, 360, 1200);
      const camp = nodes.get("camp_sp")!;
      paint(camp, common(CAMP[row?.[1]] ?? "common_90071"));
      originalPosition(camp, 360 - name.getComponent(UITransform)!.width / 2 - 25, 1200);
      const label = nodes.get("type_txt")!.getComponent(Label)!;
      label.string = hero.hero_pos; label.color = five ? new Color(250, 235, 173) : new Color(35, 76, 107);
      label.fontSize = 26; label.lineHeight = 31; label.enableOutline = false;
      const description = nodes.get("desc_txt")!.getComponent(Label)!;
      description.string = hero.voice_str ?? "";
      description.fontSize = 24; description.lineHeight = 30; description.enableOutline = false;
      description.horizontalAlign = Label.HorizontalAlign.LEFT; description.verticalAlign = Label.VerticalAlign.TOP;
      description.color = new Color(100, 50, 35);
      nodes.get("new_sp")!.active = drop.isNew;
      paint(nodes.get("type_sp")!, summon("txt_cn_partnersummon_type_" + row[3] + suffix));
      for (const [node, frame] of [["type_bg", "10"], ["line", "13"], ["desc_bg", "15"], ["skill_btn", "9"]]) {
        paint(nodes.get(node)!, summon("partnersummon_image_" + frame + suffix, node === "line" ? [30, 8, 1, 1] : undefined));
      }
      const skill = nodes.get("skill_btn")!;
      const skillLabel = skill.getChildByName("label")?.getComponent(Label);
      if (skillLabel) skillLabel.string = "查看技能";
      originalPosition(skill, 81, 358); originalPosition(nodes.get("type_bg")!, 81, 485); originalPosition(nodes.get("desc_bg")!, 360, 232);
      info.active = true; readyToAdvance = true;
      const opacity = info.getComponent(UIOpacity) ?? info.addComponent(UIOpacity);
      Tween.stopAllByTarget(opacity); opacity.opacity = 0; tween(opacity).to(0.22, { opacity: 255 }).start();
    } catch (error) {
      if (!active()) return;
      readyToAdvance = true;
      console.warn("summon hero layout", error);
      outlined(uiLabel(decoration, "hero_name_txt", row?.[0] ?? String(drop.bid), 0, 560, 480, 62, 40, WHITE));
      outlined(uiLabel(decoration, "next", "点击屏幕继续", 0, -545, 340, 54, 28, WHITE));
    }
  }
  function nextHero(): void {
    const drop = heroes[heroIndex++];
    if (!drop) { showGrid(true); return; }
    const active = enter("reveal");
    lastFive = drop.star >= 5; presented = false; readyToAdvance = false;
    backdrop(lastFive, active);
    showCurrent = () => { void showHero(drop, active); };
    const transitioning = () => active() && !presented;
    const flicker = () => { if (transitioning()) void fx(effects, "E24753", lastFive ? "action2" : "action1", false, transitioning, 0, 0, 1, showCurrent); };
    if (lastFive) void fx(effects, "E24755", "action1", false, transitioning, 0, 0, 1, flicker);
    else flicker();
  }
  function advance(): void {
    if (!current() || overlay) return;
    if (stage === "cast" || (stage === "reveal" && readyToAdvance)) nextHero();
    else if (stage === "reveal") showCurrent?.();
  }
  tap(base, advance);
  tap(library, () => { if (libraryLoading.node.active) closeLibrary(); });
  tap(skip.node, () => { if (current() && stage !== "grid") showGrid(false); });

  async function open(reply: Msg, skipAnimation: boolean, currentView: Current = () => true, previouslyOwned?: ReadonlySet<number>): Promise<void> {
    const group = Number(reply.group_id);
    if (!currentView() || (group !== ADVANCED_SUMMON && group !== POINT_SUMMON)) return;
    repeat.node.active = group === ADVANCED_SUMMON;
    confirm.node.setPosition(repeat.node.active ? 200 : 0, -275, 0);
    entries = resultDrops(reply, partners, previouslyOwned);
    if (!entries.length) { close(); return; }
    times = Number(reply.times) === 10 ? 10 : 1;
    heroes = entries.filter(d => d.bid && config.heroes[d.bid]?.show_effect === 1);
    heroIndex = 0; lastFive = false; requested = false; busy = false;
    isCurrent = currentView; root.active = true;
    skip.node.setPosition(275, -Math.min(H, view.getVisibleSize().height) / 2 + 65, 0);
    if (skipAnimation) { showGrid(false); return; }
    const active = enter("cast");
    await fx(effects, "E50069", config.group.action_name || "action", false, active, 0, 0, 1, nextHero);
  }
  return { root, open, setCost, setBusy, close };
}

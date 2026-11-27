// 水晶秘境's windows, from the original layouts (adventure/adventure_mine_*): the mine floor (AdventureMineWindow with
// AdventureMineItem), the mine panel (AdventureMineFightPanel), the result after a won fight
// (AdventureMineFightResultPanel), the floors (AdventureMineLayerPanel), the defence log (AdventureMineFightRecordPanel)
// and the role's mines (AdventureMineMyInfoPanel). Positions are the original Lua's, from the lower left of the parent.
import { Color, HorizontalTextAlignment, Label, Node, RichText, Sprite, UITransform, type EventTouch } from "cc";
import { adventureFrame, adventureImage, adventureSpine } from "./adventurepage";
import { atlasFrame } from "./cdn";
import { H, W } from "./design";
import { COMMON, dungeonLayout, dungeonScroll, dungeonTap, dungeonText, dungeonWindow, rewardCell } from "./dungeonwidgets";
import { heroCellMaker, type PartnerTable } from "./herocell";
import { itemIcon, itemName, loadInventoryArt, place, sizeOf, type InventoryArt } from "./inventorydialog";
import { buildPlayerHead } from "./mainpage";
import {
  MINE_ATLAS, MINE_LAYOUT, MINE_MGR_ATLAS, mineClock, mineConst, mineFloorName, mineIcon, mineRate, mineRow, placeCenter,
  rows, type MineArt, type MinePlace, type MineRow,
} from "./minedata";
import { moneyText } from "./money";
import { uiLabel, uiNode } from "./moduleui";
import type { Msg } from "./shared/proto/codec";
import { blockInput, solidSprite } from "./ui";

type Close = () => void;
const GREEN = "#14ff32", INK = new Color(100, 50, 35), WHITE = new Color(255, 255, 255);

// createRichLabel: a line with <color> runs, hung by its anchor at a Lua position
function rich(parent: Node, name: string, x: number, y: number, anchorX: number, size: number, color: Color) {
  const node = uiNode(parent, name, 0, 0, 0, size + 8);
  sizeOf(node).setAnchorPoint(anchorX, 0.5);
  place(node, x, y);
  const label = node.addComponent(RichText);
  label.handleTouchEvent = false;
  label.fontSize = size;
  label.lineHeight = size + 8;
  label.fontColor = color;
  return label;
}

// <img src=item icon scale=0.3 /> followed by a text: the icon is a 30 px picture before the label
function iconText(parent: Node, name: string, items: InventoryArt["items"], bid: number, text: string, x: number, y: number,
  anchorX: number, size: number, color: Color) {
  const box = uiNode(parent, name, 0, 0, 0, 0);
  place(box, x, y);
  const icon = uiNode(box, "icon", 0, 0, 30, 30);
  void adventureImage(icon, itemIcon(items, bid), false);
  const label = uiLabel(box, "label", text, 0, 0, 400, size + 8, size, color);
  label.overflow = Label.Overflow.NONE;
  label.horizontalAlign = HorizontalTextAlignment.LEFT;
  const lay = () => {
    const width = 32 + label.node.getComponent(UITransform)!.width;
    const left = -width * anchorX;
    icon.setPosition(left + 15, 0, 0);
    sizeOf(label.node).setAnchorPoint(0, 0.5);
    label.node.setPosition(left + 32, 0, 0);
  };
  label.updateRenderData(true);
  lay();
  return {
    box,
    set(value: string, tint = color) { label.string = value; label.color = tint; label.updateRenderData(true); lay(); },
  };
}

async function popup(parent: Node, name: string, close: Close) {
  const built = await dungeonWindow(parent, MINE_LAYOUT + name, true, close);
  built.root.active = true;
  const closeButton = built.byName.get("close_btn");
  if (closeButton) dungeonTap(closeButton, close);
  return built;
}

// a timer that stops when its node goes: destroyed, or taken off the screen (the hosts close a window with removeAllChildren)
function every(node: Node, seconds: number, tick: () => void) {
  const id = setInterval(() => { if (!node.isValid || !node.activeInHierarchy) { clearInterval(id); return; } tick(); }, seconds * 1000);
  node.once(Node.EventType.NODE_DESTROYED, () => clearInterval(id));
  return () => clearInterval(id);
}

export interface MineMe { rid: number; srvId: string }
export interface MineWindowActions {
  back(): void;
  rules(node: Node, event: EventTouch): void;
  record(): void;
  layers(): void;
  goOn(): void;
  mine(): void;
  buy(): void;
  place(place: MinePlace): void;
  box(num: number, node: Node): void;
}

// AdventureMineWindow: the nine mines of the floor on a 5 × 5 field, the challenges left and their purchase, the
// challenge boxes (data_box_reward on a track), 我的灵矿, 传送门 (the floors), 继续冒险 and the reset clock
export async function buildMineWindow(parent: Node, mine: MineArt, me: MineMe, actions: MineWindowActions) {
  const { root, byName } = await dungeonWindow(parent, MINE_LAYOUT + "window", false);
  root.name = "adventure_mine_window";
  root.active = true;
  const shade = uiNode(root, "mine_backdrop", W / 2, H / 2, W * 3, H * 3);
  shade.setSiblingIndex(0);
  solidSprite(shade, Color.BLACK);
  blockInput(shade, W * 3, H * 3);
  const at = (name: string) => byName.get(name)!;
  const background = at("background");
  void adventureImage(background, "bg/adventure/adventure_mine_bg.webp", false);
  const top = at("top_container"), bottom = at("bottom_container"), field = at("cell_container");
  dungeonText(at("explain_btn").getChildByName("label")!, "玩法说明", 110);
  dungeonText(at("record_btn").getChildByName("label")!, "防守记录", 110);
  dungeonText(at("moon_btn").getChildByName("label")!, "水晶秘境", 110);
  dungeonText(at("gotoadventure_btn").getChildByName("label")!, "继续冒险", 110);
  dungeonText(at("my_mine_label"), "我的灵矿", 110);
  dungeonText(at("reward_label"), "挑战奖励:", 110);
  dungeonText(at("end_time_title"), "冒险重置", 105);
  const buyPanel = at("buy_panel");
  dungeonText(buyPanel.getChildByName("key")!, "挑战次数:", 110);
  const title = top.getChildByName("title_container")!.getChildByName("label")!.getComponent(Label)!;
  const clock = at("end_time_value").getComponent(Label)!;
  const challenged = at("change_num").getComponent(Label)!;
  const buyCount = buyPanel.getChildByName("label")!.getComponent(Label)!;
  const occupy = rich(bottom, "occupy_count", 20, 340, 0, 20, WHITE);
  const buyTips = rich(buyPanel, "buy_tips", 0, -16, 0.5, 20, WHITE); // cc.p(0, -16) under the panel's left edge
  dungeonTap(at("return_btn"), actions.back);
  dungeonTap(at("explain_btn"), event => actions.rules(at("explain_btn"), event));
  dungeonTap(at("record_btn"), actions.record);
  dungeonTap(at("moon_btn"), actions.layers);
  dungeonTap(at("gotoadventure_btn"), actions.goOn);
  dungeonTap(at("my_mine_btn"), actions.mine);
  dungeonTap(at("add_btn"), actions.buy);

  // the challenge boxes: a box effect at its share of the track (width / last × num − 5), its count under it
  const track = at("progress_container"), bar = at("progress");
  const fill = bar.getComponent(Sprite);
  const boxes = mine.boxes.slice().sort((a, b) => a.num - b.num);
  const last = boxes[boxes.length - 1]?.num ?? 1;
  const width = sizeOf(track).width, height = sizeOf(track).height;
  const shown = new Map<number, { node: Node | undefined; state: number }>();
  boxes.forEach(box => {
    const x = width / last * box.num - 5;
    const label = uiLabel(track, `box_num_${box.num}`, String(box.num), 0, 0, 60, 26, 22, INK);
    place(label.node, x, -10);
    const button = uiNode(track, `mine_box_${box.num}`, 0, 0, 52, 70);
    place(button, x, height * 0.5);
    dungeonTap(button, () => actions.box(box.num, button));
    shown.set(box.num, { node: undefined, state: 0 });
  });
  function paintBox(num: number, state: number) {
    const box = boxes.find(b => b.num === num), entry = shown.get(num);
    if (!box || !entry || entry.state === state) return;
    entry.node?.destroy();
    entry.state = state;
    entry.node = adventureSpine(track, box.effect, `action${state}`, 0, 0);
    if (entry.node) { place(entry.node, width / last * box.num - 5, 8); entry.node.setSiblingIndex(1); }
  }
  boxes.forEach(box => paintBox(box.num, 1));

  // the mines
  const items = new Map<number, { root: Node; key: string }>();
  async function paintPlace(spot: MinePlace) {
    let entry = items.get(spot.room);
    if (!entry) {
      const built = await dungeonLayout(field, MINE_LAYOUT + "item");
      const center = placeCenter(spot.room, sizeOf(field).width, sizeOf(field).height);
      place(built.root, center.x - 71, center.y - 63);
      built.root.name = `mine_place_${spot.room}`;
      entry = { root: built.root, key: "" };
      items.set(spot.room, entry);
      const current = entry;
      dungeonTap(built.byName.get("container")!, () => { const data = (current.root as Node & { mine?: MinePlace }).mine; if (data) actions.place(data); });
    }
    (entry.root as Node & { mine?: MinePlace }).mine = spot;
    const key = `${spot.rid}_${spot.srvId}_${spot.mineId}_${spot.status}_${spot.face}_${spot.lev}_${spot.name}`;
    if (entry.key === key) return;
    entry.key = key;
    const container = entry.root.getChildByName("container")!;
    const node = (name: string) => container.getChildByName(name)!;
    const row = mineRow(mine, spot.mineId);
    void adventureImage(node("icon"), mineIcon(row));
    node("level").getComponent(Label)!.string = String(row?.star ?? 0);
    const name = node("name").getComponent(Label)!;
    container.getChildByName("mine_head")?.destroy();
    const col = (spot.room - 1) % 5;
    const mineOwn = spot.rid !== 0 && spot.rid === me.rid && spot.srvId === me.srvId;
    node("mark_img").active = mineOwn;
    node("serve_name").active = spot.rid !== 0 && !mineOwn;
    node("head_img").active = spot.rid !== 0 && !mineOwn;
    if (spot.rid === 0 || mineOwn) {
      place(name.node, 71, 20);
      name.string = mineOwn ? "我的灵矿" : spot.name;
      name.color = mineOwn ? new Color(20, 255, 50) : WHITE;
    } else {
      place(name.node, 71, 10);
      const server = node("serve_name").getComponent(Label)!;
      server.string = spot.srvId ? `[${spot.srvId}]` : "[异域]";
      server.color = name.color = new Color(255, 139, 127);
      name.string = spot.name;
      // PlayerHead (circle, 0.65) with its level; the head and its arrow swap sides in the last column
      const holder = uiNode(container, "mine_head", 0, 0, 108, 108);
      holder.setScale(0.65, 0.65, 1);
      place(holder, col === 4 ? 5 : 135, 90);
      const arrow = node("head_img");
      place(arrow, col === 4 ? 20 : 118, 60);
      arrow.setScale(col === 4 ? -1 : 1, 1, 1);
      void buildPlayerHead(holder, false).then(show => { if (holder.isValid) show(spot.face); }).catch(() => {});
      const lev = uiLabel(holder, "lev", String(spot.lev), 34, -34, 50, 30, 22, WHITE);
      lev.enableOutline = true;
    }
    entry.root.setSiblingIndex(field.children.length - 1 - col); // setZOrder(5 − col)
    entry.root.getChildByName("mine_protect")?.destroy();
    entry.root.getChildByName("mine_fight")?.destroy();
    if (spot.status === 2) { // protected: E23014 at (73, 55)
      const fx = adventureSpine(entry.root, "E23014", "action", 0, 0);
      if (fx) { fx.name = "mine_protect"; place(fx, 73, 55); fx.setSiblingIndex(0); }
    } else if (spot.status === 1) { // being fought over: effect 186 at (70, 118)
      const fx = adventureSpine(entry.root, mine.fightEffect, "action", 0, 0);
      if (fx) { fx.name = "mine_fight"; place(fx, 70, 118); }
    }
  }

  return {
    root,
    async places(msg: Msg, list: MinePlace[], lockCount: number, maxFree: number, maxBuy: number) {
      title.string = mineFloorName(mine, Number(msg.floor));
      occupy.string = `当前占领：<color=${GREEN}>${Number(msg.occupy_count)}/${lockCount}</color>`;
      this.counts(Number(msg.count), Number(msg.buy_count), maxFree, maxBuy);
      const rooms = new Set(list.map(spot => spot.room));
      items.forEach((entry, room) => { entry.root.active = rooms.has(room); });
      for (let i = 0; i < list.length; i++) {
        await paintPlace(list[i]);
        const e = items.get(list[i].room);
        if (e) e.root.active = true;
      }
    },
    counts(count: number, bought: number, maxFree: number, maxBuy: number) {
      buyCount.string = `${count}/${maxFree}`;
      buyTips.string = `(剩余购买次数：<color=${GREEN}>${Math.max(0, maxBuy - bought)}</color>)`;
    },
    boxes(fought: number, taken: Set<number>) {
      challenged.string = `(挑战${fought}次)`;
      if (fill) { fill.type = Sprite.Type.FILLED; fill.fillType = Sprite.FillType.HORIZONTAL; fill.fillStart = 0; fill.fillRange = Math.min(1, fought / last); }
      boxes.forEach(box => paintBox(box.num, taken.has(box.num) ? 3 : box.num <= fought ? 2 : 1));
    },
    clock(seconds: number) { clock.string = mineClock(seconds); },
    enterEffect(name: string) {
      const fx = adventureSpine(root, name, "action1", 0, 0, false);
      if (fx) { place(fx, W / 2, H / 2); setTimeout(() => { if (fx.isValid) fx.destroy(); }, 3000); }
    },
  };
}

// showRewardItems: the box's items in a bubble over the box; any tap closes it
export async function showMineBoxTip(parent: Node, items: [number, number][], at: Node) {
  const art = await loadInventoryArt();
  // the tips layer takes every tap itself (blockInput's child would swallow the tap before the layer saw it)
  const layer = uiNode(parent, "mine_box_tips", 0, 0, W * 3, H * 3);
  layer.on(Node.EventType.TOUCH_START, (event: EventTouch) => { event.propagationStopped = true; });
  dungeonTap(layer, () => layer.destroy());
  const width = 119 * items.length + 50, height = 119 + 50;
  const bubble = uiNode(layer, "tips_bg", 0, 0, width, height);
  void atlasFrame(COMMON, "common_1056.png").then(frame => {
    if (!bubble.isValid) return;
    frame.insetLeft = frame.insetRight = frame.insetTop = frame.insetBottom = 20;
    const sprite = bubble.addComponent(Sprite);
    sprite.type = Sprite.Type.SLICED;
    sprite.sizeMode = Sprite.SizeMode.CUSTOM;
    sprite.spriteFrame = frame;
  }, () => {});
  const world = at.getComponent(UITransform)!.convertToWorldSpaceAR(at.position.clone().set(0, 0, 0));
  const local = layer.getComponent(UITransform)!.convertToNodeSpaceAR(world);
  const right = local.x + width / 2 > W / 2 - 20;
  sizeOf(bubble).setAnchorPoint(right ? 0.86 : 0.5, 0);
  bubble.setPosition(local.x, local.y + 30, 0);
  await Promise.all(items.map(([bid, num], i) => rewardCell(bubble, art, [bid, num], 25 + 59.5 + i * 119, 100 * 0.8 + 10, 0.8)));
  return layer;
}

export interface MineFightActions { challenge(): void; giveUp(): void; defend(): void; close: Close }
export type MineShow = 0 | 1 | 2; // 0 a guard's mine, 1 another role's mine, 2 the role's own mine

// AdventureMineFightPanel: 准备进攻 (a guard's or another role's mine: its lord, the enemy heroes, what a win plunders) or
// 矿脉管理 (the role's own: time held, the defenders, what it has made, 放弃占领 and 防守布阵)
export async function buildMineFight(parent: Node, mine: MineArt, partners: PartnerTable, actions: MineFightActions) {
  const { root, byName } = await popup(parent, "fight_panel", actions.close);
  root.name = "adventure_mine_fight_panel";
  const at = (name: string) => byName.get(name)!;
  const main = at("main_container");
  const art = await loadInventoryArt();
  const title = at("win_title").getComponent(Label)!;
  const power = uiLabel(at("power_click"), "power", "0", 0, 0, 160, 30, 22, new Color(255, 238, 172));
  place(power.node, 103, 20);
  power.enableOutline = true;
  dungeonText(at("put_info_key"), "灵矿产出：", 130);
  const fightCount = rich(main, "fight_count", 652, 256, 1, 22, new Color(255, 242, 199));
  const empty = uiLabel(main, "empty_label", "暂无收益", 0, 0, 200, 34, 26, new Color(100, 50, 35));
  place(empty.node, 350, 170);
  const keyLabel = at("player_name_key").getComponent(Label)!, nameLabel = at("player_name").getComponent(Label)!;
  [keyLabel, nameLabel].forEach(label => { label.overflow = Label.Overflow.NONE; label.fontSize = 24; label.color = INK; });
  [at("desc1"), at("desc2")].forEach(node => { const l = node.getComponent(Label)!; l.overflow = Label.Overflow.NONE; l.fontSize = 24; l.color = INK; });
  dungeonText(at("challenge_btn").getChildByName("label")!, "挑 战", 100);
  dungeonText(at("left_btn").getChildByName("label")!, "放弃占领", 120);
  dungeonText(at("center_btn").getChildByName("label")!, "防守布阵", 120);
  dungeonTap(at("challenge_btn"), actions.challenge);
  dungeonTap(at("left_btn"), actions.giveUp);
  dungeonTap(at("center_btn"), actions.defend);
  const makeHero = heroCellMaker(partners, root.layer, undefined, true);
  let produce: ReturnType<typeof iconText> | undefined, held: (() => void) | undefined;

  return {
    root,
    async set(msg: Msg, show: MineShow, passId: number, floor: number, now: () => number) {
      const row = mineRow(mine, Number(msg.mine_id));
      if (!row) return;
      void adventureImage(at("mine_icon"), mineIcon(row));
      dungeonText(at("mine_name"), row.name, 260);
      power.string = String(Number(msg.power));
      const hook = row.hook_items[0];
      if (hook) {
        const [rate] = mineRate(mine, passId, floor, hook[1]);
        const loss = hook[1] - rate;
        const text = loss > 0 ? `${hook[1]}/m(-${loss})` : `${hook[1]}/m`;
        const tint = loss > 0 ? new Color(217, 80, 20) : INK;
        if (!produce) produce = iconText(main, "put_info", art.items, hook[0], text, 435, 526, 0, 24, tint);
        else produce.set(text, tint);
      }
      held?.();
      const desc1 = at("desc1").getComponent(Label)!, desc2 = at("desc2").getComponent(Label)!;
      if (show !== 2) {
        title.string = "准备进攻";
        keyLabel.string = "当前领主：";
        nameLabel.string = String(msg.name ?? "");
        desc1.string = "敌方阵容";
        desc2.node.active = fightCount.node.active = show === 1;
        desc2.string = "可掠夺资源";
        fightCount.string = `剩余可掠夺次数：<color=#92ff75>${Number(msg.plunder_count)}</color>`;
      } else {
        title.string = "矿脉管理";
        keyLabel.string = "已占领：";
        const since = Number(msg.occupy_time);
        nameLabel.string = mineClock(now() - since);
        held = every(root, 1, () => { nameLabel.string = mineClock(now() - since); });
        desc1.string = "防守阵容";
        desc2.node.active = fightCount.node.active = true;
        desc2.string = "当前累计收益";
        fightCount.string = `被掠夺次数：<color=#92ff75>${Number(msg.plunder_count)}</color>`;
      }
      at("challenge_btn").active = show !== 2;
      at("left_btn").active = at("center_btn").active = show === 2;
      // the heroes: HeroExhibitionItem 0.9, 124 apart around the hero node
      const heroes = at("hero_node");
      heroes.removeAllChildren();
      rows(msg.defense).slice().sort((a, b) => Number(a.pos) - Number(b.pos)).forEach((hero, i) => {
        const cell = makeHero({ partner_id: Number(hero.id), bid: Number(hero.bid), lev: Number(hero.lev), star: Number(hero.star), power: 0 } as never);
        cell.name = `mine_defender_${i + 1}`;
        heroes.addChild(cell);
        cell.setScale(0.9, 0.9, 1);
        cell.setPosition(-124 * 2.5 + 62 + i * 124, 0, 0);
      });
      // what a win plunders / what the mine has made (commonShowSingleRowItemList: up to 5, 0.9, centred)
      const list = at("item_scrollview");
      list.getChildByName("mine_items")?.destroy();
      const loot = rows(msg.items).map(row => [Number(row.item_id), Number(row.num)] as [number, number]).filter(([, n]) => n > 0).slice(0, 5);
      empty.node.active = loot.length === 0;
      const box = uiNode(list, "mine_items", 0, 0, sizeOf(list).width, sizeOf(list).height);
      place(box, sizeOf(list).width / 2, sizeOf(list).height / 2);
      const pitch = 119 * 0.9 + 10, start = (sizeOf(list).width - loot.length * pitch + 10) / 2 + 119 * 0.45;
      await Promise.all(loot.map(([bid, num], i) => rewardCell(box, art, [bid, num], start + i * pitch, sizeOf(list).height / 2, 0.9)));
    },
  };
}

export interface MineResultActions { occupy(): void; giveUp(): void; timeout(): void }

// AdventureMineFightResultPanel: the won fight's plunder (or 该矿已经不能再被掠夺了~), 占领 / 放弃占领, and the seconds left
// before the right to occupy runs out (end_time)
export async function buildMineResult(parent: Node, mine: MineArt, msg: Msg, now: () => number, actions: MineResultActions) {
  const { root, byName } = await dungeonWindow(parent, MINE_LAYOUT + "fight_result_panel", true);
  root.name = "adventure_mine_fight_result_panel";
  root.active = true;
  const at = (name: string) => byName.get(name)!;
  const shade = at("background");
  solidSprite(shade, new Color(0, 0, 0, 180));
  sizeOf(shade).setContentSize(W * 3, H * 3);
  const box = at("container");
  void adventureImage(at("Sprite_1"), "bg/bigbg_97.webp");
  void adventureImage(at("Sprite_2"), "bg/bigbg_98.webp");
  const titleBox = at("title_container");
  const fx = adventureSpine(titleBox, mine.resultEffect, "action2", 0, 0, false);
  if (fx) place(fx, sizeOf(titleBox).width / 2, sizeOf(titleBox).height / 2);
  at("harm_btn").active = false; // 数据统计: no damage window in H5
  const fightText = uiLabel(root, "fight_text", "当前战斗：水晶秘境", 0, 0, 400, 30, 24, new Color(255, 238, 172));
  place(fightText.node, 360, 806);
  const got = uiLabel(box, "got_label", "获得物品", 0, 0, 160, 30, 22, new Color(255, 238, 172));
  place(got.node, 360, 340);
  [[320, -1], [400, 1]].forEach(([x, flip], i) => {
    const line = uiNode(box, `got_line_${i}`, 0, 0, 0, 0);
    sizeOf(line).setAnchorPoint(0, 0.5);
    place(line, x, 340);
    line.setScale(flip, 1, 1);
    void adventureFrame(line, atlasFrame(COMMON, "common_1094.png"));
  });
  const art = await loadInventoryArt();
  const loot = rows(msg.award).map(row => [Number(row.item_id), Number(row.num)] as [number, number]).filter(([, n]) => n > 0);
  if (!loot.length) {
    const none = uiLabel(box, "no_loot", "该矿已经不能再被掠夺了~", 0, 0, 400, 30, 22, WHITE);
    place(none.node, 360, 226);
  }
  const perRow = 4, space = 30, cell = 119 * 1.3;
  const count = Math.min(loot.length, perRow);
  const startX = (W - (count * cell + (count - 1) * space)) / 2 + cell / 2;
  await Promise.all(loot.map(([bid, num], i) =>
    rewardCell(box, art, [bid, num], startX + (i % perRow) * (cell + space), 120 + 228 / 2 - Math.floor(i / perRow) * (cell + space), 1.3, true)));
  const occupy = uiNode(root, "occupy_btn", 0, 0, 162, 62);
  const leave = uiNode(root, "give_up_btn", 0, 0, 162, 62);
  [[occupy, "common_1017.png", "占 领", W / 2 + 170], [leave, "common_1018.png", "放弃占领", W / 2 - 170]].forEach(([node, frame, text, x]) => {
    const button = node as Node;
    place(button, x as number, 500);
    void atlasFrame(COMMON, frame as string).then(image => {
      if (!button.isValid) return;
      image.insetLeft = image.insetRight = Math.floor(image.originalSize.width / 3);
      image.insetTop = image.insetBottom = Math.floor(image.originalSize.height / 3);
      const sprite = button.addComponent(Sprite);
      sprite.type = Sprite.Type.SLICED;
      sprite.sizeMode = Sprite.SizeMode.CUSTOM;
      sprite.spriteFrame = image;
    }, () => {});
    const label = uiLabel(button, "label", text as string, 0, 0, 160, 40, 24, WHITE);
    label.enableOutline = true;
  });
  dungeonTap(occupy, actions.occupy);
  dungeonTap(leave, actions.giveUp);
  const timeLabel = uiLabel(root, "time_label", "", 0, 0, 400, 30, 22, new Color(255, 238, 172));
  place(timeLabel.node, W / 2 + 5, 389);
  const end = Number(msg.end_time);
  const paint = () => {
    const left = Math.max(0, Math.ceil(end - now()));
    timeLabel.string = `${left}秒后自动放弃占领`;
    if (left <= 0) { stop(); actions.timeout(); }
  };
  const stop = every(root, 1, paint);
  paint();
  return { root, stop };
}

// AdventureMineLayerPanel (层数跳转): the mine floors the role has reached, highest first, with the lowest a mine makes there
// and a mark on the floors where the role holds a mine
export async function buildMineLayers(parent: Node, mine: MineArt, floors: number[], passId: number, held: Set<number>,
  go: (floor: number) => void, close: Close) {
  const { root, byName } = await popup(parent, "layer_panel", close);
  root.name = "adventure_mine_layer_panel";
  dungeonText(byName.get("win_title")!, "层数跳转", 200);
  byName.get("right_btn")!.active = false; // the layout hides it and the Lua never shows it
  const art = await loadInventoryArt();
  const host = byName.get("scroll_container")!, scroll = dungeonScroll(host);
  if (!floors.length) {
    const none = uiLabel(host, "empty", "暂无灵矿层数据", 0, 0, 300, 34, 24, INK);
    place(none.node, sizeOf(host).width / 2, sizeOf(host).height / 2);
  }
  for (let i = 0; i < floors.length; i++) {
    const floor = floors[i];
    const built = await dungeonLayout(scroll.content, MINE_LAYOUT + "layer_item");
    built.root.name = `mine_floor_${floor}`;
    built.root.setPosition(0, -(i + 1) * 122 + 2, 0);
    const node = (name: string) => built.byName.get(name)!;
    const name = node("name").getComponent(Label)!;
    name.overflow = Label.Overflow.NONE;
    name.string = mineFloorName(mine, floor);
    name.updateRenderData(true);
    node("have_icon").active = held.has(floor);
    node("have_icon").setPosition(node("name").position.x + name.node.getComponent(UITransform)!.width + 10, node("have_icon").position.y, 0);
    dungeonText(node("goto_btn").getChildByName("label")!, "前 往", 100);
    dungeonTap(node("goto_btn"), () => go(floor));
    const produce = mine.floors[String(floor)]?.minProduce?.[0];
    if (produce) {
      const [rate] = mineRate(mine, passId, floor, produce[1]);
      // desc_1 at (name_x, 28): name_x is the name's place from the item's lower left (21 in the layout)
      const nameX = node("name").position.x + sizeOf(node("container")).width * sizeOf(node("container")).anchorX;
      const label = uiLabel(node("container"), "min_produce", `最低产出：`, 0, 0, 120, 30, 22, INK);
      label.overflow = Label.Overflow.NONE;
      sizeOf(label.node).setAnchorPoint(0, 0.5);
      place(label.node, nameX, 28);
      label.updateRenderData(true);
      iconText(node("container"), "min_produce_value", art.items, produce[0], `${rate}/m`, nameX + label.node.getComponent(UITransform)!.width, 28, 0, 22, INK);
    }
  }
  scroll.resize(floors.length * 122 + 10);
  return { root };
}

export interface MineLog { rid: number; srvId: string; name: string; floor: number; room: number; mineId: number; ret: number; time: number; loss: [number, number][] }
export const readLogs = (msg: Msg): MineLog[] => rows(msg.log_list).map(row => ({
  rid: Number(row.rid), srvId: String(row.srv_id ?? ""), name: String(row.name ?? ""), floor: Number(row.floor), room: Number(row.room_id),
  mineId: Number(row.mine_id), ret: Number(row.ret), time: Number(row.time),
  loss: rows(row.loss).map(l => [Number(l.item_id), Number(l.num)] as [number, number]),
}));

const ymdhms = (seconds: number) => {
  const d = new Date(seconds * 1000 + 8 * 3600 * 1000); // Beijing time, like the server's clock
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())} ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}:${pad(d.getUTCSeconds())}`;
};

// AdventureMineFightRecordPanel: who attacked the role's mines; a lost defence shows the loss and 反击, 前往查看 goes to the mine
export async function buildMineRecord(parent: Node, mine: MineArt, logs: MineLog[],
  actions: { strike(log: MineLog): void; look(log: MineLog): void; replay(log: MineLog): void }, close: Close) {
  const { root, byName } = await popup(parent, "fight_record_panel", close);
  root.name = "adventure_mine_fight_record_panel";
  dungeonText(byName.get("win_title")!, "防守记录", 200);
  const art = await loadInventoryArt();
  const host = byName.get("scroll_container")!, scroll = dungeonScroll(host);
  if (!logs.length) {
    const none = uiLabel(host, "empty", "暂无防守记录", 0, 0, 300, 34, 24, INK);
    place(none.node, sizeOf(host).width / 2, sizeOf(host).height / 2);
  }
  for (let i = 0; i < logs.length; i++) {
    const log = logs[i], row = mineRow(mine, log.mineId);
    const built = await dungeonLayout(scroll.content, MINE_LAYOUT + "fight_record_item");
    built.root.name = `mine_log_${i + 1}`;
    built.root.setPosition(0, -(i + 1) * 168 + 3, 0);
    const node = (name: string) => built.byName.get(name)!;
    void adventureImage(node("icon"), mineIcon(row));
    node("captured_img").active = false; // its picture is not set in the layout or the Lua
    const won = log.ret === 1;
    const defence = node("defence_desc").getComponent(Label)!;
    defence.string = won ? "防守成功" : "防守失败";
    defence.color = won ? new Color(36, 144, 3) : new Color(217, 80, 20);
    node("strike_back_btn").active = !won;
    dungeonText(node("item_name"), row?.name ?? "", 300);
    dungeonText(node("name"), log.name, 300);
    dungeonText(node("time"), ymdhms(log.time), 300);
    const loss = log.loss[0];
    if (!won && loss) iconText(node("container"), "loss", art.items, loss[0], `-${loss[1]}`, 183, 28, 0, 22, new Color(217, 80, 20));
    const look = uiLabel(node("container"), "goto_label", "前往查看", 0, 0, 120, 30, 22, new Color(36, 144, 3));
    place(look.node, 80, 26);
    dungeonTap(look.node, () => actions.look(log));
    dungeonTap(node("strike_back_btn"), () => actions.strike(log));
    dungeonTap(node("check_fight_btn"), () => actions.replay(log));
  }
  scroll.resize(logs.length * 168 + 10);
  return { root };
}

export interface MyMine { floor: number; room: number; mineId: number; since: number; primary: number; senior: number; made: number }
export const readMyMines = (msg: Msg): MyMine[] => rows(msg.mine_list).map(row => ({
  floor: Number(row.floor), room: Number(row.room_id), mineId: Number(row.mine_id), since: Number(row.occupy_time),
  primary: Number(row.primary_count), senior: Number(row.senior_count),
  made: rows(row.hook_items).reduce((sum, item) => sum + Number(item.num), 0),
}));

// AdventureMineMyInfoPanel (我的灵矿): a card per mine place (locked ones say how they open), the totals, and the two kinds
// of miners for the picked mine (雇佣初级 / 高级矿工: more time, paid with primary_loss / senior_loss)
export async function buildMyMines(parent: Node, mine: MineArt, list: MyMine[], slots: { locked: boolean; text: string }[], passId: number,
  now: () => number, actions: { go(m: MyMine): void; employ(m: MyMine, type: number): void; record(): void; notify(text: string): void }, close: Close,
  keep?: { floor: number; room: number }) {
  const { root, byName } = await popup(parent, "my_info_panel", close);
  root.name = "adventure_mine_my_info_panel";
  const at = (name: string) => byName.get(name)!;
  const main = at("main_container");
  dungeonText(at("win_title"), "我的灵矿", 200);
  void adventureImage(at("bg"), "bg/bigbg_88.webp");
  const art = await loadInventoryArt();
  const primaryTime = mineConst(mine, "primary_time", 30), seniorTime = mineConst(mine, "senior_time", 60);
  const primaryMax = mineConst(mine, "primary_count", 2), seniorMax = mineConst(mine, "senior_count", 3);
  const hookId = 32; // hallow_refine: 神技精石
  let rate = 0, made = 0;
  list.forEach(m => {
    made += m.made;
    const row = mineRow(mine, m.mineId);
    row?.hook_items.forEach(([bid, n]) => { if (bid === hookId) rate += mineRate(mine, passId, m.floor, n)[0]; });
  });
  const cream = new Color(255, 249, 213), green = new Color(121, 255, 80);
  const left = uiLabel(main, "all_desc1", "总收益效率:", 0, 0, 160, 30, 22, cream);
  left.overflow = Label.Overflow.NONE; left.enableOutline = true;
  sizeOf(left.node).setAnchorPoint(0, 0.5);
  place(left.node, 46, 738);
  left.updateRenderData(true);
  iconText(main, "all_rate", art.items, hookId, `${rate}/m`, 46 + left.node.getComponent(UITransform)!.width, 738, 0, 22, green);
  iconText(main, "all_made", art.items, hookId, `总收益: ${made}`, 636, 738, 1, 22, cream);
  const record = uiLabel(main, "goto_record", "防守记录", 0, 0, 120, 30, 22, green);
  record.enableOutline = true;
  place(record.node, 593, 696);
  dungeonTap(record.node, actions.record);

  const employHost = at("scroll_container2");
  function employ(m: MyMine | undefined) {
    employHost.removeAllChildren();
    const row = m ? mineRow(mine, m.mineId) : undefined;
    const kinds = [
      { name: "雇佣初级矿工", time: primaryTime, type: 1, count: m ? Math.max(0, primaryMax - m.primary) : primaryMax, cost: row?.primary_loss[0] ?? [1, 0] },
      { name: "雇佣高级矿工", time: seniorTime, type: 2, count: m ? Math.max(0, seniorMax - m.senior) : seniorMax, cost: row?.senior_loss[0] ?? (m ? [1, 0] : [3, 0]) },
    ];
    kinds.forEach((kind, i) => {
      void dungeonLayout(employHost, MINE_LAYOUT + "employ_item").then(built => {
        if (!employHost.isValid) return;
        built.root.name = `mine_employ_${kind.type}`;
        place(built.root, 0, sizeOf(employHost).height - (i + 1) * 142 + 2);
        const node = (name: string) => built.byName.get(name)!;
        void adventureImage(node("icon"), itemIcon(art.items, kind.cost[0])); // the layout scales the icon node down
        node("count").getComponent(Label)!.string = moneyText(kind.cost[1]);
        dungeonText(node("name"), kind.name, 300);
        dungeonText(node("desc"), `当前灵矿可采矿时间+${kind.time}分钟`, 360);
        const times = rich(node("container"), "times", 422, 86, 1, 20, new Color(149, 83, 34));
        times.string = `剩余次数：<color=#157e22>${kind.count}</color>`;
        dungeonText(node("goto_btn").getChildByName("label")!, "雇 佣", 100);
        dungeonTap(node("goto_btn"), () => {
          if (!list.length || !m) { actions.notify("暂无占领灵矿"); return; }
          if (kind.count <= 0) { actions.notify("该矿工已无购买次数"); return; }
          actions.employ(m, kind.type);
        });
      });
    });
  }
  if (!list.length) employ(undefined);

  const cardHost = at("scroll_container1"), cards = dungeonScroll(cardHost, "x");
  const clocks: { label: Label; m: MyMine }[] = [];
  let picked: Node | undefined;
  for (let i = 0; i < slots.length; i++) {
    const slot = slots[i], m = list[i];
    const built = await dungeonLayout(cards.content, MINE_LAYOUT + "my_info_item");
    built.root.name = `my_mine_${i + 1}`;
    built.root.setPosition(i * 203 + (203 - 186) / 2, -268, 0);
    const node = (name: string) => built.byName.get(name)!;
    node("info_lay").active = !slot.locked && !!m;
    node("lock_img").active = node("lock_label").active = slot.locked;
    if (slot.locked) dungeonText(node("lock_label"), slot.text, 180);
    if (slot.locked || !m) continue;
    const row = mineRow(mine, m.mineId);
    void adventureImage(node("icon"), mineIcon(row));
    dungeonText(node("item_name"), row?.name ?? "", 180);
    node("emplay_count").getComponent(Label)!.string = `+${Math.floor((primaryTime * m.primary + seniorTime * m.senior) / 60 * 10) / 10}h`;
    const hook = row?.hook_items[0];
    if (hook) {
      void adventureImage(node("item_icon"), itemIcon(art.items, hook[0]));
      node("item_count").getComponent(Label)!.string = `${Math.max(0, mineRate(mine, passId, m.floor, hook[1])[0])}/m`;
    }
    const ends = m.since + (row?.max_time ?? 0) * 60 + m.primary * primaryTime * 60 + m.senior * seniorTime * 60;
    const clock = node("occupy_time").getComponent(Label)!;
    clocks.push({ label: clock, m: { ...m, since: ends } });
    dungeonText(node("goto_btn").getChildByName("label")!, "前 往", 100);
    dungeonTap(node("goto_btn"), () => actions.go(m));
    const pick = () => {
      // E23015 marks the picked card; its miners show below
      picked?.destroy();
      picked = adventureSpine(built.root, "E23015", "action", 0, 0);
      if (picked) place(picked, 93, 106);
      employ(m);
    };
    dungeonTap(node("container"), pick);
    if (keep && keep.floor === m.floor && keep.room === m.room) pick(); // the card stays picked after hiring
  }
  cards.resize(slots.length * 203);
  const tick = () => clocks.forEach(({ label, m }) => { label.string = mineClock(m.since - now()); });
  tick();
  every(root, 1, tick);
  return { root };
}

export const mineItemName = (items: InventoryArt["items"], bid: number) => itemName(items, bid);
export type { MineRow };

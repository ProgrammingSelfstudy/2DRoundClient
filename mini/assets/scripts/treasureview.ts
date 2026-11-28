import { Color, Label, Node, Sprite, type EventTouch } from "cc";
import { adventureFrame, adventureImage } from "./adventurepage";
import { atlasFrame, spriteFrame } from "./cdn";
import { H, W } from "./design";
import type { DungeonReward } from "./dungeonrules";
import { COMMON, dungeonScroll, dungeonTap, dungeonText, dungeonWindow, fitDungeonBackground } from "./dungeonwidgets";
import { buildGoodsCell, itemIcon, itemName, place, sizeOf, type InventoryArt } from "./inventorydialog";
import { uiButton, uiLabel, uiNode } from "./moduleui";
import { canClaim, luckyProgress, type DrawMode, type TreasureArt, type Wheel, type WheelType } from "./treasuredata";
import { blockInput, solidSprite } from "./ui";

const positions = [[360, 554], [508, 483], [581, 331], [503, 185], [360, 111], [218, 180], [135, 331], [216, 486]];
type Actions = {
  close(): void; tab(type: WheelType): void; draw(mode: DrawMode): void; refresh(): void; claim(index: number): void;
  rules(button: Node, event: EventTouch): void; odds(): void; notice(text: string): void;
};

function caption(parent: Node, name: string, size: number, width: number, x = 0, y = 0) {
  const label = uiLabel(parent, name, "", x, y, width, size + 12, size, Color.WHITE);
  label.enableOutline = true;
  label.outlineColor = new Color(37, 23, 29);
  label.outlineWidth = 2;
  return label;
}

export async function buildTreasurePage(parent: Node, art: TreasureArt, inventory: InventoryArt, act: Actions) {
  const { root, byName } = await dungeonWindow(parent, "action/action_treasure_window", false);
  const get = (n: string) => byName.get(n)!;
  const backdrop = get("background");
  solidSprite(backdrop, Color.BLACK);
  blockInput(root, W, H);
  await adventureImage(get("bg"), "bg/action/action_treasure.webp");
  fitDungeonBackground(root, get("bg"));
  const panel = get("item_panel");
  const rounds = await Promise.all([1, 2].map(i => spriteFrame("bg/action/action_treasure_round_" + i + ".webp")));
  const round = get("round").getComponent(Sprite) ?? get("round").addComponent(Sprite);
  round.sizeMode = Sprite.SizeMode.RAW;
  const tabs = [get("tab_btn_1"), get("tab_btn_2")];
  tabs.forEach((t, i) => {
    dungeonText(t.getChildByName("title")!, ["幸运探宝", "高级探宝"][i]);
    dungeonTap(t, () => act.tab(i === 0 ? 1 : 2));
  });
  dungeonTap(get("btn_return"), act.close);
  dungeonTap(get("btnRule"), e => act.rules(get("btnRule"), e));
  dungeonTap(get("btnLockOther"), act.odds);
  dungeonText(get("btnLockOther").getChildByName("Text_4")!, "查看概率", 105);
  dungeonText(get("btn_shop").getChildByName("Text_1")!, "探宝商城", 108);
  dungeonTap(get("btn_shop"), () => act.notice("探宝商城暂未开放"));
  dungeonText(get("Text_2"), "探宝记录");
  dungeonText(get("Text_6"), "下次免费刷新");
  const log = dungeonScroll(get("text_scroll"));
  const logText = uiLabel(log.content, "treasure_records", "", 0, 0, 310, 30, 20, new Color(255, 239, 193));
  sizeOf(logText.node).setAnchorPoint(0, 1);
  logText.horizontalAlign = Label.HorizontalAlign.LEFT;
  logText.verticalAlign = Label.VerticalAlign.TOP;
  const history = new Map<WheelType, Wheel["log"]>();
  let logType: WheelType | undefined;
  const odds = get("probablity");
  odds.active = false;
  dungeonTap(odds, () => { odds.active = false; });
  dungeonTap(backdrop, () => { odds.active = false; });
  const oddsTitle = caption(odds, "treasure_odds_title", 24, 520);
  oddsTitle.string = "本等级奖池参考概率";
  const oddsText = [0, 1].map(i => uiLabel(odds, "treasure_odds_" + i, "", 0, 0, 337, 480, 21, new Color(255, 247, 205)));
  const ticket = get("treasure_bg");
  const ticketIcon = uiNode(ticket, "ticket_icon", -43, 0, 42, 42);
  const ticketFrames = await Promise.all([1, 2].map(type => spriteFrame(itemIcon(inventory.items, art.draws.find(d => d.wheel === type && d.mode === 1)!.cost[0]))));
  const balance = caption(ticket, "treasure_tickets", 23, 90, 14);
  const controls = [get("btn_treasure_1"), get("btn_treasure_2")].map((btn, i) => {
    dungeonTap(btn, () => act.draw(i === 0 ? 1 : 2));
    return { title: caption(btn, "draw_count", 25, 178, 0, 14), price: caption(btn, "draw_price", 20, 75, 12, -15),
      icon: uiNode(btn, "cost_icon", -16, -14, 27, 27) };
  });
  const refresh = get("btn_treasure_3");
  const refreshText = caption(refresh, "refresh_price", 25, 165);
  dungeonTap(refresh, act.refresh);
  const light = uiNode(panel, "treasure_light", 0, 0, 100, 100);
  await adventureFrame(light, atlasFrame("ui/welfare/welfare.json", "welfare_37.png"));
  const cells = await Promise.all(positions.map(async ([x, y], i) => {
    const cell = await buildGoodsCell(panel, inventory, .8);
    cell.root.name = "treasure_slot_" + (i + 1);
    cell.move(x, y);
    return cell;
  }));
  light.setSiblingIndex(panel.children.length - 1);
  light.active = false;
  const barNode = get("luckyBar");
  const bar = barNode.getComponent(Sprite)!;
  bar.type = Sprite.Type.FILLED; bar.fillType = Sprite.FillType.HORIZONTAL; bar.fillStart = 0;
  const gifts = await Promise.all(Array.from({ length: 5 }, async (_, i) => {
    const cell = await buildGoodsCell(barNode, inventory, .52);
    cell.root.name = "treasure_gift_" + (i + 1);
    cell.move(sizeOf(barNode).width * (i + 1) / 5, 12);
    const amount = caption(cell.root, "threshold", 35, 170);
    place(amount.node, 59.5, -10);
    const mark = cell.root.getChildByName("main_container")!.getChildByName("red_point")!;
    dungeonTap(cell.root, () => act.claim(i));
    return { cell, amount, mark };
  }));
  let shown: WheelType | undefined;
  const goods = (cell: typeof cells[number], reward: DungeonReward, dim: boolean) => {
    cell.show({ id: 0, base_id: reward[0], quantity: reward[1], bind: 1 }, { count: true });
    for (const sprite of cell.root.getComponentsInChildren(Sprite)) sprite.grayscale = dim;
  };
  function tick(end: number, now: number) {
    const left = Math.max(0, end - now);
    const clock = [Math.floor(left / 3600), Math.floor(left / 60) % 60, left % 60].map(n => String(n).padStart(2, "0")).join(":");
    dungeonText(get("refresh_time"), clock, 104);
    refreshText.string = left ? art.refresh[1] + "钻石刷新" : "免费刷新";
  }
  function highlight(pos: number) {
    const xy = positions[pos - 1];
    light.active = !!xy;
    if (xy) place(light, xy[0], xy[1]);
  }
  return { root, tick, highlight,
    hide() { root.active = false; odds.active = false; highlight(0); },
    paint(w: Wheel, wheels: Map<WheelType, Wheel>, tickets: number, now: number) {
      const defs = art.gifts.filter(g => g.wheel === w.type);
      const draws = art.draws.filter(d => d.wheel === w.type);
      const changedTab = shown !== w.type;
      if (changedTab) {
        shown = w.type; round.spriteFrame = rounds[w.type - 1]; odds.active = false; highlight(0);
        const icon = ticketFrames[w.type - 1];
        for (const node of [ticketIcon, ...controls.map(btn => btn.icon)]) {
          const sprite = node.getComponent(Sprite) ?? node.addComponent(Sprite);
          sprite.sizeMode = Sprite.SizeMode.CUSTOM;
          sprite.spriteFrame = icon;
        }
        controls.forEach((btn, i) => {
          const draw = draws.find(row => row.mode === i + 1)!;
          btn.title.string = "探宝" + draw.count + "次"; btn.price.string = String(draw.cost[1]);
        });
      }
      tabs.forEach((t, i) => {
        const type = (i + 1) as WheelType, selected = w.type === type;
        t.getChildByName("normal")!.active = !selected; t.getChildByName("select")!.active = selected;
        t.getChildByName("title")!.getComponent(Label)!.color = selected ? Color.WHITE : new Color(247, 222, 185);
        const other = wheels.get(type);
        t.getChildByName("redpoint")!.active = !!other && art.gifts.some(g => canClaim(other, g));
      });
      for (const [i, cell] of cells.entries()) {
        const sl = w.slots.find(s => s.pos === i + 1), reward = sl && art.items[sl.id];
        cell.root.active = !!reward;
        if (reward) goods(cell, reward, sl!.taken);
      }
      for (const [i, value] of defs.entries()) {
        const { cell, amount, mark } = gifts[i];
        goods(cell, value.reward, w.claimed.includes(value.id));
        amount.string = String(value.lucky); mark.active = canClaim(w, value);
      }
      bar.fillRange = luckyProgress(w.lucky, defs);
      dungeonText(get("text_lucky_num"), w.lucky + "/" + defs[defs.length - 1].lucky, 110);
      balance.string = String(tickets);
      if (logType !== w.type || history.get(w.type) !== w.log) {
        logType = w.type; history.set(w.type, w.log);
        const lines = w.log.map(row => String(row.role_name) + " 获得 " + itemName(inventory.items, Number(row.bid)) + " ×" + row.num);
        logText.string = lines.join("\n");
        const height = Math.max(160, lines.length * 48);
        sizeOf(logText.node).setContentSize(310, height); log.resize(height); log.scrollTo(0);
      }
      tick(w.end, now);
    },
    probabilities(type: WheelType, level: number) {
      if (odds.active) { odds.active = false; return; }
      const bracket = art.odds[type - 1].find(b => b.min <= level && level <= b.max);
      if (!bracket) return;
      const count = Math.ceil(bracket.items.length / 2), height = count * 32 + 70;
      sizeOf(odds).setContentSize(720, height);
      place(oddsTitle.node, 360, height - 24);
      oddsText.forEach((text, i) => {
        text.lineHeight = 32; text.horizontalAlign = Label.HorizontalAlign.LEFT; text.verticalAlign = Label.VerticalAlign.TOP;
        sizeOf(text.node).setContentSize(330, height - 60);
        place(text.node, 185 + 350 * i, (height - 32) / 2);
        text.string = bracket.items.slice(i * count, (i + 1) * count).map(([bid, rate]) => itemName(inventory.items, bid) + "  " + rate + "%").join("\n");
      });
      odds.setSiblingIndex(odds.parent!.children.length - 1); odds.active = true;
    }
  };
}

export async function buildTreasureResult(parent: Node, inventory: InventoryArt, close: () => void, repeat: () => void) {
  const { root, byName } = await dungeonWindow(parent, "augury/augury_get_window", true, close, ["close_sp"]);
  const body = byName.get("main_panel")!;
  const shade = byName.get("background")!;
  shade.getComponent(Sprite)!.color = new Color(0, 0, 0, 180);
  // A Cocos UI renderer passes its alpha to its children. Put the translucent
  // panel on a sibling of the prize grid so item icons and buttons stay opaque.
  const fill = body.getComponent(Sprite)!;
  fill.color = Color.WHITE;
  fill.enabled = false;
  const plate = uiNode(body, "results_backdrop", 0, 0, sizeOf(body).width, sizeOf(body).height);
  solidSprite(plate, new Color(28, 22, 25, 220));
  plate.setSiblingIndex(0);
  await Promise.all(["bg_top", "bg_bottom"].map(n => adventureImage(byName.get(n)!, "bg/bigbg_98.webp")));
  const heading = caption(byName.get("title_container")!, "treasure_result_title", 42, 390);
  heading.string = "获得奖励";
  const clip = uiNode(body, "treasure_reward_list", 0, 0, 700, 430);
  const scroll = dungeonScroll(clip);
  const cells = await Promise.all(Array.from({ length: 16 }, async (_, i) => {
    const cell = await buildGoodsCell(scroll.content, inventory, .85);
    cell.root.name = "treasure_reward_" + (i + 1);
    cell.root.setPosition(18 + i % 5 * 137, -109 - Math.floor(i / 5) * 117, 0);
    return cell;
  }));
  const ok = await uiButton(body, "treasure_result_ok", "确定", -108, -298, 158, 65, close);
  const again = await uiButton(body, "treasure_again", "再探一次", 108, -298, 158, 65, repeat);
  return { root, show(loot: DungeonReward[], count: number) {
    again.active = count > 0;
    ok.setPosition(count ? -108 : 0, -298, 0);
    again.getChildByName("label")!.getComponent(Label)!.string = "再探" + count + "次";
    cells.forEach((cell, i) => {
      const reward = loot[i]; cell.root.active = !!reward;
      if (reward) cell.show({ id: 0, base_id: reward[0], quantity: reward[1], bind: 1 }, { count: true });
    });
    scroll.resize(Math.ceil(loot.length / 5) * 117 + 10); scroll.scrollTo(0); root.active = true;
  } };
}

// The sky island's event windows (adventure/evt_view in the original): the quiz (AdventureEvtStartWindow,
// AdventureEvtAnswerWindow), the npcs (AdventureEvtNpcView, AdventureEvtOtherNpcWindow), rock paper scissors
// (AdventureEvtFighterGuessWindow), the ancient treasure (AdventureEvtBoxWindow), the merchant (AdventureEvtShopView) and the
// floor result (AdventureFloorResultWindow). Positions are the original Lua's, from the lower left of the parent.
import { Color, HorizontalTextAlignment, Label, Node, Sprite, Tween, tween, Vec3, VerticalTextAlignment } from "cc";
import { ADVENTURE_LAYOUT, rows, type AdventureArt, type AdventureEvent, type AdventureNpcOption, type AdventureRoom } from "./adventuredata";
import { adventureFrame, adventureImage, adventureSpine } from "./adventurepage";
import { atlasFrame } from "./cdn";
import { COMMON, dungeonTap, dungeonText, dungeonWindow, rewardCell } from "./dungeonwidgets";
import { itemName, loadInventoryArt, place, sizeOf } from "./inventorydialog";
import { moneyText } from "./money";
import { INK, uiLabel, uiNode } from "./moduleui";
import type { Msg } from "./shared/proto/codec";

const ATLAS = "ui/adventure/adventure.json";
type Close = () => void;

// a wrapping text hung from its top edge (createRichLabel with a width)
function paragraph(parent: Node, name: string, text: string, x: number, top: number, width: number, size = 26, anchorX = 0.5, color = INK) {
  const label = uiLabel(parent, name, text, 0, 0, width, size + 8, size, color);
  label.enableWrapText = true;
  label.overflow = Label.Overflow.RESIZE_HEIGHT;
  label.horizontalAlign = anchorX === 0 ? HorizontalTextAlignment.LEFT : HorizontalTextAlignment.CENTER;
  label.verticalAlign = VerticalTextAlignment.TOP;
  sizeOf(label.node).setAnchorPoint(anchorX, 1);
  place(label.node, x, top);
  return label;
}

// createButton(common_1029, pressed common_1020): a stretched button with a label
function optionButton(parent: Node, name: string, x: number, y: number, w: number, h: number, onTap: () => void) {
  const button = uiNode(parent, name, 0, 0, w, h);
  place(button, x, y);
  void atlasFrame(COMMON, "common_1029.png").then(frame => {
    if (!button.isValid) return;
    frame.insetLeft = frame.insetRight = Math.floor(frame.originalSize.width / 3);
    frame.insetTop = frame.insetBottom = Math.floor(frame.originalSize.height / 3);
    const sprite = button.getComponent(Sprite) ?? button.addComponent(Sprite);
    sprite.type = Sprite.Type.SLICED;
    sprite.sizeMode = Sprite.SizeMode.CUSTOM;
    sprite.spriteFrame = frame;
  }, () => {});
  dungeonTap(button, onTap);
  return button;
}

async function itemRow(parent: Node, items: [number, number][], y: number, scale = 0.9) {
  const art = await loadInventoryArt();
  const width = sizeOf(parent).width, pitch = 119 * scale + 10;
  const start = (width - items.length * pitch + 10) / 2 + 119 * scale / 2;
  // rewardCell takes the cell's centre in the parent's Lua coordinates
  await Promise.all(items.map(([bid, num], i) => rewardCell(parent, art, [bid, num], start + i * pitch, y, scale)));
}

const pairs = (list: unknown): [number, number][] => rows(list).map(row => [Number(row.bid), Number(row.num)] as [number, number])
  .filter(([bid, num]) => bid > 0 && num > 0);

async function popup(parent: Node, layout: string, close: Close) {
  const built = await dungeonWindow(parent, ADVENTURE_LAYOUT + layout, true, close);
  const close_btn = built.byName.get("close_btn");
  if (close_btn) dungeonTap(close_btn, close);
  built.root.active = true;
  return built;
}

// AdventureEvtStartWindow: 智力大乱斗, the event's words and 开始答题
export async function buildAnswerStart(parent: Node, event: AdventureEvent, start: () => void, close: Close) {
  const { root, byName } = await popup(parent, "evt_answer_start_view", close);
  const body = byName.get("root")!;
  dungeonText(byName.get("title_label")!, "智力大乱斗", 200);
  void adventureImage(byName.get("item_icon")!, "bg/bigbg_47.webp");
  const ack = byName.get("ack_button")!;
  const label = ack.getComponentInChildren(Label);
  if (label) label.string = "开始答题";
  const words = paragraph(body, "answer_start_desc", event.desc, 360, 440, 600); // createRichLabel anchored at its centre, (360, 440)
  sizeOf(words.node).setAnchorPoint(0.5, 0.5);
  place(words.node, 360, 440);
  dungeonTap(ack, start);
  return { root };
}

// AdventureEvtAnswerWindow: 第N/3题, the question and its options; after an answer the right/wrong marks stay a second
export async function buildAnswer(parent: Node, art: AdventureArt, pick: (index: number) => void, close: Close) {
  const { root, byName } = await popup(parent, "evt_answer_view", close);
  const body = byName.get("root")!, choices = byName.get("start_container")!, prizes = byName.get("item_container")!;
  dungeonText(byName.get("title_label")!, "智力大乱斗", 200);
  dungeonText(byName.get("total_desc")!, "全对奖励", 120);
  dungeonText(byName.get("this_desc")!, "当前奖励", 120);
  void adventureImage(byName.get("role_bg")!, "bg/bigbg_25.webp");
  const count = paragraph(body, "answer_num", "", 345, 960, 325, 26, 0);
  const question = paragraph(body, "answer_desc", "", 345, 920, 325, 26, 0);
  const current = uiNode(body, "answer_now_items", 0, 0, 0, 0);
  place(current, 315, 455);
  let locked = false, top = "";
  const buttons: { root: Node; right: Node; wrong: Node; index: number }[] = [];
  const letters = ["A ", "B ", "C ", "D "];
  for (let i = 1; i <= 4; i++) {
    const index = i;
    const button = optionButton(choices, `answer_option_${i}`, 155 + 310 * ((i - 1) % 2), 160 - 107 * Math.floor((i - 1) / 2), 290, 87,
      () => { if (!locked) { locked = true; pick(index); } });
    void adventureFrame(uiNode(button, "badge", 55 - 145, 0, 0, 0), atlasFrame(ATLAS, "adventure_50.png"));
    uiLabel(button, "letter", letters[i - 1], 89 - 145 + 20, 0, 40, 40, 33, INK);
    const text = uiLabel(button, "answer", "", 120 - 145 + 85, 2, 170, 40, 26, INK);
    text.horizontalAlign = HorizontalTextAlignment.LEFT;
    const right = uiNode(button, "right", 240 - 145, 0, 0, 0), wrong = uiNode(button, "wrong", 240 - 145, 0, 0, 0);
    void adventureFrame(right, atlasFrame(ATLAS, "adventure_54.png"));
    void adventureFrame(wrong, atlasFrame(ATLAS, "adventure_47.png"));
    right.active = wrong.active = false;
    button.active = false;
    buttons.push({ root: button, right, wrong, index });
  }

  async function show(msg: Msg) {
    count.string = `第${Number(msg.num)}/${Number(msg.max)}题`;
    const bid = Number(msg.bid);
    question.string = art.answers[String(bid)] ?? "";
    const options = art.options[String(bid)];
    const texts = options ? [options.a, options.b, options.c, options.d] : [];
    buttons.forEach((button, i) => {
      button.root.active = !!texts[i];
      button.right.active = button.wrong.active = false;
      const label = button.root.getChildByName("answer")?.getComponent(Label);
      if (label) label.string = texts[i] ?? "";
    });
    locked = false;
  }

  return {
    root,
    async update(msg: Msg) {
      const now = pairs(msg.now_items), max = pairs(msg.max_items);
      if (now.length) {
        current.removeAllChildren();
        const items = await loadInventoryArt();
        now.forEach(([bid, num], i) => uiLabel(current, `now_${bid}`, `${itemName(items.items, bid)} ${moneyText(num)}`, 90 + i * 180, 0, 170, 30, 24,
          new Color(255, 206, 12)));
      }
      const key = max.map(m => m.join(":")).join(",");
      if (max.length && key !== top) { top = key; prizes.removeAllChildren(); await itemRow(prizes, max, 60); }
      if (Number(msg.ret) === 0) { await show(msg); return; }
      buttons.forEach(button => {
        button.right.active = button.index === Number(msg.sel_val) && Number(msg.ret) === 1 ||
          button.index === Number(msg.right) && Number(msg.ret) === 2;
        button.wrong.active = button.index === Number(msg.sel_val) && Number(msg.ret) !== 1;
      });
      await new Promise(resolve => setTimeout(resolve, 1000));
      if (Number(msg.bid) !== 0 && root.isValid) await show(msg);
    },
  };
}

// AdventureEvtNpcView: the npc's question (20627: evt_id, id) and its options, the npc of bigbg_45 over bigbg_18
export async function buildNpc(parent: Node, art: AdventureArt, pick: (index: number) => void, close: Close) {
  const { root, byName } = await popup(parent, "evt_npc_view", close);
  const body = byName.get("root")!, list = byName.get("item_bg")!;
  dungeonText(byName.get("title_label")!, "对话", 120);
  void adventureImage(byName.get("bg")!, "bg/bigbg_18.webp", false);
  const role = byName.get("role_bg")!;
  role.setPosition(role.position.x, role.position.y - 20, 0);
  void adventureImage(role, "bg/bigbg_45.webp");
  const words = paragraph(body, "npc_desc", "", 360, 680, 610);
  return {
    root,
    update(msg: Msg) {
      const options = (art.npc[String(msg.evt_id)]?.[Number(msg.id) - 1] ?? []).slice().sort((a, b) => a.num - b.num);
      words.string = options[0]?.lable_desc ?? "";
      list.removeAllChildren();
      options.forEach((option: AdventureNpcOption, i: number) => {
        const button = optionButton(list, `npc_option_${i + 1}`, sizeOf(list).width / 2, 230 - 92 * i, 604, 87, () => pick(i + 1));
        uiLabel(button, "label", option.msg, 0, 0, 560, 40, 26, INK);
      });
    },
  };
}

// AdventureEvtOtherNpcWindow: 神秘事件, the event's model and words, then its options with what they cost
export async function buildOtherNpc(parent: Node, art: AdventureArt, event: AdventureEvent, pick: (index: number) => void, close: Close) {
  const { root, byName } = await popup(parent, "evt_other_npc_view", close);
  const body = byName.get("container")!, list = byName.get("item_bg")!;
  dungeonText(byName.get("title_label")!, "神秘事件", 160);
  byName.get("boss_icon_0")!.active = !event.effect_str;
  const model = adventureSpine(body, event.effect_str, "action", 0, 0);
  if (model) { place(model, 353, 433); model.setScale(1.5, 1.5, 1); }
  const words = paragraph(body, "other_npc_desc", event.desc, 338, 320, 610, 24);
  const items = await loadInventoryArt();
  return {
    root,
    update(msg: Msg) {
      const options = (art.npc[String(msg.evt_id)]?.[Number(msg.id) - 1] ?? []).slice().sort((a, b) => a.num - b.num);
      if (options[0]) words.string = options[0].lable_desc;
      list.removeAllChildren();
      options.forEach((option, i) => {
        const cost = (option.lose ?? []).map(([bid, num]) => `${itemName(items.items, bid)}${num}`).join("，");
        const button = optionButton(list, `npc_option_${i + 1}`, sizeOf(list).width / 2, 140 - 92 * i, 604, 87, () => pick(i + 1));
        uiLabel(button, "label", cost ? `${option.msg}  (消耗 ${cost})` : option.msg, 0, 0, 560, 40, 24, INK);
      });
    },
  };
}

// AdventureEvtFighterGuessWindow: 请下注 (the stakes of the event's lose) then 请出拳; 20621 tells the result
// AdventureEvtFighterGuessWindow: pick a stake and a hand in either order (tapping a pick again drops it), both start
// dim (setBright(false)) and light up when picked; the guide 请下注 slides next to the hands as 请出拳 once a stake is
// picked. With both picked it sends 20620. The answer types the line out from 0.8 s and closes with the rewards at 3 s.
// The two hands (effect 134 = E50082) are not in the recovered package and stay empty.
const STAKE_FRAMES: [string, string][] = [
  ["adventure_17.png", "adventure_16.png"], ["adventure_19.png", "adventure_18.png"],
  ["adventure_13.png", "adventure_12.png"], ["adventure_15.png", "adventure_14.png"],
];
const HAND_FRAMES: [string, string] = ["adventure_55.png", "adventure_56.png"];
export const GUESS_LINE_DELAY = 800, GUESS_CLOSE_DELAY = 3000;

function setBright(node: Node, [bright, dim]: [string, string], on: boolean) {
  void atlasFrame(ATLAS, on ? bright : dim).then(frame => {
    const sprite = node.isValid ? node.getComponent(Sprite) : null;
    if (sprite) sprite.spriteFrame = frame;
  }, () => {});
}

export async function buildGuess(parent: Node, art: AdventureArt, event: AdventureEvent, play: (bet: number, finger: number) => void, close: Close) {
  const { root, byName } = await popup(parent, "finger_guessing_view", close);
  const body = byName.get("root")!;
  dungeonText(byName.get("window_title_label")!, "猜拳", 120);
  void adventureImage(byName.get("bg")!, "bg/bigbg_21.webp");
  void adventureImage(byName.get("role_bg")!, "bg/bigbg_22.webp");
  const rule = art.const.describe_mora;
  dungeonText(byName.get("desc_label")!, typeof rule === "string" ? rule : "胜利获得2倍奖励,平局获得1倍奖励,失败无奖励", 600);
  const guideBox = byName.get("guide_container")!;
  const home = guideBox.position.clone();
  // the original moves the guide to (123, 425) of the same parent; the layout puts it at (85, 578.39)
  const aside = new Vec3(home.x + 123 - 85, home.y + 425 - 578.39, home.z);
  const guide = byName.get("guide_label")!.getComponent(Label)!;
  guide.overflow = Label.Overflow.NONE; // the layout's 69px box is narrower than 请下注 at 24px
  guide.string = "请下注";
  const slide = (to: Vec3, text: string) => {
    guideBox.active = true;
    Tween.stopAllByTarget(guideBox);
    tween(guideBox).to(0.4, { position: to }).call(() => { guide.string = text; }).start();
  };
  const words = paragraph(body, "guess_desc", event.desc, 240, 880, 340, 24);
  const stakes = event.lose ?? [];
  let bet = 0, finger = 0, sent = false;
  const stakeButtons = [1, 2, 3, 4].map(i => byName.get(`item_button_${i}`)!);
  const handButtons = [1, 2, 3].map(i => byName.get(`Button_${i}`)!);
  const send = () => {
    if (sent || !bet || !finger) return;
    sent = true;
    guideBox.active = false;
    play(bet, finger);
  };
  stakeButtons.forEach((button, index) => {
    const i = index + 1;
    button.active = i <= stakes.length;
    setBright(button, STAKE_FRAMES[index], false);
    const label = button.getChildByName("item_label")?.getComponent(Label);
    if (label && stakes[index]) label.string = moneyText(stakes[index][1]);
    dungeonTap(button, () => {
      if (sent) return;
      if (bet) setBright(stakeButtons[bet - 1], STAKE_FRAMES[bet - 1], false);
      if (bet === i) { bet = 0; slide(home, "请下注"); return; }
      bet = i;
      setBright(button, STAKE_FRAMES[index], true);
      slide(aside, "请出拳");
      send();
    });
  });
  handButtons.forEach((button, index) => {
    const i = index + 1;
    setBright(button, HAND_FRAMES, false);
    dungeonTap(button, () => {
      if (sent) return;
      if (finger) setBright(handButtons[finger - 1], HAND_FRAMES, false);
      if (finger === i) { finger = 0; return; }
      finger = i;
      setBright(button, HAND_FRAMES, true);
      send();
    });
  });
  return {
    root,
    result(msg: Msg) {
      const ret = Number(msg.ret);
      const line = ret === 1 ? "愿赌服输，你赢了" : ret === 0 ? "趁你没输，赶紧回去吧" : "小子，回去练练再来";
      // showStr: one more character every 0.1 s
      setTimeout(() => Array.from(line).forEach((_, n) => setTimeout(() => {
        if (words.isValid) words.string = Array.from(line).slice(0, n + 1).join("");
      }, 100 * (n + 1))), GUESS_LINE_DELAY);
    },
  };
}

// AdventureEvtBoxWindow: the ancient treasure and what it may hold; 打开 spends a key of the floor
export async function buildTreasure(parent: Node, event: AdventureEvent, open: () => void, close: Close) {
  const { root, byName } = await popup(parent, "evt_box_view", close);
  const body = byName.get("root")!;
  dungeonText(byName.get("title_label")!, "远古秘宝", 160);
  dungeonText(byName.get("reward_label")!, "随机奖励预览", 200);
  dungeonText(byName.get("ack_button")!.getChildByName("label")!, "打开", 100);
  const icon = byName.get("boss_icon_0")!;
  const model = event.res_id?.[0]?.[0] === 2 ? adventureSpine(body, event.res_id[0][1], "action", 0, 0) : undefined;
  if (model) { place(model, 360, 870); icon.active = false; }
  paragraph(body, "treasure_desc", event.desc, 360, 750, 600, 24);
  await itemRow(byName.get("item_container")!, (event.box_show_item ?? []).map(([bid, num]) => [bid, num] as [number, number]), 85, 0.8);
  dungeonTap(byName.get("ack_button")!, open);
  return { root };
}

// AdventureEvtShopView: the merchant's goods (20631 type 1) at their price; a bought one is marked
export async function buildMerchant(parent: Node, buy: (id: number) => void, close: Close) {
  const { root, byName } = await popup(parent, "evt_shop_view", close);
  const list = byName.get("item_container")!;
  dungeonText(byName.get("title_label")!, "神秘商人", 160);
  dungeonText(byName.get("desc")!, "限时特贩!珍贵材料不容错过.", 330);
  const items = await loadInventoryArt();
  let last: Msg | undefined;
  const view = {
    root,
    // the summoned merchant's 20633 answers without a new list: mark the good bought
    async mark(id: number) {
      if (!last) return;
      await view.update({ ...last, list: rows(last.list).map(good => Number(good.id) === id ? { ...good, is_buy: 1 } : good) });
    },
    async update(msg: Msg) {
      last = msg;
      list.removeAllChildren();
      const goods = rows(msg.list);
      const pitch = sizeOf(list).width / Math.max(3, goods.length);
      await Promise.all(goods.map(async (good, i) => {
        const x = pitch * (i + 0.5);
        const cell = await rewardCell(list, items, [Number(good.bid), Number(good.num)], x, 160, 0.8);
        const price = Number(good.pay_val), off = Number(good.discount);
        const label = uiLabel(list, `price_${good.id}`, `${Number(good.pay_type) === 3 ? "钻石" : "贝里"} ${moneyText(price)}`, 0, 0, pitch - 8, 30, 22, INK);
        place(label.node, x, 90);
        if (off > 0 && off < 10) { const tag = uiLabel(cell, "discount", `${off}折`, 30, 40, 60, 26, 20, new Color(214, 60, 60)); tag.enableOutline = true; }
        const bought = Number(good.is_buy) === 1;
        const button = optionButton(list, `buy_${good.id}`, x, 40, 120, 54, () => { if (!bought) buy(Number(good.id)); });
        uiLabel(button, "label", bought ? "已购买" : "购买", 0, 0, 110, 32, 24, INK);
      }));
    },
  };
  return view;
}

// AdventureFloorResultWindow: what the floor left behind paid (20606 items_list), one row each
export async function buildFloorResult(parent: Node, msg: Msg, close: Close) {
  const { root, byName } = await dungeonWindow(parent, ADVENTURE_LAYOUT + "floor_result_window", true, close);
  root.active = true;
  const list = byName.get("list_view")!, template = byName.get("item")!;
  template.active = false;
  const items = await loadInventoryArt();
  pairs(msg.items_list).forEach(([bid, num], i) => {
    const row = uiNode(list, `floor_result_${bid}`, 0, 0, 720, 43);
    place(row, 360, sizeOf(list).height - 30 - i * 48);
    uiLabel(row, "item_name", itemName(items.items, bid), -152 + 60, 0, 240, 30, 25, Color.WHITE).horizontalAlign = HorizontalTextAlignment.LEFT;
    uiLabel(row, "item_num", moneyText(num), 144 + 40, 0, 160, 30, 25, new Color(255, 206, 12)).horizontalAlign = HorizontalTextAlignment.LEFT;
  });
  if (!pairs(msg.items_list).length) uiLabel(list, "floor_result_empty", "本层没有获得奖励", 0, 0, 600, 40, 26, Color.WHITE);
  return { root };
}

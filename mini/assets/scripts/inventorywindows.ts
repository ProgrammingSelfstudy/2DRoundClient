import {
  EditBox, Label, Node, Sprite, Vec3, type EventTouch,
} from "cc";
import { atlasFrame } from "./cdn";
import {
  buildGoodsCell, caption, COMMON, inventoryWindow, itemIcon, itemName, leftLabel, picture,
  place, qualityColor, quantityLabel, replaceSprite, setArt, sizeOf, touch, type InventoryArt,
} from "./inventorydialog";
import type { ItemAmount, ItemDetail, Slot } from "./inventorymodel";
import { INK, uiNode, uiScroll } from "./moduleui";

type CountChange = (count: number) => void;
type Back = () => void;

function stepper(minus: Node, plus: Node, max: number, initial: number, update: CountChange) {
  let count = initial;
  function set(next: number) {
    count = Math.min(max, Math.max(1, Math.trunc(next)));
    update(count);
  }
  touch(minus, () => set(count - 1));
  touch(plus, () => set(count + 1));
  return { set, get: () => count };
}

function numberInput(frame: Node, label: Label, controls: ReturnType<typeof stepper>) {
  const { width, height } = sizeOf(frame);
  const n = uiNode(frame, "quantity_input", 0, 0, width, height);
  n.active = false;
  label.node.parent = n;
  sizeOf(label.node).setAnchorPoint(0, 1); // EditBox positions its text from the top left.
  label.overflow = Label.Overflow.SHRINK;
  const input = n.addComponent(EditBox);
  input.textLabel = label;
  input.inputMode = EditBox.InputMode.NUMERIC;
  input.maxLength = 6;
  input.returnType = EditBox.KeyboardReturnType.DONE;
  label.verticalAlign = Label.VerticalAlign.CENTER;
  input.string = String(controls.get());
  n.on(EditBox.EventType.EDITING_DID_ENDED, () => {
    const value = Number(input.string);
    controls.set(Number.isFinite(value) ? value : controls.get());
  });
  n.active = true;
  return input;
}

export async function buildBatchUse(parent: Node, back: Back, assets: InventoryArt, slot: Slot, meta: ItemDetail, max: number, submit: CountChange) {
  const built = await inventoryWindow(parent, "backpack/batchuse_panel_view", back);
  const node = (name: string) => built.byName.get(name)!;
  const cell = await buildGoodsCell(node("main_container"), assets);
  cell.move(116, 384);
  cell.show({ ...slot, quantity: 1 });
  leftLabel(node("item_name"), itemName(assets.items, slot.base_id), 375).color = qualityColor(assets.items[slot.base_id]?.[3] ?? 0);
  leftLabel(node("item_own"), `拥有 ${slot.quantity} 个`, 375);
  const reward = meta.gift_rand ? undefined : meta.rewards[0];
  const note = meta.use_name ? `使用后获得 ${meta.use_name}`
    : meta.gift_rand ? `每份随机获得 ${meta.gift_rand} 项奖励`
      : reward ? `使用后可获得${itemName(assets.items, reward.bid)}：` : "";
  node("extend_container").active = !!note;
  leftLabel(node("use_item_title"), note, 316);

  const slider = node("slider");
  const { width, height } = sizeOf(slider);
  // Panel_8 is the original visible track. The APK lacks the Slider's default
  // editor texture, so the CSB panel and the two common.plist slider frames supply the art.
  const bar = picture(slider, "slider_progress", 18 + 227 / 2, height / 2, 227, 33);
  bar.type = Sprite.Type.FILLED;
  bar.fillType = Sprite.FillType.HORIZONTAL;
  bar.fillStart = 0;
  const knob = picture(slider, "slider_thumb", width / 2, height / 2, 36, 44);
  knob.type = Sprite.Type.SLICED;
  await Promise.all([setArt(bar, COMMON, "common_1047"), setArt(knob, COMMON, "common_1046", [11, 11, 35, 28])]);
  const countText = leftLabel(node("value"), "", 175);
  const effect = leftLabel(node("use_effect"), "", 180);
  const controls = stepper(node("sub_btn"), node("add_btn"), max, 1, count => {
    countText.string = String(count);
    effect.string = meta.use_name ? `×${count}` : reward ? String(reward.num * count) : "";
    const fraction = max <= 1 ? 0 : (count - 1) / (max - 1);
    bar.fillRange = fraction;
    place(knob.node, 18 + 227 * fraction, height / 2);
  });
  const drag = (event: EventTouch) => {
    const p = event.getUILocation();
    const x = sizeOf(slider).convertToNodeSpaceAR(new Vec3(p.x, p.y, 0)).x;
    controls.set(1 + Math.round((x - 18) * (max - 1) / 227));
  };
  slider.on(Node.EventType.TOUCH_START, drag);
  slider.on(Node.EventType.TOUCH_MOVE, drag);
  touch(node("max_btn"), () => controls.set(max));
  touch(node("use_btn"), () => submit(controls.get()));
  controls.set(1);
}

export async function buildQuantityWindow(parent: Node, back: Back, assets: InventoryArt, slot: Slot, max: number,
  kind: "sell" | "compose", submit: CountChange) {
  const sell = kind === "sell";
  const built = await inventoryWindow(parent, sell ? "backpack/item_sell_panel" : "tips/comp_choose_tips", back);
  const node = (name: string) => built.byName.get(name)!;
  const panel = node("main_panel");
  const cell = await buildGoodsCell(panel, assets);
  cell.move(sizeOf(panel).width / 2, sell ? 276 : 279);
  cell.show({ ...slot, quantity: 1 });
  const name = node("text_name").getComponent(Label)!;
  name.string = itemName(assets.items, slot.base_id);
  name.color = qualityColor(assets.items[slot.base_id]?.[3] ?? 0);
  const button = node("btn_comp");
  caption(button, sell ? "出售" : "合成");

  let frame: Node;
  let value: Label | undefined, perItem = 0;
  if (sell) {
    frame = node("Image_2");
    node("sell_tips").active = false;
    const cost = node("cost_bg_2014");
    const gain = assets.art.values[slot.base_id]?.[0];
    cost.active = !!gain;
    if (gain) {
      perItem = gain[1];
      const image = picture(cost, "sale_currency", 43, sizeOf(cost).height / 2, 32, 32);
      await replaceSprite(image.node, itemIcon(assets.items, gain[0]));
      value = quantityLabel(cost, "", 142, sizeOf(cost).height / 2, 142);
    }
  } else {
    const art = picture(node("comp_node"), "quantity_background", 0, 0, 194, 41);
    frame = art.node;
    art.type = Sprite.Type.SLICED;
    await setArt(art, COMMON, "common_1021", [9, 10, 14, 28]);
  }

  let input: EditBox;
  const controls = stepper(node("btn_redu"), node("btn_add"), max, sell ? max : 1, count => {
    input.string = String(count);
    if (value) value.string = String(count * perItem);
  });
  input = numberInput(frame, node("comp_num").getComponent(Label)!, controls);
  touch(button, () => submit(controls.get()));
  controls.set(controls.get());
}

export async function buildItemCompose(parent: Node, back: Back, assets: InventoryArt, meta: ItemDetail,
  owned: (bid: number) => number, compose: CountChange) {
  const built = await inventoryWindow(parent, "backpack/backpack_compose_window", back);
  const node = (name: string) => built.byName.get(name)!;
  node("title").getComponent(Label)!.string = "物品合成";
  const panel = node("main_panel");
  quantityLabel(panel, meta.compose_name, 338, 744, 490, 26, INK);
  const sites = [[338, 650], [538, 480], [338, 310], [138, 480]];
  await Promise.all(sites.map(async ([x, y], i) => {
    const cost = meta.cost[i];
    const cell = await buildGoodsCell(panel, assets);
    cell.move(x, y);
    if (cost) cell.show({ base_id: cost.bid, quantity: owned(cost.bid) }, { need: cost.num });
  }));
  const result = await buildGoodsCell(panel, assets);
  result.move(338, 480);
  result.show({ base_id: meta.compose_id, quantity: 1 });
  // H5 sends the complete material list in 10560. No separate currency fee is due.
  node("cost_bg").active = false;
  caption(node("compose_btn"), "合成");
  touch(node("compose_btn"), () => compose(1));
  caption(node("fast_compose_btn"), "一键合成");
  touch(node("fast_compose_btn"), () => compose(0));
}

export async function buildSellFilters(parent: Node, back: Back, submit: (qualities: readonly boolean[], stars: readonly boolean[]) => void) {
  const built = await inventoryWindow(parent, "backpack/backpack_sell_equip", back);
  const node = (name: string) => built.byName.get(name)!;
  const quality = [true, false, false, false, false], stars = [true, true, false, false, false, false];
  const [unchecked, checked] = await Promise.all(["common_1044.png", "common_1043.png"].map(name => atlasFrame(COMMON, name)));
  function box(n: Node, tap: () => void) {
    const frame = n.addComponent(Sprite);
    frame.sizeMode = Sprite.SizeMode.CUSTOM;
    frame.spriteFrame = unchecked;
    const mark = picture(n, "checked", 23.5, 23.5);
    mark.spriteFrame = checked;
    touch(n, tap);
    touch(n.getChildByName("name")!, tap);
    return mark.node;
  }
  const all = box(node("btn_all"), () => {
    const next = !all.active;
    quality.fill(next); stars.fill(next);
    draw();
  });
  const qualityMarks = quality.map((_, i) => box(node(`btn_quality_${i + 1}`), () => {
    quality[i] = !quality[i];
    if (quality[i] && i < 3) stars.fill(true, 0, i < 2 ? 2 : 3);
    draw();
  }));
  const starMarks = stars.map((_, i) => box(node(`btn_star_${i + 1}`), () => { stars[i] = !stars[i]; draw(); }));
  function draw() {
    qualityMarks.forEach((n, i) => { n.active = quality[i]; });
    starMarks.forEach((n, i) => { n.active = stars[i]; });
    all.active = quality.every(Boolean) && stars.every(Boolean);
  }
  draw();
  touch(node("cancel_btn"), back);
  touch(node("confirm_btn"), () => submit(quality, stars));
}

export async function buildSaleConfirmation(parent: Node, back: Back, assets: InventoryArt, rewards: ItemAmount[],
  equipment: boolean, quantity: number, premium: boolean, confirm: () => void) {
  const built = await inventoryWindow(parent, equipment ? "backpack/backpack_sell_confirm_window" : "backpack/backpack_sell_window", back);
  const node = (name: string) => built.byName.get(name)!;
  const button = node("confirm_btn");
  touch(node("cancel_btn"), back);
  if (equipment) {
    const viewport = node("item_scrollview");
    const list = uiScroll(viewport);
    const cols = Math.min(5, rewards.length);
    await Promise.all(rewards.map(async ({ bid, num }, i) => {
      const cell = await buildGoodsCell(list.content, assets);
      cell.move(300 - (cols - 1) * 59.5 + i % cols * 119, -65 - Math.floor(i / cols) * 128);
      cell.show({ base_id: bid, quantity: num }, { count: true });
    }));
    list.resize(Math.ceil(rewards.length / cols) * 128);
    node("sell_title").getComponent(Label)!.string = `本次出售包含${quantity}件装备，可获得如下奖励：`;
    node("sell_desc").active = premium;
  } else {
    caption(node("cancel_btn"), "取消");
    const sample = node("cell_resoult");
    sample.active = false;
    const container = sample.parent!;
    await Promise.all(rewards.map(async ({ bid, num }, i) => {
      const panel = picture(container, "sale_gain", 97 + (i % 3) * 161, 205 - Math.floor(i / 3) * 37, 137, 33);
      panel.type = Sprite.Type.SLICED;
      await setArt(panel, COMMON, "common_90003", [13, 10, 3, 10]);
      const icon = picture(panel.node, "item_img", 22, 16.5, 36, 36);
      await replaceSprite(icon.node, itemIcon(assets.items, bid));
      quantityLabel(panel.node, String(num), 81, 17, 100);
    }));
  }
  let seconds = premium ? 3 : 0;
  if (seconds) {
    caption(button, `出售(${seconds})`);
    const timer = setInterval(() => {
      if (--seconds === 0 || !button.isValid) clearInterval(timer);
      if (button.isValid) caption(button, seconds ? `出售(${seconds})` : "出售");
    }, 1000);
    built.root.once(Node.EventType.NODE_DESTROYED, () => clearInterval(timer));
  }
  touch(button, () => { if (!seconds) confirm(); });
}

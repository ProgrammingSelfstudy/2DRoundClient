import { Color, HorizontalTextAlignment, Label, Node, Sprite, UITransform, screen, sp, view } from "cc";
import { hasFile, loadJson, spriteFrame } from "./cdn";
import { H, W } from "./design";
import { WHITE, uiImage, uiItem, uiLabel, uiNode } from "./moduleui";
import { playSpine, setModel, spineData } from "./spine";
import { buildLayout, opaqueBase, type LNode } from "./ui";

export const TOWER_ATLAS = "ui/startower/startower.json";
export const COMMON_ATLAS = "ui/common/common.json";
export const TOWER_DATA = "tables/star_tower_ui.json";
export const towerLayout = (name: string) => `layouts/startower/star_tower_${name}.json`;

export type TowerAward = [id: number, count: number];
type TowerModel = [body: string, scale: number, head: string];
export interface TowerFloor {
  name: string;
  power: number;
  award: TowerAward[];
  first: TowerAward[];
  preview: TowerAward[];
  model: TowerModel;
}
export interface TowerMilestone { id: number; tower: number; award: TowerAward[] }
export interface TowerConfig {
  level: number;
  free: number;
  reset: number;
  map: number;
  floors: TowerFloor[];
  milestones: TowerMilestone[];
  prices: number[];
  vipBuys: number[];
  units: Record<string, [string, number]>;
  unitHeads: Record<string, [head: number, star: number]>;
}
export interface TowerState {
  cleared: number;
  count: number;
  bought: number;
  buysLeft: number;
  price: number;
  canClaim: boolean;
}

// BaseRole uses the unit group's own model. Recycled floor cells keep one pose and discard late loads from a previous floor.
export function towerModel(parent: Node, x: number, y: number, size: number) {
  const holder = uiNode(parent, "unit_model", x, y, 0, 0);
  const skeleton = holder.addComponent(sp.Skeleton);
  let revision = 0;
  return async ([model, scale, head]: TowerModel) => {
    const mine = ++revision;
    skeleton.enabled = false;
    holder.getChildByName("unit_head")?.destroy();
    holder.setScale(size * scale / 1000, size * scale / 1000, 1);
    const kind = model.startsWith("E") || model.startsWith("e_") ? "fx" : "hero";
    for (const action of ["show", "stand2", "action"]) {
      const base = `spine/${kind}/${model}/${action}`;
      if (!hasFile(`${base}.json`) || !hasFile(`${base}.atlas`)) continue;
      try {
        const data = await spineData(base);
        if (!holder.isValid || mine !== revision) return;
        setModel(skeleton, data);
        const pose = ["show", "stand2", "stand", "idle"].find(name => skeleton.findAnimation(name));
        if (!pose) continue;
        skeleton.enabled = true;
        playSpine(skeleton, pose, true);
        return;
      } catch {
        // A release may have a standing animation in a different action file.
      }
    }
    const icon = [`icons/head/${head}.webp`, `icons/head/b${head}.webp`].find(hasFile);
    if (!icon) return;
    const frame = await spriteFrame(icon).catch(() => null);
    if (!frame || !holder.isValid || mine !== revision) return;
    const fallback = uiNode(holder, "unit_head", 0, 72, 126, 126).addComponent(Sprite);
    fallback.sizeMode = Sprite.SizeMode.CUSTOM;
    fallback.spriteFrame = frame;
  };
}

export function towerText(node: Node, text: string, width?: number, size?: number) {
  const label = node.getComponent(Label) ?? node.getChildByName("text")!.getComponent(Label)!;
  label.string = text;
  if (width) label.node.getComponent(UITransform)!.width = width;
  if (size) { label.fontSize = size; label.lineHeight = size + 4; }
  return label;
}

interface PageActions {
  close(): void;
  rules(): void;
  buy(): void;
  awards(): void;
  rank(): void;
  floor(number: number): void;
}

export async function buildTowerPage(parent: Node, config: TowerConfig, actions: PageActions) {
  const [pageLayout, itemLayout, stone] = await Promise.all([
    loadJson<LNode>(towerLayout("window")), loadJson<LNode>(towerLayout("item")), spriteFrame("bg/bigbg_36.webp"),
  ]);
  const { root, byName } = await buildLayout(pageLayout, parent, { panelImages: true });
  root.name = "star_tower_page";
  root.setPosition(-W / 2, -H / 2, 0);
  root.active = false;
  opaqueBase(root, W, H);
  const get = (name: string) => byName.get(name)!;
  const main = get("main_container"), container = get("container"), footer = get("black_bg");
  main.getChildByName("bg")!.active = false;
  const backdrop = uiNode(container, "stone_walls", 0, 0, W, H);
  const bg = backdrop.addComponent(Sprite);
  bg.sizeMode = Sprite.SizeMode.CUSTOM;
  bg.spriteFrame = stone;

  const top = get("top_panel"), rank = get("rank_container");
  towerText(top.getChildByName("title")!, "海底监狱", 250, 30);
  towerText(get("rank_desc_label"), "排行前三", 190, 22);
  const award = get("award_btn");
  towerText(award.getChildByName("label")!, "奖励", 83, 22);
  towerText(footer.getChildByName("rank_btn")!.getChildByName("label")!, "排行", 83, 22);
  const counts = get("buy_panel"), bought = uiLabel(footer, "buy_remaining", "", 206, 128, 290, 32, 20, WHITE);
  towerText(counts.getChildByName("key")!, "剩余挑战次数：", 180, 24).horizontalAlign = HorizontalTextAlignment.RIGHT;
  const count = towerText(counts.getChildByName("label")!, "", 70, 24);
  const red = await uiImage(award, "claim_available", COMMON_ATLAS, "common_1102.png", 28, 26, 23, 23);
  red.active = false;

  const rankRows = await Promise.all([0, 1, 2].map(async i => {
    const y = -39 - i * 40;
    const holder = uiNode(rank, `position_${i + 1}`, 0, y, 0, 0);
    await uiImage(holder, "medal", COMMON_ATLAS, `common_300${i + 1}.png`, 29, 0, 29, 35);
    const color = new Color(137, 237, 255, 255);
    const name = uiLabel(holder, "name", "", 117, 0, 125, 30, 20, color);
    name.horizontalAlign = HorizontalTextAlignment.LEFT;
    const floor = uiLabel(holder, "floor", "", 219, 0, 76, 30, 20, color);
    holder.active = false;
    return { holder, name, floor };
  }));

  let current: TowerState;
  let first = 1;
  const floors = await Promise.all([0, 1].map(async index => {
    const item = await buildLayout(itemLayout, container, { hide: ["dianmond", "floorAward"] });
    item.root.setPosition(-W / 2 + index * 360, -H / 2 + 340, 0);
    const node = (name: string) => item.byName.get(name)!;
    const showModel = towerModel(node("people_node"), 20, -20, 0.57);
    const label = towerText(node("name"), "", 120, 24);
    const sweep = towerText(node("textCount"), "", 204, 24);
    const tap = uiNode(item.root, "floor_hit", 188, 345, 340, 398);
    tap.on(Node.EventType.TOUCH_END, () => actions.floor(first + index));
    const promise = node("floorAward");
    let last = 0;
    return (n: number) => {
      const floor = config.floors[n - 1];
      const locked = n > current.cleared + 1;
      const isNext = n === current.cleared + 1;
      const isLast = n === current.cleared;
      label.string = floor.name;
      node("lock").active = locked;
      node("select_bg").active = node("Image_4").active = isNext;
      node("pass_icon").active = n < current.cleared || isLast && !current.count && !current.price;
      node("countBG").active = isLast && Boolean(current.count || current.price);
      node("dianmond").active = isLast && !current.count && !!current.price;
      sweep.string = current.count ? `可扫荡${current.count}次` : `   ${current.price}扫荡`;
      const reward = floor.preview[0];
      promise.active = locked && n <= current.cleared + 6 && !!reward;
      if (last === n) return;
      last = n;
      void showModel(floor.model);
      for (const child of promise.children.slice()) if (child.name === "preview_reward") child.destroy();
      if (reward) {
        const slot = uiNode(promise, "preview_reward", 10, 7, 0, 0);
        slot.setSiblingIndex(0);
        void uiItem(slot, reward[0], reward[1], 0, 0, 0.6).catch(() => {});
      }
    };
  }));

  const left = get("left"), right = get("right");
  right.angle = 180; // common_1041 points left in the atlas
  const draw = () => {
    floors.forEach((set, i) => set(first + i));
    left.active = first > 1;
    right.active = first < config.floors.length - 1;
  };
  const move = (n: number) => {
    first = Math.max(1, Math.min(config.floors.length - 1, n));
    draw();
  };
  left.on(Node.EventType.TOUCH_END, () => move(first - 1));
  right.on(Node.EventType.TOUCH_END, () => move(first + 1));
  top.getChildByName("btnRule")!.on(Node.EventType.TOUCH_END, actions.rules);
  footer.getChildByName("close_btn")!.on(Node.EventType.TOUCH_END, actions.close);
  counts.getChildByName("add_btn")!.on(Node.EventType.TOUCH_END, actions.buy);
  award.on(Node.EventType.TOUCH_END, actions.awards);
  footer.getChildByName("rank_btn")!.on(Node.EventType.TOUCH_END, actions.rank);
  rank.getChildByName("rank_btn")!.on(Node.EventType.TOUCH_END, actions.rank);

  const resize = () => {
    const extra = Math.max(0, (view.getVisibleSize().height - H) / 2);
    top.setPosition(0, 522 + extra);
    rank.setPosition(-360, 422 + extra);
    footer.setPosition(0, -H / 2 - extra);
    main.getChildByName("bg_1")!.setPosition(-172.77, -538.93 - extra);
    main.getChildByName("bg_2")!.setPosition(173.07, -539.33 - extra);
    backdrop.getComponent(UITransform)!.height = H + 2 * extra;
  };
  resize();
  screen.on("window-resize", resize);
  root.once(Node.EventType.NODE_DESTROYED, () => screen.off("window-resize", resize));

  return {
    root,
    show(on: boolean) { root.active = on; },
    set(state: TowerState, focus = false) {
      current = state;
      count.string = `${state.count}/${config.free}`;
      bought.string = `（剩余购买次数：${state.buysLeft}）`;
      red.active = state.canClaim;
      if (focus) move(state.cleared || 1);
      else draw();
    },
    focus(floor: number) { move(floor - 1); },
    setRank(rows: { name: string; tower: number }[]) {
      rankRows.forEach(({ holder, name, floor }, i) => {
        const row = rows[i];
        holder.active = !!row;
        if (row) { name.string = row.name; floor.string = `${row.tower}层`; }
      });
    },
  };
}

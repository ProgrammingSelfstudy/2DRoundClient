import { BlockInputEvents, Color, EventMouse, Graphics, Node, Sprite, SpriteFrame, UITransform, Vec3, screen, tween, view } from "cc";
import { spriteFrame } from "./cdn";
import { H, W } from "./design";
import { uiLabel, uiNode, uiScroll } from "./moduleui";
import type { TowerConfig, TowerState } from "./startowerpage";

export const STAGE_FLOORS = 10;
export const STAGE_STAMINA = 15;

interface PageActions {
  close(): void;
  rules(): void;
  buy(): void;
  awards(): void;
  rank(): void;
  floor(n: number): void;
  challenge(n: number): void;
}

const navy = new Color(14, 43, 70), ink = new Color(16, 35, 56), cream = new Color(255, 246, 216);
const gold = new Color(255, 187, 60), honey = new Color(216, 137, 39), amberInk = new Color(79, 43, 18);
const blue = new Color(41, 101, 136), slate = new Color(68, 88, 110), mint = new Color(143, 235, 186);
const FIRST_DEEP = 1160, DEEP_STRIDE = 1094, ART_WIDTH = 900;
const surfaceDoors = [{ x: 573, depth: 299 }, { x: 532, depth: 559 }, { x: 485, depth: 866 }];
const deepDoors = [180, 557, 963];

function door(n: number) {
  if (n <= 3) return surfaceDoors[n - 1];
  const index = n - 4;
  return { x: 525, depth: FIRST_DEEP + Math.floor(index / 3) * DEEP_STRIDE + deepDoors[index % 3] };
}

function sprite(parent: Node, name: string, frame: SpriteFrame, x: number, y: number, w: number, h: number) {
  const node = uiNode(parent, name, x, y, w, h);
  const s = node.addComponent(Sprite);
  s.sizeMode = Sprite.SizeMode.CUSTOM;
  s.spriteFrame = frame;
  return node;
}

function plate(node: Node, width: number, height: number, radius: number, fill = navy, border = ink) {
  const g = node.addComponent(Graphics);
  g.lineWidth = 3;
  g.fillColor = fill;
  g.strokeColor = border;
  g.roundRect(-width / 2, -height / 2, width, height, radius);
  g.fill(); g.stroke();
  return g;
}

function text(parent: Node, name: string, caption: string, x: number, y: number, w: number, h: number, size: number, color = cream) {
  const l = uiLabel(parent, name, caption, x, y, w, h, size, color);
  l.isBold = true;
  l.enableWrapText = false;
  return l;
}

function flag(g: Graphics, current: boolean, passed: boolean) {
  g.clear();
  g.lineWidth = 3;
  g.strokeColor = ink;
  g.fillColor = current ? gold : passed ? blue : slate;
  g.moveTo(-77, 21); g.quadraticCurveTo(-36, 16, 8, 22);
  g.lineTo(77, 28); g.lineTo(66, 5); g.lineTo(75, -16);
  g.quadraticCurveTo(24, -19, -6, -18); g.lineTo(-77, -23); g.close();
  g.fill(); g.stroke();
  g.fillColor = honey; g.roundRect(-82, -33, 6, 64, 3); g.fill();
  g.fillColor = cream; g.circle(-79, 32, 4); g.fill();
  if (current) return;
  if (passed) {
    g.strokeColor = mint; g.lineWidth = 5;
    g.moveTo(39, 0); g.lineTo(45, -6); g.lineTo(57, 9); g.stroke();
  } else {
    g.strokeColor = cream; g.lineWidth = 3;
    g.moveTo(41, 1); g.lineTo(41, 6); g.bezierCurveTo(41, 17, 54, 17, 54, 6); g.lineTo(54, 1); g.stroke();
    g.fillColor = cream; g.roundRect(38, -8, 19, 13, 3); g.fill();
  }
}

export async function buildTowerPage(parent: Node, config: TowerConfig, actions: PageActions) {
  const [exterior, depths, submarine] = await Promise.all(["exterior", "depths", "submarine"].map(
    name => spriteFrame(`ui/startower/${name}.webp`)));
  const total = config.floors.length;
  const root = uiNode(parent, "star_tower_page", 0, 0, W, H);
  root.active = false;
  root.addComponent(BlockInputEvents);
  const viewport = uiNode(root, "prison_map", 0, 0, W, H);
  const scroll = uiScroll(viewport);
  const world = uiNode(scroll.content, "exterior_art", 0, 0, 0, 0);
  const surface = sprite(world, "surface", exterior, 325, -641, ART_WIDTH, 1282);
  const tiles: Node[] = [];
  const markers = uiNode(scroll.content, "gates", 0, 0, 0, 0);
  const lamp = uiNode(markers, "active_lantern", 0, 0, 0, 0);
  const light = lamp.addComponent(Graphics);
  for (let r = 48; r >= 12; r -= 6) {
    light.fillColor = new Color(255, 183, 53, 12);
    light.ellipse(0, 0, r, r * .92); light.fill();
  }
  light.fillColor = new Color(255, 220, 131);
  light.roundRect(-5, -7, 10, 15, 3); light.fill();
  const boat = uiNode(markers, "submarine", 0, 0, 0, 0);
  const hull = sprite(boat, "hull", submarine, 0, 0, 206, 160);
  if (typeof matchMedia !== "function" || !matchMedia("(prefers-reduced-motion: reduce)").matches) {
    tween(hull).repeatForever(tween().by(1.8, { position: new Vec3(0, 4) }, { easing: "sineInOut" })
      .by(1.8, { position: new Vec3(0, -4) }, { easing: "sineInOut" })).start();
  }

  const header = uiNode(root, "navigation", 0, 0, W, 140);
  const back = uiNode(header, "back", -319, -37, 65, 64);
  const arrow = plate(back, 59, 52, 17);
  arrow.strokeColor = cream; arrow.lineWidth = 6;
  arrow.moveTo(11, 0); arrow.lineTo(-11, 0); arrow.lineTo(-2, 9); arrow.moveTo(-11, 0); arrow.lineTo(-2, -9); arrow.stroke();
  back.on(Node.EventType.TOUCH_END, actions.close);
  const title = uiNode(header, "prison_title", -185, -37, 188, 56);
  plate(title, 186, 53, 10);
  text(title, "title", "海底监狱", 0, 1, 178, 51, 36);

  const stage = uiNode(header, "stage_rules", -182, -99, 325, 52);
  plate(stage, 319, 44, 14);
  const stageTitle = text(stage, "stage", "", 0, 0, 298, 41, 21);
  stage.on(Node.EventType.TOUCH_END, actions.rules);
  const tank = uiNode(header, "stamina_panel", 254, -37, 188, 62);
  const drumstick = plate(tank, 180, 52, 24);
  drumstick.lineWidth = 5; drumstick.strokeColor = cream;
  drumstick.moveTo(-66, -9); drumstick.lineTo(-48, 8); drumstick.stroke();
  drumstick.fillColor = cream; drumstick.circle(-67, -10, 4); drumstick.fill();
  drumstick.fillColor = new Color(189, 101, 44); drumstick.strokeColor = amberInk; drumstick.lineWidth = 2;
  drumstick.ellipse(-54, 3, 12, 10); drumstick.fill(); drumstick.stroke();
  const balance = text(tank, "stamina", "", 4, 0, 102, 48, 26);
  text(tank, "buy", "+", 66, 0, 34, 43, 29, gold);
  tank.on(Node.EventType.TOUCH_END, actions.buy);

  const footer = uiNode(root, "actions", 0, 0, W, 112);
  const fight = uiNode(footer, "challenge", 0, 0, 306, 92);
  const primary = plate(fight, 306, 90, 31, honey, amberInk);
  primary.fillColor = gold; primary.roundRect(-149, -39, 298, 80, 28); primary.fill();
  primary.strokeColor = new Color(255, 225, 141); primary.lineWidth = 3;
  primary.moveTo(-125, 27); primary.quadraticCurveTo(-119, 36, -101, 36); primary.lineTo(98, 36); primary.stroke();
  const action = text(fight, "action_title", "挑战", 0, 13, 250, 49, 36, amberInk);
  const cost = text(fight, "action_cost", "", 0, -21, 277, 29, 21, amberInk);
  const awards = uiNode(footer, "awards", -255, -2, 102, 59);
  plate(awards, 100, 52, 17); text(awards, "label", "奖励", 0, 0, 96, 46, 24);
  const dot = uiNode(awards, "claim_available", 44, 22, 12, 12);
  const pip = dot.addComponent(Graphics); pip.fillColor = gold; pip.circle(0, 0, 6); pip.fill();
  awards.on(Node.EventType.TOUCH_END, actions.awards);
  const rank = uiNode(footer, "rank", 255, -2, 102, 59);
  plate(rank, 100, 52, 17); text(rank, "label", "排行", 0, 0, 96, 46, 24);
  rank.on(Node.EventType.TOUCH_END, actions.rank);

  let state: TowerState | undefined;
  let height = H;
  const frontier = () => Math.min(total, (state?.cleared ?? 0) + 1);
  fight.on(Node.EventType.TOUCH_END, () => { if (state) actions.challenge(frontier()); });
  function gateRow() {
    const node = uiNode(markers, "gate", 0, 0, 320, 148);
    const pennant = uiNode(node, "pennant", 0, 0, 166, 67);
    const paint = pennant.addComponent(Graphics);
    const label = text(pennant, "floor", "", 0, 1, 118, 44, 26);
    const prize = uiNode(pennant, "stage_prize", 0, -45, 169, 35);
    plate(prize, 169, 34, 11);
    const caption = text(prize, "stage_reward", "", 0, 0, 162, 32, 18, cream);
    let number = 0, lastState = "";
    node.on(Node.EventType.TOUCH_END, () => { if (number && scroll.moved() < 14) actions.floor(number); });
    return (n: number) => {
      node.active = !!state && n <= total;
      if (!node.active || !state) return;
      const { x, depth } = door(n);
      const current = n === frontier(), passed = n <= state.cleared;
      const key = `${n}-${current}-${passed}`;
      if (key === lastState) return;
      number = n; lastState = key;
      node.name = `gate_${n}`;
      node.setPosition(x, -depth);
      pennant.setPosition(615 - x, 32);
      flag(paint, current, passed);
      label.string = `第${n}层`;
      label.color = current ? amberInk : cream;
      label.node.setPosition(current ? -1 : -15, 1);
      prize.active = n % STAGE_FLOORS === 0;
      caption.string = passed ? "阶段已通关" : `首通 +${STAGE_STAMINA} 体力`;
    };
  }
  const rows: ReturnType<typeof gateRow>[] = [];
  function firstAt(depth: number) {
    let lo = 1, hi = total;
    while (lo < hi) {
      const mid = Math.floor((lo + hi) / 2);
      if (door(mid).depth < depth) lo = mid + 1;
      else hi = mid;
    }
    return lo;
  }
  function draw() {
    if (!state) return;
    const top = scroll.offset();
    surface.active = top < 1282;
    const tile = Math.max(0, Math.floor((top - FIRST_DEEP - 85) / DEEP_STRIDE));
    tiles.forEach((node, i) => {
      const start = FIRST_DEEP + (tile + i) * DEEP_STRIDE;
      node.active = start <= top + height && start + 1179 >= top;
      if (node.active) node.setPosition(325, -start - 1179 / 2);
    });
    const first = firstAt(top - 155);
    rows.forEach((set, i) => set(first + i));
    const here = door(frontier());
    boat.active = Math.abs(here.depth - top - height / 2) < height / 2 + 160;
    boat.setPosition(here.x - 168, -here.depth - 17);
    lamp.active = boat.active;
    lamp.setPosition(here.x - (frontier() <= 3 ? 86 : 118), -here.depth + (frontier() <= 3 ? 31 : 19));
    const stageNumber = Math.ceil(firstAt(top + height * 0.49 - 150) / STAGE_FLOORS);
    stageTitle.string = `第${stageNumber}阶段  ·  ${(stageNumber - 1) * STAGE_FLOORS + 1}–${Math.min(total, stageNumber * STAGE_FLOORS)}层`;
  }
  const focus = (n: number) => {
    scroll.scrollTo(door(Math.max(1, Math.min(total, n))).depth - height * .49);
    draw();
  };
  const resize = () => {
    height = Math.max(H, view.getVisibleSize().height);
    root.getComponent(UITransform)!.setContentSize(W, height);
    viewport.getComponent(UITransform)!.setContentSize(W, height);
    header.setPosition(0, height / 2 - 13);
    footer.setPosition(0, -height / 2 + 73);
    while (tiles.length < Math.ceil(height / DEEP_STRIDE) + 2) {
      tiles.push(sprite(world, "deep_exterior", depths, 0, 0, ART_WIDTH, 1179));
    }
    while (rows.length < Math.ceil(height / 250) + 3) rows.push(gateRow());
    scroll.resize(door(total).depth + height * .49);
    draw();
  };
  resize();
  scroll.content.on(Node.EventType.TRANSFORM_CHANGED, draw);
  viewport.on(Node.EventType.MOUSE_WHEEL, (e: EventMouse) => scroll.scrollTo(scroll.offset() - e.getScrollY()));
  screen.on("window-resize", resize);
  root.once(Node.EventType.NODE_DESTROYED, () => screen.off("window-resize", resize));
  return {
    root, focus,
    show(on: boolean) { root.active = on; },
    set(value: TowerState, center = false) {
      state = value;
      balance.string = `体力 ${value.stamina}`;
      dot.active = value.canClaim;
      action.string = value.cleared >= total ? "再次挑战" : "挑战";
      cost.string = `第${frontier()}层 · 消耗1体力`;
      if (center) focus(frontier());
      else draw();
    },
  };
}

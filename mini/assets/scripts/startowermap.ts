import { EventMouse, EventTouch, HorizontalTextAlignment, Node, Sprite, UITransform, screen, view } from "cc";
import { loadJson, spriteFrame } from "./cdn";
import { H, W } from "./design";
import { WHITE, uiButton, uiImage, uiItem, uiLabel, uiNode } from "./moduleui";
import { buildLayout, opaqueBase, type LNode } from "./ui";
import { COMMON_ATLAS, towerLayout, towerModel, towerText, type TowerConfig, type TowerState } from "./startowerpage";

export const STAGE_FLOORS = 10;
export const STAGE_STAMINA = 15;

interface PageActions {
  close(): void;
  rules(): void;
  buy(): void;
  awards(): void;
  rank(): void;
  floor(number: number): void;
  challenge(number: number): void;
}

export async function buildTowerPage(parent: Node, config: TowerConfig, actions: PageActions) {
  const [pageLayout, floorLayout, wall] = await Promise.all([
    loadJson<LNode>(towerLayout("window")), loadJson<LNode>(towerLayout("item")), spriteFrame("bg/bigbg_36.webp"),
  ]);
  const { root, byName } = await buildLayout(pageLayout, parent, { panelImages: true });
  root.name = "star_tower_page";
  root.setPosition(-W / 2, -H / 2);
  root.active = false;
  opaqueBase(root, W, H);

  const get = (name: string) => byName.get(name)!;
  const scene = get("container"), top = get("top_panel"), footer = get("black_bg");
  const main = get("main_container"), purchases = get("buy_panel"), awards = get("award_btn");
  const rank = footer.getChildByName("rank_btn")!;
  get("rank_container").active = false;
  const backdrop = uiNode(scene, "stone_walls", 0, 0, W, H);
  const walls = backdrop.addComponent(Sprite);
  walls.sizeMode = Sprite.SizeMode.CUSTOM;
  walls.spriteFrame = wall;

  towerText(top.getChildByName("title")!, "海底监狱", 250, 30);
  towerText(awards.getChildByName("label")!, "奖励", 83, 22);
  towerText(rank.getChildByName("label")!, "排行", 83, 22);
  towerText(purchases.getChildByName("key")!, "体力", 76, 24).horizontalAlign = HorizontalTextAlignment.RIGHT;
  const stamina = towerText(purchases.getChildByName("label")!, "", 64, 24);
  const buyCount = uiLabel(footer, "buy_remaining", "", 234, 118, 210, 34, 20, WHITE);
  const cost = uiLabel(footer, "action_cost", "", 0, 86, 360, 31, 22, WHITE);
  const red = await uiImage(awards, "claim_available", COMMON_ATLAS, "common_1102.png", 58, 58, 23, 23);

  const total = config.floors.length;
  const lastPage = Math.max(1, total - 1);
  let state: TowerState | undefined;
  let first = 1;
  let dragX = 0, dragY = 0;
  const frontier = () => Math.min(total, (state?.cleared ?? 0) + 1);
  const challenge = await uiButton(footer, "challenge", "挑战", 0, 146, 220, 61, () => {
    if (state && total) actions.challenge(frontier());
  });
  const challengeText = challenge.getChildByName("label")!;

  const floors = await Promise.all([0, 1].map(async index => {
    const item = await buildLayout(floorLayout, scene, { hide: ["dianmond"] });
    item.root.setPosition(-W / 2 + index * W / 2, -H / 2 + 340);
    const node = (name: string) => item.byName.get(name)!;
    const label = towerText(node("name"), "", 140, 24);
    towerText(node("textCount"), "可扫荡", 125, 23);
    const reward = node("floorAward");
    reward.active = false;
    const model = towerModel(node("people_node"), 20, -20, 0.57);
    const target = uiNode(item.root, "floor_hit", 188, 345, 340, 398);
    target.on(Node.EventType.TOUCH_END, () => {
      if (state && first + index <= total && Math.hypot(dragX, dragY) < 14) actions.floor(first + index);
    });
    let painted = 0;
    return (number: number, current: TowerState) => {
      const floor = config.floors[number - 1];
      item.root.active = Boolean(floor);
      if (!floor) return;
      const locked = number > current.cleared + 1;
      const next = number === frontier() && number > current.cleared;
      item.root.name = `tower_floor_${number}`;
      label.string = floor.name;
      node("lock").active = locked;
      node("select_bg").active = node("Image_4").active = next;
      node("countBG").active = number === current.cleared && current.stamina > 0;
      node("pass_icon").active = number <= current.cleared && !node("countBG").active;
      const preview = floor.preview[0];
      reward.active = locked && number <= current.cleared + 6 && Boolean(preview);
      if (painted === number) return;
      painted = number;
      void model(floor.model);
      reward.getChildByName("preview_reward")?.destroy();
      if (preview) {
        const slot = uiNode(reward, "preview_reward", 10, 7, 0, 0);
        slot.setSiblingIndex(0);
        void uiItem(slot, preview[0], preview[1], 0, 0, 0.6).catch(() => {});
      }
    };
  }));

  const left = get("left"), right = get("right");
  right.angle = 180;
  function draw() {
    const current = state;
    if (!current) return;
    floors.forEach((paint, index) => paint(first + index, current));
    left.active = first > 1;
    right.active = first < lastPage;
    challenge.active = total > 0;
    red.active = state.canClaim;
    stamina.string = String(state.stamina);
    buyCount.string = `剩余购买次数 ${state.buysLeft}`;
    const floor = frontier();
    towerText(challengeText, state.cleared >= total ? "再次挑战" : "挑战");
    const stageReward = floor > state.cleared && floor % STAGE_FLOORS === 0;
    cost.string = stageReward ? `第${floor}层 · 首通 +${STAGE_STAMINA} 体力` : `第${floor}层 · 消耗1体力`;
  }
  function focus(number: number) {
    first = Math.max(1, Math.min(lastPage, number));
    draw();
  }
  left.on(Node.EventType.TOUCH_END, () => focus(first - 1));
  right.on(Node.EventType.TOUCH_END, () => focus(first + 1));
  scene.on(Node.EventType.TOUCH_START, () => { dragX = 0; dragY = 0; }, undefined, true);
  scene.on(Node.EventType.TOUCH_MOVE, (event: EventTouch) => {
    const delta = event.getUIDelta();
    dragX += delta.x;
    dragY += delta.y;
  }, undefined, true);
  const endDrag = () => {
    const direction = Math.abs(dragX) > Math.abs(dragY) ? -dragX : dragY;
    if (Math.abs(direction) >= 48) focus(first + Math.sign(direction));
  };
  scene.on(Node.EventType.TOUCH_END, endDrag, undefined, true);
  scene.on(Node.EventType.TOUCH_CANCEL, endDrag, undefined, true);
  root.on(Node.EventType.MOUSE_WHEEL, (event: EventMouse) => {
    const delta = event.getScrollY();
    if (delta) focus(first - Math.sign(delta));
  });
  top.getChildByName("btnRule")!.on(Node.EventType.TOUCH_END, actions.rules);
  const back = footer.getChildByName("close_btn")!;
  back.name = "back";
  back.on(Node.EventType.TOUCH_END, actions.close);
  purchases.getChildByName("add_btn")!.on(Node.EventType.TOUCH_END, actions.buy);
  awards.on(Node.EventType.TOUCH_END, actions.awards);
  rank.on(Node.EventType.TOUCH_END, actions.rank);

  const resize = () => {
    const extra = Math.max(0, (view.getVisibleSize().height - H) / 2);
    top.setPosition(0, 522 + extra);
    footer.setPosition(0, -H / 2 - extra);
    main.getChildByName("bg_1")!.setPosition(-172.77, -538.93 - extra);
    main.getChildByName("bg_2")!.setPosition(173.07, -539.33 - extra);
    backdrop.getComponent(UITransform)!.height = H + 2 * extra;
  };
  resize();
  screen.on("window-resize", resize);
  root.once(Node.EventType.NODE_DESTROYED, () => screen.off("window-resize", resize));

  return {
    root, focus,
    show(on: boolean) { root.active = on; },
    set(value: TowerState, center = false) {
      state = value;
      if (center) focus(frontier() - 1);
      else draw();
    },
  };
}

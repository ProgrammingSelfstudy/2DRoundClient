import { Color, Label, Node, Sprite, sp, view } from "cc";
import { atlasFrame, spriteFrame } from "./cdn";
import { H } from "./design";
import type { DungeonReward } from "./dungeonrules";
import { COMMON, dungeonImage, dungeonLayout, dungeonScroll, dungeonTap, dungeonText, dungeonWindow } from "./dungeonwidgets";
import { buildGoodsCell, loadInventoryArt, place, sizeOf } from "./inventorydialog";
import { uiImage, uiLabel, uiNode } from "./moduleui";
import { practiseEnded, practiseFloorStatus, type PractiseFloor, type PractiseState, type PractiseTowerArt } from "./practisetowerrules";
import { playSpine, setModel, spineData } from "./spine";
import { setRawSprite } from "./ui";

export const PRACTISE_LAYOUT = "practisetower/practise_tower_";
const ATLAS = "ui/practisetower/practisetower.json";
const TOWER_TITLE = "兔丼监狱";
const PITCH = 331, PAD_TOP = 300, PAD_BOTTOM = -180;
export type RewardPreview = (source: Node, item: DungeonReward) => void;

export function practiseLabel(parent: Node, name: string, x: number, y: number, width: number, font: number,
  color: Color, outline?: Color, weight = 2) {
  const label = uiLabel(parent, name, "", 0, 0, width, font + 8, font, color);
  place(label.node, x, y);
  if (outline) {
    label.enableOutline = true;
    label.outlineColor = outline;
    label.outlineWidth = weight;
  }
  return label;
}

export async function practiseLoot(parent: Node, count: number, scale: number, preview: (item: DungeonReward) => void, floor = false, gap = 5) {
  const inventory = await loadInventoryArt();
  const cells = await Promise.all(Array.from({ length: count }, () => buildGoodsCell(parent, inventory, scale)));
  const marks = floor ? await Promise.all(cells.map(async ({ root }) => {
    const mark = await uiImage(root, "reward_obtained", COMMON, "common_1074.png", 0, 0, 119, 119);
    place(mark, 59.5, 59.5);
    await uiImage(mark, "obtained_text", COMMON, "txt_cn_common_get.png", 0, 0);
    return mark;
  })) : undefined;
  const { width, height } = sizeOf(parent);
  let items: readonly DungeonReward[] = [];
  cells.forEach(({ root }, index) => dungeonTap(root, () => { if (items[index]) preview(items[index]); }));
  return (rewards: readonly DungeonReward[], earned = false) => {
    items = rewards;
    cells.forEach((cell, i) => {
      const item = items[i];
      cell.root.active = !!item;
      if (!item) return;
      if (marks) marks[i].active = earned;
      const [base_id, quantity] = item;
      cell.root.name = `reward_${base_id}`;
      cell.move(width / 2 + (i - (items.length - 1) / 2) * (119 * scale + gap), height / 2);
      cell.show({ id: 0, base_id, quantity, bind: 1 }, { count: true });
    });
  };
}

export async function practiseList<Row>(viewport: Node, pitch: number,
  build: (parent: Node) => Promise<{ root: Node; draw(row: Row, index: number): void }>, top = 0, bottom = 0) {
  const scroll = dungeonScroll(viewport);
  const slots = Math.ceil(sizeOf(viewport).height / pitch) + 3;
  const pool = await Promise.all(Array.from({ length: slots }, () => build(scroll.content)));
  const assigned = Array<number>(slots).fill(-1);
  pool.forEach(cell => { cell.root.active = false; });
  let rows: Row[] = [];
  function paint(force = false) {
    const first = Math.max(0, Math.floor((scroll.offset() - top) / pitch) - 1);
    const end = Math.min(rows.length, first + slots);
    pool.forEach((cell, slot) => {
      const index = first + (slot - first % slots + slots) % slots;
      cell.root.active = index < end;
      if (!cell.root.active) { assigned[slot] = -1; return; }
      if (force || assigned[slot] !== index) {
        assigned[slot] = index;
        cell.root.setPosition(0, -top - (index + 1) * pitch, 0);
        cell.draw(rows[index], index);
      }
    });
  }
  function move(offset: number) {
    scroll.scrollTo(offset);
    paint();
  }
  viewport.on(Node.EventType.TOUCH_MOVE, () => paint());
  viewport.on(Node.EventType.MOUSE_WHEEL, () => paint());
  return {
    fill(values: Row[], focus?: number) {
      rows = values;
      scroll.resize(top + rows.length * pitch + bottom);
      if (focus !== undefined) scroll.scrollTo(focus);
      paint(true);
    },
    reveal(index: number, fromBottom: number) {
      move(top + (index + 1) * pitch - sizeOf(viewport).height + fromBottom);
    },
  };
}

export async function buildPractiseEntry(parent: Node, art: PractiseTowerArt, open: () => void, preview: RewardPreview) {
  const { root, byName } = await dungeonLayout(parent, "action/action_practise_tower_panel",
    ["rank_lab", "pass_num", "rank_container", "btn_tips"]);
  root.name = "training_entry_practisetower";
  const [showLoot] = await Promise.all([
    practiseLoot(byName.get("item_container")!, art.promo.length, .9, item => preview(root, item)),
    dungeonImage(byName.get("image_bg")!, "bg/action/txt_cn_pt.webp"),
  ]);
  showLoot(art.promo);
  const title = dungeonText(byName.get("title_lab")!, TOWER_TITLE, 280);
  title.color = Color.WHITE;
  title.enableOutline = true;
  title.outlineColor = Color.BLACK;
  title.outlineWidth = 2;
  const button = byName.get("fight_btn")!;
  dungeonText(button.getChildByName("label")!, "前往挑战", 170);
  dungeonTap(button, open);
  return root;
}

interface TowerActions { close(): void; rank(): void; buy(): void; challenge(floor: PractiseFloor): void; preview: RewardPreview }
type TowerRow = { floor: PractiseFloor | undefined; id: number };

export async function buildPractisePage(parent: Node, art: PractiseTowerArt, actions: TowerActions) {
  const [{ root, byName }, even, odd, crown] = await Promise.all([
    dungeonWindow(parent, PRACTISE_LAYOUT + "window", true), atlasFrame(ATLAS, "practisetower_2.png"),
    atlasFrame(ATLAS, "practisetower_3.png"), spriteFrame("ui/practisetower/practisetower_bg_2.webp"),
  ]);
  const node = (name: string) => byName.get(name)!;
  const viewport = node("container"), bar = node("black_bg"), header = node("top_panel"), rankBox = node("rank_container");
  const buyBox = node("buy_panel"), count = buyBox.getChildByName("label")!;
  const title = dungeonText(node("title_lab"), TOWER_TITLE, 260);
  title.color = Color.WHITE;
  title.enableOutline = true;
  title.outlineColor = new Color(62, 42, 32);
  title.outlineWidth = 2;
  dungeonText(buyBox.getChildByName("key")!, "挑战次数：", 100);
  dungeonTap(node("close_btn"), actions.close);
  dungeonTap(rankBox, actions.rank);
  dungeonTap(node("add_btn"), actions.buy);
  const buyTip = practiseLabel(buyBox, "buy_tip", -14, -20, 210, 20, new Color(255, 245, 240), new Color(85, 46, 32), 1);
  const rank = practiseLabel(rankBox, "rank_desc_label", 35, 20, 170, 20, Color.WHITE, new Color(216, 122, 0));
  sizeOf(rank.node).setAnchorPoint(0, .5);
  rank.horizontalAlign = Label.HorizontalAlign.LEFT;
  const showPreview = await practiseLoot(node("item_scrollview"), 2, .65, item => actions.preview(root, item));
  const ordered: TowerRow[] = [{ id: art.floors.length + 1, floor: undefined }]
    .concat(art.floors.slice().reverse().map(floor => ({ id: floor.id, floor })), { id: 0, floor: undefined });
  let state: PractiseState | undefined, focus = -1, rewardFloor = 0;
  function align() {
    const height = view.getVisibleSize().height || H;
    const bottom = (H - height) / 2;
    place(bar, 360, bottom);
    place(header, 0, bottom + height);
    place(viewport, 360, bottom + 70);
    sizeOf(viewport).setContentSize(720, height - 120);
  }
  align();

  const list = await practiseList<TowerRow>(viewport, PITCH, async content => {
    const { root: row, byName: nodes } = await dungeonLayout(content, PRACTISE_LAYOUT + "item");
    const at = (name: string) => nodes.get(name)!;
    const challenge = at("comfirm_btn"), current = at("cur_panel"), model = at("model_panel");
    const button = dungeonText(challenge.getChildByName("label")!, "挑战BOSS", 155);
    button.outlineColor = new Color(2, 0, 25);
    button.outlineWidth = 2;
    const hp = at("progress").getComponent(Sprite)!;
    const showLoot = await practiseLoot(at("item_scrollview"), 2, .6, item => actions.preview(root, item), true);
    const spineRoot = uiNode(model, "floor_boss", 0, -25, 0, 0);
    spineRoot.setScale(.4, .4, 1);
    const skeleton = spineRoot.addComponent(sp.Skeleton);
    let selected: PractiseFloor | undefined, skin = "", shown = 0, earned = false;
    dungeonText(at("tips_lab"), "请先通过前一层", 220);
    dungeonTap(challenge, () => { if (selected) actions.challenge(selected); });
    return {
      root: row,
      draw({ floor, id }) {
        row.name = `practise_floor_${id}`;
        selected = floor;
        const bg = at("bg");
        bg.active = true;
        setRawSprite(bg, id > art.floors.length ? crown : id % 2 === 0 ? even : odd);
        const status = floor ? practiseFloorStatus(floor.id, state!.cleared) : undefined;
        current.active = status === "current";
        at("pass_icon").active = status === "cleared";
        at("lock").active = status === "locked";
        at("tips_lab").active = status === "next";
        at("num_lab").active = at("power_info").active = at("award_panel").active = !!floor;
        model.active = status === "current" || status === "next";
        const nextSkin = model.active ? floor!.model : "";
        if (skin !== nextSkin) {
          skin = nextSkin;
          spineRoot.active = false;
          if (nextSkin) void spineData(`spine/hero/${nextSkin}/show`).then(data => {
            if (!spineRoot.isValid || skin !== nextSkin) return;
            setModel(skeleton, data);
            spineRoot.active = true;
            playSpine(skeleton, "show", true);
          }, () => { if (skin === nextSkin) skin = ""; });
        }
        if (!floor) return;
        if (shown !== floor.id || earned !== (status === "cleared")) {
          shown = floor.id;
          earned = status === "cleared";
          dungeonText(at("num_lab"), `第${floor.id}层`, 110);
          showLoot(floor.rewards, earned);
        }
        dungeonText(at("power_lab"), `推荐战力：${status === "locked" ? "？？？" : floor.power}`, 186);
        if (current.active) {
          hp.fillRange = state!.hp / 100;
          dungeonText(at("hp_value"), `${state!.hp}%`, 100);
          button.enableOutline = !practiseEnded(state!);
          challenge.getComponent(Sprite)!.grayscale = practiseEnded(state!);
        }
      },
    };
  }, PAD_TOP, PAD_BOTTOM);

  const render = (next: PractiseState, opening = false) => {
    state = next;
    buyBox.active = !practiseEnded(state);
    place(rankBox, 608.93, buyBox.active ? 201.57 : 150);
    dungeonText(count, `${state.attempts}/${art.free}`, 60);
    buyTip.string = `今日可购买次数：${state.buys}`;
    rank.string = `当前排名：${state.rank || "未上榜"}`;
    const milestone = art.specialFloors.find(id => id > state!.cleared);
    node("award_panel").active = milestone !== undefined;
    if (milestone && rewardFloor !== milestone) {
      rewardFloor = milestone;
      dungeonText(node("award_title"), `${milestone}层奖励`, 188);
      showPreview(art.floors[milestone - 1].rewards);
    }
    list.fill(ordered);
    if (opening || focus !== next.cleared) {
      focus = next.cleared;
      list.reveal(Math.max(0, art.floors.length - next.cleared), PITCH + PAD_BOTTOM);
    }
  };
  const resized = () => { align(); if (state) render(state, true); };
  view.on("design-resolution-changed", resized);
  root.once(Node.EventType.NODE_DESTROYED, () => view.off("design-resolution-changed", resized));
  return { root, render };
}

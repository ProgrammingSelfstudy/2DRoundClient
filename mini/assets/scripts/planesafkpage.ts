import { Color, Label, Node, sp, Sprite, view, type EventTouch, type SpriteFrame } from "cc";
import { atlasFrame, hasFile, spriteFrame } from "./cdn";
import { H, W } from "./design";
import type { DungeonReward } from "./dungeonrules";
import { COMMON, dungeonScroll, dungeonTap, dungeonText, dungeonWindow, fitDungeonBackground } from "./dungeonwidgets";
import { itemIcon, loadInventoryArt, place, sizeOf } from "./inventorydialog";
import { uiLabel, uiNode } from "./moduleui";
import { PLANE_EVENT, PLANES_BOSS_LINE, reachablePlaneTile, type PlaneBoard, type PlaneTile, type PlanesArt } from "./planesafkdata";
import { playSpine, setModel, spineData } from "./spine";
import { blockInput } from "./ui";

export const PLANES_MAP = "ui/planes/planes_map.json";
export const PLANES_BG = "ui/planes/planes_bg.webp";
const GRID_W = 184, ROW_H = 140, START_Y = 50;
const MAP_VIEW_HEIGHT = 1080, MAP_BOTTOM = 70;
const CHEST_LINE = PLANES_BOSS_LINE + 2;
const BOARD_HEIGHT = START_Y + CHEST_LINE * ROW_H;

function paintFrame(node: Node, frame: Promise<SpriteFrame>, raw: boolean, dim = false) {
  return frame.then(image => {
    if (!node.isValid) return;
    const sprite = node.getComponent(Sprite) ?? node.addComponent(Sprite);
    sprite.sizeMode = raw ? Sprite.SizeMode.RAW : Sprite.SizeMode.CUSTOM;
    sprite.spriteFrame = image;
    sprite.color = dim ? new Color(125, 125, 125) : Color.WHITE;
  }, () => {});
}

export const planeFrame = (node: Node, atlas: string, name: string, raw = true) => paintFrame(node, atlasFrame(atlas, `${name}.png`), raw);

export function planeImage(node: Node, path: string, raw = true, dim = false) {
  return hasFile(path) ? paintFrame(node, spriteFrame(path), raw, dim) : Promise.resolve();
}

export function planeSpine(parent: Node, model: string, animation: string, reverse = false, dim = false, loop = true) {
  const path = `spine/${model.startsWith("E") ? "fx" : "hero"}/${model}/action`;
  if (!hasFile(`${path}.json`)) return;
  void spineData(path).then(data => {
    if (!parent.isValid) return;
    const node = uiNode(parent, "original_model", 0, 0, 0, 0);
    node.setScale(reverse ? -1 : 1, 1, 1);
    const skeleton = node.addComponent(sp.Skeleton);
    setModel(skeleton, data);
    if (dim) skeleton.color = new Color(125, 125, 125);
    playSpine(skeleton, animation, loop);
  }).catch(() => {});
}

interface Actions {
  back(): void;
  tile(tile: PlaneTile): void;
  chest(): void;
  info(): void;
  heroes(): void;
  relics(): void;
  shop(): void;
  bag(): void;
  rules(node: Node, event: EventTouch): void;
  order(): void;
}

export async function buildPlanesMap(parent: Node, art: PlanesArt, actions: Actions) {
  const { root, byName } = await dungeonWindow(parent, "planesafk/planesafk_main_window", false,
    undefined, ["figure_btn", "active_btn", "chapter_panel", "tip_btn", "tip_key_0", "Image_21"]);
  blockInput(root, W, H);
  const get = (name: string) => byName.get(name)!;
  const background = get("background");
  await planeImage(background, PLANES_BG);
  const viewport = uiNode(get("map_container"), "planes_map_viewport", W / 2, MAP_BOTTOM + MAP_VIEW_HEIGHT / 2, W, MAP_VIEW_HEIGHT);
  const scroll = dungeonScroll(viewport);
  const floorText = get("floor_txt"), timeText = get("time_val");
  dungeonText(get("fight_btn").getChildByName("label")!, "征战之证", 114);
  dungeonText(get("dun_btn").getChildByName("label")!, "副本信息", 95);
  dungeonText(get("tip_key"), "本轮已获:", 130);
  get("dun_btn").active = true;

  const items = await loadInventoryArt();
  const balance = [25, 1].map((bid, index) => {
    const box = get("box_2017"), y = 70 - index * 40;
    const icon = uiNode(box, `planes_loot_icon_${bid}`, 0, 0, 28, 28);
    place(icon, 24, y);
    const path = itemIcon(items.items, bid);
    if (path) void planeImage(icon, path, false);
    const label = uiLabel(box, `planes_loot_${bid}`, "0", 0, 0, 122, 30, 24, new Color(111, 242, 129));
    label.horizontalAlign = Label.HorizontalAlign.LEFT;
    place(label.node, 102, y);
    return { bid, label };
  });

  dungeonTap(get("close_btn"), actions.back);
  dungeonTap(get("dun_btn"), actions.info);
  dungeonTap(get("hero_btn"), actions.heroes);
  dungeonTap(get("buff_btn"), actions.relics);
  dungeonTap(get("shop_btn"), actions.shop);
  dungeonTap(get("bag_btn"), actions.bag);
  dungeonTap(get("fight_btn"), actions.order);
  dungeonTap(get("btn_rule"), event => actions.rules(get("btn_rule"), event));

  const hud = get("ui_container");
  const reveal = uiNode(root, "planes_reveal_hud", W / 2, H / 2, W, H);
  const upper = ["shadow_bg_2", "top_title_bg", "close_btn", "dun_btn", "fight_btn", "btn_rule", "btn_hide", "box_2017"].map(get);
  const lower = [get("bottom_panel"), get("shadow_bg_1")];
  const positions = new Map([...upper, ...lower].map(node => [node, node.position.clone()]));
  fitDungeonBackground(root, background, () => {
    const extra = (view.getVisibleSize().height - H) / 2;
    upper.forEach(node => { const pos = positions.get(node)!; node.setPosition(pos.x, pos.y + extra, pos.z); });
    lower.forEach(node => { const pos = positions.get(node)!; node.setPosition(pos.x, pos.y - extra, pos.z); });
    sizeOf(reveal).setContentSize(W, H + extra * 2);
    const bottomOffset = BOARD_HEIGHT - sizeOf(viewport).height - scroll.offset();
    sizeOf(viewport).setContentSize(W, MAP_VIEW_HEIGHT + extra * 2);
    scroll.resize(BOARD_HEIGHT);
    scroll.scrollTo(BOARD_HEIGHT - sizeOf(viewport).height - bottomOffset);
  });
  reveal.active = false;
  const showHud = (on: boolean) => { hud.active = on; reveal.active = !on; };
  dungeonTap(get("btn_hide"), () => showHud(false));
  dungeonTap(reveal, () => showHud(true));

  let painted: PlaneBoard | undefined;
  function draw(board: PlaneBoard) {
    const previous = painted;
    painted = board;
    const offset = scroll.offset();
    scroll.clear();
    scroll.resize(BOARD_HEIGHT);
    const map = art.maps[board.mapId];
    dungeonText(floorText, `第${board.floor}层长环岛冒险(${map?.difficulty === 2 ? "困难" : "普通"})`, 346);
    const grid = map?.res_id;
    const yAt = (line: number) => START_Y + (line - 1) * ROW_H - BOARD_HEIGHT;
    const xAt = (index: number) => W / 2 + (index - 3) * GRID_W / 2;
    const tiles = Array.from(board.tiles.values()).sort((first, second) => second.line - first.line || first.index - second.index);
    tiles.forEach(tile => {
      if (tile.hidden) return;
      const active = reachablePlaneTile(board, tile);
      const current = board.line === tile.line && board.index === tile.index;
      const dim = !active && tile.line > board.line;
      const slot = uiNode(scroll.content, `planes_tile_${tile.line}_${tile.index}`, xAt(tile.index), yAt(tile.line), GRID_W / 2, ROW_H);
      sizeOf(slot).setAnchorPoint(.5, 0);
      if (grid) void planeImage(uiNode(slot, "grid", 0, 25, 0, 0), `ui/planes/grid_icon/${grid}.webp`, true, dim);
      if (current) planeSpine(uiNode(slot, "planes_role", 0, 0, 0, 0), "H60001", "idle");
      const event = art.events[tile.event];
      if (current || !event?.type || (event.is_hide === 1 && tile.line > board.line + 2)) return;
      if (active && grid) {
        const halo = grid === "11" ? "planesafk_04" : grid === "12" ? "planesafk_02" : "planesafk_05";
        void planeFrame(uiNode(slot, "reachable", 0, grid === "11" ? 71 : 64, 0, 0), PLANES_MAP, halo);
        void planeFrame(uiNode(slot, "arrow", 0, 200, 0, 0), PLANES_MAP, "planesafk_01");
      }
      const [kind, resource] = event.res_1;
      if (resource) {
        const eventArt = uiNode(slot, "event_art", event.offset[0] ?? 0, 70 + (event.offset[1] ?? 0), 0, 0);
        if (kind === 1) {
          if (event.reversal) eventArt.setScale(-1, 1, 1);
          void planeImage(eventArt, `ui/planes/evt_icon/${resource}.webp`, true, dim);
        } else if (kind === 2) planeSpine(eventArt, resource, "action", !!event.reversal, dim);
      }
      if (!active) return;
      if (event.type === PLANE_EVENT.monster || event.type === PLANE_EVENT.guard) {
        void planeFrame(uiNode(slot, "power_bg", 0, 46, 150, 28), COMMON, "common_2015", false);
        const power = uiNode(slot, "power_icon", -62, 45, 0, 0);
        power.setScale(.7, .7, 1);
        void planeFrame(power, COMMON, "common_2016");
        uiLabel(slot, "planes_tile_power", String(tile.power || "???"), 8, 46, 108, 30, 22, new Color(255, 245, 138));
      } else {
        const name = uiLabel(slot, "planes_event_name", event.name, 0, 36, 170, 28, 20, Color.WHITE);
        name.enableOutline = true;
        name.outlineColor = new Color(2, 0, 25);
      }
      dungeonTap(slot, () => actions.tile(tile));
    });

    const chest = uiNode(scroll.content, "planes_floor_chest", W / 2, yAt(CHEST_LINE) + ROW_H / 2, GRID_W, ROW_H);
    const door = board.claimed && board.floor < art.floorLimit;
    const effect = door ? (board.floor === 2 ? "E27532" : "E27531") : "E27534";
    planeSpine(chest, effect, door || board.cleared && !board.claimed ? "action2" : board.claimed ? "action3" : "action1");
    dungeonTap(chest, actions.chest);
    const newPosition = !previous || previous.floor !== board.floor || previous.line !== board.line || previous.claimed !== board.claimed;
    const focus = board.cleared ? 0 : BOARD_HEIGHT - sizeOf(viewport).height - Math.max(0, (board.line - 3) * ROW_H);
    scroll.scrollTo(newPosition ? focus : offset);
  }

  return {
    root, draw,
    clock(time: string) { dungeonText(timeText, `${time}后重置`, 266); },
    loot(rewards: DungeonReward[]) {
      balance.forEach(({ bid, label }) => { label.string = String(rewards.find(([id]) => id === bid)?.[1] ?? 0); });
    },
    resetFocus() { painted = undefined; },
    hide() { showHud(true); painted = undefined; scroll.clear(); root.active = false; },
  };
}

// AdventureMainWindow (adventure/adventure_main_window): the floor's 5 × 5 rooms (AdventureCellItem), the potions, the
// round box, the island shop, the heroes of the round and the reset clock. The top, title and bottom backgrounds the
// original loads from resource/adventure/background/<map>/ are not in the recovered package and stay empty.
import { Color, Label, Node, sp, Sprite, type EventTouch, type SpriteFrame } from "cc";
import {
  ADVENTURE_ATLAS, ADVENTURE_LAYOUT, boxState, cellCenter, eventOf, floorName, formatClock, GRID, isMonster, ROOM, showsEvent, showsTile,
  type AdventureArt, type AdventureBase, type AdventureHero, type AdventureRoom, type AdventureSkill,
} from "./adventuredata";
import { atlasFrame, hasFile, spriteFrame } from "./cdn";
import { dungeonLayout, dungeonTap, dungeonText, dungeonWindow } from "./dungeonwidgets";
import { maxMineFloor, mineArt } from "./minedata";
import { heroCellMaker, type PartnerTable } from "./herocell";
import { place, sizeOf } from "./inventorydialog";
import { buildPlayerHead } from "./mainpage";
import { uiLabel, uiNode } from "./moduleui";
import type { Msg } from "./shared/proto/codec";
import { playSpine, setModel, spineData } from "./spine";
import { blockInput, solidSprite } from "./ui";
import { H, W } from "./design";

export interface AdventureMapActions {
  back(): void;
  room(room: AdventureRoom): void;
  hero(hero: AdventureHero): void;
  skill(index: number): void;
  box(status: number, kills: number): void;
  shop(): void;
  buffs(node: Node, event: EventTouch): void;
  rules(node: Node, event: EventTouch): void;
  rank(): void;
  mine(): void;
}

export function adventureFrame(node: Node, frame: Promise<SpriteFrame>, raw = true, dim = false) {
  return frame.then(image => {
    if (!node.isValid) return;
    const sprite = node.getComponent(Sprite) ?? node.addComponent(Sprite);
    sprite.sizeMode = raw ? Sprite.SizeMode.RAW : Sprite.SizeMode.CUSTOM;
    sprite.spriteFrame = image;
    sprite.color = dim ? new Color(110, 110, 110) : Color.WHITE;
  }, () => {});
}

export function adventureImage(node: Node, path: string, raw = true, dim = false) {
  return hasFile(path) ? adventureFrame(node, spriteFrame(path), raw, dim) : Promise.resolve();
}

export function adventureSpine(parent: Node, model: string, animation: string, x: number, y: number, loop = true) {
  const path = `spine/fx/${model}/action`;
  if (!model || !hasFile(`${path}.json`)) return undefined;
  const node = uiNode(parent, `model_${model}`, x, y, 0, 0);
  void spineData(path).then(data => {
    if (!node.isValid) return;
    const skeleton = node.addComponent(sp.Skeleton);
    setModel(skeleton, data);
    playSpine(skeleton, animation, loop);
  }).catch(() => {});
  return node;
}

// HeroExhibitionItem.showProgressbar: createLoadingBar(common_90005, common_90006) stretched to 118 × 19, 10 below the cell.
// The two pictures are nine-slice pieces; the fill keeps its left edge and grows with the share.
export function adventureHpBar(cell: Node, share: number) {
  const y = -sizeOf(cell).height / 2 - 10;
  const bar = uiNode(cell, "hp_bar", 0, y, 118, 19);
  const sliced = (node: Node, name: string) => atlasFrame("ui/common/common.json", name).then(frame => {
    if (!node.isValid) return;
    frame.insetLeft = frame.insetRight = Math.floor(frame.originalSize.width / 2) - 1;
    const sprite = node.getComponent(Sprite) ?? node.addComponent(Sprite);
    sprite.type = Sprite.Type.SLICED;
    sprite.sizeMode = Sprite.SizeMode.CUSTOM;
    sprite.spriteFrame = frame;
  }, () => {});
  void sliced(uiNode(bar, "track", 0, 0, 118, 19), "common_90005.png");
  const fill = uiNode(bar, "fill", -58, 0, 116, 17);
  sizeOf(fill).setAnchorPoint(0, 0.5);
  void sliced(fill, "common_90006.png");
  const set = (value: number) => {
    const v = Math.max(0, Math.min(1, value));
    fill.active = v > 0;
    sizeOf(fill).setContentSize(Math.max(12, 116 * v), 17);
  };
  set(share);
  return set;
}

interface Cell { root: Node; tile: Node; events: Node; key: string; room?: AdventureRoom }

export async function buildAdventureMap(parent: Node, art: AdventureArt, partners: PartnerTable, actions: AdventureMapActions) {
  const { root, byName } = await dungeonWindow(parent, ADVENTURE_LAYOUT + "main_window", false);
  root.name = "adventure_main_window";
  // a full-screen window (WinType.Full): nothing below shows through or takes a tap, even with its backgrounds missing
  const shade = uiNode(root, "adventure_backdrop", W / 2, H / 2, W * 3, H * 3);
  shade.setSiblingIndex(0);
  solidSprite(shade, Color.BLACK);
  blockInput(shade, W * 3, H * 3);
  const at = (name: string) => byName.get(name)!;
  const bottom = at("bottom_container"), top = at("top_container"), grid = at("cell_container");
  dungeonText(at("explain_btn").getChildByName("label")!, "玩法说明", 110);
  dungeonText(at("rank_btn").getChildByName("label")!, "排行", 90);
  dungeonText(at("shop").getChildByName("label")!, "冒险商城", 110);
  dungeonText(at("end_time_title"), "冒险重置", 105);
  at("holiday_buff").active = false; // shown only with a holiday buff (updateHolidayBuffTips); H5 has none
  const title = top.getChildByName("title_container")!.getChildByName("label")!.getComponent(Label)!;
  const clock = at("end_time_value").getComponent(Label)!;
  dungeonTap(at("return_btn"), actions.back);
  dungeonTap(at("explain_btn"), event => actions.rules(at("explain_btn"), event));
  dungeonTap(at("rank_btn"), actions.rank);
  dungeonTap(at("shop"), actions.shop);
  // 水晶秘境: the layout's hidden mine button (the original Lua never shows it) opens the highest mine floor reached, as
  // the city's adventruemine entry does (requestEnterMaxAdventureMine); shown once floor 10 is passed
  // its layout place is under 冒险商城, so it moves to the free left end of the top bar, sized like 排行 and 玩法说明
  const mineButton = at("mine_btn");
  mineButton.setParent(top);
  place(mineButton, 75, 91);
  mineButton.setScale(0.62, 0.62, 1);
  dungeonText(mineButton.getChildByName("label")!, "水晶秘境", 110);
  mineButton.getChildByName("label")!.setScale(1.3, 1.3, 1);
  dungeonTap(mineButton, actions.mine);
  dungeonTap(at("buff_container"), event => actions.buffs(at("buff_container"), event));
  const skills = [1, 2, 3].map(index => {
    const node = bottom.getChildByName(`buff_${index}`)!;
    const config = art.skills.find(skill => skill.id === index);
    dungeonText(node.getChildByName("label")!, config?.name ?? "", 110).fontSize = 20;
    const count = node.getChildByName("num")!.getComponent(Label)!;
    count.string = "0";
    dungeonTap(node, () => actions.skill(index));
    return count;
  });
  const boxLabel = at("btn_box").getChildByName("Text_1")!.getComponent(Label)!;
  let box = { kills: 0, status: 0, target: 0 }, boxEffect: Node | undefined, boxShown = -1;
  dungeonTap(at("btn_box"), () => actions.box(box.status, box.kills));

  // the 25 rooms
  const cells: Cell[] = [];
  for (let id = 1; id <= GRID * GRID; id++) {
    const built = await dungeonLayout(grid, ADVENTURE_LAYOUT + "cell_item");
    const center = cellCenter(id);
    place(built.root, center.x - 71, center.y - 63);
    built.root.name = `adventure_room_${id}`;
    built.root.setSiblingIndex(0); // a lower room is drawn over the one above it (setLocalZOrder(25 - id))
    const container = built.byName.get("container")!;
    const cell: Cell = { root: built.root, tile: built.byName.get("cell")!, events: built.byName.get("evt_container")!, key: "" };
    dungeonTap(container, () => {
      const room = cell.room;
      if (!room) return;
      const event = eventOf(art, room.evt);
      // AdventureCellItem: a room that is over answers only when it is the way on or a merchant
      if (room.status === ROOM.over && event?.evt_type !== 9 && event?.evt_type !== 14) return;
      actions.room(room);
    });
    cells.push(cell);
  }

  function paintCell(cell: Cell, room: AdventureRoom) {
    const event = eventOf(art, room.evt);
    const key = `${room.status}_${room.evt}_${room.res}`;
    cell.room = room;
    if (cell.key === key) return;
    cell.key = key;
    cell.tile.active = showsTile(room, event);
    if (cell.tile.active) void adventureImage(cell.tile, `ui/adventure/img/${room.res || 1}.webp`, true, room.status === ROOM.lock);
    cell.events.removeAllChildren();
    if (!showsEvent(room, event) || !event?.res_id?.[0]) return;
    const [kind, name] = event.res_id[0];
    if (kind === 2) { adventureSpine(cell.events, name, "action", 71 - 71, 68 - 63); return; }
    const picture = `ui/adventure/evt/${name}.webp`;
    if (event.shadow !== 1) {
      const image = uiNode(cell.events, "evt_picture", 0, 2 - 63, 0, 0);
      void adventureImage(image, picture).then(() => sizeOf(image).setAnchorPoint(0.5, 0));
      return;
    }
    const shadow = uiNode(cell.events, "evt_shadow", 0, 30 - 63, 0, 0);
    void adventureFrame(shadow, atlasFrame(ADVENTURE_ATLAS, "adventurewindow_3.png")).then(() => {
      if (!shadow.isValid) return;
      if (isMonster(event.evt_type)) { // PlayerHead over the shadow: the event picture is the frame, the face the head
        const holder = uiNode(shadow, "evt_head", 0, 0, 108, 108);
        place(holder, 35, 92);
        void Promise.all([atlasFrame("ui/common/common.json", "common_1032.png"),
          hasFile(picture) ? spriteFrame(picture) : atlasFrame("ui/common/common.json", "common_1031.png")]).then(async ([matte, rim]) => {
          if (!holder.isValid) return;
          const show = await buildPlayerHead(holder, false, { matte, rim }, false);
          show(event.face);
        }).catch(() => {});
      } else {
        const image = uiNode(shadow, "evt_picture", 0, 0, 0, 0);
        place(image, 35, 96);
        void adventureImage(image, picture);
      }
    });
  }

  // the heroes of the round (HeroExhibitionItem 0.9 at 90 + i × 135, 260)
  const makeHero = heroCellMaker(partners, bottom.layer, undefined, true);
  const heroLayer = uiNode(bottom, "adventure_heroes", 0, 0, 0, 0);
  place(heroLayer, 0, 0);
  let heroKey = "";
  function paintHeroes(heroes: AdventureHero[], selected: number) {
    const key = heroes.map(h => `${h.partner_id}:${h.nowHp}/${h.hp}`).join(",") + `#${selected}`;
    if (key === heroKey) return;
    heroKey = key;
    heroLayer.removeAllChildren();
    heroes.forEach((hero, i) => {
      const cell = makeHero(hero);
      cell.name = `adventure_hero_${hero.partner_id}`;
      heroLayer.addChild(cell);
      cell.setScale(0.9, 0.9, 1);
      place(cell, 90 + i * 135, 260);
      const share = hero.nowHp / hero.hp;
      adventureHpBar(cell, share);
      if (share <= 0) uiLabel(cell, "dead", "已阵亡", 0, 0, 110, 30, 24, new Color(255, 80, 60));
      if (hero.partner_id === selected) {
        const mark = uiNode(cell, "selected", 0, 0, 0, 0);
        void adventureFrame(mark, atlasFrame("ui/common/common.json", "common_90019.png"));
      }
      dungeonTap(cell, () => actions.hero(hero));
    });
  }

  return {
    root,
    draw(base: AdventureBase, rooms: Map<number, AdventureRoom>) {
      title.string = floorName(art, base.floor);
      mineButton.active = maxMineFloor(mineArt(art), base.passId) > 0;
      cells.forEach((cell, i) => { const room = rooms.get(i + 1); if (room) paintCell(cell, room); });
    },
    heroes: paintHeroes,
    skills(list: AdventureSkill[]) {
      list.forEach(skill => { if (skills[skill.bid - 1]) skills[skill.bid - 1].string = String(skill.num); });
    },
    boxes(msg: Msg | undefined) {
      box = boxState(art, msg);
      boxLabel.string = box.status === 2 ? "已领取" : `${box.kills}/${box.target}`;
      if (boxShown === box.status) return;
      boxShown = box.status;
      boxEffect?.destroy();
      const button = at("btn_box");
      boxEffect = adventureSpine(button, art.boxEffect, box.status === 1 ? "action2" : box.status === 2 ? "action3" : "action1", 0, -20);
      boxLabel.node.setSiblingIndex(button.children.length - 1);
    },
    clock(end: number, now: number) { clock.string = formatClock(end - now); },
  };
}

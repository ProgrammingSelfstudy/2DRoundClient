import { Color, Label, Node, Sprite, UITransform } from "cc";
import { atlasFrame, hasFile, spriteFrame } from "./cdn";
import type { HeroEquipmentFeature } from "./inventoryfeature";
import { EQUIPMENT_SLOTS, type WornEquipment } from "./inventorymodel";
import { uiLabel, uiNode, WHITE } from "./moduleui";
import type { Msg } from "./shared/proto/codec";
import { buildLayout, type LNode } from "./ui";

const COMMON = "ui/common/common.json";
const SILHOUETTES = [7, 10, 9, 8];
type Items = Record<string, [string, number, number?, number?]>;

export async function buildHeroEquipmentPanel(parent: Node, tree: LNode, items: Items, gear: HeroEquipmentFeature | undefined,
  onChange: (id: number, attrs: Msg) => void) {
  const { root, byName } = await buildLayout(tree, parent);
  const eq = (name: string) => byName.get(name)!;
  root.setPosition(-340, 0.5 * parent.getComponent(UITransform)!.height - 186.49, 0);
  let current = 0, name = "", version = 0;
  const cells = SILHOUETTES.map((symbol, i) => {
    const cell = uiNode(eq(`equip_node${i + 1}`), "equip_slot", 0, 0, 119, 119);
    cell.setScale(0.8, 0.8, 1);
    const bg = cell.addComponent(Sprite);
    bg.sizeMode = Sprite.SizeMode.CUSTOM;
    const empty = uiNode(cell, "empty", 0, 0, 90, 90).addComponent(Sprite);
    empty.sizeMode = Sprite.SizeMode.RAW;
    void atlasFrame("ui/hero/hero.json", `hero_info_${symbol}.png`).then(sf => { if (empty.isValid) empty.spriteFrame = sf; }, () => {});
    const picture = uiNode(cell, "item_icon", 0, 0, 99, 99).addComponent(Sprite);
    picture.sizeMode = Sprite.SizeMode.CUSTOM;
    const fallback = uiLabel(cell, "item_name", "", 0, 0, 100, 88, 23, WHITE);
    fallback.node.active = false;
    cell.on(Node.EventType.TOUCH_END, () => { if (current) gear?.showSlot(root, current, i + 1, name); });
    return { bg, empty, picture, fallback };
  });
  // These are the separate artifact slots.
  [["5", "100级解锁"], ["6", "7星解锁"]].forEach(([n, text]) => {
    for (const key of [`img_lock${n}`, `lab_lock${n}`]) eq(key).setScale(0.8, 0.8, 1);
    eq(`lab_lock${n}`).getComponent(Label)!.string = text;
    eq(`artifacts_bg_${Number(n) - 4}`).setScale(0.9, 0.9, 1);
    eq(`equip_node${n}`).getChildByName("box_34")?.setScale(0.9, 0.9, 1);
  });
  eq("key_up_btn").on(Node.EventType.TOUCH_END, () => { if (current) gear?.showOneKey(root, current, name, false); });
  eq("discharge_btn").on(Node.EventType.TOUCH_END, () => { if (current) gear?.showOneKey(root, current, name, true); });

  function render(equipment: WornEquipment[]) {
    const selected = ++version;
    cells.forEach(({ bg, empty, picture, fallback }, i) => {
      const worn = equipment.find(e => e.type === i + 1);
      const row = worn && items[worn.base_id];
      const quality = Math.min(5, row?.[3] ?? 0);
      bg.color = worn ? Color.WHITE : new Color(92, 70, 60, 255);
      void atlasFrame(COMMON, `common_${1005 + quality}.png`).then(sf => {
        if (selected === version && bg.isValid) bg.spriteFrame = sf;
      }, () => {});
      empty.node.active = !worn;
      picture.spriteFrame = null;
      fallback.node.active = !!worn;
      fallback.string = row?.[0] ?? EQUIPMENT_SLOTS[i];
      if (!worn) return;
      const path = `icons/item/${row?.[1] ?? worn.base_id}.webp`;
      if (hasFile(path)) void spriteFrame(path).then(sf => {
        if (selected === version && picture.isValid) {
          picture.spriteFrame = sf;
          fallback.node.active = false;
        }
      }, () => {});
    });
  }

  if (gear) root.once(Node.EventType.NODE_DESTROYED, gear.observe((id, equipment, attrs) => {
    if (id !== current) return;
    render(equipment);
    onChange(id, attrs);
  }));

  return {
    open(id: number, heroName: string) {
      current = id;
      name = heroName;
      root.active = id !== 0;
      render([]);
      if (!id || !gear) return;
      const initial = version;
      void gear.getWorn(id).then(worn => {
        if (root.isValid && initial === version) render(worn);
      }, err => { if (initial === version) console.warn("hero equipment:", err); });
    },
    close() { current = 0; version++; root.active = false; },
  };
}

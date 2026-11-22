import { Label, Node } from "cc";
import { atlasFrame } from "./cdn";
import {
  buildGoodsCell, HERO, loadInventoryArt, setArt, sizeOf, touch,
} from "./inventorydialog";
import type { HeroEquipmentFeature } from "./inventoryfeature";
import type { WornEquipment } from "./inventorymodel";
import type { Msg } from "./shared/proto/codec";
import { buildLayout, type LNode } from "./ui";

const SILHOUETTES = [7, 10, 9, 8];

export async function buildHeroEquipmentPanel(parent: Node, tree: LNode, gear: HeroEquipmentFeature, onChange: (id: number, attrs: Msg) => void) {
  const [assets, { root, byName }, empty] = await Promise.all([
    loadInventoryArt(), buildLayout(tree, parent), atlasFrame(HERO, "hero_info_32.png"),
  ]);
  const node = (name: string) => byName.get(name)!;
  root.setPosition(-340, .5 * sizeOf(parent).height - 186.49, 0);
  root.active = false;
  let current = 0, revision = 0;
  const cells = await Promise.all(SILHOUETTES.map(async (symbol, i) => {
    const cell = await buildGoodsCell(node(`equip_node${i + 1}`), assets, .8);
    cell.move(0, 0);
    await setArt(cell.silhouette, HERO, `hero_info_${symbol}`);
    touch(cell.root, () => { if (current) gear.showSlot(root, current, i + 1); });
    return cell;
  }));
  // The original CSB includes two artifact slots alongside the ordinary equipment.
  ["100级解锁", "7星解锁"].forEach((text, i) => {
    const pos = i + 5;
    for (const name of [`img_lock${pos}`, `lab_lock${pos}`]) node(name).setScale(.8, .8, 1);
    node(`lab_lock${pos}`).getComponent(Label)!.string = text;
    node(`artifacts_bg_${i + 1}`).setScale(.9, .9, 1);
    node(`equip_node${pos}`).getChildByName("box_34")?.setScale(.9, .9, 1);
  });
  for (const [name, off] of [["key_up_btn", false], ["discharge_btn", true]] as const) {
    const btn = node(name);
    const act = () => { if (current) gear.oneKey(root, current, off); };
    touch(btn, act);
    touch(btn.getChildByName("label")!, act);
  }

  function render(equipment: WornEquipment[]) {
    cells.forEach((cell, i) => {
      const worn = equipment.find(e => e.type === i + 1);
      cell.show(worn && { base_id: worn.base_id, quantity: 1 });
      if (!worn) cell.frame.spriteFrame = empty;
    });
  }

  root.once(Node.EventType.NODE_DESTROYED, gear.observe((id, equipment, attrs) => {
    if (id !== current) return;
    revision++;
    render(equipment);
    onChange(id, attrs);
  }));

  return {
    open(id: number) {
      current = id;
      root.active = id !== 0;
      const initial = ++revision;
      render([]);
      if (!id) return;
      void gear.getWorn(id).then(worn => {
        if (root.isValid && initial === revision) render(worn);
      }, err => { if (initial === revision) console.warn("hero equipment:", err); });
    },
    close() { current = 0; revision++; root.active = false; },
  };
}

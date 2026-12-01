import { Label, Node, Sprite, UITransform, sp } from "cc";
import { hasFile, spriteFrame } from "./cdn";
import { uiNode } from "./moduleui";
import { playSpine, setModel, spineData } from "./spine";
export { buildTowerPage } from "./startowermap";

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
  stamina: number;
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

import { Color, Node } from "cc";
import { adventureSpine } from "./adventurepage";
import { dungeonScroll, dungeonTap } from "./dungeonwidgets";
import { growthFrame } from "./herogrowthpanel";
import { sizeOf } from "./inventorydialog";
import { uiNode } from "./moduleui";
import { solidSprite } from "./ui";

export const ALTAR_TABLE = "tables/altar_ui.json";
export interface AltarArt { targets: Record<number, number[]>; fusionRule: string; offerRule: string }

export function altarCamps(container: Node, choose: (camp: number) => void) {
  const ring = container.getChildByName("img_select")!;
  for (const camp of [0, 1, 2, 3, 4, 5, 7]) {
    const button = container.getChildByName("camp_btn" + camp)!;
    if (camp === 7) adventureSpine(button, "E80182", "action", 0, 0);
    dungeonTap(button, () => choose(camp));
  }
  return (camp: number) => {
    const button = container.getChildByName("camp_btn" + camp)!;
    ring.setPosition(button.position.x - 0.5, button.position.y + 1, 0);
    ring.setSiblingIndex(container.children.length - 1);
  };
}

export function altarMark(cell: Node) {
  const mark = uiNode(cell, "selected", 0, 0, 119, 119);
  solidSprite(mark, new Color(0, 0, 0, 115));
  growthFrame(mark, "common_1043", 0, 0);
  return mark;
}

// Both original lists display five columns and recycle the rows outside the viewport.
export function altarGrid<T>(viewport: Node, rowHeight: number, draw: (value: T) => Node) {
  const scroll = dungeonScroll(viewport);
  const mounted = new Map<number, Node>();
  let values: readonly T[] = [];
  function render() {
    const start = Math.max(0, Math.floor(scroll.offset() / rowHeight) - 1) * 5;
    const end = Math.min(values.length, (Math.ceil((scroll.offset() + sizeOf(viewport).height) / rowHeight) + 1) * 5);
    for (const [i, node] of mounted) {
      if (i >= start && i < end) continue;
      mounted.delete(i);
      node.removeFromParent();
      node.destroy();
    }
    for (let i = start; i < end; i++) {
      if (mounted.has(i)) continue;
      const node = draw(values[i]);
      scroll.content.addChild(node);
      node.setPosition(64 + i % 5 * 128, -64 - Math.floor(i / 5) * rowHeight, 0);
      mounted.set(i, node);
    }
  }
  scroll.content.on(Node.EventType.TRANSFORM_CHANGED, render);
  return {
    set(rows: readonly T[], reset = true) {
      for (const node of mounted.values()) { node.removeFromParent(); node.destroy(); }
      mounted.clear();
      values = rows;
      scroll.resize(8 + Math.ceil(rows.length / 5) * rowHeight);
      if (reset) scroll.scrollTo(0);
      render();
    },
    update(f: (node: Node, row: T) => void) { mounted.forEach((node, i) => f(node, values[i])); },
  };
}

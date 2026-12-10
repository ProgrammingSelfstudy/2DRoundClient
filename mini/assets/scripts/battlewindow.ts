import { buildBattleScene, type BattleUnitModels } from "./battlescene";
import { H, W } from "./design";
import { blockInput } from "./ui";
import type { Windows } from "./windows";

interface BattleWindowOptions {
  layer?: "battle" | "popup";
  units?: () => BattleUnitModels | Promise<BattleUnitModels>;
  originalOnly?: boolean;
}

export function defineBattleWindow(windows: Windows, { layer = "popup", units, originalOnly }: BattleWindowOptions = {}) {
  return windows.define(layer, async parent => {
    const scene = await buildBattleScene(parent, "battle", await units?.(), originalOnly);
    if (layer === "popup") blockInput(scene.root, W, H);
    return scene;
  }, scene => { scene.stop(); scene.show(false); });
}

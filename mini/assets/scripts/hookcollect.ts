import { Color, Label, Node, Sprite, UITransform } from "cc";
import { loadJson } from "./cdn";
import { HookIncomeClock } from "./hookincome";
import { playSpine, spineNode } from "./spine";
import { buildLayout, LNode } from "./ui";

export async function buildHookCollect(parent: Node, upgrade: Node) {
  const built = await buildLayout(await loadJson<LNode>("layouts/battle/battle_resources_collect.json"), parent);
  const { root, byName: by } = built;
  // BttleTopDramaView adds this CSB to battle_button_list at (540, 500).
  root.setPosition(540, 500, 0);
  const model = by.get("resources_model")!;
  const box = await spineNode("spine/fx/E31324/action", "action", model);
  // Cocos2d children use the parent's bottom-left; Creator uses its anchor (1, 0).
  const boxX = -360 - model.getComponent(UITransform)!.width;
  const timerX = -by.get("container")!.getComponent(UITransform)!.width / 2;
  const boxHeight = box.node.getComponent(UITransform)?.height || model.getComponent(UITransform)!.height;
  const progress = by.get("progress")!.getComponent(Sprite)!;
  const time = by.get("time_label")!.getComponent(Label)!;
  time.fontSize = 20;
  time.lineHeight = 22;
  time.color = new Color(81, 55, 59, 255);
  time.enableOutline = false;
  // Explicit idle status beside the original accumulated-income control.
  const statusNode = new Node("hook_status");
  statusNode.layer = root.layer;
  statusNode.addComponent(UITransform).setContentSize(130, 28);
  const button = upgrade.getComponent(UITransform)!;
  statusNode.setPosition(-(button.width + 130) / 2, button.height / 2, 0);
  upgrade.addChild(statusNode);
  const status = statusNode.addComponent(Label);
  status.fontSize = 18;
  status.lineHeight = 24;
  status.color = new Color(255, 240, 207, 255);
  status.enableOutline = true;
  status.outlineColor = new Color(40, 20, 10, 255);
  status.outlineWidth = 2;

  const clock = new HookIncomeClock();
  let shown = false, collecting = false, action = "";
  let timer: ReturnType<typeof setInterval> | undefined;
  let cancelOpening: (() => void) | undefined;
  let claim = async () => {};
  let notice = (_message: string) => {};
  const draw = () => {
    if (!root.isValid) return;
    const state = clock.read(performance.now());
    time.string = state.loaded ? state.time : "--:--";
    progress.fillRange = state.progress;
    status.string = collecting ? "领取中…" : "挂机中…";
    if (!collecting && state.action !== action) {
      action = state.action;
      box.setToSetupPose();
      playSpine(box, action, true);
    }
  };
  const collect = async () => {
    if (collecting || !shown) return;
    const state = clock.read(performance.now());
    if (!state.loaded) return notice("挂机收益加载中，请稍后再试");
    if (!state.canClaim) return notice("需要累积一定收益才能领取噢~");
    collecting = true;
    draw();
    box.setToSetupPose();
    playSpine(box, state.openAction, false);
    try {
      const opened = await new Promise<boolean>(resolve => {
        const delay = setTimeout(() => { cancelOpening = undefined; resolve(true); }, 1500);
        cancelOpening = () => { clearTimeout(delay); cancelOpening = undefined; resolve(false); };
      });
      if (opened && shown && root.isValid) await claim();
    } catch (e) {
      console.warn("领取挂机收益失败:", e);
      if (root.isValid) notice("领取失败，请稍后重试");
    } finally {
      collecting = false;
      action = "";
      draw();
    }
  };
  model.on(Node.EventType.TOUCH_END, () => { void collect(); });
  const stop = () => { clearInterval(timer); timer = undefined; cancelOpening?.(); };
  root.on(Node.EventType.NODE_DESTROYED, () => { shown = false; stop(); });
  draw();
  return {
    fitBelowFormation(feetY: number) {
      // Scale the art around the centre of its timer. The chest retains its full tap area.
      const scale = Math.max(0, Math.min(1, (feetY - root.position.y - 12) / boxHeight));
      box.node.setScale(scale, scale, 1);
      box.node.setPosition(timerX + (boxX - timerX) * scale, 0, 0);
    },
    setIncome(seconds: number) { clock.set(seconds, performance.now()); draw(); },
    show(on: boolean) {
      shown = on;
      root.active = on;
      stop();
      if (on) { draw(); timer = setInterval(draw, 1000); }
    },
    onCollect(f: () => Promise<void>) { claim = f; },
    onNotice(f: (message: string) => void) { notice = f; },
  };
}

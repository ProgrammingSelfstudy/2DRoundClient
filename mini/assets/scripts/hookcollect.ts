// The top hourglass keeps the idle actions available while campaign stages play.
import { BlockInputEvents, Color, Graphics, Node, UITransform } from "cc";
import { HookIncomeClock } from "./hookincome";
import { uiButton, uiImage, uiLabel, uiNode, WHITE } from "./moduleui";

export async function buildHookCollect(parent: Node) {
  const root = uiNode(parent, "hook_menu", -149, 0, 98, 54);
  await uiImage(root, "hourglass", "ui/battledrama/battledrama.json", "battledrama_1032.png", -23, 0, 32, 36);
  const caption = uiLabel(root, "label", "挂机", 16, 0, 48, 32, 21, WHITE);
  caption.enableOutline = true;
  caption.outlineColor = new Color(55, 31, 13);
  caption.outlineWidth = 2;

  const panel = uiNode(parent, "hook_actions", -115, 0, 304, 192);
  panel.addComponent(BlockInputEvents);
  const plate = panel.addComponent(Graphics);
  plate.fillColor = new Color(49, 32, 22, 249);
  plate.strokeColor = new Color(160, 119, 67);
  plate.lineWidth = 2;
  plate.roundRect(-152, -96, 304, 192, 9); plate.fill(); plate.stroke();
  const rates = uiNode(panel, "hook_rates", 0, 61, 280, 54);
  const time = uiLabel(panel, "hook_time", "", -71, -4, 152, 32, 20, WHITE);
  const clock = new HookIncomeClock();
  let claiming = false;
  let claim = async () => {}, quick = () => {}, upgrade = () => {}, notice = (_message: string) => {};
  function draw() {
    const state = clock.read(performance.now());
    time.string = state.loaded ? "已挂机 " + state.time : "收益加载中";
  }
  let timer: ReturnType<typeof setInterval> | undefined;
  function show(on: boolean) {
    clearInterval(timer);
    panel.active = on;
    if (on) { draw(); timer = setInterval(draw, 1000); }
  }
  root.on(Node.EventType.TOUCH_END, () => show(!panel.active));
  const collect = async () => {
    if (claiming) return;
    const state = clock.read(performance.now());
    if (!state.loaded) return notice("挂机收益加载中，请稍后再试");
    if (!state.canClaim) return notice("需要累积一定收益才能领取噢~");
    claiming = true;
    show(false);
    try { await claim(); } catch { notice("领取失败，请稍后重试"); }
    finally { claiming = false; }
  };
  await Promise.all([
    uiButton(panel, "quick_hook", "快速挂机", -73, -57, 136, 51, () => { show(false); quick(); }),
    uiButton(panel, "claim_hook", "领取宝箱", 73, -57, 136, 51, collect),
    uiButton(panel, "encounter_btn", "挂机UP", 74, -4, 128, 42, () => { show(false); upgrade(); }),
  ]);
  panel.on(Node.EventType.NODE_DESTROYED, () => clearInterval(timer));
  show(false);
  return {
    rates,
    fit(top: number) {
      root.setPosition(root.position.x, top - 86, 0);
      panel.setPosition(panel.position.x, root.position.y - root.getComponent(UITransform)!.height / 2 - 98, 0);
    },
    close: () => show(false),
    setIncome(seconds: number) { clock.set(seconds, performance.now()); if (panel.active) draw(); },
    onCollect(f: typeof claim) { claim = f; },
    onQuick(f: typeof quick) { quick = f; },
    onStronger(f: typeof upgrade) { upgrade = f; },
    onNotice(f: typeof notice) { notice = f; },
  };
}

import { BlockInputEvents, Label, Node, UITransform, Vec3, view } from "cc";
import { loadJson } from "./cdn";
import { H, W } from "./design";
import { plainText, uiImage, uiLabel, uiNode } from "./moduleui";
import { spineNode } from "./spine";
import { blockInput, buildLayout, type LNode } from "./ui";

export async function buildCommonAlert(parent: Node) {
  const tree = await loadJson<LNode>("layouts/common/common_alert.json");
  const { root, byName } = await buildLayout(tree, parent, { hide: ["line", "close_btn"], panelImages: true });
  root.setPosition(-W / 2, -H / 2, 0);
  root.active = false;
  blockInput(root, W, H);
  const background = byName.get("background_panel")!;
  background.getComponent(UITransform)!.setContentSize(W * 3, H * 3);
  byName.get("main_panel")!.addComponent(BlockInputEvents);
  const message = byName.get("main_container")!;
  const { width, height } = message.getComponent(UITransform)!;
  const body = uiLabel(message, "message", "", 0, 0, width - 28, height, 25);
  const title = byName.get("title_label")!.getComponent(Label)!;
  const ok = byName.get("ok_btn")!, cancel = byName.get("cancel_btn")!;
  const okX = ok.position.x;
  ok.getChildByName("label")!.getComponent(Label)!.string = "确定";
  cancel.getChildByName("label")!.getComponent(Label)!.string = "取消";
  let accept: (() => void) | undefined;
  const close = () => { accept = undefined; root.active = false; };
  cancel.on(Node.EventType.TOUCH_END, close);
  background.on(Node.EventType.TOUCH_END, close);
  ok.on(Node.EventType.TOUCH_END, () => {
    const chosen = accept;
    close();
    chosen?.();
  });
  return {
    root, close,
    open(heading: string, text: string, callback?: () => void) {
      title.string = heading;
      body.string = plainText(text);
      cancel.active = !!callback;
      ok.setPosition(callback ? okX : 0, ok.position.y, 0);
      accept = callback;
      root.active = true;
    },
  };
}

// GuideMainView is Lua-built. The first campaign targets use a clear backdrop
// and the original hand on the actual button, with no caption in drama_data.lua.
export const GUIDE_HAND = "spine/fx/E55000/action";

export async function buildCampaignGuide(parent: Node, skip: () => void) {
  const root = uiNode(parent, "campaign_guide", 0, 0, W, H);
  root.active = false;
  const space = root.getComponent(UITransform)!;
  const blockers = Array.from({ length: 4 }, (_, index) => {
    const node = uiNode(root, `guide_touch_${index}`, 0, 0, 0, 0);
    node.addComponent(BlockInputEvents);
    return node;
  });
  const place = (i: number, left: number, bottom: number, right: number, top: number) => {
    const node = blockers[i];
    node.active = right > left && top > bottom;
    node.setPosition((left + right) / 2, (bottom + top) / 2, 0);
    node.getComponent(UITransform)!.setContentSize(Math.max(0, right - left), Math.max(0, top - bottom));
  };
  try {
    const hand = await spineNode(GUIDE_HAND, "action1", root);
    const dismiss = await uiImage(root, "skip_guide", "ui/common/common.json", "txt_cn_common_30011.png", 0, 0);
    dismiss.on(Node.EventType.TOUCH_END, skip);
    let target: Node | undefined;
    const fit = () => {
      if (!root.isValid) return;
      if (!target?.activeInHierarchy) { root.active = false; return; }
      const size = view.getVisibleSize(), x = size.width / 2, y = size.height / 2;
      const t = target.getComponent(UITransform)!;
      const corner = (px: number, py: number) => space.convertToNodeSpaceAR(t.convertToWorldSpaceAR(new Vec3(px, py, 0)));
      const ll = corner(-t.width * t.anchorX, -t.height * t.anchorY);
      const ur = corner(t.width * (1 - t.anchorX), t.height * (1 - t.anchorY));
      hand.node.setPosition((ll.x + ur.x) / 2, (ll.y + ur.y) / 2, 0);
      dismiss.setPosition(x - 90, y - 126, 0);
      // Swallow touches outside the target while leaving the button's own hit area open.
      place(0, -x, -y, ll.x, y);
      place(1, ur.x, -y, x, y);
      place(2, ll.x, -y, ur.x, ll.y);
      place(3, ll.x, ur.y, ur.x, y);
      root.active = true;
    };
    const resize = () => { void Promise.resolve().then(fit); };
    view.on("design-resolution-changed", resize);
    root.once(Node.EventType.NODE_DESTROYED, () => view.off("design-resolution-changed", resize));
    return { root, show(next?: Node) { target = next; fit(); } };
  } catch (error) {
    root.destroy();
    throw error;
  }
}

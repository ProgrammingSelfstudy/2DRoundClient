import { Color, Graphics, Label, Node, Sprite, UITransform, view } from "cc";
import { hasFile, spriteFrame } from "./cdn";
import type { GuideStep } from "./polishguide";
import { imageSlot } from "./polishstate";

const CREAM = new Color(255, 244, 216);
const BROWN = new Color(66, 40, 25, 248);

function nodeAt(parent: Node, name: string, x: number, y: number, w: number, h: number): Node {
  const node = new Node(name);
  node.layer = parent.layer;
  node.setPosition(x, y, 0);
  node.addComponent(UITransform).setContentSize(w, h);
  parent.addChild(node);
  return node;
}

function labelAt(parent: Node, name: string, text: string, x: number, y: number, w: number, h: number, size: number, color = CREAM): Label {
  const label = nodeAt(parent, name, x, y, w, h).addComponent(Label);
  label.string = text;
  label.fontSize = size;
  label.lineHeight = size + 7;
  label.color = color;
  label.horizontalAlign = Label.HorizontalAlign.CENTER;
  label.verticalAlign = Label.VerticalAlign.CENTER;
  label.overflow = Label.Overflow.SHRINK;
  return label;
}

function drawPlate(graphics: Graphics, w: number, h: number, fill: Color, edge: Color): void {
  graphics.clear();
  graphics.fillColor = fill;
  graphics.strokeColor = edge;
  graphics.lineWidth = 2;
  graphics.roundRect(-w / 2, -h / 2, w, h, 13);
  graphics.fill();
  graphics.stroke();
}

export function emptyNotice(parent: Node, x: number, y: number, width: number) {
  const root = nodeAt(parent, "empty_state", x, y, width, 110);
  drawPlate(root.addComponent(Graphics), width, 110, new Color(246, 224, 178), new Color(160, 112, 62));
  const title = labelAt(root, "title", "", 0, 19, width - 30, 40, 29, new Color(66, 40, 25));
  const detail = labelAt(root, "detail", "", 0, -22, width - 36, 40, 23, new Color(98, 62, 33));
  root.active = false;
  return (message = "", hint = "") => {
    root.active = !!message;
    title.string = message;
    detail.string = hint;
  };
}

export function redDot(parent: Node, x: number, y: number): Node {
  const node = nodeAt(parent, "claimable_dot", x, y, 20, 20);
  const g = node.addComponent(Graphics);
  g.fillColor = new Color(255, 230, 183);
  g.circle(0, 0, 10);
  g.fill();
  g.fillColor = new Color(190, 30, 27);
  g.circle(0, 0, 8);
  g.fill();
  node.active = false;
  return node;
}

export function showCampaignTabFallback(icon: Node): void {
  if (!icon.isValid) return;
  const panel = nodeAt(icon, "campaign_tab_fallback", 0, 0, 88, 54);
  drawPlate(panel.addComponent(Graphics), 88, 54, BROWN, new Color(213, 163, 91));
  labelAt(panel, "title", "闯关", 0, 0, 80, 48, 24);
}

// A known item/portrait remains identifiable if both the preferred and alternate images are missing.
export function bindIcon(sprite: Sprite, width: number, height: number, load = spriteFrame) {
  const host = sprite.node;
  let placeholder: Label | undefined;
  const fallback = (text: string) => {
    const ut = host.getComponent(UITransform)!;
    const x = (0.5 - ut.anchorX) * ut.width, y = (0.5 - ut.anchorY) * ut.height;
    const panel = nodeAt(host, "missing_image", x, y, width, height);
    drawPlate(panel.addComponent(Graphics), width, height, BROWN, new Color(168, 122, 78));
    return labelAt(panel, "image_name", text, 0, 0, width - 10, height - 8, width < 80 ? 18 : 23);
  };
  return imageSlot(load, (frame, text) => {
    sprite.spriteFrame = frame;
    if (text) {
      placeholder ??= fallback(text);
      placeholder.string = text;
    }
    if (placeholder) placeholder.node.parent!.active = !!text;
  }, () => sprite.isValid && host.isValid);
}

export function mountGuide(parent: Node, openCampaign: () => void, skip: () => void) {
  const root = nodeAt(parent, "first_campaign_guide", 0, 0, 0, 0);
  const plate = root.addComponent(Graphics);
  const copy = labelAt(root, "instructions", "", 0, 0, 300, 82, 25);
  copy.horizontalAlign = Label.HorizontalAlign.LEFT;
  const go = nodeAt(root, "open_campaign", 0, 0, 158, 84);
  drawPlate(go.addComponent(Graphics), 150, 64, new Color(122, 74, 32), new Color(213, 163, 91));
  labelAt(go, "label", "前往闯关", 0, 0, 148, 52, 24);
  go.on(Node.EventType.TOUCH_END, openCampaign);
  const dismiss = nodeAt(root, "skip_guide", 0, 0, 86, 84);
  labelAt(dismiss, "label", "跳过", 0, 0, 80, 56, 23, new Color(245, 211, 170));
  dismiss.on(Node.EventType.TOUCH_END, skip);
  let step: GuideStep | undefined;
  const fit = () => {
    const bottom = -view.getVisibleSize().height / 2;
    root.setPosition(step === "city" ? -24 : -72, bottom + (step === "city" ? 255 : 622), 0);
  };
  view.on("design-resolution-changed", fit);
  root.once(Node.EventType.NODE_DESTROYED, () => view.off("design-resolution-changed", fit));
  root.active = false;
  return (next?: GuideStep) => {
    if (!root.isValid) return;
    root.active = !!next;
    if (!next) { step = undefined; return; }
    root.setSiblingIndex(parent.children.length - 1);
    if (next === step) return;
    step = next;
    const city = next === "city";
    const width = city ? 582 : 510;
    drawPlate(plate, width, 104, BROWN, new Color(168, 122, 78));
    const textWidth = width - (city ? 278 : 114);
    copy.node.getComponent(UITransform)!.setContentSize(textWidth, 82);
    copy.node.setPosition((textWidth - width) / 2 + 22, 0, 0);
    copy.string = city ? "新手指引\n完成首次主线挑战" : "点「挑战 BOSS」，选好英雄后点「开战」。";
    go.active = city;
    go.setPosition(width / 2 - 164, 0, 0);
    dismiss.setPosition(width / 2 - 45, 0, 0);
    fit();
  };
}

export function existingIconPaths(...paths: string[]): string[] {
  return paths.filter(hasFile);
}

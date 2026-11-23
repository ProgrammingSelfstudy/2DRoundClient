import { Color, Label, Node, Sprite, type SpriteFrame } from "cc";
import { hasFile, spriteFrame } from "./cdn";
import { dungeonTap } from "./dungeonwidgets";
import { sizeOf } from "./inventorydialog";
import { playProfileClick } from "./profileprefs";
import { textAt } from "./socialstyle";
import { setRawSprite } from "./ui";

export function profileTap(node: Node, action: () => void) {
  dungeonTap(node, () => { playProfileClick(); action(); });
}

export function dimControl(node: Node, dim = true) {
  const sprite = node.getComponent(Sprite) ?? node.getChildByName("normal_img")?.getComponent(Sprite);
  if (sprite) sprite.grayscale = dim;
}

export function unavailableControl(node: Node, notice: (text: string) => void) {
  dimControl(node);
  profileTap(node, () => notice("暂未开放"));
}

export function profileImage(node: Node, fallback?: SpriteFrame) {
  let path = "";
  return (file?: string) => {
    const requested = file && hasFile(file) ? file : "";
    if (requested === path) return;
    path = requested;
    if (!requested) {
      const sprite = node.getComponent(Sprite);
      if (sprite) sprite.spriteFrame = fallback ?? null;
      return;
    }
    void spriteFrame(requested).then(frame => {
      if (node.isValid && requested === path) setRawSprite(node, frame);
    }, () => { if (requested === path) path = ""; });
  };
}

export function profileText(parent: Node, name: string, value: string, x: number, y: number, width: number, height: number,
  font: number, ink: Color) {
  const label = textAt(parent, name, value, x, y, width, height, font, ink, 0, 1);
  label.overflow = Label.Overflow.SHRINK;
  label.enableWrapText = true;
  label.verticalAlign = Label.VerticalAlign.TOP;
  return label;
}

export function centerPanel(panel: Node, container: Node) {
  const outer = sizeOf(container), inner = sizeOf(panel);
  panel.setPosition((.5 - outer.anchorX) * outer.width + (inner.anchorX - .5) * inner.width,
    (.5 - outer.anchorY) * outer.height + (inner.anchorY - .5) * inner.height, 0);
}

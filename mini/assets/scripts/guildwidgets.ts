import { BlockInputEvents, Color, EditBox, Graphics, HorizontalTextAlignment, Label, Node, UITransform, VerticalTextAlignment, view } from "cc";
import { H, W } from "./design";
import { uiLabel, uiNode } from "./moduleui";

export const guildInk = new Color(48, 41, 31);
export const guildMuted = new Color(101, 76, 48);
export const guildCream = new Color(248, 233, 197);
export const guildGold = new Color(235, 193, 115);
export const guildDark = new Color(27, 51, 55);
const paper = new Color(251, 239, 209);
const brown = new Color(127, 66, 45);
const green = new Color(36, 106, 91);

export function guildBox(parent: Node, name: string, x: number, y: number, w: number, h: number, fill: Color, radius = 0, rim?: Color) {
  const node = uiNode(parent, name, x, y, w, h);
  const drawing = node.addComponent(Graphics);
  drawing.fillColor = fill;
  drawing.roundRect(-w / 2, -h / 2, w, h, radius);
  drawing.fill();
  if (rim) {
    drawing.lineWidth = 2;
    drawing.strokeColor = rim;
    drawing.roundRect(-w / 2 + 1, -h / 2 + 1, w - 2, h - 2, radius);
    drawing.stroke();
  }
  return node;
}

export function guildText(parent: Node, name: string, text: string, x: number, y: number, w: number, h: number,
  size: number, color = guildInk, align = HorizontalTextAlignment.LEFT) {
  const label = uiLabel(parent, name, text, x, y, w, h, size, color);
  label.string = text;
  label.horizontalAlign = align;
  return label;
}

export function guildButton(parent: Node, title: string, x: number, y: number, w: number, h: number, tap?: () => void,
  style: "primary" | "secondary" | "danger" | "active" = "secondary") {
  const fill = !tap ? new Color(216, 204, 178) : { primary: green, secondary: paper, danger: brown, active: guildGold }[style];
  const darkText = !tap || style === "active" || style === "secondary";
  const node = guildBox(parent, title, x, y, w, h, fill, 9, darkText ? new Color(174, 138, 83) : undefined);
  const label = guildText(node, "label", title, 0, 0, w - 12, h - 2, 25, darkText ? guildInk : guildCream, HorizontalTextAlignment.CENTER);
  if (tap) node.on(Node.EventType.TOUCH_END, tap);
  return label;
}

export function guildInput(parent: Node, name: string, initial: string, placeholder: string, x: number, y: number, w: number, maxLength: number) {
  const h = 62;
  const node = guildBox(parent, name, x, y, w, h, paper, 8, new Color(164, 132, 88));
  const label = (key: string, color: Color) => {
    const caption = guildText(node, key, "", 0, 0, w - 18, h, 26, color);
    caption.node.getComponent(UITransform)!.setAnchorPoint(0, 1);
    caption.verticalAlign = VerticalTextAlignment.CENTER;
    caption.overflow = Label.Overflow.CLAMP;
    caption.enableWrapText = false;
    return caption;
  };
  const input = node.addComponent(EditBox);
  input.textLabel = label("text", guildInk);
  input.placeholderLabel = label("placeholder", guildMuted);
  input.inputMode = EditBox.InputMode.SINGLE_LINE;
  input.returnType = EditBox.KeyboardReturnType.DONE;
  input.placeholder = placeholder;
  input.maxLength = maxLength;
  input.string = initial;
  return input;
}

export interface GuildChoice { label: string; choose(): void; danger?: boolean }

export function buildGuildDialog(parent: Node) {
  const root = uiNode(parent, "guild_dialog", 0, 0, W, H);
  const shade = guildBox(root, "shade", 0, 0, W * 5, H * 5, new Color(13, 25, 30, 194));
  shade.addComponent(BlockInputEvents);
  const panel = uiNode(root, "dialog", 0, 0, 594, 540);
  const close = () => { root.active = false; };
  close();
  return {
    root, close,
    open(title: string, message: string, options: GuildChoice[] = []) {
      for (const node of panel.children.slice()) node.destroy();
      const height = 240 + options.length * 73;
      guildBox(panel, "paper", 0, 0, 594, height, guildCream, 17, guildGold);
      guildText(panel, "title", title, 0, height / 2 - 48, 526, 66, 38, guildInk, HorizontalTextAlignment.CENTER);
      guildText(panel, "message", message, 0, height / 2 - 132, 510, 96, 26, guildInk, HorizontalTextAlignment.CENTER);
      options.forEach((option, index) => guildButton(panel, option.label, 0, height / 2 - 224 - index * 73, 508, 62, () => {
        close();
        option.choose();
      }, option.danger ? "danger" : "primary"));
      guildButton(panel, options.length ? "取消" : "确定", 0, -height / 2 + 42, 240, 63, close);
      const visible = view.getVisibleSize();
      const scale = Math.min(1, visible.height / (height + 132));
      panel.setScale(scale, scale, 1);
      root.setSiblingIndex(parent.children.length - 1);
      root.active = true;
    },
  };
}

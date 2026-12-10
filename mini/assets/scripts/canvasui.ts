import { BlockInputEvents, Button, Color, EditBox, EventMouse, Graphics, HorizontalTextAlignment, Label, Node, UITransform, VerticalTextAlignment } from "cc";
import { H, W } from "./design";
import { uiLabel, uiNode, uiScroll } from "./moduleui";
import { solidSprite } from "./ui";

export const canvasColors = {
  paper: new Color(42, 27, 19),
  panel: new Color(58, 39, 29),
  line: new Color(141, 99, 61),
  ink: new Color(255, 240, 213),
  muted: new Color(225, 197, 165),
  accent: new Color(239, 188, 114),
  error: new Color(255, 183, 163),
};

export function canvasPanel(parent: Node, name: string, width: number, height: number, x = 0, y = 0) {
  const node = uiNode(parent, name, x, y, width, height);
  const graphics = node.addComponent(Graphics);
  graphics.fillColor = canvasColors.paper;
  graphics.strokeColor = canvasColors.line;
  graphics.lineWidth = 2;
  graphics.roundRect(-width / 2, -height / 2, width, height, 14);
  graphics.fill();
  graphics.stroke();
  node.addComponent(BlockInputEvents);
  return node;
}

export function canvasText(parent: Node, name: string, value: string, x: number, y: number, width: number, height: number,
  size = 25, color = canvasColors.ink, align = HorizontalTextAlignment.LEFT) {
  const label = uiLabel(parent, name, "", x, y, width, height, size, color);
  label.string = value;
  label.horizontalAlign = align;
  return label;
}

export function canvasButton(parent: Node, name: string, title: string, x: number, y: number, w: number, h: number,
  action: () => void, primary = false) {
  const node = uiNode(parent, name, x, y, w, h);
  const normalColor = primary ? canvasColors.accent : new Color(83, 54, 32);
  const disabledColor = new Color(64, 52, 42);
  solidSprite(node, normalColor);
  const button = node.addComponent(Button);
  button.target = node;
  button.transition = Button.Transition.COLOR;
  button.normalColor = normalColor;
  button.hoverColor = primary ? new Color(255, 215, 156) : new Color(114, 76, 47);
  button.pressedColor = primary ? new Color(212, 156, 81) : new Color(101, 66, 39);
  button.disabledColor = disabledColor;
  const label = canvasText(node, "label", title, 0, 0, w - 14, h - 8, 24,
    primary ? canvasColors.paper : canvasColors.ink, HorizontalTextAlignment.CENTER);
  node.on(Button.EventType.CLICK, action);
  return { node, button, label, setEnabled(enabled: boolean, selected = false) {
    const highlighted = selected || (enabled && primary);
    button.disabledColor = selected ? canvasColors.accent : disabledColor;
    label.color = highlighted ? canvasColors.paper : enabled ? canvasColors.ink : canvasColors.muted;
    button.interactable = enabled;
  } };
}

export function canvasEdit(parent: Node, name: string, placeholder: string, x: number, y: number, width: number, height: number,
  options: { multiline?: boolean; numeric?: boolean; limit?: number } = {}) {
  const node = uiNode(parent, name, x, y, width, height);
  const frame = solidSprite(node, canvasColors.panel).spriteFrame;
  const text = canvasText(node, "TEXT_LABEL", "", 0, 0, width - 18, height - 10);
  const hint = canvasText(node, "PLACEHOLDER_LABEL", placeholder, 0, 0, width - 18, height - 10, 25, canvasColors.muted);
  for (const label of [text, hint]) {
    label.node.getComponent(UITransform)!.setAnchorPoint(0, 1);
    label.overflow = Label.Overflow.CLAMP;
  }
  const box = node.addComponent(EditBox);
  box.backgroundImage = frame;
  box.textLabel = text;
  box.placeholderLabel = hint;
  box.placeholder = placeholder;
  box.maxLength = options.limit ?? 160;
  box.inputMode = options.multiline ? EditBox.InputMode.ANY :
    options.numeric ? EditBox.InputMode.DECIMAL : EditBox.InputMode.SINGLE_LINE;
  box.returnType = EditBox.KeyboardReturnType.DONE;
  for (const label of [text, hint]) {
    label.lineHeight = options.multiline ? 31 : height - 10;
    label.verticalAlign = options.multiline ? VerticalTextAlignment.TOP : VerticalTextAlignment.CENTER;
  }
  return box;
}

export function canvasModal(parent: Node, name: string, width: number, height: number) {
  const root = uiNode(parent, name, 0, 0, W, H);
  const scrim = uiNode(root, "scrim", 0, 0, W * 3, H * 3);
  solidSprite(scrim, new Color(16, 10, 7, 205));
  scrim.addComponent(BlockInputEvents);
  const panel = canvasPanel(root, "panel", width, height);
  root.active = false;
  return {
    root,
    panel,
    show(show: boolean) {
      if (show && root.parent) root.setSiblingIndex(root.parent.children.length - 1);
      root.active = show;
    },
  };
}

export function canvasScroll(parent: Node, name: string, x: number, y: number, width: number, height: number) {
  const node = uiNode(parent, name, x, y, width, height);
  const scroll = uiScroll(node, "y", true);
  node.on(Node.EventType.MOUSE_WHEEL, (event: EventMouse) => {
    scroll.scrollTo(scroll.offset() - event.getScrollY());
    event.propagationStopped = true;
  });
  return { node, ...scroll };
}

export interface CanvasChoice {
  value: string;
  label: string;
  disabled?: boolean;
}

export function canvasChoice(parent: Node, host: Node, name: string, caption: string, x: number, y: number, width: number, height: number,
  changed: (value: string) => void) {
  let choices: readonly CanvasChoice[] = [];
  let value = "";
  let popup: Node | undefined;
  const close = () => { popup?.destroy(); popup = undefined; };
  const control = canvasButton(parent, name, caption, x, y, width, height, open);
  const refresh = () => {
    const active = choices.find(item => item.value === value);
    control.label.string = active ? caption + " · " + active.label : caption;
  };
  function open() {
    if (popup || choices.length === 0) return;
    const rowHeight = 58;
    const listHeight = Math.min(660, choices.length * rowHeight);
    const { root, panel, show } = canvasModal(host, name + "_choices", 622, listHeight + 94);
    popup = root;
    canvasText(panel, "heading", caption, -24, listHeight / 2 + 7, 490, 50, 28);
    canvasButton(panel, "close", "关闭", 247, listHeight / 2 + 7, 90, 48, close);
    const scroll = canvasScroll(panel, "choices", 0, -34, 578, listHeight);
    const add = (choice: CanvasChoice, index: number) => {
      const option = canvasButton(scroll.content, "option_" + choice.value, choice.label, 289,
        -rowHeight * (index + 0.5), 560, 52, () => {
          if (scroll.moved() > 12) return;
          value = choice.value;
          refresh();
          close();
          changed(value);
        }, choice.value === value);
      option.button.interactable = !choice.disabled;
    };
    choices.forEach(add);
    scroll.resize(choices.length * rowHeight);
    const index = choices.findIndex(item => item.value === value);
    scroll.scrollTo(Math.max(0, index * rowHeight - listHeight / 2));
    show(true);
  }
  control.node.once(Node.EventType.NODE_DESTROYED, close);
  return {
    node: control.node,
    button: control.button,
    label: control.label,
    get value() { return value; },
    set value(next: string) { value = next; refresh(); },
    setChoices(items: readonly CanvasChoice[], next = value) {
      choices = items;
      value = items.find(item => item.value === next && !item.disabled)?.value ??
        items.find(item => !item.disabled)?.value ?? "";
      refresh();
    },
  };
}

export function canvasRows(scroll: ReturnType<typeof canvasScroll>, lines: readonly { text: string; heading?: boolean }[]) {
  const width = scroll.node.getComponent(UITransform)!.width;
  let offset = 0;
  scroll.clear();
  lines.forEach(({ text, heading }, index) => {
    const font = heading ? 26 : 22;
    const line = font + 7;
    const approximateRows = text.split("\n").reduce((total, row) => {
      const columns = Array.from(row).reduce((count, char) => count + (char.charCodeAt(0) > 255 ? 1 : 0.6), 0);
      return total + Math.max(1, Math.ceil(columns / ((width - 24) / font)));
    }, 0);
    const height = approximateRows * line + (heading ? 20 : 8);
    const label = canvasText(scroll.content, "row_" + index, text, width / 2, -offset - height / 2, width - 24, height, font,
      heading ? canvasColors.accent : canvasColors.ink);
    label.verticalAlign = VerticalTextAlignment.TOP;
    offset += height;
  });
  scroll.resize(offset + 12);
}

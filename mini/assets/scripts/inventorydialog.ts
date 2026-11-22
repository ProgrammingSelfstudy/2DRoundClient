import { BlockInputEvents, Color, Graphics, HorizontalTextAlignment, Label, Mask, Node, Sprite, UIOpacity } from "cc";
import type { SpriteFrame } from "cc";
import { atlasFrame, hasFile, spriteFrame } from "./cdn";
import { H, W } from "./design";
import { INK, WHITE, uiLabel, uiNode } from "./moduleui";
import { dragScroll } from "./widgets";

interface Button { label: string; tap(): void; disabled?: boolean }
export interface InventoryRow { name: string; detail?: string; icon?: string; tap?(): void; selected?: boolean }
interface Quantity { count: number; max: number; change(count: number): void }
export interface InventoryView {
  title: string;
  copy?: string;
  rows?: InventoryRow[];
  quantity?: Quantity;
  buttons?: Button[];
  busy?: boolean;
}
export interface InventoryDialogScope {
  active(): boolean;
  render(view: InventoryView): void;
  close(): void;
}

const WIDTH = 648;
const PAPER = new Color(249, 235, 204, 255);
const BORDER = new Color(117, 75, 44, 255);
const STRIPE = new Color(239, 216, 173, 255);
const CHECKED = new Color(218, 191, 139, 255);
const SMALL_INK = new Color(106, 74, 49, 255);

export async function buildInventoryDialog(parent: Node) {
  const root = uiNode(parent, "inventory_dialog", 0, 0, W, H);
  root.active = false;
  const shade = uiNode(root, "shade", 0, 0, W * 3, H * 3);
  shade.addComponent(BlockInputEvents);
  const dim = shade.addComponent(Graphics);
  dim.fillColor = new Color(25, 16, 11, 182);
  dim.rect(-W * 1.5, -H * 1.5, W * 3, H * 3);
  dim.fill();
  const buttonFrame = await atlasFrame("ui/common/common.json", "common_1017.png", [17, 17, 24, 17]).catch(() => null);
  let panel: Node | undefined;
  let version = 0;
  let busy = false;
  const close = () => { version++; root.active = false; panel?.destroy(); panel = undefined; };

  function button(p: Node, label: string, x: number, y: number, w: number, tap: () => void, disabled = false, frame?: SpriteFrame) {
    const n = uiNode(p, label, x, y, w, 64);
    if (frame) {
      const sprite = n.addComponent(Sprite);
      sprite.sizeMode = Sprite.SizeMode.CUSTOM;
      sprite.type = Sprite.Type.SLICED;
      sprite.spriteFrame = frame;
    } else {
      band(n, w, 64, BORDER);
    }
    uiLabel(n, "caption", label, 0, 0, w - 12, 54, 27, WHITE);
    if (disabled) n.addComponent(UIOpacity).opacity = 145;
    else n.on(Node.EventType.TOUCH_END, (e: { propagationStopped: boolean }) => { e.propagationStopped = true; tap(); });
  }

  return {
    root, close,
    open(source: Node, initial: InventoryView): InventoryDialogScope {
      const mine = ++version;
      root.active = true;
      let lastTitle = "";
      let scrollState: { node: Node; base: number } | undefined;
      const active = () => root.isValid && root.activeInHierarchy && source.isValid && source.activeInHierarchy && mine === version;
      function render(view: InventoryView) {
        if (!active()) return;
        busy = !!view.busy;
        const offset = view.title === lastTitle && scrollState ? scrollState.node.position.y - scrollState.base : 0;
        lastTitle = view.title;
        scrollState = undefined;
        if (panel) { panel.active = false; panel.destroy(); }
        const rows = view.rows ?? [];
        const actions = view.buttons ?? [];
        const copyHeight = view.copy ? Math.max(50, textLines(view.copy) * 33 + 20) : 0;
        const contentHeight = copyHeight + rows.length * 82;
        const viewHeight = Math.max(0, Math.min(contentHeight, 650));
        const footer = (view.quantity ? 78 : 0) + (actions.length ? 84 : 0);
        const height = 110 + viewHeight + footer;
        panel = uiNode(root, "panel", 0, 0, WIDTH, height);
        const p = panel;
        band(p, WIDTH, height, PAPER, BORDER);
        uiLabel(p, "title", view.title, -39, height / 2 - 50, WIDTH - 170, 58, 33);
        button(p, "关闭", WIDTH / 2 - 56, height / 2 - 50, 84, close, busy);

        if (contentHeight > 0) {
          const list = uiNode(p, "scroll", 0, height / 2 - 94 - viewHeight / 2, WIDTH - 44, viewHeight);
          list.addComponent(Mask).type = Mask.Type.GRAPHICS_RECT;
          const base = viewHeight / 2, travel = contentHeight - viewHeight;
          const content = uiNode(list, "entries", 0, base + Math.min(travel, offset), WIDTH - 44, viewHeight);
          const scroll = dragScroll(list, content, "y");
          scroll.range(base, base + travel);
          scrollState = { node: content, base };
          list.on(Node.EventType.MOUSE_WHEEL, (e: { getScrollY(): number }) => {
            const y = Math.min(base + travel, Math.max(base, content.position.y - e.getScrollY()));
            content.setPosition(0, y, 0);
          });
          if (view.copy) {
            const text = uiLabel(content, "description", view.copy, 0, -copyHeight / 2, WIDTH - 76, copyHeight - 12, 26);
            text.horizontalAlign = HorizontalTextAlignment.LEFT;
          }
          let y = -copyHeight - 41;
          for (const row of rows) {
            const n = uiNode(content, "entry", 0, y, WIDTH - 60, 74);
            band(n, WIDTH - 60, 74, row.selected ? CHECKED : STRIPE);
            if (row.icon) itemIcon(n, row.icon, -WIDTH / 2 + 69);
            const w = WIDTH - (row.icon ? 158 : 94);
            const x = row.icon ? 34 : 0;
            const name = uiLabel(n, "name", row.name, x, row.detail ? 13 : 0, w, 33, 26);
            name.horizontalAlign = HorizontalTextAlignment.LEFT;
            if (row.detail) {
              const detail = uiLabel(n, "detail", row.detail, x, -17, w, 30, 21, SMALL_INK);
              detail.horizontalAlign = HorizontalTextAlignment.LEFT;
            }
            if (row.tap && !busy) n.on(Node.EventType.TOUCH_END, () => {
              if (active() && scroll.moved() < 12) row.tap!();
            });
            y -= 82;
          }
        }

        if (view.quantity) {
          const { count, max, change } = view.quantity;
          const y = -height / 2 + (actions.length ? 125 : 42);
          button(p, "减", -254, y, 76, () => change(count - 1), busy || count <= 1);
          uiLabel(p, "quantity", `数量 ${count.toLocaleString()} / ${max.toLocaleString()}`, -82, y, 245, 64, 27);
          button(p, "加", 87, y, 76, () => change(count + 1), busy || count >= max);
          button(p, "最大", 224, y, 144, () => change(max), busy || count >= max);
        }
        const stride = Math.min(210, (WIDTH - 48) / Math.max(actions.length, 1));
        actions.forEach((a, i) => button(p, a.label, (i - (actions.length - 1) / 2) * stride,
          -height / 2 + 49, stride - 16, a.tap, busy || !!a.disabled, buttonFrame ?? undefined));
      }
      render(initial);
      return { active, render, close: () => { if (active()) close(); } };
    },
  };
}

function band(node: Node, width: number, height: number, color: Color, border?: Color) {
  const g = node.addComponent(Graphics);
  g.fillColor = color;
  g.roundRect(-width / 2, -height / 2, width, height, 12);
  g.fill();
  if (border) {
    g.lineWidth = 3;
    g.strokeColor = border;
    g.roundRect(-width / 2, -height / 2, width, height, 12);
    g.stroke();
  }
}

function itemIcon(parent: Node, path: string, x: number) {
  if (!hasFile(path)) return;
  const node = uiNode(parent, "icon", x, 0, 61, 61);
  const s = node.addComponent(Sprite);
  s.sizeMode = Sprite.SizeMode.CUSTOM;
  void spriteFrame(path).then(frame => { if (s.isValid) s.spriteFrame = frame; }, () => {});
}

function textLines(text: string) {
  return text.split("\n").reduce((count, line) => count + Math.max(1, Math.ceil(Array.from(line).length / 21)), 0);
}

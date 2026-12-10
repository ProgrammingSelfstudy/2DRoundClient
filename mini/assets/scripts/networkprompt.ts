import { BlockInputEvents, HorizontalTextAlignment, Input, KeyCode, Node, input } from "cc";
import { canvasButton, canvasColors, canvasModal, canvasPanel, canvasText } from "./canvasui";
import { H } from "./design";

export function mountNetworkPrompt(parent: Node, onAction: () => void) {
  const dialog = canvasModal(parent, "network_prompt", 600, 320);
  const banner = canvasPanel(parent, "network_reconnecting", 370, 58, 0, H / 2 - 54);
  const title = canvasText(dialog.panel, "title", "", 0, 96, 524, 54, 34);
  const detail = canvasText(dialog.panel, "message", "", 0, 11, 524, 104, 26, canvasColors.muted);
  const action = canvasButton(dialog.panel, "action", "", 0, -96, 524, 70, onAction, true);
  canvasText(banner, "message", "正在重新连接…", 0, 0, 344, 54, 24, canvasColors.ink, HorizontalTextAlignment.CENTER);
  banner.getComponent(BlockInputEvents)!.enabled = false;
  banner.active = false;
  const accept = (event: { keyCode: KeyCode }) => {
    if (event.keyCode === KeyCode.ENTER && dialog.root.activeInHierarchy && action.button.interactable) onAction();
  };
  input.on(Input.EventType.KEY_DOWN, accept);
  dialog.root.once(Node.EventType.NODE_DESTROYED, () => input.off(Input.EventType.KEY_DOWN, accept));
  return {
    show(heading: string, message: string, label: string, busy = false) {
      banner.active = false;
      title.string = heading;
      detail.string = message;
      action.label.string = label;
      action.button.interactable = !busy;
      dialog.show(true);
    },
    reconnecting() {
      dialog.show(false);
      banner.setSiblingIndex(parent.children.length - 1);
      banner.active = true;
    },
    hide() {
      banner.active = false;
      dialog.show(false);
    },
    dispose() {
      input.off(Input.EventType.KEY_DOWN, accept);
      dialog.root.destroy();
      banner.destroy();
    },
  };
}

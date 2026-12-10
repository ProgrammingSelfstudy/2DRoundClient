import { EventMouse, HorizontalTextAlignment, Input, KeyCode, Label, Node, Sprite, UITransform, input } from "cc";
import { atlasFrame, hasFile, loadJson } from "./cdn";
import { uiButton, uiImage, uiNode, uiPanel, uiScroll, uiWindow } from "./moduleui";
import { buildLayout, setRawSprite, type LNode } from "./ui";

export interface RealmChoice {
  value: string;
  label: string;
  disabled: boolean;
  maintenance: boolean;
}

const WINDOW = "layouts/login/server_panel_view.json";
const TAB = "layouts/login/server_list_item.json";
const CELL = "layouts/login/server_cell.json";
const ATLAS = "ui/login/login2.json";

async function realmDialog(parent: Node, realms: readonly RealmChoice[], selected: string, select: (id: string) => void) {
  const recovered = [WINDOW, TAB, CELL].every(hasFile);
  const window = recovered ? await uiWindow(parent, WINDOW) : await uiPanel(parent, "选择服务器");
  const { root, byName } = window;
  root.name = "login_realm_choices";
  try {
    const viewport = recovered ? byName.get("server_scroll_view")! :
      uiNode(byName.get("container")!, "server_scroll_view", 0, 42, 580, 710);
    const rowHeight = 86;
    const scroll = uiScroll(viewport, "y", true);
    viewport.on(Node.EventType.MOUSE_WHEEL, (event: EventMouse) => {
      scroll.scrollTo(scroll.offset() - event.getScrollY());
      event.propagationStopped = true;
    });
    const choose = (realm: RealmChoice) => {
      if (!realm.disabled && scroll.moved() <= 12) select(realm.value);
    };

    if (recovered) {
      const [tabLayout, cellLayout, openMark, maintenanceMark] = await Promise.all([
        loadJson<LNode>(TAB), loadJson<LNode>(CELL), atlasFrame(ATLAS, "login2_1000.png"), atlasFrame(ATLAS, "login2_1002.png"),
      ]);
      const title = byName.get("win_title")!.getComponent(Label)!;
      title.node.getComponent(UITransform)!.setContentSize(270, 55);
      title.fontSize = 30;
      title.lineHeight = 38;
      const list = byName.get("server_list")!;
      const tab = await buildLayout(tabLayout, list);
      tab.root.setPosition(0, list.getComponent(UITransform)!.height / 2 - rowHeight);
      tab.byName.get("select_bg")!.active = true;
      const tabText = tab.byName.get("list_desc")!.getComponent(Label)!;
      tabText.node.getComponent(UITransform)!.setContentSize(184, 38);
      tabText.string = "全部区服";
      await Promise.all(realms.map(async (realm, index) => {
        const row = await buildLayout(cellLayout, scroll.content, { hide: ["role_info", "server_id", "state_icon", "close_icon"] });
        row.root.name = "option_" + realm.value;
        row.root.setPosition(0, -(index + 1) * rowHeight);
        row.byName.get("select_bg")!.active = realm.value === selected;
        const name = row.byName.get("server_name")!.getComponent(Label)!;
        name.node.setPosition(79, 43);
        const transform = name.node.getComponent(UITransform)!;
        transform.setAnchorPoint(0, 0.5);
        transform.setContentSize(328, 42);
        name.horizontalAlign = HorizontalTextAlignment.LEFT;
        name.string = realm.label;
        const mark = row.byName.get("icon_state")!;
        setRawSprite(mark, realm.maintenance ? maintenanceMark : openMark);
        mark.active = realm.maintenance || !realm.disabled;
        row.root.on(Node.EventType.TOUCH_END, () => choose(realm));
      }));
    } else {
      await Promise.all(realms.map(async (realm, index) => {
        const width = viewport.getComponent(UITransform)!.width;
        const item = await uiButton(scroll.content, "option_" + realm.value,
          realm.value === selected ? "✓ " + realm.label : realm.label, width / 2, -(index + 0.5) * rowHeight, width - 18, 68, () => choose(realm));
        item.getComponent(Sprite)!.grayscale = realm.disabled;
      }));
    }
    scroll.resize(realms.length * rowHeight);
    const index = realms.findIndex(realm => realm.value === selected);
    scroll.scrollTo((index + 0.5) * rowHeight - viewport.getComponent(UITransform)!.height / 2);
    return window;
  } catch (error) {
    root.destroy();
    throw error;
  }
}

export async function buildRealmPicker(parent: Node, onError: () => void) {
  let realms: readonly RealmChoice[] = [];
  let selected = "", busy = false, opening = false, request = 0;
  let changed = (_realm: string) => {};
  let dialog: Node | undefined;
  const close = () => {
    request++;
    opening = false;
    dialog?.destroy();
    dialog = undefined;
  };
  const button = await uiButton(parent, "login_realm", "区服", 0, 72, 356, 54, () => void open());
  const label = button.getChildByName("label")!.getComponent(Label)!;
  label.node.getComponent(UITransform)!.setContentSize(296, 48);
  label.node.setPosition(-13, 0);
  const arrow = await uiImage(button, "realm_arrow", "ui/common/common.json", "common_1041.png", 149, 0, 24, 24);
  arrow.angle = 90;
  button.active = false;

  async function open() {
    if (busy || opening || dialog || realms.length < 2) return;
    const visit = ++request;
    opening = true;
    try {
      const window = await realmDialog(parent, realms, selected, id => {
        selected = id;
        refresh();
        close();
        changed(id);
      });
      if (visit !== request || !parent.activeInHierarchy) {
        window.root.destroy();
        return;
      }
      dialog = window.root;
      window.byName.get("close_btn")!.on(Node.EventType.TOUCH_END, close);
      window.byName.get("background")?.on(Node.EventType.TOUCH_END, close);
      window.show(true);
    } catch (error) {
      if (visit === request) {
        console.error("login realm list:", error);
        onError();
      }
    } finally {
      if (visit === request) opening = false;
    }
  }
  const onKey = (event: { keyCode: KeyCode }) => {
    if (event.keyCode === KeyCode.ESCAPE && (opening || dialog?.activeInHierarchy)) close();
  };
  input.on(Input.EventType.KEY_DOWN, onKey);
  button.once(Node.EventType.NODE_DESTROYED, () => input.off(Input.EventType.KEY_DOWN, onKey));
  function refresh() {
    label.string = realms.find(realm => realm.value === selected)?.label ?? "选择区服";
  }
  return {
    close,
    setBusy(value: boolean) {
      busy = value;
      button.getComponent(Sprite)!.grayscale = busy;
      if (busy) close();
    },
    setRealms(items: readonly RealmChoice[], current: string, onChange: (id: string) => void) {
      close();
      realms = items;
      selected = current;
      changed = onChange;
      button.active = realms.length > 1;
      refresh();
    },
  };
}

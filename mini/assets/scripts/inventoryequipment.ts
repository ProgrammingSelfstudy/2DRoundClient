import { Color, HorizontalTextAlignment, Label, Node, Sprite } from "cc";
import type { App } from "./app";
import {
  buildGoodsCell, caption, COMMON, inventoryWindow, itemName, loadInventoryLayout, picture, place,
  quantityLabel, replaceSprite, setArt, sizeOf, touch, type InventoryArt, type InventoryDialogScope,
} from "./inventorydialog";
import { buildEquipTip } from "./inventorytips";
import { attributeArt, equipmentScore, EQUIPMENT_BAG, findSlot, ordinaryEquipment, type Slot, type WornEquipment } from "./inventorymodel";
import type { InventoryUI } from "./inventoryui";
import { uiNode, uiScroll } from "./moduleui";
import type { Msg } from "./shared/proto/codec";
import { buildLayout } from "./ui";
import { H, W } from "./design";

const BROWN = new Color(118, 69, 25);
const SCORE = new Color(169, 90, 29);

function rowLabel(parent: Node, text: string, x: number, y: number, width: number, fontSize: number, color = BROWN) {
  const label = quantityLabel(parent, text, x, y, width, fontSize, color);
  sizeOf(label.node).setAnchorPoint(0, 0);
  label.horizontalAlign = HorizontalTextAlignment.LEFT;
  label.enableWrapText = false;
  return label;
}

async function buildClothPanel(parent: Node, scope: InventoryDialogScope, assets: InventoryArt,
  choices: Slot[], worn: Slot | undefined,
  actions: { wear(s: Slot): void; remove(): void; detail(s: Slot): void }) {
  const shell = await inventoryWindow(parent, "common/common_window", scope.back);
  const bg = shell.byName.get("background")!;
  sizeOf(bg).setContentSize(W, H);
  await replaceSprite(bg, "bg/bigbg_2.webp");
  const title = shell.byName.get("win_title")!.getComponent(Label)!;
  title.string = "装备更换";
  title.fontSize = 28;
  title.lineHeight = 34;
  sizeOf(title.node).setContentSize(420, 46);
  const container = shell.byName.get("container")!;
  const [panelTree, itemTree] = await Promise.all([
    loadInventoryLayout("hero/equip_cloth_panel"), loadInventoryLayout("hero/equip_cloth_item"),
  ]);
  const panel = await buildLayout(panelTree, container);
  place(panel.root, (sizeOf(container).width - sizeOf(panel.root).width) / 2,
    (sizeOf(container).height - sizeOf(panel.root).height) / 2);
  const main = panel.byName.get("main_panel")!;

  async function row(p: Node, item: Slot, x: number, y: number, equipped: boolean, moved: () => number) {
    const { root, byName } = await buildLayout(itemTree, p);
    place(root, x, y);
    const body = byName.get("main_panel")!;
    const btn = byName.get("lev_btn")!;
    caption(btn, equipped ? "卸下" : "穿戴");
    if (equipped) {
      await Promise.all([
        setArt(byName.get("bg")!.getComponent(Sprite)!, COMMON, "common_1020", [6, 7, 8, 8]),
        setArt(btn.getComponent(Sprite)!, COMMON, "common_1018", [17, 20, 30, 23]),
      ]);
    }
    touch(btn, () => { if (moved() < 12) { if (equipped) actions.remove(); else actions.wear(item); } });
    const cell = await buildGoodsCell(body, assets, .9);
    cell.move(75, 80);
    cell.show({ ...item, quantity: 1 });
    touch(cell.root, () => { if (moved() < 12) actions.detail(item); });
    const attrs = item.main_attr ?? [];
    rowLabel(body, itemName(assets.items, item.base_id), 150, 102, 336, 24);
    rowLabel(body, `等级：${assets.art.items[item.base_id]?.[2] ?? 0}`, 150, 69, 144, 20);
    rowLabel(body, `评分：${equipmentScore(assets.art, attrs)}`, 300, 70, 178, 24, SCORE);
    await Promise.all(attrs.map(async ({ attr_id, attr_val }, i) => {
      const [name, frame] = attributeArt(attr_id);
      const x = 155 + i * 150;
      if (frame) await setArt(picture(body, `attr_${i}`, x + 10, 42, 22, 22), COMMON, frame);
      rowLabel(body, `${name}：${attr_val}`, x + 22, 27, 123, 22);
    }));
  }

  if (worn) await row(main, worn, 12, 605, true, () => 0);
  if (!choices.length) {
    const empty = picture(main, "empty_equipment", 335, 370, 200, 200);
    await replaceSprite(empty.node, "bg/bigbg_3.webp");
    quantityLabel(main, "背包中无可穿戴装备", 335, 250, 350, 24, BROWN);
    return;
  }
  const height = worn ? 555 : 712;
  const viewport = uiNode(main, "equipment_scroll", 0, 0, 620, height);
  place(viewport, 322, 46 + height / 2);
  const list = uiScroll(viewport);
  await Promise.all(choices.map((item, i) => row(list.content, item, 0, -150 * (i + 1) - 6, false, list.moved)));
  list.resize(choices.length * 150 + 6);
}

export function inventoryEquipment(app: App, ui: InventoryUI) {
  const { session, store } = app;
  const pieces = (m: Msg) => (m.eqms as unknown as WornEquipment[]) ?? [];
  const observe = (listener: (id: number, worn: WornEquipment[], m: Msg) => void) =>
    session.on(11012, m => listener(Number(m.partner_id), pieces(m), m));
  const owned = (id: number) => store.heroes.some(h => h.partner_id === id);

  async function getWorn(partnerId: number) {
    await app.ensureConnected();
    const reply = await session.request(11026, { partner_ids: [{ partner_id: partnerId }] }, 11026);
    const hero = (reply.partners as Msg[]).find(p => Number(p.partner_id) === partnerId);
    if (!hero) throw new Error("英雄已不在队伍中");
    return pieces(hero);
  }

  function showSlot(source: Node, partnerId: number, pos: number) {
    ui.present(source, async (parent, scope) => {
      const [assets, equipment] = await Promise.all([ui.assets(), getWorn(partnerId)]);
      const worn = equipment.find(e => e.type === pos);
      const remove = () => {
        if (worn) void ui.mutate(scope, () => owned(partnerId)
          ? { cmd: 11011, payload: { partner_id: partnerId, pos_id: worn.id } } : null);
      };
      const details = (slot: Slot) => ui.push(scope, async p => {
        const meta = (await ui.details([slot.base_id])).get(slot.base_id);
        await buildEquipTip(p, scope.back, assets, slot, meta);
      });
      const choose = async (p: Node, current?: Slot) => {
        const choices = ui.stack(EQUIPMENT_BAG).filter(s => s.id && s.quantity > 0 && ordinaryEquipment(assets.items, s.base_id)
          && assets.items[s.base_id][2] === pos && s.base_id !== worn?.base_id)
          .sort((a, b) => equipmentScore(assets.art, b.main_attr ?? []) - equipmentScore(assets.art, a.main_attr ?? []) || b.base_id - a.base_id);
        await buildClothPanel(p, scope, assets, choices, current, {
          detail: details, remove,
          wear(candidate) {
            void ui.mutate(scope, () => {
              const live = findSlot(ui.stack(EQUIPMENT_BAG), candidate);
              return live && owned(partnerId) ? { cmd: 11010, payload: { partner_id: partnerId, item_id: live.id! } } : null;
            });
          },
        });
      };
      if (!worn) { await choose(parent); return; }
      const meta = (await ui.details([worn.base_id])).get(worn.base_id);
      const slot = { id: worn.id, base_id: worn.base_id, quantity: 1, main_attr: meta?.main_attr };
      await buildEquipTip(parent, scope.back, assets, slot, meta, { label: "卸下", tap: remove },
        { label: "更换", tap: () => ui.push(scope, p => choose(p, slot)) });
    });
  }

  function oneKey(source: Node, partnerId: number, takeOff: boolean) {
    void ui.mutate({ active: () => source.isValid && source.activeInHierarchy }, () => {
      if (!owned(partnerId)) return null;
      return takeOff ? { cmd: 11011, payload: { partner_id: partnerId, pos_id: 0 } }
        : { cmd: 11010, payload: { partner_id: partnerId, item_id: 0 } };
    });
  }

  return { observe, getWorn, showSlot, oneKey };
}

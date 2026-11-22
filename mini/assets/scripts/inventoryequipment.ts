import type { Node } from "cc";
import type { App } from "./app";
import { loadJson } from "./cdn";
import type { PartnerTable } from "./herocell";
import type { InventoryDialogScope } from "./inventorydialog";
import { attributeText, EQUIPMENT_BAG, EQUIPMENT_SLOTS, findSlot, type ItemTable, type Slot, type WornEquipment } from "./inventorymodel";
import type { InventoryUI } from "./inventoryui";
import type { Msg } from "./shared/proto/codec";

export function inventoryEquipment(app: App, ui: InventoryUI) {
  const { session, store } = app;
  const pieces = (m: Msg) => (m.eqms as unknown as WornEquipment[]) ?? [];
  const observe = (listener: (id: number, worn: WornEquipment[], m: Msg) => void) =>
    session.on(11012, m => listener(Number(m.partner_id), pieces(m), m));

  async function getWorn(partnerID: number) {
    const m = await session.request(11026, { partner_ids: [{ partner_id: partnerID }] }, 11026);
    const found = (m.partners as Msg[]).find(p => Number(p.partner_id) === partnerID);
    if (!found) throw new Error("英雄已不在队伍中");
    return pieces(found);
  }

  function confirmWear(scope: InventoryDialogScope, items: ItemTable, partnerID: number, candidate: Slot,
    worn: WornEquipment | undefined, heroName: string, back: () => void) {
    if (!scope.active()) return;
    const name = ui.label(items, candidate.base_id);
    scope.render({
      title: "确认穿戴",
      copy: worn ? `${heroName}将换下${ui.label(items, worn.base_id)}，换下的装备会放回背包。` : `为${heroName}穿戴${name}。`,
      rows: [{ name, detail: attributeText(candidate.main_attr), icon: ui.icon(items, candidate.base_id) }],
      buttons: [{ label: "返回", tap: back }, { label: "穿戴", tap: () => void ui.mutate(scope, () => {
        const live = findSlot(ui.stack(EQUIPMENT_BAG), candidate);
        if (!live || !store.heroes.some(h => h.partner_id === partnerID)) return null;
        return { cmd: 11010, payload: { partner_id: partnerID, item_id: live.id! } };
      }) }],
    });
  }

  async function pickHero(scope: InventoryDialogScope, items: ItemTable, item: Slot, back: () => void) {
    const title = "选择穿戴英雄";
    scope.render({ title, copy: "正在读取英雄…" });
    try {
      const names = (await loadJson<PartnerTable>("tables/partners.json")).base;
      const slot = items[item.base_id]?.[2];
      const heroes = store.heroes.slice().sort((a, b) => b.power - a.power || a.partner_id - b.partner_id);
      const draw = () => scope.render({
        title, copy: heroes.length ? ui.label(items, item.base_id) : "当前没有可穿戴的英雄。",
        rows: heroes.map(h => {
          const name = names[h.bid]?.[0] ?? `英雄 ${h.bid}`;
          return {
            name, detail: `${h.lev}级　${h.star}星　战力 ${h.power.toLocaleString()}`,
            tap: async () => {
              scope.render({ title, copy: "正在读取穿戴状态…" });
              try {
                const worn = (await getWorn(h.partner_id)).find(e => e.type === slot);
                confirmWear(scope, items, h.partner_id, item, worn, name, draw);
              } catch {
                scope.render({ title, copy: "读取英雄装备失败。", buttons: [{ label: "返回", tap: draw }] });
              }
            },
          };
        }),
        buttons: [{ label: "返回", tap: back }],
      });
      draw();
    } catch {
      scope.render({ title, copy: "无法读取英雄资料。", buttons: [{ label: "返回", tap: back }] });
    }
  }

  function showSlot(source: Node, partnerID: number, slot: number, heroName: string) {
    const title = EQUIPMENT_SLOTS[slot - 1];
    ui.present(source, title, async scope => {
      const items = await ui.table();
      const worn = (await getWorn(partnerID)).find(e => e.type === slot);
      const currentTitle = worn ? ui.label(items, worn.base_id) : title;
      const detail = worn && (await ui.details([worn.base_id])).get(worn.base_id);
      const choose = () => {
        const available = ui.stack(EQUIPMENT_BAG).filter(s =>
          s.id && s.quantity > 0 && items[s.base_id]?.[2] === slot && s.base_id !== worn?.base_id);
        available.sort((a, b) => (items[b.base_id]?.[3] ?? 0) - (items[a.base_id]?.[3] ?? 0) || b.base_id - a.base_id);
        scope.render({
          title: `选择${title}`,
          copy: available.length ? `${heroName}${worn ? `当前穿戴${currentTitle}` : "当前装备栏为空"}` : `背包中没有可用的${title}。`,
          rows: available.map(s => ({
            name: ui.label(items, s.base_id), icon: ui.icon(items, s.base_id), detail: attributeText(s.main_attr),
            tap: () => confirmWear(scope, items, partnerID, s, worn, heroName, choose),
          })),
          buttons: worn ? [{ label: "返回", tap: wornView }] : [],
        });
      };
      const wornView = () => {
        if (!worn) { choose(); return; }
        const attrs = attributeText(detail?.main_attr);
        scope.render({
          title: currentTitle,
          copy: [`${heroName}已穿戴`, attrs, detail?.description].filter(Boolean).join("\n"),
          rows: [{ name: title, detail: "已穿戴", icon: ui.icon(items, worn.base_id) }],
          buttons: [
            { label: "卸下", tap: () => void ui.mutate(scope, () =>
              ({ cmd: 11011, payload: { partner_id: partnerID, pos_id: worn.id } })) },
            { label: "更换装备", tap: choose },
          ],
        });
      };
      wornView();
    });
  }

  function showOneKey(source: Node, partnerID: number, heroName: string, takeOff: boolean) {
    const title = takeOff ? "一键卸下" : "一键穿戴";
    ui.present(source, title, scope => scope.render({
      title, copy: takeOff ? `将${heroName}的普通装备全部卸下并放回背包。` : `为${heroName}穿戴背包中更强的普通装备。换下的装备会放回背包。`,
      buttons: [{ label: "取消", tap: () => scope.close() }, {
        label: title, tap: () => void ui.mutate(scope, () => takeOff
          ? { cmd: 11011, payload: { partner_id: partnerID, pos_id: 0 } }
          : { cmd: 11010, payload: { partner_id: partnerID, item_id: 0 } }),
      }],
    }));
  }

  return { observe, getWorn, pickHero, showSlot, showOneKey };
}

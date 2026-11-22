import { Node } from "cc";
import type { App } from "./app";
import { buildBackpackPage } from "./backpackpage";
import type { InventoryArt, InventoryDialogScope } from "./inventorydialog";
import { inventoryEquipment } from "./inventoryequipment";
import {
  compositionLimit, EQUIPMENT_BAG, findSlot, ITEM_BAG, MAX_HEROES, MAX_SALE, MAX_USE, ordinaryEquipment, saleLine,
  type BagStorage, type ItemAmount, type ItemDetail, type Slot,
} from "./inventorymodel";
import { buildEquipTip, buildGoodsTip, buildShardTip } from "./inventorytips";
import { inventoryUI } from "./inventoryui";
import { buildBatchUse, buildItemCompose, buildQuantityWindow, buildSaleConfirmation, buildSellFilters } from "./inventorywindows";
import type { Msg } from "./shared/proto/codec";

export function inventoryFeature(app: App, openHeroes: () => void) {
  const ui = inventoryUI(app);
  const gear = inventoryEquipment(app, ui);
  const { session, store } = app;
  const owned = (bid: number) => store.items.reduce((n, item) => n + (item.base_id === bid ? item.quantity : 0), 0);
  const heroSpace = () => Math.max(0, Math.min(MAX_HEROES, store.heroCap - store.heroes.length));

  function previewSale(scope: InventoryDialogScope, assets: InventoryArt, storage: BagStorage,
    candidates: { slot: Slot; count: number }[], filterSellable = false) {
    ui.push(scope, async parent => {
      const catalogue = filterSellable ? await ui.details(candidates.map(({ slot }) => slot.base_id)) : null;
      const selection = catalogue ? candidates.filter(({ slot }) => catalogue.get(slot.base_id)?.sellable) : candidates;
      if (!selection.length) throw new Error("没有符合要求的装备");
      const quote = (): Msg | null => {
        const args = selection.map(({ slot, count }) => {
          const current = findSlot(ui.stack(storage), slot);
          return current ? saleLine(current, count) : null;
        });
        return args.includes(null) ? null : { storage, args: args as Msg[] };
      };
      await app.ensureConnected();
      if (!scope.active()) return;
      const payload = quote();
      if (!payload) throw new Error("背包数量已变化，请重新选择");
      const reply = await session.request(10521, payload, 10521);
      const rewards = (reply.items ?? []) as unknown as ItemAmount[];
      if (!rewards.length) throw new Error("无法取得出售报价，请检查或减少出售数量");
      const equipment = storage === EQUIPMENT_BAG;
      const quantity = selection.reduce((n, entry) => n + entry.count, 0);
      const premium = equipment && selection.some(({ slot }) => (assets.items[slot.base_id]?.[3] ?? 0) >= 4);
      await buildSaleConfirmation(parent, scope.back, assets, rewards, equipment, quantity, premium, () => {
        void ui.mutate(scope, () => {
          const current = quote();
          return current ? { cmd: 10522, payload: current } : null;
        });
      });
    });
  }

  function sellItem(scope: InventoryDialogScope, assets: InventoryArt, storage: BagStorage, slot: Slot) {
    const current = findSlot(ui.stack(storage), slot);
    if (!current) { app.toast("这件物品已不在背包中"); return; }
    const max = Math.min(MAX_SALE, current.quantity);
    ui.push(scope, parent => buildQuantityWindow(parent, scope.back, assets, current, max, "sell", count =>
      previewSale(scope, assets, storage, [{ slot, count }])));
  }

  function quickSell(source: Node) {
    ui.present(source, async (parent, scope) => {
      const assets = await ui.assets();
      await buildSellFilters(parent, scope.back, (qualities, stars) => {
        if (!qualities.some(Boolean) || !stars.some(Boolean)) { app.toast("请至少选择一种品级与星级"); return; }
        const candidates = store.equips.filter(s => ordinaryEquipment(assets.items, s.base_id)
          && qualities[assets.items[s.base_id][3] - 1] && stars[(assets.art.items[s.base_id]?.[4] ?? 0) - 1]);
        if (!candidates.length) { app.toast("没有符合要求的装备"); return; }
        const selected = candidates.map(slot => ({ slot, count: Math.min(slot.quantity, MAX_SALE) }));
        previewSale(scope, assets, EQUIPMENT_BAG, selected, true);
      });
    });
  }

  function useItem(scope: InventoryDialogScope, assets: InventoryArt, slot: Slot, meta: ItemDetail) {
    const current = () => findSlot(store.items, slot);
    const limit = () => Math.min(current()?.quantity ?? 0, MAX_USE, meta.use_name ? heroSpace() : MAX_USE);
    const submit = (count: number) => void ui.mutate(scope, () => count <= limit()
      ? { cmd: 10515, payload: { id: slot.id!, quantity: count, args: [] } } : null);
    const max = limit(), stack = current();
    if (!stack) { app.toast("这件物品已不在背包中"); return; }
    if (!max) { app.toast("英雄背包已满"); return; }
    if (stack.quantity === 1) { submit(1); return; }
    ui.push(scope, parent => buildBatchUse(parent, scope.back, assets, stack, meta, max, submit));
  }

  function composeItem(scope: InventoryDialogScope, assets: InventoryArt, slot: Slot, meta: ItemDetail) {
    const hero = meta.compose_cmd === 11008;
    const limit = () => compositionLimit(meta.cost, store.items, hero ? heroSpace() : MAX_SALE);
    const submit = (count: number) => void ui.mutate(scope, () => {
      if (!limit() || count > limit()) return null;
      return hero
        ? { cmd: 11008, payload: { bid: meta.compose_id, num: count } }
        : { cmd: 10523, payload: { id: meta.compose_id, num: count } };
    }, reply => {
      const count = (reply.partners as Msg[] | undefined)?.length;
      return count ? `已合成 ${count} 名英雄` : String(reply.msg || "合成成功");
    });
    const max = limit();
    if (!max) { app.toast(hero && !heroSpace() ? "英雄背包已满" : "数量不足"); return; }
    if (!hero) { ui.push(scope, parent => buildItemCompose(parent, scope.back, assets, meta, owned, submit)); return; }
    if (max === 1) { submit(1); return; }
    ui.push(scope, parent => buildQuantityWindow(parent, scope.back, assets, slot, max, "compose", submit));
  }

  function itemDetail(source: Node, slot: Slot, storage: BagStorage) {
    ui.present(source, async (parent, scope) => {
      const [assets, details] = await Promise.all([ui.assets(), ui.details([slot.base_id])]);
      const meta = details.get(slot.base_id);
      const fresh = findSlot(ui.stack(storage), slot) ?? (slot.id ? undefined : slot);
      if (!fresh) throw new Error("这件物品已不在背包中");
      const sell = fresh.id && meta?.sellable ? () => sellItem(scope, assets, storage, fresh) : undefined;
      if (storage === EQUIPMENT_BAG) {
        const canWear = fresh.id && ordinaryEquipment(assets.items, fresh.base_id);
        await buildEquipTip(parent, scope.back, assets, fresh, meta, sell && { label: "出售", tap: sell },
          canWear ? { label: "穿戴", tap: openHeroes } : undefined);
        return;
      }
      if (fresh.id && (meta?.compose_cmd === 10523 || meta?.compose_cmd === 11008)) {
        const detail = sell || meta.description ? () => ui.push(scope, p =>
          buildGoodsTip(p, scope.back, assets, fresh, meta, sell ? [{ label: "出售", tap: sell }] : [])) : undefined;
        await buildShardTip(parent, scope.back, assets, fresh, meta, () => composeItem(scope, assets, fresh, meta), detail);
        return;
      }
      const buttons = [];
      if (sell) buttons.push({ label: "出售", tap: sell });
      if (fresh.id && meta?.usable && storage === ITEM_BAG) buttons.push({ label: "使用", tap: () => useItem(scope, assets, fresh, meta) });
      await buildGoodsTip(parent, scope.back, assets, fresh, meta, buttons);
    });
  }

  const page = app.windows.define("page", async parent => {
    const p = await buildBackpackPage(parent, { openItem: itemDetail, quickSell, readShards: ui.details });
    p.root.once(Node.EventType.NODE_DESTROYED, store.follow("bag", () => p.setItems(store.items, store.equips)));
    return p;
  }, w => w.show(false));
  return { page, gear };
}

export type HeroEquipmentFeature = ReturnType<typeof inventoryEquipment>;

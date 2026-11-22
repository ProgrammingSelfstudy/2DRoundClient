import { Node } from "cc";
import type { App } from "./app";
import { buildBackpackPage } from "./backpackpage";
import type { InventoryDialogScope, InventoryRow, InventoryView } from "./inventorydialog";
import { inventoryEquipment } from "./inventoryequipment";
import {
  attributeText, compositionLimit, EQUIPMENT_BAG, findSlot, ITEM_BAG, MAX_HEROES, MAX_SALE, MAX_USE, saleLine,
  type BagStorage, type ItemAmount, type ItemTable, type Slot,
} from "./inventorymodel";
import { inventoryUI } from "./inventoryui";
import type { Msg } from "./shared/proto/codec";

const EMPTY = "这件物品已不在背包中。";

export function inventoryFeature(app: App) {
  const ui = inventoryUI(app);
  const gear = inventoryEquipment(app, ui);
  const { session, store } = app;
  const rowsFor = (items: ItemTable, amounts: ItemAmount[]): InventoryRow[] =>
    amounts.map(({ bid, num }) => ({ name: ui.label(items, bid), detail: `×${num.toLocaleString()}`, icon: ui.icon(items, bid) }));

  function countDialog(scope: InventoryDialogScope, title: string, copy: string, max: number,
    label: string, submit: (count: number) => void, back: () => void) {
    if (max < 1) {
      scope.render({ title, copy: "当前数量或英雄容量不足。", buttons: [{ label: "返回", tap: back }] });
      return;
    }
    let count = 1;
    const draw = () => scope.render({
      title, copy, quantity: { count, max, change: n => { count = n; draw(); } },
      buttons: [{ label: "返回", tap: back }, { label, tap: () => submit(count) }],
    });
    draw();
  }

  function quickSell(source: Node, storage: BagStorage, selection: Slot[]) {
    ui.present(source, "一键出售", async scope => {
      const items = await ui.table();
      const metas = await ui.details(selection.map(s => s.base_id));
      const rows = selection.flatMap(s => {
        const fresh = findSlot(ui.stack(storage), s);
        return fresh && metas.get(fresh.base_id)?.sellable ? [fresh] : [];
      });
      if (!rows.length) {
        scope.render({ title: "一键出售", copy: "当前分类没有可出售的物品。" });
        return;
      }
      const selected = new Set<number>();
      const draw = () => scope.render({
        title: "一键出售", copy: `选择要出售的物品，已选 ${selected.size} 种。`,
        rows: rows.map(s => ({
          name: ui.label(items, s.base_id), icon: ui.icon(items, s.base_id),
          detail: `${selected.has(s.id!) ? "已选" : "未选"}　出售 ${Math.min(s.quantity, MAX_SALE).toLocaleString()} 件`,
          selected: selected.has(s.id!),
          tap: () => { if (!selected.delete(s.id!)) selected.add(s.id!); draw(); },
        })),
        buttons: [
          { label: selected.size === rows.length ? "取消全选" : "全选", tap: () => {
            if (selected.size === rows.length) selected.clear();
            else for (const s of rows) selected.add(s.id!);
            draw();
          } },
          { label: "预览收益", disabled: selected.size === 0, tap: () => void previewSale(scope, items, storage,
            rows.filter(s => selected.has(s.id!)).map(s => ({ slot: s, count: Math.min(s.quantity, MAX_SALE) })), draw) },
        ],
      });
      draw();
    });
  }

  async function previewSale(scope: InventoryDialogScope, items: ItemTable, storage: BagStorage,
    selection: { slot: Slot; count: number }[], back: () => void) {
    const title = "确认出售";
    const build = (): Msg | null => {
      const args = selection.map(({ slot, count }) => {
        const current = findSlot(ui.stack(storage), slot);
        return current ? saleLine(current, count) : null;
      });
      return args.includes(null) ? null : { storage, args: args as Msg[] };
    };
    scope.render({ title, copy: "正在读取出售收益…" });
    try {
      await app.ensureConnected();
      if (!scope.active()) return;
      const payload = build();
      const reply = payload && await session.request(10521, payload, 10521);
      const amounts = ((reply?.items as Msg[]) ?? []).map(m => ({ bid: Number(m.bid), num: Number(m.num) }));
      if (!amounts.length) {
        scope.render({ title, copy: "无法取得出售报价。请检查背包数量，或减少出售数量。",
          buttons: [{ label: "返回", tap: back }] });
        return;
      }
      const sold = rowsFor(items, selection.map(({ slot, count }) => ({ bid: slot.base_id, num: count })));
      scope.render({
        title, copy: `出售 ${sold.length} 种物品，共 ${selection.reduce((sum, s) => sum + s.count, 0).toLocaleString()} 件。`,
        rows: [
          ...rowsFor(items, amounts).map(r => ({ ...r, detail: `获得 ${r.detail}` })),
          ...sold.map(r => ({ ...r, detail: `出售 ${r.detail}` })),
        ],
        buttons: [
          { label: "返回", tap: back },
          { label: "确认出售", tap: () => void ui.mutate(scope, () => {
            const current = build();
            return current ? { cmd: 10522, payload: current } : null;
          }) },
        ],
      });
    } catch {
      scope.render({ title, copy: "读取出售报价失败，请检查连接后重试。", buttons: [{ label: "返回", tap: back }] });
    }
  }

  function itemDetail(source: Node, slot: Slot, storage: BagStorage) {
    ui.present(source, "物品详情", async scope => {
      const items = await ui.table();
      const meta = (await ui.details([slot.base_id])).get(slot.base_id);
      const title = ui.label(items, slot.base_id);
      const current = () => findSlot(ui.stack(storage), slot);
      const cap = () => Math.max(0, Math.min(MAX_HEROES, store.heroCap - store.heroes.length));
      const draw = () => {
        const fresh = current() ?? (slot.id ? undefined : slot);
        if (!fresh) { scope.render({ title, copy: EMPTY }); return; }
        const copy = [meta?.description];
        const bagEquipment = storage === EQUIPMENT_BAG && !!meta && meta.type >= 1 && meta.type <= 4;
        const attrs = attributeText(fresh.main_attr?.length ? fresh.main_attr : meta?.main_attr);
        if (attrs) copy.push(attrs);
        if (meta?.use_name) copy.push(`使用后获得 ${meta.use_name}`);
        if (meta?.rewards.length) copy.push(meta.gift_rand ? `每份随机获得 ${meta.gift_rand} 项` : "每份礼包包含以下物品");
        const buttons: NonNullable<InventoryView["buttons"]> = [];
        if (fresh.id && bagEquipment) buttons.push({ label: "选择英雄", tap: () => void gear.pickHero(scope, items, fresh, draw) });
        if (fresh.id && meta?.usable && storage === ITEM_BAG) {
          const maxUse = () => Math.min(current()?.quantity ?? 0, MAX_USE, meta.use_name ? cap() : MAX_USE);
          const isGift = meta.rewards.length > 0;
          const label = isGift ? "开启" : "使用";
          if (!maxUse() && meta.use_name) copy.push("英雄背包已满");
          buttons.push({ label, disabled: !maxUse(), tap: () => countDialog(scope, `${label}${title}`,
            isGift && meta.gift_rand ? "奖励将从礼包内容中随机发放。" : `当前持有 ${fresh.quantity.toLocaleString()} 件。`,
            maxUse(), `确认${label}`, count => void ui.mutate(scope, () => {
              if (count > maxUse()) return null;
              return { cmd: 10515, payload: { id: fresh.id!, quantity: count, args: [] } };
            }), draw) });
        }
        if (fresh.id && (meta?.compose_cmd === 10523 || meta?.compose_cmd === 11008)) {
          const cmd = meta.compose_cmd;
          const limit = () => compositionLimit(meta.cost, store.items, cmd === 11008 ? cap() : MAX_SALE);
          const needed = meta.cost.map(({ bid, num }) => {
            const owned = store.items.reduce((sum, s) => s.base_id === bid ? sum + s.quantity : sum, 0);
            return `${ui.label(items, bid)} ${owned.toLocaleString()} / ${num.toLocaleString()}`;
          });
          copy.push(`合成获得 ${meta.compose_name}`, ...needed);
          if (cmd === 11008 && !cap()) copy.push("英雄背包已满");
          buttons.push({ label: "合成", disabled: !limit(), tap: () => countDialog(scope, "合成碎片",
            `每次合成获得 ${meta.compose_name} ×1，消耗 ${meta.cost.map(c => `${ui.label(items, c.bid)} ×${c.num}`).join("、")}。`,
            limit(), "确认合成", count => void ui.mutate(scope, () => {
              if (count > limit()) return null;
              return { cmd, payload: cmd === 11008 ? { bid: meta.compose_id, num: count } : { id: meta.compose_id, num: count } };
            }, reply => {
              const heroes = reply.partners as Msg[] | undefined;
              return heroes?.length ? `已合成 ${heroes.length} 名英雄` : `已合成 ${meta.compose_name} ×${count}`;
            }), draw) });
        }
        if (fresh.id && meta?.sellable) buttons.push({ label: "出售", tap: () => countDialog(scope, `出售${title}`,
          `当前持有 ${fresh.quantity.toLocaleString()} 件。`, Math.min(MAX_SALE, fresh.quantity), "预览收益",
          count => void previewSale(scope, items, storage, [{ slot: fresh, count }], draw), draw) });
        scope.render({
          title, copy: copy.filter(Boolean).join("\n"),
          rows: [{
            name: storage === EQUIPMENT_BAG ? "背包内未穿戴" : "背包库存",
            detail: `${fresh.quantity.toLocaleString()} 件${fresh.bind ? "　已绑定" : ""}`, icon: ui.icon(items, slot.base_id),
          }, ...rowsFor(items, meta?.rewards ?? [])], buttons,
        });
      };
      draw();
    });
  }

  const page = app.windows.define("page", async parent => {
    const p = await buildBackpackPage(parent, itemDetail, quickSell);
    p.root.once(Node.EventType.NODE_DESTROYED, store.follow("bag", () => p.setItems(store.items, store.equips)));
    return p;
  }, w => w.show(false));
  return { page, gear };
}

export type HeroEquipmentFeature = ReturnType<typeof inventoryEquipment>;

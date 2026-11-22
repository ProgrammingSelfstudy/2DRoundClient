import type { Node } from "cc";
import { attempt, type App } from "./app";
import { loadJson } from "./cdn";
import { buildInventoryDialog, type InventoryDialogScope } from "./inventorydialog";
import { EQUIPMENT_BAG, type BagStorage, type ItemDetail, type ItemTable } from "./inventorymodel";
import type { Msg } from "./shared/proto/codec";

export const DETAIL_COMMAND = 10560;
interface Mutation { cmd: number; payload: Msg }

export function inventoryUI(app: App) {
  const { session, store, windows } = app;
  const dialog = windows.define("popup", buildInventoryDialog, w => w.close());
  const known = new Map<number, ItemDetail>();
  let itemTable: Promise<ItemTable> | undefined;
  let busy = false;
  let needsSync = false;
  const table = async () => {
    itemTable ??= loadJson<ItemTable>("tables/items.json").catch(err => {
      itemTable = undefined;
      throw err;
    });
    return itemTable;
  };
  const stack = (storage: BagStorage) => storage === EQUIPMENT_BAG ? store.equips : store.items;
  const details = async (ids: number[]) => {
    const missing = Array.from(new Set(ids.filter(id => !known.has(id))));
    for (let i = 0; i < missing.length; i += 128) {
      const items = missing.slice(i, i + 128).map(bid => ({ bid }));
      const reply = await session.request(DETAIL_COMMAND, { items }, DETAIL_COMMAND);
      for (const item of reply.items as unknown as ItemDetail[]) known.set(item.bid, item);
    }
    return known;
  };
  const sync = () => session.request(DETAIL_COMMAND, { items: [] }, DETAIL_COMMAND);
  const label = (items: ItemTable, bid: number) => items[bid]?.[0] ?? known.get(bid)?.name ?? `物品 ${bid}`;
  const icon = (items: ItemTable, bid: number) => `icons/item/${items[bid]?.[1] ?? bid}.webp`;

  function present(source: Node, title: string, draw: (scope: InventoryDialogScope) => Promise<void> | void) {
    if (busy) return;
    attempt(app, async () => {
      const w = await dialog.front();
      if (busy || !source.isValid || !source.activeInHierarchy) return;
      const scope = w.open(source, { title, copy: "正在读取…" });
      try {
        await app.ensureConnected();
        if (scope.active()) await draw(scope);
      } catch (err) {
        if (scope.active()) {
          scope.render({ title, copy: "读取失败，请检查连接后重试。", buttons: [
            { label: "重试", tap: () => { scope.close(); present(source, title, draw); } },
          ] });
          console.warn("inventory:", err);
        }
      }
    });
  }

  // Wait for the server to finish the request and the state pushes before
  // unlocking the controls. A timeout never resends a mutation.
  async function mutate(scope: InventoryDialogScope, prepare: () => Mutation | null, onSuccess?: (reply: Msg) => string) {
    if (busy || !scope.active()) return;
    busy = true;
    scope.render({ title: "正在处理", copy: "正在等待服务器确认…", busy: true });
    let sent = false;
    let success: string | undefined;
    try {
      await app.ensureConnected();
      if (needsSync) {
        await sync();
        await session.request(10500, {}, 10500);
        needsSync = false;
      }
      if (!scope.active()) return;
      const action = prepare();
      if (!action) {
        app.toast("背包或英雄状态已变化，请重新选择");
        return;
      }
      sent = true;
      const reply = await session.request(action.cmd, action.payload, action.cmd);
      if (Number(reply.flag ?? reply.result) !== 1) {
        app.toast(String(reply.msg || "操作未完成"));
        return;
      }
      success = onSuccess?.(reply) ?? String(reply.msg || "操作成功");
      await sync();
      app.toast(success);
    } catch (err) {
      needsSync ||= sent;
      app.toast(success ? `${success}，正在等待数据同步` : sent ? "未收到操作结果，请核对背包后再试" : (err as Error).message);
    } finally {
      scope.close();
      busy = false;
    }
  }

  return { details, table, stack, label, icon, present, mutate };
}

export type InventoryUI = ReturnType<typeof inventoryUI>;

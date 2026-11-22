import type { Node } from "cc";
import { attempt, type App } from "./app";
import { buildInventoryDialog, loadInventoryArt, type InventoryDialogScope } from "./inventorydialog";
import { EQUIPMENT_BAG, type BagStorage, type ItemDetail } from "./inventorymodel";
import type { Msg } from "./shared/proto/codec";

export const DETAIL_COMMAND = 10560;
const DETAIL_PAGE = 64;
interface Mutation { cmd: number; payload: Msg }
interface ActionSource { active(): boolean; close?(): void }

export function inventoryUI(app: App) {
  const { session, store, windows } = app;
  const dialog = windows.define("popup", buildInventoryDialog, w => w.close());
  const known = new Map<number, ItemDetail>();
  let queue = Promise.resolve<unknown>(undefined);
  let opening = false, busy = false, needsSync = false;
  const stack = (storage: BagStorage) => storage === EQUIPMENT_BAG ? store.equips : store.items;

  function details(ids: number[]): Promise<ReadonlyMap<number, ItemDetail>> {
    const work = queue.then(async () => {
      const missing = Array.from(new Set(ids.filter(id => !known.has(id))));
      if (missing.length) await app.ensureConnected();
      for (let i = 0; i < missing.length; i += DETAIL_PAGE) {
        const items = missing.slice(i, i + DETAIL_PAGE).map(bid => ({ bid }));
        const reply = await session.request(DETAIL_COMMAND, { items }, DETAIL_COMMAND);
        for (const item of (reply.items ?? []) as unknown as ItemDetail[]) known.set(item.bid, item);
      }
      return known;
    });
    queue = work.catch(() => {});
    return work;
  }

  function present(source: Node, draw: (parent: Node, scope: InventoryDialogScope) => Promise<void>) {
    if (opening || busy) return;
    opening = true;
    attempt(app, async () => {
      let scope: InventoryDialogScope | undefined;
      try {
        const window = await dialog.front();
        if (busy || !source.isValid || !source.activeInHierarchy) return;
        scope = window.open(source);
        await scope.push(parent => draw(parent, scope!));
      } catch (err) {
        scope?.close();
        throw err;
      } finally {
        opening = false;
      }
    });
  }

  function push(scope: InventoryDialogScope, draw: (parent: Node) => Promise<void>) {
    if (!busy) attempt(app, () => scope.push(draw));
  }

  // Mutations send their result before the bag and roster pushes. On the same connection the
  // next detail response comes after those pushes. Re-read state before a new action after a timeout.
  async function mutate(source: ActionSource, prepare: () => Mutation | null, onSuccess?: (reply: Msg) => string) {
    if (busy || !source.active()) return;
    busy = true;
    let success: string | undefined;
    try {
      await app.ensureConnected();
      if (needsSync) {
        await session.request(10500, {}, 10500);
        await session.request(10501, {}, 10501);
        await store.refreshHeroes();
        needsSync = false;
      }
      if (!source.active()) return;
      const action = prepare();
      if (!action) { app.toast("背包或英雄状态已变化，请重新选择"); source.close?.(); return; }
      needsSync = true;
      const reply = await session.request(action.cmd, action.payload, action.cmd);
      if (Number(reply.flag ?? reply.result) !== 1) {
        needsSync = false;
        app.toast(String(reply.msg || "操作未完成"));
        return;
      }
      success = onSuccess?.(reply) ?? String(reply.msg || "操作成功");
      await session.request(DETAIL_COMMAND, { items: [] }, DETAIL_COMMAND);
      needsSync = false;
      source.close?.();
      app.toast(success);
    } catch (err) {
      if (needsSync) source.close?.();
      app.toast(success ? `${success}，正在等待数据同步`
        : needsSync ? "未收到操作结果，请核对背包后再试" : (err as Error).message);
    } finally {
      busy = false;
    }
  }

  return { details, assets: loadInventoryArt, stack, present, push, mutate };
}

export type InventoryUI = ReturnType<typeof inventoryUI>;

// The formation window of the campaign (11211 reads it, 11212 saves it; kind 0 is the campaign's). The hero page opens it to save only; the stage
// page opens it with a fight button, which saves and then starts what the caller passed.
import { Node } from "cc";
import type { App } from "./app";
import { hasFile, loadJson } from "./cdn";
import type { HallowsChoice } from "./formdialogs";
import { buildFormPanel, type Formation, type FormOptions } from "./formpanel";
import type { Hero } from "./herocell";
import type { Msg } from "./shared/proto/codec";

export interface FormationFeature {
  open(onFight?: () => Promise<void>, options?: FormOptions & { kind: number; isOpen(): boolean }): Promise<void>;
  onInspect(f: (hero: Hero, isOpen: () => boolean) => void): void;
}

interface HallowsTable { base: { id: number; name: string; item_id: number }[] }
type ItemTable = Record<string, [string, number, number, number]>;

export function formationFeature(app: App): FormationFeature {
  const { session, store, windows } = app;
  let inspect: (hero: Hero, isOpen: () => boolean) => void = () => {};
  let opening = 0;

  const save = async (f: Formation): Promise<boolean> => {
    const pos_info = f.slots.flatMap((h, i) => h ? [{ pos: i + 1, id: h.partner_id }] : []);
    const reply = await session.request(11212, { type: f.kind, formation_type: f.formation_type, hallows_id: f.hallows_id, pos_info }, 11212);
    if (Number(reply.code) !== 1) app.toast(String(reply.msg ?? "保存失败"));
    return Number(reply.code) === 1;
  };

  async function hallows(refresh: boolean): Promise<HallowsChoice[]> {
    if (!hasFile("tables/hallows_ui.json")) return [];
    const [config, items, reply] = await Promise.all([
      loadJson<HallowsTable>("tables/hallows_ui.json"), loadJson<ItemTable>("tables/items.json"),
      refresh ? session.request(24100, {}, 24100) : session.last.get(24100),
    ]);
    const owned = new Set(((reply?.hallows as Msg[] | undefined) ?? []).map(row => Number(row.id)));
    return config.base.map(({ id, name, item_id: item }) => ({ id, name, item, icon: items[item]?.[1], owned: owned.has(id) }));
  }

  const win = windows.define("popup", async parent => {
    const form = await buildFormPanel(parent, app.toast, () => store.role.lev);
    form.root.once(Node.EventType.NODE_DESTROYED, store.watch("heroes", () => form.setHeroes(store.heroes)));
    form.onSave(save);
    form.onTab(kind => session.request(11211, { type: kind }, 11211));
    form.onInspect((hero, isOpen) => inspect(hero, isOpen));
    form.onHallows(hallows);
    return form;
  }, w => { ++opening; w.close(); });

  return {
    async open(onFight, options) {
      const source = windows.layer("page").children.find(n => n.activeInHierarchy);
      const mine = ++opening;
      await store.refreshHeroes().catch(e => console.warn("hero list:", (e as Error).message));
      const isCurrent = () => mine === opening && (options ? options.isOpen() : source?.activeInHierarchy ?? true);
      if (!isCurrent()) return;
      const reply = await session.request(11211, { type: options?.kind ?? 0 }, 11211);
      const form = await win.get();
      if (!isCurrent()) return;
      const parent = form.root.parent!;
      form.root.setSiblingIndex(parent.children.length - 1);
      form.open(reply, store.heroes, onFight, options);
    },
    onInspect(f) { inspect = f; },
  };
}

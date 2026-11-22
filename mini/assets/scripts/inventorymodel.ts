import type { Msg } from "./shared/proto/codec";

export type BagStorage = 1 | 3;
export const ITEM_BAG: BagStorage = 1;
export const EQUIPMENT_BAG: BagStorage = 3;
export const MAX_USE = 1_000;
export const MAX_SALE = 65_535; // 10522 encodes each line's quantity as uint16.
export const MAX_HEROES = 350; // The largest one-request count accepted by the server.
export const EQUIPMENT_SLOTS = ["武器", "鞋子", "衣服", "帽子"];

export interface ItemAttribute { attr_id: number; attr_val: number }
// The fixture in devtools can display stacks without an instance ID.
export interface Slot {
  base_id: number;
  quantity: number;
  id?: number;
  pos?: number;
  bind?: number;
  main_attr?: ItemAttribute[];
}
export interface WornEquipment { id: number; base_id: number; type: number }
export interface ItemAmount { bid: number; num: number }
export interface ItemDetail {
  bid: number;
  name: string;
  description: string;
  type: number;
  sellable: number;
  usable: number;
  use_name: string;
  gift_rand: number;
  rewards: ItemAmount[];
  compose_cmd: number;
  compose_id: number;
  compose_name: string;
  cost: ItemAmount[];
  main_attr: ItemAttribute[];
}
export type ItemTable = Record<string, [name: string, icon: number, type: number, quality: number, sub: number]>;

const list = (m: Msg): Msg[] => (m.item_list as Msg[] | undefined) ?? [];

export function readBagSlot(m: Msg): Slot {
  return {
    id: Number(m.id), base_id: Number(m.base_id), quantity: Number(m.quantity),
    pos: Number(m.pos), bind: Number(m.bind),
    main_attr: ((m.main_attr as Msg[]) ?? []).map(a => ({ attr_id: Number(a.attr_id), attr_val: Number(a.attr_val) })),
  };
}

export function patchBag(current: Slot[], storage: BagStorage, msg: Msg, remove: boolean): Slot[] {
  const changes = list(msg).filter(m => Number(m.storage) === storage && Number(m.id) > 0);
  if (!changes.length) return current;
  const byId = new Map(current.map(s => [s.id, s]));
  for (const m of changes) {
    const id = Number(m.id);
    if (remove || Number(m.quantity) <= 0) byId.delete(id);
    else byId.set(id, readBagSlot(m));
  }
  return Array.from(byId.values()).sort((a, b) => (a.pos ?? 0) - (b.pos ?? 0));
}

export function findSlot(items: readonly Slot[], selection: Slot): Slot | undefined {
  if (!selection.id) return;
  return items.find(s => s.id === selection.id && s.base_id === selection.base_id && s.quantity > 0);
}

export function saleLine(slot: Slot, count: number): Msg | null {
  if (!slot.id || !Number.isInteger(count) || count < 1 || count > Math.min(slot.quantity, MAX_SALE)) return null;
  return { id: slot.id, bid: slot.base_id, num: count };
}

export function compositionLimit(cost: ItemAmount[], bag: Slot[], cap: number): number {
  if (cost.length === 0) return 0;
  const material = new Map<number, number>();
  for (const { bid, num } of cost) {
    if (num <= 0) return 0;
    material.set(bid, (material.get(bid) ?? 0) + num);
  }
  for (const [bid, needed] of Array.from(material)) {
    const current = bag.reduce((n, s) => s.base_id === bid ? n + s.quantity : n, 0);
    cap = Math.min(cap, Math.floor(current / needed));
  }
  return Math.max(0, cap);
}

const ATTRIBUTE_NAMES: Record<number, string> = {
  101: "攻击", 102: "物防", 103: "法防", 104: "生命", 106: "速度", 107: "防御",
};
export const attributeText = (attrs: ItemAttribute[] = []) =>
  attrs.map(a => `${ATTRIBUTE_NAMES[a.attr_id] ?? `属性 ${a.attr_id}`} +${a.attr_val.toLocaleString()}`).join("　");

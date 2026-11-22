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

export interface BackpackArt {
  items: Record<string, [typeName: string, useDescription: string, level: number, grade: number, star: number, camp: number]>;
  values: Record<string, [bid: number, amount: number][]>;
  sort: Record<string, number>;
  score: Record<string, [weight: number, excluded: number]>;
}

export function ordinaryEquipment(items: ItemTable, bid: number): boolean {
  const row = items[bid];
  return !!row && row[4] === 1 && row[2] >= 1 && row[2] <= 4;
}

export function equipmentScore(art: BackpackArt, attrs: ItemAttribute[]): number {
  return Math.ceil(attrs.reduce((total, { attr_id, attr_val }) => {
    const [weight, excluded] = art.score[attr_id] ?? [0, 0];
    return total + (attr_val - excluded) * weight / 1000;
  }, 0));
}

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

const ATTRIBUTE_ART: Record<number, [name: string, frame: string]> = {
  101: ["攻击", "common_90021"], 102: ["物防", "common_90023"], 103: ["法防", "common_90023"],
  104: ["生命", "common_90022"], 106: ["速度", "common_90038"], 107: ["防御", "common_90023"],
};
export const attributeArt = (id: number): [string, string?] => ATTRIBUTE_ART[id] ?? [`属性 ${id}`];
export const attributeText = (attrs: ItemAttribute[] = []) =>
  attrs.map(a => `${attributeArt(a.attr_id)[0]} +${a.attr_val.toLocaleString()}`).join("　");

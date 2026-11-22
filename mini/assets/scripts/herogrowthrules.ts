import type { Hero, PartnerTable } from "./herocell";
import type { Msg } from "./shared/proto/codec";

export type Cost = readonly [id: number, amount: number];
type Requirement = readonly [id: number, star: number, count: number];
export type StarRecipe = readonly [specific: readonly Requirement[], camps: readonly Requirement[], cost: readonly Cost[]];
export type BreakRule = readonly [minStar: number, cost: readonly Cost[]];
export type GrowthAction = "level" | "advance" | "star" | "lock";

export interface AdvanceOffer {
  stage: number;
  from: number;
  to: number;
  minStar: number;
  cost: readonly Cost[];
}

export interface MaterialSlot { kind: "specific" | "camp"; id: number; star: number; count: number }
export interface MaterialPicks { heroes: number[]; souls: number }
export interface StarRequest extends Msg {
  partner_id: number;
  expend1: { partner_id: number }[];
  expend2: { partner_id: number }[];
  item_expend: { item_id: number; num: number }[];
}

export function readGrowthHero(m: Msg): Hero {
  return {
    partner_id: Number(m.partner_id ?? 0), bid: Number(m.bid ?? 0), lev: Number(m.lev ?? 0), star: Number(m.star ?? 0), power: Number(m.power ?? 0),
    break_lev: Number(m.break_lev ?? 0),
    locked: ((m.is_lock ?? []) as Msg[]).some(lock => Number(lock.lock_type) === 1 && Number(lock.is_lock) === 1),
    resonating: Number(m.resonate_lev ?? 0) > 0,
    temporary: Number(m.end_time ?? 0) > 0,
  };
}

export function removedHeroIds(m: Msg): Set<number> {
  return new Set(((m.expend2 ?? []) as Msg[]).map(h => Number(h.partner_id)));
}

export function materialSlots([specific, camps]: StarRecipe): MaterialSlot[] {
  return [
    ...specific.map(([id, star, count]): MaterialSlot => ({ kind: "specific", id, star, count })),
    ...camps.map(([id, star, count]): MaterialSlot => ({ kind: "camp", id, star, count })),
  ];
}

export function matchesMaterial(slot: MaterialSlot, h: Hero, targetId: number, table: PartnerTable): boolean {
  if (h.partner_id === targetId || h.star !== slot.star || h.resonating || h.temporary || table.removed?.includes(h.bid)) return false;
  return slot.kind === "specific" ? h.bid === slot.id : slot.id === 0 || table.base[h.bid]?.[1] === slot.id;
}

export function materialSoul(slot: MaterialSlot): number {
  if (slot.kind !== "camp") return 0;
  if (slot.star === 10 && slot.id === 0) return 91000;
  if ([5, 6, 9].includes(slot.star) && slot.id >= 0 && slot.id <= 5) return 90000 + slot.star * 100 + slot.id;
  return 0;
}

export function starRequest(
  targetId: number, slots: readonly MaterialSlot[], picks: readonly MaterialPicks[],
  roster: readonly Hero[], table: PartnerTable, available: (id: number) => number,
): StarRequest | null {
  const byId = new Map(roster.map(h => [h.partner_id, h]));
  const target = byId.get(targetId);
  if (!target || target.resonating || target.temporary) return null;
  const used = new Set<number>();
  const souls = new Map<number, number>();
  const request: StarRequest = { partner_id: targetId, expend1: [], expend2: [], item_expend: [] };
  for (let i = 0; i < slots.length; i++) {
    const slot = slots[i], pick = picks[i];
    if (!pick || !Number.isInteger(pick.souls) || pick.souls < 0 || pick.heroes.length + pick.souls !== slot.count) return null;
    for (const id of pick.heroes) {
      const h = byId.get(id);
      if (!h || h.locked || used.has(id) || !matchesMaterial(slot, h, targetId, table)) return null;
      used.add(id);
      (slot.kind === "specific" ? request.expend1 : request.expend2).push({ partner_id: id });
    }
    if (pick.souls) {
      const id = materialSoul(slot);
      const count = (souls.get(id) ?? 0) + pick.souls;
      if (!id || count > available(id)) return null;
      souls.set(id, count);
    }
  }
  souls.forEach((num, item_id) => request.item_expend.push({ item_id, num }));
  return request;
}

export function readGrowthRefund(msg: Msg): Cost[] {
  return ((msg.asset_list ?? []) as Msg[])
    .map((row): Cost => [Number(row.bid), Number(row.num)])
    .filter(([id, amount]) => id > 0 && amount > 0);
}

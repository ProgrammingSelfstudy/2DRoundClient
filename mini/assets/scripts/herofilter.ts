// The H5 roster uses the current star. The catalog has no instance, so it uses the template's initial star.
import type { PartnerTable } from "./herocell";

export const MIN_HERO_STAR = 5;

export function listed(table: PartnerTable, bid: number, star?: number): boolean {
  if (table.removed?.includes(bid)) return false;
  const row = table.base[String(bid)];
  return !!row && (star ?? row[2]) >= MIN_HERO_STAR;
}

// the heroes of the hero page in its order (highest star, then power, then id), for what steps through them (the info window's arrows)
export function listedHeroes<T extends { bid: number; star: number; power: number; partner_id: number }>(table: PartnerTable, heroes: T[]): T[] {
  return heroes.filter(h => listed(table, h.bid, h.star)).sort((a, b) => b.star - a.star || b.power - a.power || a.partner_id - b.partner_id);
}

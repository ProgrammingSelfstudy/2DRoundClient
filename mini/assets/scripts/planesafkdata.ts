import { loadJson } from "./cdn";
import { dungeonRows, isDungeonHero, type DungeonReward } from "./dungeonrules";
import type { Hero, PartnerTable } from "./herocell";
import type { Msg } from "./shared/proto/codec";

export const PLANES_AFK_UI = "tables/planesafk_ui.json";
export const PLANES_LEVEL = 30;
export const PLANES_COMBAT = 40;
export const PLANES_BOSS_LINE = 11;
export const PLANE_EVENT = { monster: 1, guard: 2, heal: 3, revive: 4, hire: 5, relic: 6, shop: 7 } as const;
export const PLANE_EXT = { formation: 1, hallows: 2, own: 3, hired: 4, relic: 5, enter: 6, buy: 7, leave: 8, hire: 9 } as const;

interface PlaneEvent {
  name: string; type: number; res_1: [] | [number, string]; offset: number[]; reversal: number;
  is_hide: number; reward: DungeonReward[]; reward_list: number[];
}
export interface PlaneRelic { name: string; desc: string; quality: number; res_id: string }
export interface PlaneGood { base_id: number; discount: number; num: number; price: number; type: string }
interface OrderLevel { lev: number; win_count: number; reward: DungeonReward[]; rmb_reward: DungeonReward[] }
export interface PlanesArt {
  battleMap: number; victoryEffect: string; relicEffect: string;
  events: Record<number, PlaneEvent>; buffs: Record<number, PlaneRelic>; shop: Record<number, PlaneGood>;
  maps: Record<number, { difficulty: number; res_id: string }>;
  rewards: Record<number, { min: number; max: number; reward: DungeonReward[] }[]>;
  order: Record<number, OrderLevel[]>;
  rules: string; orderRules: string; recover: string; revive: string; floorLimit: number; hardPower: number; hardTower: number;
  rewardRates: number[]; challengeRates: number[];
}

let pending: Promise<PlanesArt> | undefined;
export function planesArt() {
  return pending ??= loadJson<PlanesArt>(PLANES_AFK_UI).catch(error => { pending = undefined; throw error; });
}

export interface PlanePoint { line: number; index: number }
export interface PlaneTile extends PlanePoint { event: number; hidden: boolean; walked: boolean; power: number }
export interface PlaneBoard extends PlanePoint { floor: number; mapId: number; tiles: Map<string, PlaneTile>; cleared: boolean; claimed: boolean }
export const pointKey = ({ line, index }: PlanePoint) => `${line}:${index}`;
export const samePoint = (point: PlanePoint, msg: Msg) => point.line === Number(msg.line) && point.index === Number(msg.index);

function readTiles(value: unknown, previous?: Map<string, PlaneTile>) {
  const tiles = new Map(previous);
  dungeonRows(value).forEach(row => {
    const line = Number(row.line), index = Number(row.index);
    if (!Number.isInteger(line) || !Number.isInteger(index) || line < 1 || line > PLANES_BOSS_LINE || index < 1 || index > 5) return;
    const tile = { line, index, event: Number(row.evt_id), power: Number(row.combat_power), hidden: Number(row.is_hide) === 1,
      walked: Number(row.is_walk) === 1 };
    tiles.set(pointKey(tile), tile);
  });
  return tiles;
}

export function readPlaneBoard(msg: Msg): PlaneBoard {
  return { floor: Number(msg.floor), mapId: Number(msg.map_id), line: Number(msg.line), index: Number(msg.index),
    cleared: Number(msg.is_can_reward) === 1, claimed: Number(msg.is_reward) === 1, tiles: readTiles(msg.tile_list) };
}

export function updatePlaneBoard(board: PlaneBoard, msg: Msg): PlaneBoard {
  if (Number(msg.floor) !== board.floor) return board;
  return { ...board, line: Number(msg.line), index: Number(msg.index), tiles: readTiles(msg.tile_list, board.tiles) };
}

export function reachablePlaneTile(board: PlaneBoard, tile: PlaneTile) {
  return !tile.hidden && !tile.walked && tile.event > 0 && tile.line === board.line + 1 &&
    (Math.abs(tile.index - board.index) === 1 || tile.line === PLANES_BOSS_LINE);
}

export interface PlaneHero extends Hero { pid: number; flag: number; hp: number }
export const planeHeroKey = (flag: number, id: number) => flag === 1 ? -id : id;
export const planeHero = (msg: Msg, pid = Number(msg.partner_id), flag = Number(msg.flag ?? 0)): PlaneHero => ({
  partner_id: planeHeroKey(flag, pid), pid, flag, hp: Math.max(0, Math.min(100, Number(msg.hp_per ?? 100))),
  bid: Number(msg.bid), star: Number(msg.star), lev: Number(msg.lev), power: Number(msg.power ?? msg.guards_power ?? 0),
  break_lev: Number(msg.break_lev ?? 0),
});
export const eligiblePlaneHero = (table: PartnerTable, hero: Hero) => isDungeonHero(table, hero);

export interface PlaneSlot { pos: number; id: number; flag: number }
export interface PlaneTeam { formation_type: number; hallows_id: number; pos_info: PlaneSlot[] }
export function readPlaneTeam(msg: Msg, roster: PlaneHero[]): PlaneTeam {
  const eligible = new Map(roster.filter(hero => hero.hp > 0).map(hero => [hero.partner_id, hero.bid]));
  const used = new Set<number>(), positions = new Set<number>();
  const slots: PlaneSlot[] = [];
  dungeonRows(msg.pos_info).forEach(row => {
    const pos = Number(row.pos), id = Number(row.id), flag = Number(row.flag), key = planeHeroKey(flag, id);
    const bid = eligible.get(key);
    if (!bid || id <= 0 || (flag !== 0 && flag !== 1) || pos < 1 || pos > 6 || positions.has(pos) || used.has(bid) || slots.length >= 5) return;
    used.add(bid);
    positions.add(pos);
    slots.push({ pos, id, flag });
  });
  return { formation_type: Number(msg.formation_type) || 1, hallows_id: Number(msg.hallows_id) || 0, pos_info: slots };
}

export const planeExt = (type: number, val1 = 0, val2 = 0) => ({ type, val1, val2 });

export function planeFightExt(team: PlaneTeam) {
  return [planeExt(PLANE_EXT.formation, team.formation_type), planeExt(PLANE_EXT.hallows, team.hallows_id),
    ...team.pos_info.map(slot => planeExt(slot.flag === 1 ? PLANE_EXT.hired : PLANE_EXT.own, slot.pos, slot.id))];
}

export function planeEventRewards(art: PlanesArt, board: PlaneBoard, tile: PlaneTile, level: number): DungeonReward[] {
  const event = art.events[tile.event];
  if (!event) return [];
  const rate = art.rewardRates[(art.maps[board.mapId]?.difficulty ?? 1) - 1] ?? 1000;
  return [...event.reward_list.flatMap(id => (art.rewards[id]?.find(row => row.min <= level && row.max >= level)?.reward ?? [])
    .map(([bid, count]): DungeonReward => [bid, Math.floor(count * rate / 1000)])), ...event.reward];
}

export function planesClock(remaining: number) {
  const seconds = Math.max(0, Math.floor(remaining));
  return [Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60, seconds % 60]
    .map(value => String(value).padStart(2, "0")).join(":");
}

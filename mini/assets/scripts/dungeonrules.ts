import type { Msg } from "./shared/proto/codec";

export type DungeonReward = readonly [item: number, quantity: number];
export type StoneStage = readonly [
  id: number, level: number, previous: number, power: number,
  reward: readonly DungeonReward[], monsters: readonly (readonly [unit: number, hero: number])[],
];
export interface StoneKind {
  id: number;
  name: string;
  level: number;
  stages: readonly StoneStage[];
}

export function dungeonRows(value: unknown): Msg[] {
  return Array.isArray(value) ? value as Msg[] : [];
}

export function dungeonRewards(value: unknown): DungeonReward[] {
  return dungeonRows(value).map(row => [Number(row.bid), Number(row.num)] as const).filter(([, quantity]) => quantity > 0);
}

export function readStoneState(msg: Msg) {
  return {
    used: new Map(dungeonRows(msg.list).map(row => [Number(row.type), Number(row.day_num)])),
    cleared: new Set(dungeonRows(msg.pass_list).map(row => Number(row.id))),
  };
}

export const STONE_FREE = 2;
const stoneVIP = [0, 0, 1, 3, 5, 7, 9, 11, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29, 30];

export function stoneAttempts(kind: number, used: number, vip: number) {
  const limit = stoneVIP.filter(level => level <= vip).length;
  const nextVIP = stoneVIP[used];
  return {
    free: Math.max(0, STONE_FREE - used),
    remaining: Math.max(0, limit - used),
    nextVIP,
    cost: used < STONE_FREE || nextVIP === undefined ? 0 : kind === 5 && nextVIP <= 13 ? 100 : 50,
  };
}

export function stoneGate(kind: StoneKind, stage: StoneStage, level: number, power: number, cleared: ReadonlySet<number>) {
  const [, stageLevel, previous, requiredPower] = stage;
  const requiredLevel = Math.max(kind.level, stageLevel);
  if (level < requiredLevel) return `${requiredLevel}级开启`;
  if (previous && !cleared.has(previous)) return "通关上一难度后开启";
  if (power < requiredPower) return "战力不足";
  return "";
}

export const EXPEDITION_FLOORS = 15;
export const EXPEDITION_MODES = [
  { id: 1, name: "普通", power: 1 },
  { id: 2, name: "困难", power: 1_000_000 },
  { id: 3, name: "地狱", power: 1_800_000 },
];
export const EXPEDITION_POINTS = Array.from({ length: 20 }, (_, i) => {
  const group = Math.floor(i / 4);
  return { id: i + 1, floor: i % 4 === 3 ? 0 : i - group + 1, group };
});

export function readExpeditionState(msg: Msg) {
  const guard = Number(msg.guard_id);
  return {
    guard,
    mode: Number(msg.difficulty),
    maxMode: Number(msg.max_difficulty),
    cleared: EXPEDITION_POINTS.filter(point => point.floor && point.id < guard).length,
    taken: new Set(dungeonRows(msg.reward).map(row => Number(row.reward_id))),
    rewards: dungeonRewards(msg.rewards),
  };
}

export function expeditionHealth(msg: Msg) {
  return new Map(dungeonRows(msg.p_list).map(row => [Number(row.id), Number(row.hp_per)]));
}

export function expeditionTeam(formation: Msg, heroes: { partner_id: number; power: number }[], health: ReadonlyMap<number, number>): Msg {
  const alive = heroes.filter(hero => (health.get(hero.partner_id) ?? 100) > 0);
  const ids = new Set(alive.map(hero => hero.partner_id));
  const saved = dungeonRows(formation.pos_info).filter(row => ids.has(Number(row.id)));
  const placed = saved.length > 0 ? saved : alive.sort((a, b) => b.power - a.power).slice(0, 6)
    .map((hero, i) => ({ pos: i + 1, id: hero.partner_id }));
  return { ...formation, pos_info: placed, hallows_id: 0 };
}

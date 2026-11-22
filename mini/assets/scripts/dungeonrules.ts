import type { Hero, PartnerTable } from "./herocell";
import type { Msg } from "./shared/proto/codec";

export type DungeonReward = readonly [item: number, quantity: number];

export interface StoneStage {
  id: number;
  level: number;
  previous: number;
  power: number;
  name: string;
  ribbon: string;
  color: [number, number, number, number];
  rewards: DungeonReward[];
  first: DungeonReward[];
}

export interface StoneKind {
  id: number;
  name: string;
  level: number;
  buys: [vip: number, cost: number][];
  stages: StoneStage[];
}

export function dungeonRows(value: unknown): Msg[] {
  return Array.isArray(value) ? value as Msg[] : [];
}

export function dungeonRewards(value: unknown): DungeonReward[] {
  return dungeonRows(value).map(row => [Number(row.bid), Number(row.num)] as const).filter(([id, count]) => id > 0 && count > 0);
}

// Only projected rewards need conversion. Settlement and inventory come from the server.
export function stonePreview(rewards: readonly DungeonReward[]): DungeonReward[] {
  const shown: DungeonReward[] = [];
  let shards = 0;
  for (const reward of rewards) {
    if ([29903, 29904, 29905].includes(reward[0])) shards += reward[1];
    else shown.push(reward);
  }
  if (shards) shown.push([29905, shards]);
  return shown;
}

export function readStoneState(msg: Msg) {
  return {
    used: new Map(dungeonRows(msg.list).map(row => [Number(row.type), Number(row.day_num)])),
    cleared: new Set(dungeonRows(msg.pass_list).map(row => Number(row.id))),
  };
}

export function stoneAttempts(kind: StoneKind, used: number, vip: number, free: number) {
  let limit = 0;
  kind.buys.forEach(([requiredVip], index) => {
    if (requiredVip <= vip) limit = index + 1;
  });
  const next = kind.buys[used];
  return { free: Math.max(0, free - used), remaining: Math.max(0, limit - used), nextVip: next?.[0], cost: next?.[1] ?? 0 };
}

export function stoneGate(kind: StoneKind, stage: StoneStage, level: number, power: number, cleared: ReadonlySet<number>) {
  const levelRequired = Math.max(kind.level, stage.level);
  if (level < levelRequired) return `${levelRequired}级开启`;
  if (stage.previous && !cleared.has(stage.previous)) return "通关前置难度后开启";
  if (power < stage.power) return "战力不足";
  return "";
}

export function readExpeditionState(msg: Msg) {
  return {
    guard: Number(msg.guard_id),
    mode: Number(msg.difficulty),
    maxMode: Number(msg.max_difficulty),
    taken: new Set(dungeonRows(msg.reward).map(row => Number(row.reward_id))),
    rewards: dungeonRewards(msg.rewards),
  };
}

export function expeditionHealth(msg: Msg) {
  return new Map(dungeonRows(msg.p_list).map(row => [Number(row.id), Number(row.hp_per)]));
}

export function expeditionTeam(formation: Msg, heroes: Pick<Hero, "partner_id" | "power">[], health: ReadonlyMap<number, number>): Msg {
  const alive = heroes.filter(hero => (health.get(hero.partner_id) ?? 100) > 0);
  const ids = new Set(alive.map(hero => hero.partner_id));
  const saved = dungeonRows(formation.pos_info).filter(row => ids.has(Number(row.id)));
  const placed = saved.length ? saved : alive.sort((a, b) => b.power - a.power).slice(0, 6)
    .map((hero, i) => ({ pos: i + 1, id: hero.partner_id }));
  return { ...formation, pos_info: placed, hallows_id: 0 };
}

export function isDungeonHero(table: PartnerTable, hero: Pick<Hero, "bid" | "star">) {
  // The service tests the hero's current star, including templates promoted to five stars.
  return hero.star >= 5 && !!table.base[hero.bid] && !table.removed?.includes(hero.bid);
}

export function dungeonHero(row: Msg): Hero {
  return {
    partner_id: Number(row.id), bid: Number(row.bid), star: Number(row.star), lev: Number(row.lev), power: Number(row.power ?? 0),
  };
}

export function supportKey(row: Msg) {
  return `${row.srv_id}/${row.rid}/${row.id}`;
}

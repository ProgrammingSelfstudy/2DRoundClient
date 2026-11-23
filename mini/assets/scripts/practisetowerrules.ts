import type { DungeonReward } from "./dungeonrules";
import type { Msg } from "./shared/proto/codec";

export const PRACTISE_COMBAT = 43;
export const PRACTISE_FORM = 39;
export const PRACTISE_ART = "tables/practise_tower_ui.json";

export interface PractiseFloor { id: number; power: number; model: string; rewards: DungeonReward[] }
export interface PractiseTowerArt {
  floors: PractiseFloor[];
  rankRewards: { min: number; max: number; items: DungeonReward[] }[];
  promo: DungeonReward[];
  specialFloors: number[];
  free: number;
  maxAttempts: number;
  buy: DungeonReward;
  map: number;
  units: Record<string, [string, number]>;
}

export function readPractiseTower(msg: Msg) {
  return {
    cleared: Number(msg.id), attempts: Number(msg.time), buys: Number(msg.last_buy_time),
    hp: Math.min(100, Math.max(0, Number(msg.radio))), ends: Number(msg.last_unixtime),
    rank: Number(msg.role_rank), canRetry: Number(msg.is_recombat) === 1,
  };
}

export type PractiseState = ReturnType<typeof readPractiseTower>;
export const practiseEnded = (state: PractiseState, now = Date.now() / 1000) => state.ends <= now;
export const practiseFloorStatus = (id: number, cleared: number) =>
  id <= cleared ? "cleared" : id === cleared + 1 ? "current" : id === cleared + 2 ? "next" : "locked";

export function practisePurchaseBlock(state: PractiseState, art: PractiseTowerArt, gold: number) {
  if (practiseEnded(state)) return "当前活动已结束";
  if (state.buys <= 0 || state.attempts >= art.maxAttempts) return "购买次数已达上限";
  if (gold < art.buy[1]) return "钻石不足";
  return "";
}

export function readPractiseResult(msg: Msg) {
  const rewards = Array.isArray(msg.reward) ? msg.reward as Msg[] : [];
  return {
    won: Number(msg.flag) === 1, floor: Number(msg.number), damage: Number(msg.all_dps), retries: Number(msg.last_anew_times),
    rewards: rewards.map(row => [Number(row.base_id), Number(row.num)] as const).filter(([id, count]) => id > 0 && count > 0),
  };
}

export type PractiseResult = ReturnType<typeof readPractiseResult>;

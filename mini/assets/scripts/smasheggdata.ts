import { dungeonRows, type DungeonReward } from "./dungeonrules";
import type { Msg } from "./shared/proto/codec";

export const EGG_ART = "tables/smashegg_ui.json";
export const EGG_LAYOUT = "action/action_smash_egg_panel";
export const EGG_UI = "ui/actionsmashegg/actionsmashegg.json";
export const EGG_DIAMOND = 3;

export interface EggArt {
  const: { item_bid: number; item_price: number; give_exp: number; refresh_gold: number; egg_num: number; lucky_max: number };
  awards: DungeonReward[];
  effect?: string;
  rules: string;
}
export interface EggSlot { pos: number; best: boolean; opened: boolean; reward?: DungeonReward }
export interface EggState { slots: EggSlot[]; free: number; lucky: number; ends: number }

export function readEggState(msg: Msg) {
  const slots = dungeonRows(msg.egg_status).map<EggSlot>(row => {
    const reward = dungeonRows(row.show_reward)[0];
    return { pos: Number(row.pos), best: Number(row.type) === 2, opened: Number(row.status) === 1,
      reward: reward ? [Number(reward.item_id), Number(reward.num)] : undefined };
  }).sort((left, right) => left.pos - right.pos);
  return { slots, free: Number(msg.free_num), lucky: Number(msg.lucky), ends: Number(msg.endtime) };
}

export function sameEggBoard(displayed: EggState, latest: EggState) {
  return displayed.free === latest.free && displayed.lucky === latest.lucky && displayed.slots.length === latest.slots.length && displayed.slots.every((slot, index) => {
    const other = latest.slots[index];
    return slot.pos === other.pos && slot.best === other.best && slot.opened === other.opened &&
      slot.reward?.[0] === other.reward?.[0] && slot.reward?.[1] === other.reward?.[1];
  });
}

export const eggRewardRows = (msg: Msg) => dungeonRows(msg.log_list).map(row => ({
  name: String(row.role_name), bid: Number(row.bid), count: Number(row.num),
})).filter(row => row.bid > 0 && row.count > 0);

export function eggCountdown(seconds: number) {
  const left = Math.max(0, seconds);
  const days = Math.floor(left / 86400);
  const clock = [Math.floor(left / 3600) % 24, Math.floor(left / 60) % 60, left % 60]
    .map(part => String(part).padStart(2, "0")).join(":");
  return days ? `${days}天${clock}` : clock;
}

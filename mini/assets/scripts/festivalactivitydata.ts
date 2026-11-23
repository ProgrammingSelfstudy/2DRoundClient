import type { GrowthReward, GrowthState } from "./growthactivitydata";
import type { FestivalEntry } from "./polishnav";
import type { Msg } from "./shared/proto/codec";

export const FESTIVAL_TABLE = "tables/festival_activities.json";

export interface ActivityTab { id: number; title: string; icon: string }
export interface ScheduleTab extends ActivityTab {
  camp: number; endAt: number; banner: string; rule: string; time: string;
}
export interface ScheduleAim { id: number; title: string; status: number; rewards: GrowthReward[] }
export interface ReturnConfig {
  tabs: Record<string, { camp_id: number; title: string; ico: string; min_day: number; max_day: number; panel_res: string; tips: string }>;
  gift: GrowthReward[];
  signin: { day: number; rewards: GrowthReward[] }[];
  tasks: { id: number; title: string; desc: string; award: GrowthReward[] }[];
  drawCost: GrowthReward;
  drawDiamondRate: number;
  drawShowcase: GrowthReward[][];
}
export interface FestivalConfig { login: GrowthReward[][]; returning: ReturnConfig }

export interface FestivalState {
  entry: FestivalEntry;
  tab: number;
  selection: number;
  returnDay: number;
  balance: number;
  info?: Msg;
  order?: GrowthState;
  schedule: ScheduleTab[];
  tabs: ActivityTab[];
  attention: Map<number, number>;
  endAt: number;
  busy: boolean;
  loaded: boolean;
}

export const activityRows = (msg: Msg | undefined, key: string): Msg[] => Array.isArray(msg?.[key]) ? msg[key] as Msg[] : [];

export function scheduledTabs(entry: FestivalEntry, reply: Msg, now: number): ScheduleTab[] {
  const rows = activityRows(reply, "holiday_list");
  const matches = rows.filter(row => Number(row.cli_type) === entry.icon && Number(row.remain_sec) > 0);
  if (entry.kind === "festival" && !matches.length) {
    matches.push(...rows.filter(row => Number(row.bid) === entry.bid && !Number(row.cli_type) && Number(row.remain_sec) > 0));
  }
  const seen = new Set<number>();
  return matches.sort((left, right) => Number(left.sort_val) - Number(right.sort_val) || Number(left.bid) - Number(right.bid))
    .flatMap(row => {
      const id = Number(row.bid);
      if (!(id > 0) || seen.has(id)) return [];
      seen.add(id);
      return [{ id, title: String(row.title || row.title2 || entry.title), icon: String(row.ico || ""),
        camp: Number(row.camp_id), endAt: now + Number(row.remain_sec),
        banner: String(row.reward_title || row.top_banner || ""), rule: String(row.rule_str || ""), time: String(row.time_str || "") }];
    });
}

export function scheduledAims(info?: Msg): ScheduleAim[] {
  return activityRows(info, "aim_list").flatMap(row => {
    const id = Number(row.aim);
    if (!(id > 0)) return [];
    return [{ id, title: String(row.aim_str || ""), status: Number(row.status),
      rewards: activityRows(row, "item_list").filter(item => Number(item.bid) > 0 && Number(item.num) > 0)
        .map(item => [Number(item.bid), Number(item.num)] as GrowthReward) }];
  });
}

export function sevenLoginDays(info?: Msg) {
  return Number(info?.type) === 0 ? activityRows(info, "status_list").filter(row => Number(row.day) >= 1 && Number(row.day) <= 7) : [];
}

export const sevenLoginStatus = (info: Msg | undefined, day: number) =>
  Number(sevenLoginDays(info).find(row => Number(row.day) === day)?.status) || 0;

import type { Msg } from "./shared/proto/codec";

export const GROWTH_ACTIVITY_TABLE = "tables/growth_activities.json";
export type GrowthKind = "seven" | "order";
export type GrowthSkin = "legacy" | "diary" | "secret" | "order";

export interface GrowthEntry {
  target: string;
  skin: GrowthSkin;
  theme?: number;
}

const entries: Readonly<Record<number, GrowthEntry>> = {
  503: { target: "sevenGoal", skin: "legacy", theme: 1 },
  602: { target: "diary", skin: "diary" },
  603: { target: "magicBox", skin: "secret" },
  604: { target: "sevenGoal", skin: "legacy", theme: 1 },
  605: { target: "sevenGoal", skin: "legacy", theme: 1 },
  617: { target: "warOrder", skin: "order" },
  1503: { target: "diary", skin: "legacy", theme: 2 },
  2503: { target: "travelDiary", skin: "legacy", theme: 3 },
  3503: { target: "colorChapter", skin: "legacy", theme: 4 },
  4503: { target: "starStory", skin: "legacy", theme: 4 },
};

export const growthEntry = (id: number): GrowthEntry | undefined => entries[id];
export const growthKind = (entry: GrowthEntry): GrowthKind => entry.skin === "order" ? "order" : "seven";
export const growthTarget = (target: string) => Object.values(entries).some(entry => entry.target === target);
export const growthIconFor = (target: string, open: readonly number[]) => open.find(id => growthEntry(id)?.target === target);

export const GROWTH_PROTOCOL = {
  seven: { overview: 13604, taskUpdate: 13605, claimTask: 13606, rewards: 13607, claimLevel: 13608, progress: 13609 },
  order: { overview: 25300, taskUpdate: 25301, claimTask: 25302, rewards: 25303, claimLevel: 25304, progress: 25305,
    card: 25306, claimPremium: 25308 },
} as const;

export type GrowthReward = [bid: number, count: number];
export type GrowthRewardStatus = 0 | 1 | 2;
export interface GrowthTaskInfo {
  title: string;
  desc: string;
  rewards: GrowthReward[];
  shortcut: number;
  day?: number;
  charge?: boolean;
}
export interface GrowthLevel {
  level: number;
  exp: number;
  free: GrowthReward[];
  premium: GrowthReward[];
}
export interface GrowthPeriod {
  tasks: Record<number, GrowthTaskInfo>;
  levels: GrowthLevel[];
  expItem?: number;
  card?: GrowthReward[];
}
export interface GrowthTables {
  seven: Record<number, GrowthPeriod>;
  order: Record<number, GrowthPeriod>;
  badges: Record<number, number[]>;
  diaryTip: string;
  secretTip: string;
}

interface GrowthTaskStatus {
  id: number;
  category: number;
  status: GrowthRewardStatus;
  value: number;
  target: number;
}
export interface GrowthTask extends GrowthTaskStatus, GrowthTaskInfo {}
export interface GrowthState {
  kind: GrowthKind;
  period: number;
  day: number;
  endAt: number;
  level: number;
  exp: number;
  premium: boolean;
  tasks: Map<number, GrowthTaskStatus>;
  rewards: Map<number, { free: boolean; premium: boolean }>;
}

const list = (msg: Msg, key: string): Msg[] => Array.isArray(msg[key]) ? msg[key] as Msg[] : [];
const count = (value: unknown) => Math.max(0, Math.floor(Number(value) || 0));

function mergeTasks(tasks: GrowthState["tasks"], msg: Msg) {
  list(msg, "list").forEach(row => {
    const id = count(row.id);
    if (!id) return;
    const finish = Number(row.finish);
    tasks.set(id, { id, category: count(row.type), status: finish === 1 || finish === 2 ? finish : 0,
      value: count(row.value), target: count(row.target_val) });
  });
}

export function readGrowthState(kind: GrowthKind, msg: Msg): GrowthState {
  const tasks = new Map<number, GrowthTaskStatus>();
  mergeTasks(tasks, msg);
  return { kind, period: count(msg.period), day: count(msg.cur_day), endAt: count(msg.end_time), level: count(msg.lev),
    exp: count(msg.exp), premium: Number(msg.rmb_status) === 1, tasks, rewards: new Map() };
}

export function applyGrowthUpdate(state: GrowthState, command: number, msg: Msg): boolean {
  const protocol = GROWTH_PROTOCOL[state.kind];
  if (!state.period) return false;
  if (command === protocol.taskUpdate) mergeTasks(state.tasks, msg);
  else if (command === protocol.progress) {
    state.level = count(msg.lev);
    state.exp = count(msg.exp);
  } else if (command === protocol.rewards) {
    const rewards = new Map<number, { free: boolean; premium: boolean }>();
    list(msg, "reward_list").forEach(row => {
      const id = count(row.id);
      if (id) rewards.set(id, { free: state.kind === "seven" || Number(row.status) === 1, premium: Number(row.rmb_status) === 1 });
    });
    state.rewards = rewards;
  } else if (state.kind === "order" && command === GROWTH_PROTOCOL.order.card) state.premium = Number(msg.rmb_status) === 1;
  else return false;
  return true;
}

export function growthTasks(state: GrowthState, period: GrowthPeriod | undefined): GrowthTask[] {
  return Array.from(state.tasks.values(), row => ({
    ...(period?.tasks[row.id] ?? { title: "", desc: `任务 ${row.id}`, rewards: [], shortcut: 0 }), ...row,
  })).sort((left, right) => {
    const priority = [1, 0, 2];
    return priority[left.status] - priority[right.status] || left.id - right.id;
  });
}

export const growthLevelReached = (state: GrowthState, row: GrowthLevel) =>
  state.kind === "seven" ? state.exp >= row.exp : state.level >= row.level;

export function growthLevelStatus(state: GrowthState, row: GrowthLevel): GrowthRewardStatus {
  if (!growthLevelReached(state, row)) return 0;
  const taken = state.rewards.get(row.level);
  return !taken?.free || (state.premium && row.premium.length > 0 && !taken.premium) ? 1 : 2;
}

export const growthPremiumReady = (state: GrowthState, levels: GrowthLevel[]) => state.premium && levels.some(row =>
  growthLevelReached(state, row) && row.premium.length > 0 && !state.rewards.get(row.level)?.premium);

export const growthRemaining = (state: GrowthState, now: number) => Math.max(0, state.endAt - now);
export const growthIsOpen = (state: GrowthState, now: number) => state.period > 0 && (!state.endAt || growthRemaining(state, now) > 0);

export function growthTime(seconds: number): string {
  const days = Math.floor(seconds / 86400);
  const clock = [Math.floor(seconds / 3600) % 24, Math.floor(seconds / 60) % 60, seconds % 60]
    .map(part => String(part).padStart(2, "0")).join(":");
  return days ? `${days}天${clock}` : clock;
}

const shortcuts: Readonly<Record<number, string>> = {
  126: "voyage", 132: "quick", 145: "guild", 146: "guild", 152: "stone", 158: "arena", 160: "tower",
};
export const growthShortcut = (task: GrowthTask) => shortcuts[task.shortcut];

export const growthRewardAllowed = (subtype: number, star: number) => subtype !== 3 || star >= 5;

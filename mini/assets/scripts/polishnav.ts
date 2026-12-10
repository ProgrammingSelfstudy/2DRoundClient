// Shared destination names and unlock messages for the city, campaign, and task shortcuts.

export const DAYSRANK_ICON = 108;
const DAYSRANK_LEVEL = 6;

const festivalEntries = [
  { icon: 13, target: "timedActivities", title: "限时活动", level: 5, kind: "schedule" },
  { icon: 15, target: "themeActivities", title: "主题活动", level: 5, kind: "schedule" },
  { icon: 505, target: "sevenLogin", title: "七天登陆", level: 5, kind: "seven" },
  { icon: 801, target: "gloryReturn", title: "荣耀回归", level: 5, kind: "return" },
  { icon: 806, target: "returnJourney", title: "重逢之旅", level: 5, kind: "return" },
  { icon: 908, target: "lanternLogin", title: "元宵登录", level: 5, kind: "festival", bid: 991011, banner: "txt_cn_action_festval_login_bg" },
  { icon: 909, target: "mergeLogin", title: "合服登录", level: 1, kind: "festival", bid: 1011, banner: "" },
  { icon: 1101, target: "springLogin", title: "春节登录", level: 5, kind: "festival", bid: 991024, banner: "txt_cn_action_festval_login_bg1" },
  { icon: 1102, target: "goddessLogin", title: "女神节登录", level: 5, kind: "festival", bid: 991025, banner: "txt_cn_action_festval_login_bg2" },
  ...["缤纷盛夏", "轻音乐章", "开学迎新", "花火映秋", "奇妙之夜", "雪舞冬季", "岁初礼赞", "踏雪拾春"]
    .map((title, index) => ({ icon: 609 + index, target: `season${index + 3}`, title, level: 5, kind: "season" as const, period: index + 3 })),
] as const;

export type FestivalEntry = (typeof festivalEntries)[number];
const festivalIcons = new Map<number, FestivalEntry>(festivalEntries.map(entry => [entry.icon, entry]));
const festivalTargets = new Map<string, FestivalEntry>(festivalEntries.map(entry => [entry.target, entry]));
export const festivalIcon = (id: number) => festivalIcons.get(id);
export const festivalTarget = (target: string) => festivalTargets.get(entryId(target)) ?? festivalIcon(Number(target));

const entries = [
  ["city", "主城"], ["heroes", "英雄"], ["backpack", "背包"], ["campaign", "闯关", "主线"],
  ["summon", "高级召唤", "召唤", "招募", "recruit"], ["tower", "海底监狱", "深海监狱"],
  ["tasks", "日常任务", "日常", "daily"], ["milestones", "通关奖励"], ["online", "在线礼包"],
  ["hallows", "神技"], ["voyage", "远航"], ["stronger", "我要变强"], ["map", "章节地图"],
  ["world", "世界等级"], ["quick", "快速作战", "快速挂机"],
  ["arena", "竞技场"], ["rank", "排行榜"], ["guild", "公会"], ["dungeons", "历练", "trials"], ["forge", "锻造"], ["altar", "祭坛"],
  ["friends", "好友"], ["chat", "聊天"], ["shop", "商城", "商店"], ["stone", "材料副本"], ["endless", "无尽试炼", "endless_trail", "endlesstrail"],
  ["escort", "护送", "萌兽寻宝"],
  ["trainingcamp", "训练营", "practise", "training-camp"],
  ["smashegg", "砸金蛋", "smash-egg"],
  ["expedition", "英雄远征"], ["planesafk", "长环岛冒险"], ["practisetower", "兔丼监狱", "修炼塔"], ["mystery", "神秘商店"],
  ["sevenGoal", "七日目标", "七日目标3", "七日目标4"], ["diary", "冒险日记"], ["magicBox", "魔盒秘密"],
  ["travelDiary", "旅行游记"], ["colorChapter", "华彩绘章"], ["starStory", "星梦奇缘"], ["warOrder", "英灵战令"],
  ["treasure", "幸运探宝"],
  ["daysrank", "冲榜活动", "开服冲榜", "七天排行", String(DAYSRANK_ICON)],
  ["recharge", "充值"], ["klb", "礼包展示", "快乐币"], ["vip", "VIP", "VIP等级"], ["privilege", "特权商城"],
  ["specialVip", "VIP特权"], ["dayCharge", "每日首充"], ["dailyGift", "每日礼包"],
  ["firstCharge", "超值首充", "首充"], ["fund", "超值基金"], ["limitedGift", "限时礼包"],
  ["dimeGift", "0.1元礼包"], ["yuanGift", "1元礼包", "一元礼包"], ["dealGift", "钜惠礼包", "巨惠礼包"], ["stoneShop", "海楼石商城"],
  ["recordings", "录像馆"], ["ladder", "天梯争霸", "跨服天梯"], ["champion", "冠军赛"], ["weekly-champion", "周冠军赛"],
  ["peak", "巅峰赛", "巅峰冠军赛"], ["market", "交易行"], ["advanced-trials", "进阶历练", "进阶试炼"],
  ...festivalEntries.map(({ target, title }) => [target, title] as const),
] as const;
const names = new Map<string, string>(entries.map(([id, title]) => [id, title]));
const aliases = new Map<string, string>(entries.flatMap(([id, ...labels]) => labels.map(label => [label, id] as const)));
aliases.set("七天登录", "sevenLogin");

export const WORLD_LEVEL = 60;
export const ESCORT_LEVEL = 32, CAMP_LEVEL = 20, EGG_LEVEL = 10;

type CompetitiveEntry = "recordings" | "ladder" | "champion" | "weekly-champion" | "peak";
const competitiveIcons: Partial<Record<number, CompetitiveEntry>> = { 6: "recordings", 24: "ladder", 14: "champion", 16: "weekly-champion", 26: "peak" };
export const competitiveIconEntry = (id: number) => competitiveIcons[id];
export function competitiveIconOpen(id: number, playerLevel: number, originalLevel: number, originalOpen: boolean, recovered: boolean) {
  const entry = competitiveIconEntry(id);
  const level = entry === "peak" || (recovered && entry === "ladder") ? 55 : originalLevel;
  if (entry === "peak") return playerLevel >= level;
  return playerLevel >= level && (originalOpen || !!entry && recovered);
}

export function entryId(target: string): string {
  const name = target.trim().replace(/图标$/, "");
  return aliases.get(name) ?? name;
}

export type EntryRequirement = { level: number } | { stage: number; stageName: string };
const rules = new Map<string, EntryRequirement>([
  ["world", { level: WORLD_LEVEL }],
  ["quick", { stage: 10020, stageName: "伟大航路2" }],
  ["planesafk", { level: 30 }],
  ["escort", { level: ESCORT_LEVEL }],
  ["trainingcamp", { level: CAMP_LEVEL }],
  ["smashegg", { level: EGG_LEVEL }],
  ["treasure", { level: 10 }],
  ["daysrank", { level: DAYSRANK_LEVEL }],
  ["recordings", { level: 20 }], ["ladder", { level: 55 }], ["champion", { level: 8 }], ["weekly-champion", { level: 55 }],
  ["peak", { level: 55 }], ["advanced-trials", { level: 55 }],
  ...festivalEntries.map(({ target, level }) => [target, { level }] as const),
]);

export function entryLock(target: string, progress: { level: number; maxStage: number }, requirement = rules.get(entryId(target))): string | undefined {
  if (!requirement) return;
  const title = names.get(entryId(target)) ?? "该功能";
  if ("level" in requirement) {
    if (progress.level < requirement.level) return `${requirement.level}级开启${title}`;
  } else if (progress.maxStage < requirement.stage) {
    return `通关「${requirement.stageName}」后开启${title}`;
  }
}

export function entryUnavailable(target: string): string {
  const entry = entryId(target);
  const title = names.get(entry);
  return title ? `${title}暂未开放` : /[\u3400-\u9fff]/.test(entry) ? `${entry}：暂未开放` : "该功能暂未开放";
}

const campaignEntries = ["tasks", "milestones", "online", "hallows", "voyage", "stronger", "map", "world"] as const;
export type CampaignEntry = typeof campaignEntries[number];
const campaignTargets = new Set<string>(campaignEntries);

export function campaignEntry(target: string): CampaignEntry | undefined {
  const entry = entryId(target);
  return campaignTargets.has(entry) ? entry as CampaignEntry : undefined;
}

export type EntryAttention = Partial<Record<"tasks" | "milestones" | "online" | "hallows" | "voyage" | "campaign", boolean>>;

export function campaignAttention(state: {
  tasksRed: boolean;
  rewardRed: boolean;
  online: { visible: boolean; claimable: boolean };
  hallows: { visible: boolean; red: boolean };
  voyage: { red: boolean };
}): EntryAttention {
  const tasks = state.tasksRed, milestones = state.rewardRed;
  const online = state.online.visible && state.online.claimable, hallows = state.hallows.visible && state.hallows.red;
  const voyage = state.voyage.red;
  return { tasks, milestones, online, hallows, voyage, campaign: tasks || milestones || online || hallows || voyage };
}

export function hasAttention(state: EntryAttention, target: string): boolean {
  return state[entryId(target) as keyof EntryAttention] === true;
}

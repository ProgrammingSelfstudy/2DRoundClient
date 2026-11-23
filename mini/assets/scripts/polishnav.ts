// Shared destination names and unlock messages for the city, campaign, and task shortcuts.
const entries = [
  ["city", "主城"], ["heroes", "英雄"], ["backpack", "背包"], ["campaign", "闯关", "主线"],
  ["summon", "高级召唤", "召唤", "招募", "recruit"], ["tower", "海底监狱", "深海监狱"],
  ["tasks", "日常任务", "日常", "daily"], ["milestones", "通关奖励"], ["online", "在线礼包"],
  ["hallows", "神技"], ["voyage", "远航"], ["stronger", "我要变强"], ["map", "章节地图"],
  ["world", "世界等级"], ["quick", "快速作战", "快速挂机"],
  ["arena", "竞技场"], ["rank", "排行榜"], ["guild", "公会"], ["dungeons", "历练", "trials"], ["forge", "锻造"],
  ["friends", "好友"], ["chat", "聊天"], ["shop", "商城", "商店"], ["stone", "材料副本"], ["endless", "无尽试炼", "endless_trail", "endlesstrail"],
  ["escort", "护送", "萌兽寻宝"],
  ["trainingcamp", "训练营", "practise", "training-camp"],
  ["smashegg", "砸金蛋", "smash-egg"],
  ["expedition", "英雄远征"], ["practisetower", "兔丼监狱", "修炼塔"], ["mystery", "神秘商店"],
  ["sevenGoal", "七日目标", "七日目标3", "七日目标4"], ["diary", "冒险日记"], ["magicBox", "魔盒秘密"],
  ["travelDiary", "旅行游记"], ["colorChapter", "华彩绘章"], ["starStory", "星梦奇缘"], ["warOrder", "英灵战令"],
  ["recharge", "充值"], ["klb", "礼包展示", "快乐币"], ["vip", "VIP", "VIP等级"], ["privilege", "特权商城"],
  ["specialVip", "VIP特权"], ["dayCharge", "每日首充"], ["dailyGift", "每日礼包"],
  ["firstCharge", "超值首充", "首充"], ["fund", "超值基金"], ["limitedGift", "限时礼包"],
  ["dimeGift", "0.1元礼包"], ["yuanGift", "1元礼包", "一元礼包"], ["dealGift", "钜惠礼包", "巨惠礼包"], ["stoneShop", "海楼石商城"],
  ["recordings", "录像馆"], ["ladder", "天梯争霸", "跨服天梯"], ["champion", "冠军赛"], ["weekly-champion", "周冠军赛"],
] as const;
const names = new Map<string, string>(entries.map(([id, title]) => [id, title]));
const aliases = new Map<string, string>(entries.flatMap(([id, ...labels]) => labels.map(label => [label, id] as const)));

export const WORLD_LEVEL = 60;
export const ESCORT_LEVEL = 32, CAMP_LEVEL = 20, EGG_LEVEL = 10;

type CompetitiveEntry = "recordings" | "ladder" | "champion" | "weekly-champion";
const competitiveIcons: Partial<Record<number, CompetitiveEntry>> = { 6: "recordings", 24: "ladder", 14: "champion", 16: "weekly-champion" };
export const competitiveIconEntry = (id: number) => competitiveIcons[id];
export function competitiveIconOpen(id: number, playerLevel: number, originalLevel: number, originalOpen: boolean, recovered: boolean) {
  const entry = competitiveIconEntry(id);
  const level = recovered && entry === "ladder" ? 55 : originalLevel;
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
  ["escort", { level: ESCORT_LEVEL }],
  ["trainingcamp", { level: CAMP_LEVEL }],
  ["smashegg", { level: EGG_LEVEL }],
  ["recordings", { level: 20 }], ["ladder", { level: 55 }], ["champion", { level: 8 }], ["weekly-champion", { level: 55 }],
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

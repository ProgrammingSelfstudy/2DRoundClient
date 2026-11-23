import type { Msg } from "./shared/proto/codec";
import type { Hero, PartnerTable } from "./herocell";

export const H5_GUILD_VIEW = 13550;
export const GUILD_FORM = 4;
export const GUILD_BOSS_COMBAT = 9;

export function isH5GuildHero(table: PartnerTable, hero: Hero) {
  return hero.star >= 5 && (table.base[hero.bid]?.[2] ?? 0) >= 5 && !table.removed?.includes(hero.bid);
}

export type Amount = [id: number, count: number];
export interface GuildRules {
  minimumLevel: number;
  creationVip: number;
  creationGold: number;
  dayExpMax: number;
  transferHours: number;
  joinCooldownHours: number;
  powerChoices: number[];
  donations: { id: number; name: string; cost: Amount[]; rewards: Amount[] }[];
  boxes: { id: number; threshold: number; rewards: Amount[] }[];
}

export interface GuildArt {
  scene: Record<number, { icon: string; name: string; pos: number[][]; offset_pos: number[] }>;
  levels: { exp: number; num: number; desc: string }[];
  renameGold: number;
  donations: string[];
  donateBoxes: string[];
  buffs: string[];
  bosses: Record<number, { background: string; face: number; model?: [string, number] }>;
  chapters: { title: string; boss: number }[];
  buyLimit: number;
  battleMap: number;
  resultEffect: string;
  rankRewards: Record<number, { rank1: number; rank2: number; award: Amount[] }[]>;
  units: Record<number, [string, number]>;
}

export interface SkillStep {
  id: number;
  name: string;
  level: number;
  attribute: string;
  increment: number;
  cost: Amount[];
  active: boolean;
}

export interface GuildSkills {
  guildId: number;
  guildLevel: number;
  career: number;
  group: number;
  groups: number;
  level: number;
  skills: SkillStep[];
  resetGold: number;
  resetRefund: Amount[];
}

export interface GuildBoss {
  guildId: number;
  bossId: number;
  name: string;
  chapter: number;
  maxHp: number;
  hpScaled: boolean;
  minimumLevel: number;
  buyGold: number;
  buyVip: number;
  buyIndex: number;
  buffGold: number;
  buffItem: number;
  buffMax: number;
  challengeRewards: Amount[];
  killRewards: Amount[];
  state: Msg;
}

export interface GuildIdentity { rid: number; guildId: number; post: number; name: string; quitTime: number }
export interface Player { level: number; vip: number; power: number; coin: number; gold: number; contribution: number }
export type GuildSection = "browse" | "create" | "search" | "home" | "members" | "applications" | "notice" | "donate" | "skills" | "boss" | "rank";
export interface GuildAction {
  cmd: number;
  body?: Msg;
  verify?: (fresh: GuildBoss) => boolean;
}
export const careers = [[3, "战士"], [2, "法师"], [4, "坦克"], [5, "辅助"]] as const;
export const int = (value: unknown) => Number(value ?? 0);
export const str = (value: unknown) => String(value ?? "");
export const rows = (value: Msg[string] | undefined): Msg[] => Array.isArray(value) ? value : [];
export const numberText = (value: number): string => value.toLocaleString("zh-CN");
// MoneyTool.GetMoneyString in the original Lua.
export function moneyText(value: number): string {
  if (value < 100_000) return numberText(value);
  if (value < 100_000_000) return `${numberText(Math.floor(value / 10_000))}万`;
  const millions = Math.floor(value / 1_000_000);
  const units = Math.floor(millions / 100), remainder = millions % 100;
  const fraction = units < 100 && remainder > 0 ? `.${Math.floor(remainder / 10)}` : "";
  return `${numberText(units)}${fraction}亿`;
}
export const postName = (post: number) => ({ 1: "会长", 2: "副会长", 3: "成员" })[post] ?? "";
export const manager = (post: number) => post === 1 || post === 2;

export function guildIdentity(frame?: Msg): GuildIdentity {
  return {
    rid: int(frame?.rid), guildId: int(frame?.gid), post: int(frame?.position),
    name: str(frame?.gname), quitTime: int(frame?.guild_quit_time),
  };
}

export function memberActions(myPost: number, theirPost: number, isSelf: boolean) {
  return {
    kick: !isSelf && manager(myPost) && theirPost > myPost,
    promote: !isSelf && myPost === 1 && theirPost === 3,
    demote: !isSelf && myPost === 1 && theirPost === 2,
    transfer: !isSelf && myPost === 1 && theirPost > 1,
  };
}

export function joinOffer(guild: Msg, player: Player, minimumLevel: number, cooldown: boolean) {
  if (int(guild.is_apply)) return { label: "撤回申请", type: 2, blocked: "" };
  const direct = int(guild.apply_type) === 0;
  let blocked = "";
  if (cooldown) blocked = "退会冷却中";
  else if (int(guild.apply_type) === 2) blocked = "停止招募";
  else if (int(guild.members_num) >= int(guild.members_max)) blocked = "人数已满";
  else if (player.level < Math.max(minimumLevel, int(guild.apply_lev))) blocked = "等级不足";
  else if (player.power < int(guild.apply_power)) blocked = "战力不足";
  return { label: direct ? "直接加入" : "申请加入", type: 1, blocked };
}

export function guildForm(name: string, sign: string, review: boolean | number, level: string, power: string) {
  const guildName = name.trim();
  if (guildName && !/^[\p{L}\p{Nd}]{2,6}$/u.test(guildName)) throw new Error("名称需为 2–6 个字母、汉字或数字");
  const declaration = sign.trim();
  if (Array.from(declaration).length > 60 || /[\u0000-\u001f\u007f-\u009f]/.test(declaration)) {
    throw new Error("宣言最多 60 字，请移除控制字符");
  }
  const thresholdLevel = Number(level.trim());
  const thresholdPower = Number(power.trim());
  if (!/^\d+$/.test(level.trim()) || thresholdLevel < 1 || thresholdLevel > 200) throw new Error("入会等级需为 1–200");
  if (!/^\d+$/.test(power.trim()) || thresholdPower > 0xffffffff) throw new Error("请输入有效的最低战力");
  return { name: guildName, sign: declaration, apply_type: Number(review), apply_lev: thresholdLevel, apply_power: thresholdPower };
}

export function donationState(frame: Msg, threshold: number, boxId: number) {
  const claimed = rows(frame.boxes).some(box => int(box.box_id) === boxId);
  return {
    donated: rows(frame.donate_list).some(item => int(item.num) > 0),
    claimed,
    canClaim: !claimed && int(frame.donate_exp) >= threshold,
  };
}

export function bossActions(boss: GuildBoss, player: Player) {
  const hp = int(rows(boss.state.info).find(row => int(row.boss_id) === boss.bossId)?.hp);
  const last = int(rows(boss.state.combat_info).find(row => int(row.boss_id) === boss.bossId)?.dps);
  const count = int(boss.state.count);
  const eligible = hp > 0 && player.level >= boss.minimumLevel;
  return {
    hp, last, count,
    canFight: eligible && count > 0,
    canSweep: eligible && count > 0 && last > 0,
    canBuy: eligible && count === 0 && boss.buyGold > 0 && player.vip >= boss.buyVip && player.gold >= boss.buyGold,
  };
}

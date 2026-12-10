import type { Msg } from "./shared/proto/codec";
import type { GameplaySession } from "./shared/session";

const iconEntries = {
  10: "recharge", 803: "specialVip", 501: "dayCharge", 502: "firstCharge", 512: "firstChargeNew",
  522: "firstCharge1", 523: "firstCharge2", 524: "firstCharge3", 507: "fund", 506: "limitedGift",
  530: "dimeGift", 531: "yuanGift", 804: "dealGift", 809: "personalGift", 9001: "stoneShop",
} as const;

export const rechargeTabs = [
  { entry: "klb", title: "礼包展示", frame: 6 }, { entry: "recharge", title: "充值", frame: 1 },
  { entry: "vip", title: "VIP", frame: 3 }, { entry: "dailyGift", title: "每日礼包", frame: 4 },
  { entry: "privilege", title: "特权商城", frame: 5 },
] as const;
export type RechargeEntry = typeof rechargeTabs[number]["entry"];
export type PayEntry = RechargeEntry | typeof iconEntries[keyof typeof iconEntries];
const entries = new Set<string>([...Object.values(iconEntries), ...rechargeTabs.map(tab => tab.entry)]);
export const payEntryForIcon = (id: number): PayEntry | undefined => iconEntries[id];
export const isPayEntry = (entry: string): entry is PayEntry => entries.has(entry);
export const isRechargeEntry = (entry: PayEntry): entry is RechargeEntry => rechargeTabs.some(tab => tab.entry === entry);

export const firstChargeEntries = {
  firstCharge: { read: 21000, claim: 21001, table: "first", layout: "action/action_first_charge_window", art: 1 },
  firstChargeNew: { read: 21012, claim: 21013, table: "first_new", layout: "newfirstcharge/newfirstcharge_window", art: 3 },
  firstCharge1: { read: 21000, claim: 21001, table: "first", layout: "newfirstcharge/newfirstcharge_window1", art: 4 },
  firstCharge2: { read: 21030, claim: 21031, table: "first_lwt", layout: "newfirstcharge/newfirstcharge_window2", art: 6 },
  firstCharge3: { read: 21032, claim: 21033, table: "first_3", layout: "newfirstcharge/newfirstcharge_window3", art: 4 },
} as const;
export type FirstChargeEntry = keyof typeof firstChargeEntries;
export const isFirstCharge = (entry: PayEntry): entry is FirstChargeEntry => Object.prototype.hasOwnProperty.call(firstChargeEntries, entry);

export const STONE_ACTIVITY = 993028;
export const STONE_PACK = 30014;
export const YUAN_PACK = 301;
export const FIRST_HEROES = [20501, 30506, 10505] as const;
export const FIRST_DAY_HEROES = [90527, 70532] as const;

export type Reward = [number, number];
export type RangeReward = { min: number; max: number; items: Reward[] };
export interface PayProduct { id: number; name: string; cents: number; items: Reward[]; order: number; vipExp: number }
export interface VipLevel { level: number; exp: number; price: Reward[]; items: Reward[]; desc: string; perks: string[] }
export interface FirstReward { id: number; fid: number; day: number; need_exp: number; items: Reward[] }
export interface Privilege {
  id: number; name: string; desc: string; icon: string; title: number; charge_id: number; pay_type: number;
  loss: number; limit_day: number; limit_lev: number; sort: number; awards: RangeReward[];
}
export interface LimitedGift { pos: number; name: string; charge_id: number; kind: number; icon: number; banner: string; level_art: string; items: Reward[] }
export interface Fund { id: number; charge_id: number; icon: number; name: string }
export interface StoneOffer { id: number; day: number; all: number; expend: Reward[]; award: Reward[] }
export interface PayTables {
  products: PayProduct[]; vip: VipLevel[]; privileges: Privilege[];
  first: Record<typeof firstChargeEntries[FirstChargeEntry]["table"], FirstReward[]>;
  daily: { goal: number; rewards: RangeReward[] };
  daily_gift: { gifts: Array<{ id: number; charge_id: number; name: string; limit: number; limit_vip: number; sort: number }>;
    award: Record<number, RangeReward[]> };
  small: Array<{ id: number; power: number; items: Reward[] }>;
  limited: LimitedGift[]; funds: Fund[]; fund_awards: Reward[][][];
  stone: { item: number; goods: StoneOffer[] };
  timed: Record<number, { charge_id: number; limit_count: number; award: Reward[] }>;
  hero_names: Record<number, string>;
}

export const value = (field: unknown) => Number(field ?? 0);
export const rows = (frame: Msg | undefined, field: string): Msg[] => Array.isArray(frame?.[field]) ? frame[field] as Msg[] : [];
export const rowById = (frame: Msg | undefined, field: string, id: number) => rows(frame, field).find(row => value(row.id) === id);
export const rangeRewards = (set: RangeReward[] | undefined, level: number) => set?.find(row => row.min <= level && level <= row.max)?.items ?? [];
export const yuan = (cents: number) => `${(cents / 100).toFixed(2).replace(/\.?0+$/, "")}元`;

export const availableFunds = (tables: PayTables, frame: Msg | undefined) => tables.funds.filter(fund =>
  value(rowById(frame, "ids", fund.id)?.show) === 1);
export const availableLimited = (tables: PayTables, frame: Msg | undefined) => tables.limited.filter(gift =>
  Boolean(rowById(frame, "gifts", gift.pos)));

export function firstTierTitle(tier: number, exp: number) {
  return `${tier === 1 && exp === 60 ? "首充" : "累充"}${yuan(exp * 10)}`;
}

export function dayChargeRewards(config: PayTables["daily"], openDay: number): Reward[] {
  if (openDay <= 0) return [];
  const last = config.rewards[config.rewards.length - 1];
  return rangeRewards(config.rewards, Math.min(openDay, last?.max ?? openDay));
}

export function stoneRemaining(offer: StoneOffer, frame: Msg | undefined) {
  const bought = rowById(frame, "buy_info", offer.id);
  if (!bought) return 0;
  const day = offer.day ? offer.day - value(bought.day_num) : Infinity;
  const all = offer.all ? offer.all - value(bought.all_num) : Infinity;
  return Math.max(0, Math.min(day, all));
}

export function firstChargeAction(gifts: FirstReward[], frame: Msg | undefined, exp: number) {
  const claimable = gifts.find(reward => value(rowById(frame, "first_gift", reward.id)?.status) === 1);
  if (claimable) return { label: "领取奖励", claim: claimable.id, recharge: false };
  if (!frame || !gifts.length) return { label: "暂无数据", claim: 0, recharge: false };
  if (gifts.every(reward => value(rowById(frame, "first_gift", reward.id)?.status) === 2)) {
    return { label: "领取完毕", claim: 0, recharge: false };
  }
  const recharge = exp < gifts[0].need_exp;
  return { label: recharge ? "前往充值" : "明日再来", claim: 0, recharge };
}

export class PayReplyError extends Error {}
export class UnconfirmedOrderError extends PayReplyError {}
export type PayWire = Pick<GameplaySession, "request" | "requestAny">;

export async function requirePaySuccess(session: PayWire, command: number, payload: Msg = {}) {
  const reply = await session.request(command, payload, command);
  if (value(reply.code) !== 1) throw new PayReplyError(String(reply.msg || "服务器未接受此操作"));
  return reply;
}

export function payOrderUrl(raw: unknown, page: string): string | undefined {
  if (typeof raw !== "string" || !raw || /[\s\\]/.test(raw) || !/^(?:https?:\/\/|\/(?:loginapi\/)?pay\/order\/)/i.test(raw)) return;
  try {
    const base = new URL(page), url = new URL(raw, base);
    if (url.protocol !== "https:" && url.protocol !== "http:" || base.protocol === "https:" && url.protocol !== "https:") return;
    if (raw.includes("#") && !/^#(?:proof=[A-Za-z0-9_-]{43}|[A-Z2-7]{26})$/.test(url.hash)) return;
    if (url.username || url.password || url.search || !/^\/(?:loginapi\/)?pay\/order\/[a-zA-Z0-9_-]{1,96}$/.test(url.pathname)) return;
    // The fixed login-service proxy also serves deployments where the gateway
    // advertises an absolute checkout URL on a separate public host.
    if (url.origin !== base.origin) return new URL("/loginapi" + url.pathname.replace(/^\/loginapi/, "") + url.hash, base).href;
    return url.href;
  } catch { return; }
}

export async function reopenManualOrder(orderNo: string, token: string, page: string): Promise<string> {
  if (!/^[A-Za-z0-9_-]{1,96}$/.test(orderNo)) throw new PayReplyError("订单号格式有误");
  const response = await fetch("/loginapi/pay/reopen", {
    method: "POST", redirect: "error", cache: "no-store",
    headers: { Authorization: "Bearer " + token },
    body: new URLSearchParams({ order_no: orderNo }),
  });
  if (!response.ok) throw new PayReplyError(response.status === 401 ? "登录已过期，请重新登录" : "未能找回此账号的订单");
  const raw = (await response.json()).url;
  if (typeof raw !== "string" || new URL(raw, page).origin !== new URL(page).origin) {
    throw new PayReplyError("服务器订单地址不可用");
  }
  const result = payOrderUrl(raw, page);
  if (!result) throw new PayReplyError("服务器订单地址不可用");
  const url = new URL(result);
  if (url.origin !== new URL(page).origin || !url.hash || url.pathname.split("/").pop() !== orderNo) {
    throw new PayReplyError("服务器订单地址不可用");
  }
  return url.href;
}

export async function createManualOrder(session: PayWire, productId: number, page: string, current: () => boolean) {
  if (!Number.isSafeInteger(productId) || productId <= 0 || !current()) return;
  const check = await session.requestAny(21016, { charge_id: productId }, [21016], (_, reply) => value(reply.charge_id) === productId);
  if (!current()) return;
  if (value(check.msg.status) !== 1) throw new PayReplyError("该商品暂不能创建扫码订单");
  let reply: Msg;
  try { reply = await session.request(10947, { charge_id: productId, notify_url: "h5-proof-v1" }, 10947); }
  catch { throw new UnconfirmedOrderError("订单结果未确认，请联系客服核对，勿重复下单"); }
  if (reply.code === 0) throw new PayReplyError("未创建订单，请检查商品资格或未付款订单");
  if (reply.code !== 1) throw new UnconfirmedOrderError("服务器未确认订单，请联系客服核对，勿重复下单");
  const url = payOrderUrl(reply.url, page);
  if (!url) throw new UnconfirmedOrderError("服务器订单地址不可用，请联系客服核对，勿重复下单");
  return url;
}

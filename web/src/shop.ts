import type { Msg } from "./proto/codec.ts";
import type { Session } from "./session.ts";

export const SHOP_CATALOG = 60720;
export const SHOP_BUY = 60721;
const MAX_BATCH = 1000;

export interface ShopOffer {
  id: number;
  itemId: number;
  name: string;
  bundle: number;
  price: number;
  period: number;
  remaining: number;
}

export interface ShopSection {
  name: string;
  currencyId: number;
  currencyName: string;
  balance: bigint;
  offers: ShopOffer[];
}

export interface ShopOrder {
  requestID: string;
  offer: ShopOffer;
  currencyId: number;
  currencyName: string;
  count: number;
}

const rows = (v: Msg[string]): Msg[] => Array.isArray(v) ? v : [];

export function readShopCatalog(reply: Msg): ShopSection[] {
  if (reply.code !== 1) throw new Error(String(reply.msg || "无法读取商城"));
  return rows(reply.sections).map(s => ({
    name: String(s.name),
    currencyId: Number(s.currency_id),
    currencyName: String(s.currency_name),
    balance: BigInt(s.balance as bigint),
    offers: rows(s.offers).map(g => ({
      id: Number(g.offer_id), itemId: Number(g.item_id), name: String(g.name),
      bundle: Number(g.bundle), price: Number(g.price), period: Number(g.period), remaining: Number(g.remaining),
    })),
  }));
}

export function shopMaxCount(offer: ShopOffer, section: ShopSection): number {
  if (offer.price <= 0 || section.balance < 0n) return 0;
  const affordable = Number(section.balance / BigInt(offer.price));
  return Math.min(affordable, MAX_BATCH, offer.period ? offer.remaining : MAX_BATCH);
}

export function createShopOrder(section: ShopSection, offer: ShopOffer, count: number): ShopOrder | undefined {
  if (!Number.isInteger(count) || count < 1 || count > shopMaxCount(offer, section)) return;
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  const requestID = Array.from(bytes, b => b.toString(16).padStart(2, "0")).join("");
  return { requestID, offer, count, currencyId: section.currencyId, currencyName: section.currencyName };
}

export type ShopResult = { ok: false; message: string } | { ok: true; amount: number; cost: bigint };

// A reply from an earlier retry can arrive while a different order is pending.
export function buyShop(session: Pick<Session, "on" | "send">, order: ShopOrder, timeoutMs = 8000): Promise<ShopResult> {
  const { requestID, offer, currencyId, count } = order;
  return new Promise((resolve, reject) => {
    const stop = session.on(SHOP_BUY, reply => {
      if (reply.request_id !== requestID) return;
      clearTimeout(timer);
      stop();
      if (reply.code === 0) {
        resolve({ ok: false, message: String(reply.msg || "交易未完成") });
        return;
      }
      const amount = Number(reply.amount);
      const cost = reply.cost;
      if (reply.code !== 1 || reply.offer_id !== offer.id || reply.item_id !== offer.itemId ||
        reply.currency_id !== currencyId || amount !== offer.bundle * count || cost !== BigInt(offer.price) * BigInt(count)) {
        reject(new Error("商城回执与订单不符"));
        return;
      }
      resolve({ ok: true, amount, cost });
    });
    const timer = setTimeout(() => {
      stop();
      reject(new Error("未收到商城回执"));
    }, timeoutMs);
    try {
      session.send(SHOP_BUY, {
        request_id: requestID, offer_id: offer.id, item_id: offer.itemId, currency_id: currencyId,
        bundle: offer.bundle, price: offer.price, count,
      });
    } catch (error) {
      clearTimeout(timer);
      stop();
      reject(error);
    }
  });
}

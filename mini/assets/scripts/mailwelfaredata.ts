import type { Msg } from "./shared/proto/codec";
import type { Session } from "./shared/session";

export type WelfareEntry = "mail" | "checkin" | "loginDay";
type MailAddress = { id: number; srv_id: string };

export interface MailSummary extends MailAddress {
  type: number;
  subject: string;
  sender: string;
  sentAt: number;
  expiresAt: number;
  status: number;
  hasItems: boolean;
}

export interface Reward { id: number; quantity: number; asset?: boolean }
export interface MailDetail { body: string; rewards: Reward[] }
export interface Notice { id: number; title: string; summary: string; body: string; startAt: number; read: boolean }
export interface Checkin { count: number; signedToday: boolean }
export interface LoginDay { day: number; status: "locked" | "available" | "claimed" }
export type RewardPair = [id: number, quantity: number];
export interface WelfareArt {
  login: { title: string; description: string; rewards: RewardPair[]; special: boolean }[];
  checkin: RewardPair[][][];
}

const DAY_MS = 86_400_000, CHINA_OFFSET_MS = 8 * 3_600_000;
export const chinaDay = (ms: number) => Math.floor((ms + CHINA_OFFSET_MS) / DAY_MS);
export const chinaMidnightAfter = (ms: number) => (chinaDay(ms) + 1) * DAY_MS - CHINA_OFFSET_MS;

export function welfareTabForIcon(id: number): WelfareEntry | undefined {
  switch (id) {
    case 2: return "mail";
    case 12: return "checkin";
    case 508: return "loginDay";
  }
}

export function mailNeedsAttention(mail: MailSummary): boolean {
  return mail.status === 0 || mail.hasItems;
}

export function canDeleteMail(mail: MailSummary): boolean {
  return mail.status !== 0 && !mail.hasItems;
}

export class WelfareReplyError extends Error {}

const rows = (value: unknown) => (value ?? []) as Msg[];
const address = (m: Msg) => ({ id: Number(m.id), srv_id: String(m.srv_id) });
const key = ({ id, srv_id }: MailAddress) => `${srv_id}:${id}`;
const brief = (m: Msg): MailSummary => ({
  ...address(m), type: Number(m.type), subject: String(m.subject), sender: String(m.from_name),
  sentAt: Number(m.send_time), expiresAt: Number(m.time_out),
  status: Number(m.status), hasItems: Number(m.has_items) === 1,
});
const checkin = (m: Msg): Checkin => ({ count: Number(m.day), signedToday: Number(m.status) > 0 });

function requireSuccess(m: Msg, fallback: string): void {
  if (Number(m.code) !== 1) throw new WelfareReplyError(String(m.msg || fallback));
}

function requireMail(m: Msg, mail: MailAddress): void {
  if (key(address(m)) !== key(mail)) throw new WelfareReplyError("邮件状态已变化，请重新打开");
}

export function mailWelfareData(
  session: Pick<Session, "on" | "request"> & Partial<Pick<Session, "last">>,
  changed: (tab: "mail" | "notice") => void,
) {
  const mails = new Map<string, MailSummary>();
  const notices = new Map<number, Notice>();
  let pushedDuringList: Msg[] | undefined;
  const mergeMails = (list: Msg[]) => {
    for (const row of list) mails.set(key(address(row)), brief(row));
  };
  const replaceMails = (m: Msg) => {
    mails.clear();
    if (pushedDuringList) mergeMails(pushedDuringList);
    mergeMails(rows(m.mail));
  };
  const earlyPush = session.last?.get(10803), initial = session.last?.get(10800);
  if (earlyPush) mergeMails(rows(earlyPush.mail));
  if (initial) mergeMails(rows(initial.mail));
  const setMail = (addr: MailAddress, status: number, hasItems?: boolean) => {
    const existing = mails.get(key(addr));
    if (existing) mails.set(key(addr), { ...existing, status, hasItems: hasItems ?? existing.hasItems });
  };
  const deleteMails = async (list: MailAddress[]) => {
    if (!list.length) throw new WelfareReplyError("没有可删除的邮件");
    const m = await session.request(10804, { ids: list.map(({ id, srv_id }) => ({ id, srv_id })) }, 10804);
    const deleted = rows(m.ids).map(row => key(address(row)));
    for (const id of deleted) mails.delete(id);
    changed("mail");
    return { deleted, msg: String(m.msg) };
  };
  const stops = [
    session.on(10800, m => {
      replaceMails(m);
      changed("mail");
    }),
    session.on(10803, m => {
      const list = rows(m.mail);
      pushedDuringList?.push(...list);
      mergeMails(list);
      changed("mail");
    }),
    // 10950 is both the list reply and an upsert push. 10951 removes a notice.
    session.on(10950, m => {
      for (const row of rows(m.board_list)) {
        const id = Number(row.id);
        notices.set(id, { id, title: String(row.title), summary: String(row.summary), body: String(row.content),
          startAt: Number(row.start_time), read: Number(row.flag) === 1 });
      }
      changed("notice");
    }),
    session.on(10951, m => { notices.delete(Number(m.id)); changed("notice"); }),
  ];

  return {
    dispose() { for (const stop of stops) stop(); },
    mails: () => Array.from(mails.values()).sort((a, b) => b.sentAt - a.sentAt || b.id - a.id).slice(0, 50),
    mail: (mail: MailAddress) => mails.get(key(mail)),
    mailAttention: () => Array.from(mails.values()).filter(mailNeedsAttention).length,
    notices: () => Array.from(notices.values()).sort((a, b) => b.startAt - a.startAt || b.id - a.id),
    notice: (id: number) => notices.get(id),

    async loadMail() {
      pushedDuringList = [];
      try { await session.request(10800, {}, 10800); }
      finally { pushedDuringList = undefined; }
    },
    async readMail(mail: MailAddress): Promise<MailDetail> {
      const req = { id: mail.id, srv_id: mail.srv_id };
      const ack = await session.request(10805, req, 10805);
      requireMail(ack, mail);
      requireSuccess(ack, "无法阅读邮件");
      const entry = mails.get(key(mail));
      if (entry?.status === 0) {
        setMail(mail, 1);
        changed("mail");
      }
      const m = await session.request(10806, req, 10806);
      requireMail(m, mail);
      const rewards = rows(m.assets).map(a => ({ id: Number(a.label), quantity: Number(a.val), asset: true } as Reward))
        .concat(rows(m.items).map(i => ({ id: Number(i.base_id), quantity: Number(i.quantity) })));
      mails.set(key(mail), { ...brief(m), hasItems: rewards.length > 0 });
      changed("mail");
      return { body: String(m.content), rewards };
    },
    async claimMail(mail: MailAddress) {
      const m = await session.request(10801, { id: mail.id, srv_id: mail.srv_id }, 10801);
      requireMail(m, mail);
      requireSuccess(m, "领取失败");
      setMail(mail, 2, false);
      changed("mail");
    },
    async claimAllMail() {
      const m = await session.request(10802, {}, 10802);
      const claimed = rows(m.ids);
      if (!claimed.length) throw new WelfareReplyError(String(m.msg || "没有可领取的附件"));
      for (const row of claimed) setMail(address(row), 2, false);
      changed("mail");
      return claimed.length;
    },
    async deleteMail(mail: MailAddress) {
      const { deleted, msg } = await deleteMails([mail]);
      if (!deleted.includes(key(mail))) throw new WelfareReplyError(msg || "无法删除邮件");
    },
    async deleteReadMail() {
      const list = Array.from(mails.values()).filter(canDeleteMail);
      const { deleted, msg } = await deleteMails(list);
      if (!deleted.length) throw new WelfareReplyError(msg || "无法删除邮件");
      return deleted.length;
    },
    async loadNotices() {
      notices.clear();
      await session.request(10950, {}, 10950);
    },
    async readNotice(id: number) {
      const m = await session.request(10952, { id }, 10952);
      requireSuccess(m, "公告不存在");
      const notice = notices.get(id);
      if (Number(m.id) !== id || !notice) throw new WelfareReplyError("公告已下架");
      notices.set(id, { ...notice, read: true });
    },
    async loadCheckin() {
      return checkin(await session.request(14100, {}, 14100));
    },
    async signIn() {
      const m = await session.request(14101, {}, 14101);
      requireSuccess(m, "签到失败");
      // Sign-in replies with bag deltas. The H5 backpack reads full snapshots.
      void session.request(10500, {}, 10500).catch(() => {});
      return checkin(m);
    },
    async loadLoginDays(): Promise<LoginDay[]> {
      const m = await session.request(21100, {}, 21100);
      return rows(m.status_list).map<LoginDay>(row => {
        const status = Number(row.status);
        return { day: Number(row.day), status: status === 3 ? "claimed" : status === 2 ? "available" : "locked" };
      }).sort((a, b) => a.day - b.day);
    },
    async claimLoginDay(day: number) {
      const m = await session.request(21101, { day }, 21101);
      requireSuccess(m, "领取失败");
      if (Number(m.day) !== day) throw new WelfareReplyError("奖励状态已变化，请重新打开");
      return String(m.msg || "登录奖励已领取");
    },
    async redeem(rawCode: string) {
      const code = rawCode.trim();
      if (!/^[a-z0-9]{4,32}$/i.test(code)) throw new WelfareReplyError("请输入 4 至 32 位字母或数字");
      const m = await session.request(10945, { card_id: code }, 10945);
      requireSuccess(m, "兑换失败");
    },
  };
}

export type MailWelfareData = ReturnType<typeof mailWelfareData>;

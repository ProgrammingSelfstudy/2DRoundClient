import type { Msg } from "./shared/proto/codec";
import type { Session } from "./shared/session";

export type WelfareTab = "mail" | "notice" | "checkin" | "loginDay" | "redeem";
type MailAddress = { id: number; srv_id: string };

export interface MailSummary extends MailAddress {
  subject: string;
  sender: string;
  sentAt: number;
  status: number;
  hasItems: boolean;
}

export interface Reward { id: number; quantity: number; asset?: boolean }
export interface MailDetail { body: string; rewards: Reward[] }
export interface Notice { id: number; title: string; summary: string; body: string; startAt: number; read: boolean }
export interface Checkin { count: number; signedToday: boolean }
export interface LoginDay { day: number; status: "locked" | "available" | "claimed" }

// Previews mirror the server's data/checkin.json and data/loginday.json. The
// server decides what is granted and when each reward is eligible.
export const CHECKIN_REWARD: Reward = { id: 99955, quantity: 1 };
export const LOGIN_DAY_REWARDS: ReadonlyArray<Reward> = [
  { id: 1, quantity: 1_000_000, asset: true },
  { id: 22, quantity: 1_000_000, asset: true },
  { id: 10001, quantity: 10_000 },
  { id: 3, quantity: 20_000, asset: true },
  { id: 10403, quantity: 100 },
  { id: 10408, quantity: 100 },
  { id: 1, quantity: 2_000_000, asset: true },
  { id: 22, quantity: 2_000_000, asset: true },
];

export function welfareTabForIcon(name: string): WelfareTab | undefined {
  switch (name) {
    case "邮件": return "mail";
    case "福利": return "checkin";
    case "八天登陆": return "loginDay";
  }
}

export function canDeleteMail(mail: MailSummary): boolean {
  return mail.status !== 0 && !mail.hasItems;
}

export class WelfareReplyError extends Error {}

const rows = (value: unknown) => (value ?? []) as Msg[];
const address = (m: Msg) => ({ id: Number(m.id), srv_id: String(m.srv_id) });
const key = ({ id, srv_id }: MailAddress) => `${srv_id}:${id}`;
const brief = (m: Msg): MailSummary => ({
  ...address(m), subject: String(m.subject), sender: String(m.from_name), sentAt: Number(m.send_time),
  status: Number(m.status), hasItems: Number(m.has_items) === 1,
});
const checkin = (m: Msg): Checkin => ({ count: Number(m.day), signedToday: Number(m.status) === 1 });

function requireSuccess(m: Msg, fallback: string): void {
  if (Number(m.code) !== 1) throw new WelfareReplyError(String(m.msg || fallback));
}

function requireMail(m: Msg, mail: MailAddress): void {
  if (key(address(m)) !== key(mail)) throw new WelfareReplyError("邮件状态已变化，请重新打开");
}

export function mailWelfareData(session: Pick<Session, "on" | "request">, changed: (tab: WelfareTab) => void) {
  const mails = new Map<string, MailSummary>();
  const notices = new Map<number, Notice>();
  let pushedDuringList: Msg[] | undefined;
  const mergeMails = (list: Msg[]) => {
    for (const row of list) mails.set(key(address(row)), brief(row));
  };
  const setMail = (addr: MailAddress, status: number, hasItems?: boolean) => {
    const existing = mails.get(key(addr));
    if (existing) mails.set(key(addr), { ...existing, status, hasItems: hasItems ?? existing.hasItems });
  };
  const stops = [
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
    notices: () => Array.from(notices.values()).sort((a, b) => b.startAt - a.startAt || b.id - a.id),
    notice: (id: number) => notices.get(id),

    async loadMail() {
      const pushed: Msg[] = [];
      pushedDuringList = pushed;
      try {
        const m = await session.request(10800, {}, 10800);
        mails.clear();
        mergeMails(pushed);
        mergeMails(rows(m.mail));
      } finally { pushedDuringList = undefined; }
    },
    async readMail(mail: MailAddress): Promise<MailDetail> {
      const req = { id: mail.id, srv_id: mail.srv_id };
      const ack = await session.request(10805, req, 10805);
      requireMail(ack, mail);
      requireSuccess(ack, "无法阅读邮件");
      const entry = mails.get(key(mail));
      if (entry?.status === 0) setMail(mail, 1);
      const m = await session.request(10806, req, 10806);
      requireMail(m, mail);
      const rewards = rows(m.assets).map(a => ({ id: Number(a.label), quantity: Number(a.val), asset: true } as Reward))
        .concat(rows(m.items).map(i => ({ id: Number(i.base_id), quantity: Number(i.quantity) })));
      setMail(mail, Number(m.status), rewards.length > 0);
      return { body: String(m.content), rewards };
    },
    async claimMail(mail: MailAddress) {
      const m = await session.request(10801, { id: mail.id, srv_id: mail.srv_id }, 10801);
      requireMail(m, mail);
      requireSuccess(m, "领取失败");
      setMail(mail, 2, false);
    },
    async claimAllMail() {
      const m = await session.request(10802, {}, 10802);
      const claimed = rows(m.ids);
      if (!claimed.length) throw new WelfareReplyError(String(m.msg || "没有可领取的附件"));
      for (const row of claimed) setMail(address(row), 2, false);
      return claimed.length;
    },
    async deleteMail(mail: MailAddress) {
      const m = await session.request(10804, { ids: [{ id: mail.id, srv_id: mail.srv_id }] }, 10804);
      if (!rows(m.ids).some(row => key(address(row)) === key(mail))) {
        throw new WelfareReplyError(String(m.msg || "无法删除邮件"));
      }
      mails.delete(key(mail));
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

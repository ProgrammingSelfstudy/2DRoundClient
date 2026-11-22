import { Node } from "cc";
import { attempt, type App } from "./app";
import { buildLoginDayView } from "./logindayview";
import { canDeleteMail, chinaDay, mailWelfareData, WelfareReplyError, welfareTabForIcon } from "./mailwelfaredata";
import type { Checkin, LoginDay, MailDetail, MailSummary, WelfareEntry } from "./mailwelfaredata";
import { buildMailWelfareView, type InboxDetail, type InboxTab } from "./mailwelfareview";
import { buildSignInView } from "./signinview";

type Detail = { mail: MailSummary; body: MailDetail } | { noticeId: number };

export function mailWelfareFeature(app: App, inspectHero: (bid: number, source: Node) => Promise<void>,
  setMailAttention: (count: number) => void, onFullWindow: (shown: boolean) => void) {
  const popup = app.windows.layer("popup");
  let surface: WelfareEntry | undefined;
  let tab: InboxTab = "mail";
  let detail: Detail | undefined;
  let checkin: Checkin | undefined;
  let days: LoginDay[] = [];
  let selected = 1;
  let requestedOn = 0;
  let serverClockOffset = 0;
  let clock: ReturnType<typeof setInterval> | undefined;
  let loading = false;
  let failed = false;
  let generation = 0;
  let pending: Promise<void> | undefined;

  const data = mailWelfareData(app.session, tab => {
    if (tab === "mail") setMailAttention(data.mailAttention());
    if (surface === "mail" && !pending) paint();
  });
  setMailAttention(data.mailAttention());
  const syncClock = (frame?: { time?: unknown }) => {
    const seconds = Number(frame?.time);
    if (seconds > 0) serverClockOffset = (seconds - Math.floor(Date.now() / 1000)) * 1000;
  };
  syncClock(app.session.last.get(1169));
  const stopClock = app.session.on(1169, syncClock);
  const now = () => Date.now() + serverClockOffset;
  const openWindow = () => surface === "mail" ? inbox.ready() : surface === "loginDay" ? login.ready() : sign.ready();
  const current = (id: number) => generation === id && !!surface && !!openWindow()?.root.activeInHierarchy;
  const back = () => { detail = undefined; paint(); };

  function close() {
    generation++;
    const wasFull = surface === "mail" || surface === "checkin";
    surface = undefined;
    detail = undefined;
    if (clock !== undefined) { clearInterval(clock); clock = undefined; }
    inbox.hide();
    login.hide();
    sign.hide();
    if (wasFull) onFullWindow(false);
  }

  function run(task: (isCurrent: () => boolean) => Promise<void>) {
    if (pending) return pending;
    const id = generation;
    const isCurrent = () => current(id);
    pending = Promise.resolve().then(async () => {
      try {
        if (!isCurrent()) return;
        await app.ensureConnected();
        if (isCurrent()) await task(isCurrent);
      } catch (error) {
        if (!(error instanceof WelfareReplyError)) {
          app.log.record("actionFailed");
          console.warn("mail and welfare request failed", error);
        }
        if (!isCurrent()) return;
        if (loading) failed = true;
        else app.toast(error instanceof WelfareReplyError ? error.message : "请求未确认，请重试或重新打开查看状态");
      } finally {
        pending = undefined;
        if (isCurrent()) { loading = false; paint(); }
      }
    });
    return pending;
  }

  // A rejected retry can be the server confirming an earlier claim or deletion.
  async function reconcile<T>(mutation: () => Promise<T>, reload: () => Promise<unknown>) {
    try { return await mutation(); }
    catch (error) {
      if (error instanceof WelfareReplyError) {
        await reload().catch(err => console.warn("welfare state refresh failed", err));
      }
      throw error;
    }
  }

  async function readDays(isCurrent: () => boolean) {
    if (!isCurrent()) return;
    requestedOn = chinaDay(now());
    const value = await data.loadLoginDays();
    if (!isCurrent()) return;
    days = value;
    selected = days.find(row => row.status === "available")?.day
      ?? days.find(row => row.status === "locked")?.day ?? 8;
  }

  async function readCheckin(isCurrent: () => boolean) {
    if (!isCurrent()) return;
    requestedOn = chinaDay(now());
    const value = await data.loadCheckin();
    if (isCurrent()) checkin = value;
  }

  async function refresh() {
    const id = ++generation;
    loading = true;
    failed = false;
    paint();
    // Only one request can wait for any given command reply. Closing or changing tabs invalidates its paint.
    await pending;
    if (!current(id)) return;
    await run(async isCurrent => {
      if (surface === "mail") {
        if (tab === "mail") await data.loadMail();
        else await data.loadNotices();
      } else if (surface === "checkin") {
        await readCheckin(isCurrent);
      } else {
        await readDays(isCurrent);
      }
    });
  }

  function tick() {
    if (!current(generation)) return;
    const time = now();
    if (surface === "loginDay") login.ready()?.clock(time);
    if (pending || chinaDay(time) === requestedOn) return;
    if (surface === "checkin") void refresh();
    if (surface === "loginDay" && days.some(row => row.status === "locked")) void run(readDays);
  }

  function selectDay(day: number) {
    if (pending || loading || failed) return;
    const state = days.find(row => row.day === day);
    if (!state) return;
    if (state.status !== "available") {
      selected = day;
      paint();
      app.toast(state.status === "claimed" ? "奖励已经领取" : "还没到这一天");
      attempt(app, async () => login.ready()?.preview(day));
      return;
    }
    if (days.some(row => row.day < day && row.status === "available")) {
      app.toast("请先领取前一档奖励");
      return;
    }
    void run(async isCurrent => {
      const reply = await reconcile(() => data.claimLoginDay(day), () => readDays(isCurrent));
      if (isCurrent()) {
        days = days.map(row => row.day === day ? { ...row, status: "claimed" } : row);
        app.toast(reply);
        paint();
      }
      try { await readDays(isCurrent); }
      catch (error) {
        console.warn("login reward state refresh failed", error);
        if (isCurrent()) app.toast("领取成功，奖励状态刷新失败");
      }
    });
  }

  function mailDetail(): InboxDetail | undefined {
    if (!detail) return undefined;
    if ("mail" in detail) {
      const mail = data.mail(detail.mail);
      return mail ? { mail, detail: detail.body } : undefined;
    }
    const notice = data.notice(detail.noticeId);
    return notice ? { notice } : undefined;
  }

  function paint() {
    switch (surface) {
      case "mail":
        inbox.ready()?.draw({ tab, mails: data.mails(), notices: data.notices(), detail: mailDetail(), loading, failed });
        break;
      case "loginDay":
        login.ready()?.draw({ days, selected, loading, failed }, now());
        break;
      case "checkin":
        sign.ready()?.draw(loading || failed ? undefined : checkin, failed, now());
        break;
    }
  }

  // WinType.Full sits below the persistent HUD. Big dialogs stay above it on the popup layer.
  const inbox = app.windows.define("full", parent => buildMailWelfareView(parent, popup, {
    close, back, notice: app.toast,
    select(next) {
      if (tab === next && !failed) return;
      tab = next;
      detail = undefined;
      void refresh();
    },
    readMail: mail => run(async isCurrent => {
      const body = await data.readMail(mail);
      if (isCurrent()) detail = { mail, body };
    }),
    readNotice: id => run(async isCurrent => {
      await data.readNotice(id);
      if (isCurrent()) detail = { noticeId: id };
    }),
    claimMail: mail => run(async isCurrent => {
      if (!data.mail(mail)?.hasItems) return;
      await reconcile(() => data.claimMail(mail), data.loadMail);
      if (isCurrent()) app.toast("附件已领取");
    }),
    claimAll: () => run(async isCurrent => {
      const count = await reconcile(data.claimAllMail, data.loadMail);
      if (isCurrent()) app.toast(`已领取 ${count} 封邮件的附件`);
    }),
    deleteMail: mail => run(async isCurrent => {
      const entry = data.mail(mail);
      if (!entry || !canDeleteMail(entry)) return;
      await reconcile(() => data.deleteMail(mail), data.loadMail);
      if (isCurrent()) { detail = undefined; app.toast("邮件已删除"); }
    }),
    deleteRead: () => run(async isCurrent => {
      const count = await reconcile(data.deleteReadMail, data.loadMail);
      if (isCurrent()) app.toast(`已删除 ${count} 封邮件`);
    }),
  }), view => view.hide());

  const login = app.windows.define("popup", parent => buildLoginDayView(parent, {
    close, select: selectDay, retry: () => void refresh(),
    inspectHero: (bid, source) => attempt(app, () => inspectHero(bid, source)),
  }), view => view.hide());

  const sign = app.windows.define("full", parent => buildSignInView(parent, popup, {
    close, retry: () => void refresh(), notice: app.toast,
    sign: () => run(async isCurrent => {
      const value = await reconcile(data.signIn, () => readCheckin(isCurrent));
      if (isCurrent()) { checkin = value; app.toast("签到成功，礼包已发到背包"); }
    }),
    redeem: code => run(async isCurrent => {
      await data.redeem(code);
      if (isCurrent()) { sign.ready()?.redeemed(); app.toast("兑换成功"); }
    }),
  }), view => view.hide());
  popup.once(Node.EventType.NODE_DESTROYED, () => { data.dispose(); stopClock(); close(); });

  return {
    close,
    openIcon(iconId: number) {
      const next = welfareTabForIcon(iconId);
      if (!next) return false;
      close();
      const id = generation;
      attempt(app, async () => {
        const win = next === "mail" ? inbox : next === "loginDay" ? login : sign;
        const view = await win.front();
        if (generation !== id || !view.root.isValid) return;
        surface = next;
        tab = "mail";
        checkin = undefined;
        days = [];
        selected = 1;
        view.root.active = true;
        if (next !== "loginDay") onFullWindow(true);
        if (next !== "mail") clock = setInterval(tick, 1000);
        await refresh();
      });
      return true;
    },
  };
}

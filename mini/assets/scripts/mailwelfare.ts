import { Node } from "cc";
import { attempt } from "./app";
import type { App } from "./app";
import { canDeleteMail, mailWelfareData, WelfareReplyError, welfareTabForIcon } from "./mailwelfaredata";
import type { Checkin, LoginDay, MailDetail, MailSummary, WelfareTab } from "./mailwelfaredata";
import { buildMailWelfareView } from "./mailwelfareview";
import type { WelfareContent } from "./mailwelfareview";

type Detail = { kind: "mail"; mail: MailSummary; body: MailDetail } | { kind: "notice"; id: number };

export function mailWelfareFeature(app: App) {
  let tab: WelfareTab = "mail";
  let detail: Detail | undefined;
  let checkin: Checkin = { count: 0, signedToday: false };
  let loginDays: LoginDay[] = [];
  let confirmingDelete = false;
  let loading = false;
  let loadFailed = false;
  let generation = 0;
  let pending: Promise<void> | undefined;

  const data = mailWelfareData(app.session, changed => { if (tab === changed && !pending) paint(); });
  const current = (id: number) => generation === id && !!win.ready()?.root.activeInHierarchy;
  const close = () => { generation++; win.ready()?.hide(); };
  const back = () => { detail = undefined; confirmingDelete = false; paint(); };

  const run = (task: (isCurrent: () => boolean) => Promise<void>) => {
    if (pending) return pending;
    const id = generation;
    const isCurrent = () => current(id);
    pending = (async () => {
      try {
        await app.ensureConnected();
        if (isCurrent()) await task(isCurrent);
      } catch (error) {
        if (!(error instanceof WelfareReplyError)) {
          app.log.record("actionFailed");
          console.warn("mail and welfare request failed", error);
        }
        if (!isCurrent()) return;
        if (loading) loadFailed = true;
        else app.toast(error instanceof WelfareReplyError ? error.message : "请求未确认，请重新打开查看状态");
      } finally {
        pending = undefined;
        if (isCurrent()) { loading = false; paint(); }
      }
    })();
    paint();
    return pending;
  };

  const select = async (next: WelfareTab) => {
    const id = ++generation;
    tab = next;
    detail = undefined;
    confirmingDelete = false;
    loadFailed = false;
    loading = next !== "redeem";
    paint();
    // Closing and reopening during a request must not add another waiter for
    // the same protocol reply. The previous result cannot reopen the old view.
    await pending;
    if (!current(id)) return;
    if (!loading) { paint(); return; }
    await run(async isCurrent => {
      switch (next) {
        case "mail": await data.loadMail(); break;
        case "notice": await data.loadNotices(); break;
        case "checkin": {
          const value = await data.loadCheckin();
          if (isCurrent()) checkin = value;
          break;
        }
        case "loginDay": {
          const value = await data.loadLoginDays();
          if (isCurrent()) loginDays = value;
          break;
        }
      }
    });
  };

  const content = (): WelfareContent => {
    if (loading) return { kind: "message", text: "正在加载…" };
    if (loadFailed) return { kind: "message", text: "加载失败，请重试", retry: true };
    if (detail?.kind === "mail") {
      const mail = data.mail(detail.mail);
      if (mail) return { kind: "mail", mail, detail: detail.body, confirmingDelete };
    }
    if (detail?.kind === "notice") {
      const notice = data.notice(detail.id);
      if (notice) return { kind: "notice", notice };
    }
    switch (tab) {
      case "mail": return { kind: "inbox", mails: data.mails() };
      case "notice": return { kind: "notices", notices: data.notices() };
      case "checkin": return { kind: "checkin", checkin };
      case "loginDay": return { kind: "loginDay", days: loginDays };
      case "redeem": return { kind: "redeem" };
    }
  };

  function paint() {
    const view = win.ready();
    if (view?.root.activeInHierarchy) view.draw(tab, content(), !!pending);
  }

  const win = app.windows.define("popup", async parent => buildMailWelfareView(parent, {
    close, back,
    select: next => attempt(app, () => select(next)),
    refresh: () => attempt(app, () => select(tab)),
    readMail: mail => run(async isCurrent => {
      const body = await data.readMail(mail);
      if (isCurrent()) detail = { kind: "mail", mail, body };
    }),
    claimMail: mail => run(async isCurrent => {
      if (!data.mail(mail)?.hasItems) return;
      await data.claimMail(mail);
      if (isCurrent()) app.toast("附件已领取");
    }),
    claimAll: () => run(async isCurrent => {
      const count = await data.claimAllMail();
      if (isCurrent()) app.toast(`已领取 ${count} 封邮件的附件`);
    }),
    confirmDelete: value => { confirmingDelete = value; paint(); },
    deleteMail: mail => run(async isCurrent => {
      const entry = data.mail(mail);
      if (!entry || !canDeleteMail(entry)) return;
      await data.deleteMail(mail);
      if (isCurrent()) { back(); app.toast("邮件已删除"); }
    }),
    readNotice: id => run(async isCurrent => {
      await data.readNotice(id);
      if (isCurrent()) detail = { kind: "notice", id };
    }),
    signIn: () => run(async isCurrent => {
      const value = await data.signIn();
      if (isCurrent()) { checkin = value; app.toast("签到成功，礼包已发到背包"); }
    }),
    claimLoginDay: day => run(async isCurrent => {
      await data.claimLoginDay(day);
      if (!isCurrent()) return;
      loginDays = loginDays.map(entry => entry.day === day ? { ...entry, status: "claimed" } : entry);
      app.toast("登录奖励已领取");
    }),
    redeem: code => {
      if (tab !== "redeem" || !win.ready()?.root.activeInHierarchy) return;
      run(async isCurrent => {
        await data.redeem(code);
        if (!isCurrent()) return;
        win.ready()?.clearCode();
        app.toast("兑换成功");
      });
    },
  }), close);
  app.windows.layer("popup").once(Node.EventType.NODE_DESTROYED, data.dispose);

  return {
    close,
    openIcon(name: string) {
      const next = welfareTabForIcon(name);
      if (!next) return false;
      const id = ++generation;
      attempt(app, async () => {
        const view = await win.front();
        if (generation !== id || !view.root.isValid) return;
        view.root.active = true;
        await select(next);
      });
      return true;
    },
  };
}

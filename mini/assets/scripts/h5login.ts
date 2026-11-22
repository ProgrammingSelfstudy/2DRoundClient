import { Node } from "cc";
import type { App } from "./app";
import { CLIENT_VERSION, loadRelease } from "./cdn";
import { mountFeedback, type FeedbackResult } from "./feedback";
import { enterCity } from "./game";
import { buildLoginPage, type LoginPage } from "./loginpage";
import { mountNetworkPrompt, retryStartup } from "./networkprompt";
import { H5_OPERATION_LOG_PREFIX, OperationLog } from "./operationlog";
import { h5Timing } from "./polishtiming";
import { loadMainCity } from "./shared/city";
import { enterGame, httpRegister, LoginRejectedError, randomCredentials, type Entered, type RoleIdentity } from "./shared/login";
import { GameSocket } from "./shared/net";
import { Reconnect } from "./shared/reconnect";
import { Session } from "./shared/session";
import { SocialSession } from "./shared/social";
import { Store } from "./store";
import { toast } from "./toast";
import { Windows } from "./windows";

type Release = Awaited<ReturnType<typeof loadRelease>>;
type SavedLogin = { account: string; token: string } & Partial<RoleIdentity>;

export function startupQuery(): URLSearchParams {
  const url = new URL(location.href);
  const query = url.searchParams;
  const credentials = ["acct", "pass", "autologin"];
  if (credentials.some(key => query.has(key))) {
    // Old bookmarks can still contain credentials. Remove them before fetching configuration or assets.
    for (const key of credentials) query.delete(key);
    try { history.replaceState(history.state, "", url); } catch { /* The fields are still ignored. */ }
  }
  return query;
}

function savedLogin(): SavedLogin | null {
  try {
    const value = JSON.parse(localStorage.getItem("session") ?? "null") as SavedLogin | null;
    if (typeof value?.account === "string" && value.account && typeof value.token === "string" && value.token) return value;
  } catch { /* Storage may be blocked or corrupt. */ }
  return null;
}

function forgetLogin(rejected: SavedLogin) {
  const saved = savedLogin();
  if (saved?.account !== rejected.account || saved.token !== rejected.token) return;
  try { localStorage.removeItem("session"); } catch { /* Storage may be blocked. */ }
}

function savedRole(saved?: SavedLogin): RoleIdentity | undefined {
  if (saved && Number.isSafeInteger(saved.rid) && saved.rid! > 0 && typeof saved.srv_id === "string" && saved.srv_id) {
    return { rid: saved.rid!, srv_id: saved.srv_id };
  }
}

export async function prepareH5(canvas: Node, preview: boolean) {
  const log = new OperationLog(CLIENT_VERSION);
  log.record("appOpened");
  const { release, page } = await retryStartup(async () => {
    const release = await loadRelease();
    log.setRelease(release.version);
    let account = "";
    try { account = localStorage.getItem("account") ?? ""; } catch { /* Storage may be blocked. */ }
    const page = preview ? null : await buildLoginPage(canvas, account);
    return { release, page };
  }, () => log.record("releaseFailed"));
  return { log, release, page };
}

async function loadH5City(session: Session, store: Store) {
  session.send(10800); // Fetch the inbox during login and reconnect for the city badge.
  store.load(await loadMainCity(session, () => {}));
}

function keepConnected(session: Session, store: Store, url: string, account: string, role: Entered) {
  let needsLogin = false;
  const prompt = mountNetworkPrompt(() => {
    if (needsLogin) location.reload();
    else void reconnect.retry().catch(() => {});
  });
  const reconnect = new Reconnect(session, async () => {
    await enterGame(session, url, account, "", () => {}, role.token, role);
    await loadH5City(session, store);
  }, () => !document.hidden && navigator.onLine, (state, message) => {
    needsLogin = state === "login-required";
    switch (state) {
      case "connected": prompt.hide(); break;
      case "reconnecting": prompt.show("正在重新连接", "正在恢复原角色的游戏进度。", "连接中…", true); break;
      case "disconnected": prompt.show("游戏连接已断开", message ?? "恢复连接后可以继续游戏。", "重新连接"); break;
      case "kicked": prompt.show("游戏连接已断开", message!, "重新连接"); break;
      case "login-required":
        forgetLogin({ account, token: role.token });
        prompt.show("请重新登录", message!, "返回登录");
        break;
    }
  });
  document.addEventListener("visibilitychange", reconnect.resume);
  window.addEventListener("pageshow", reconnect.resume);
  window.addEventListener("online", reconnect.resume);
  window.addEventListener("offline", reconnect.disconnect);
  return {
    ensureConnected: reconnect.ensureConnected,
    dispose() {
      document.removeEventListener("visibilitychange", reconnect.resume);
      window.removeEventListener("pageshow", reconnect.resume);
      window.removeEventListener("online", reconnect.resume);
      window.removeEventListener("offline", reconnect.disconnect);
      reconnect.dispose();
      prompt.dispose();
    },
  };
}

export function mountH5Login(canvas: Node, page: LoginPage, release: Release, query: URLSearchParams, log: OperationLog) {
  page.setFooter(`资源版本 ${release.version}`);
  if (release.notice) page.setStatus(release.notice);

  const sock = new GameSocket();
  const session = new Session(sock);
  let socialStorage: Storage | undefined;
  try { socialStorage = localStorage; } catch { /* Private history is still available for the session. */ }
  const social = new SocialSession(session, socialStorage);
  const store = new Store(session);
  sock.onState = state => {
    if (state === "open") log.record("connected");
    else if (state === "error") log.record("connectionError");
    else if (state.startsWith("closed")) log.record("disconnected");
  };
  let connection: ReturnType<typeof keepConnected> | undefined;
  let disposeFeedback: (() => void) | undefined;
  canvas.once(Node.EventType.NODE_DESTROYED, () => {
    connection?.dispose();
    session.close();
    disposeFeedback?.();
  });

  const submitFeedback = async (title: string, content: string, operationLog: string): Promise<FeedbackResult> => {
    try {
      const reply = await session.request(10810, {
        issue_type: 3, title, content, phone: "", email: "", phone_info: H5_OPERATION_LOG_PREFIX + operationLog, id: 0,
      }, 10810);
      if (Number(reply.code) !== 1) return { status: "rejected", message: String(reply.msg || "提交失败，请稍后重试。") };
      const id = Number(reply.id);
      if (id > 0) return { status: "sent", id };
    } catch (e) {
      if (e instanceof Error && e.message === "not connected") {
        return { status: "rejected", message: "游戏连接已断开，草稿已保留。" };
      }
    }
    return { status: "unknown", message: "未收到工单确认，草稿已保留。请先核对工单，避免重复提交。" };
  };

  let saved = query.get("fresh") ? null : savedLogin();
  let busy = false;
  const setBusy = (value: boolean) => { busy = value; page.setBusy(value); };
  const run = async (resume?: SavedLogin) => {
    if (busy || connection) return;
    const account = resume?.account ?? page.account.string.trim();
    const password = page.password.string;
    if (!resume && (!account || !password)) return page.setStatus("请输入账号和密码", true);
    const loginStartedAt = h5Timing.now();
    log.record(resume ? "resume" : "login");
    setBusy(true);
    let windows: Windows | undefined;
    try {
      const role = await enterGame(session, release.wsUrl, account, password, (name, state) => {
        if (state === "doing") page.setStatus(resume ? "正在恢复登录…" : `${name}…`);
      }, resume?.token, savedRole(resume));
      saved = { account, token: role.token, rid: role.rid, srv_id: role.srv_id };
      try {
        localStorage.setItem("account", account);
        localStorage.setItem("session", JSON.stringify({ ...saved, at: Date.now() }));
      } catch { /* Storage may be blocked. */ }
      page.password.string = "";
      page.setStatus(`已进入游戏：${role.name}，正在加载主城…`);
      await loadH5City(session, store);
      connection = keepConnected(session, store, release.wsUrl, account, role);
      windows = new Windows(canvas);
      const tips = windows.layer("tip");
      const app: App = { session, store, windows, log, query, ensureConnected: connection.ensureConnected, toast: text => toast(tips, text) };
      await enterCity(app, social);
      log.record("city");
      disposeFeedback = mountFeedback({
        hideTrigger: () => !!(app.windows.layer("full").getChildByName("summon_page")?.activeInHierarchy ||
          app.windows.layer("full").getChildByName("star_tower_page")?.activeInHierarchy ||
          app.windows.layer("popup").getChildByName("shop_page")?.activeInHierarchy ||
          app.windows.layer("popup").getChildByName("formation_panel")?.activeInHierarchy),
        isGameOverlayOpen: () => ["popup", "full"].some(layer => app.windows.layer(layer as "popup" | "full").children.some(n => n.activeInHierarchy)),
        snapshot: () => log.snapshot(),
        submit: submitFeedback,
        draftKey: `2dround.feedback.${role.srv_id}.${role.rid}`,
      });
      page.hide();
      h5Timing.cityReady(loginStartedAt, () => tips.isValid && tips.activeInHierarchy);
    } catch (e) {
      connection?.dispose();
      connection = undefined;
      session.close();
      windows?.destroy();
      log.record("loginFailed");
      if (resume && e instanceof LoginRejectedError) {
        forgetLogin(resume);
        saved = null;
      }
      page.setStatus((e as Error).message || "登录失败，请重试", true);
    } finally {
      setBusy(false);
    }
  };
  page.onLogin(() => {
    const resume = saved?.account === page.account.string.trim() && !page.password.string ? saved : undefined;
    void run(resume);
  });
  page.onRegister(async () => {
    if (busy || connection) return;
    log.record("register");
    setBusy(true);
    try {
      const c = randomCredentials();
      page.setStatus("注册中…");
      await httpRegister(c.account, c.password);
      page.account.string = c.account;
      page.password.string = c.password;
      page.setNote(`已注册　账号 ${c.account}　密码 ${c.password}\n请记下，之后用它们登录`);
    } catch (e) {
      log.record("registerFailed");
      page.setStatus(`注册失败：${(e as Error).message}`, true);
      return;
    } finally {
      setBusy(false);
    }
    await run();
  });
  h5Timing.loginReady(() => page.root.isValid && page.root.activeInHierarchy);
  if (saved) {
    page.account.string = saved.account;
    void run(saved);
  }
}

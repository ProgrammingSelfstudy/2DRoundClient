import { Node } from "cc";
import type { App } from "./app";
import { CLIENT_VERSION, loadRelease } from "./cdn";
import { mountFeedback, type FeedbackResult } from "./feedback";
import { enterCity } from "./game";
import { buildLoginPage, type LoginPage } from "./loginpage";
import { mountNetworkPrompt } from "./networkprompt";
import { retryStartup } from "./startupretry";
import { H5_OPERATION_LOG_PREFIX, OperationLog } from "./operationlog";
import { reopenManualOrder } from "./paydata";
import { canRememberPassword, forgetPassword, readPassword, rememberPassword } from "./rememberedpassword";
import { h5Timing } from "./polishtiming";
import { loadH5City } from "./shared/city";
import { enterGame, httpRegister, LoginRejectedError, randomCredentials, serverList, type Entered, type RoleIdentity, type Server } from "./shared/login";
import { GameSocket } from "./shared/net";
import { Reconnect, type ConnectionState } from "./shared/reconnect";
import { gatewayURL } from "./shared/release";
import { Session } from "./shared/session";
import { SocialSession } from "./shared/social";
import { Store } from "./store";
import { toast } from "./toast";
import { Windows } from "./windows";

type Release = Awaited<ReturnType<typeof loadRelease>>;
type SavedLogin = { account: string; token: string; at?: number } & Partial<RoleIdentity>;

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
  if (saved?.account !== rejected.account || saved.token !== rejected.token || saved.at !== rejected.at) return;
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
  const { release, page, servers } = await retryStartup(async () => {
    const [release, servers] = await Promise.all([loadRelease(), preview ? Promise.resolve([]) : serverList("")]);
    log.setRelease(release.version);
    const rememberSupported = canRememberPassword();
    let account = "";
    let remember = rememberSupported;
    try {
      account = localStorage.getItem("account") ?? savedLogin()?.account ?? "";
      remember = rememberSupported && localStorage.getItem("rememberPassword") !== "0";
    } catch { /* Storage may be blocked. */ }
    const [page, password] = await Promise.all([
      preview ? null : buildLoginPage(canvas, account, remember, rememberSupported),
      !preview && remember && account ? readPassword(account) : "",
    ]);
    if (page && page.account.string === account && !page.password.string) page.password.string = password;
    return { release, page, servers };
  }, () => log.record("releaseFailed"), retry => mountNetworkPrompt(canvas, retry));
  return { log, release, page, servers };
}

function keepConnected(session: Session, url: string, account: string, role: Entered,
  changed: (state: ConnectionState, message?: string) => void) {
  const reconnect = new Reconnect(session, async () => {
    await enterGame(session, url, account, "", () => {}, role.token, role);
    await loadH5City(session, true);
  }, () => !document.hidden && navigator.onLine, changed);
  document.addEventListener("visibilitychange", reconnect.resume);
  window.addEventListener("pageshow", reconnect.resume);
  window.addEventListener("online", reconnect.resume);
  window.addEventListener("offline", reconnect.disconnect);
  if (!navigator.onLine) reconnect.disconnect();
  return {
    get ready() { return reconnect.ready; },
    ensureConnected: reconnect.ensureConnected,
    dispose() {
      document.removeEventListener("visibilitychange", reconnect.resume);
      window.removeEventListener("pageshow", reconnect.resume);
      window.removeEventListener("online", reconnect.resume);
      window.removeEventListener("offline", reconnect.disconnect);
      reconnect.dispose();
    },
  };
}

export function mountH5Login(canvas: Node, page: LoginPage, release: Release, servers: Server[], query: URLSearchParams, log: OperationLog) {
  page.setFooter(`资源版本 ${release.version}`);
  if (release.notice) page.setStatus(release.notice);

  const sock = new GameSocket();
  const session = new Session(sock);
  let connection: ReturnType<typeof keepConnected> | undefined;
  const gameplay = session.gameplay(() => connection?.ready === true);
  const prompt = mountNetworkPrompt(canvas, () => {
    const url = new URL(location.href);
    url.searchParams.set("fresh", "1");
    if (url.href === location.href) location.reload();
    else location.replace(url);
  });
  let socialStorage: Storage | undefined;
  try { socialStorage = localStorage; } catch { /* Private history is still available for the session. */ }
  const social = new SocialSession(gameplay, socialStorage);
  const store = new Store(gameplay);
  sock.onState = state => {
    if (state === "open") log.record("connected");
    else if (state === "error") log.record("connectionError");
    else if (state.startsWith("closed")) log.record("disconnected");
  };
  let feedback: ReturnType<typeof mountFeedback> | undefined;
  canvas.once(Node.EventType.NODE_DESTROYED, () => {
    connection?.dispose();
    session.close();
    feedback?.dispose();
    prompt.dispose();
  });

  const submitFeedback = async (title: string, content: string, operationLog: string): Promise<FeedbackResult> => {
    try {
      const reply = await gameplay.request(10810, {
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

  let saved = savedLogin();
  const defaultServer = servers.find(server => !server.is_maintain);
  const realms = servers.map(server => {
    let gateway: string | undefined;
    if (!server.is_maintain) {
      try {
        gateway = server.ws_url ? gatewayURL(server.ws_url, location) :
          server === defaultServer ? release.wsUrl : undefined;
      } catch { /* Unavailable on this page's connection. */ }
    }
    return { server, gateway };
  });
  const requestedRealm = query.get("srv");
  const initialRealm = requestedRealm || saved?.srv_id;
  let selected = realms.find(realm => realm.gateway && realm.server.srv_id === initialRealm) ??
    realms.find(realm => realm.gateway);
  page.setRealms(realms.map(({ server, gateway }) => ({
    value: server.srv_id,
    label: server.name + (server.is_maintain ? "（维护中）" : gateway ? "" : "（暂不可用）"),
    disabled: !gateway,
    maintenance: server.is_maintain,
  })), selected?.server.srv_id ?? "", id => {
    selected = realms.find(realm => realm.gateway && realm.server.srv_id === id);
    if (!selected) return;
    page.setStatus(release.notice);
    const url = new URL(location.href);
    if (!url.searchParams.has("srv")) return;
    url.searchParams.set("srv", id);
    try { history.replaceState(history.state, "", url); } catch { /* The selected realm remains active. */ }
  });
  if (requestedRealm && requestedRealm !== selected?.server.srv_id) page.setStatus("所选区服暂不可用，请选择其他区服", true);

  const passwordHint = () => {
    page.password.placeholder = saved && saved.account === page.account.string.trim() ? "可直接点击登陆" : "请输入密码";
  };
  passwordHint();
  page.account.node.on("text-changed", () => {
    page.password.string = "";
    page.maskPassword();
    page.setNote("");
    passwordHint();
  });
  page.onRemember(enabled => {
    if (!canRememberPassword()) {
      page.setStatus("当前连接非 HTTPS 或本机环境，浏览器不支持安全记住密码", true);
      return;
    }
    try { localStorage.setItem("rememberPassword", enabled ? "1" : "0"); } catch { /* Storage may be blocked. */ }
    page.setNote("");
    if (!enabled) void forgetPassword().then(ok => { if (!ok) page.setStatus("无法清除本机密码记录", true); });
  });
  const requireLogin = (message: string, rejected?: SavedLogin) => {
    if (rejected) forgetLogin(rejected);
    saved = null;
    passwordHint();
    prompt.show("请重新登录", message, "返回登录");
  };
  let busy = false;
  const setBusy = (value: boolean) => { busy = value; page.setBusy(value); };
  const run = async (resume?: SavedLogin) => {
    if (busy || connection) return;
    const realm = selected?.server.srv_id, gateway = selected?.gateway;
    if (!realm || !gateway) return page.setStatus("暂无可登录区服", true);
    const account = resume?.account ?? page.account.string.trim();
    const password = page.password.string;
    if (!resume && (!account || !password)) return page.setStatus("请输入账号和密码", true);
    const loginStartedAt = h5Timing.now();
    log.record(resume ? "resume" : "login");
    setBusy(true);
    session.reset();
    let windows: Windows | undefined;
    let entered: SavedLogin | undefined;
    try {
      const role = await enterGame(session, gateway, account, password, (name, state) => {
        if (state === "doing") page.setStatus(resume ? "正在恢复登录…" : `${name}…`);
      }, resume?.token, savedRole(saved?.account === account && saved.srv_id === realm ? saved : undefined), realm);
      saved = entered = { account, token: role.token, rid: role.rid, srv_id: role.srv_id, at: Date.now() };
      try {
        localStorage.setItem("account", account);
        localStorage.setItem("session", JSON.stringify(saved));
      } catch { /* Storage may be blocked. */ }
      if (!resume && page.remember) await rememberPassword(account, password);
      if (query.has("fresh")) {
        const url = new URL(location.href);
        url.searchParams.delete("fresh");
        try { history.replaceState(history.state, "", url); } catch { /* The session remains usable. */ }
      }
      page.maskPassword();
      page.setNote("");
      page.setStatus(`已进入游戏：${role.name}，正在加载主城…`);
      store.load(await loadH5City(session));
      connection = keepConnected(session, gateway, account, role, (state, message) => {
        if (state === "connected") prompt.hide();
        else if (state === "reconnecting") prompt.reconnecting();
        else requireLogin(message ?? "请重新登录后继续游戏。", entered);
      });
      windows = new Windows(canvas);
      const tips = windows.layer("tip");
      const app: App = { session: gameplay, store, windows, log, query, ensureConnected: connection.ensureConnected,
        reopenOrder: orderNo => reopenManualOrder(orderNo, role.token, location.href),
        openFeedback: () => feedback?.open(), toast: text => toast(tips, text) };
      await enterCity(app, social);
      log.record("city");
      feedback = mountFeedback(tips, {
        hideTrigger: () => !!(app.windows.layer("full").getChildByName("summon_page")?.activeInHierarchy ||
          app.windows.layer("full").getChildByName("star_tower_page")?.activeInHierarchy ||
          app.windows.layer("popup").getChildByName("shop_page")?.activeInHierarchy ||
          app.windows.layer("popup").getChildByName("formation_panel")?.activeInHierarchy),
        snapshot: () => log.snapshot(),
        submit: submitFeedback,
        draftKey: `2dround.feedback.${role.srv_id}.${role.rid}`,
      });
      page.hide();
      page.password.string = "";
      h5Timing.cityReady(loginStartedAt, () => tips.isValid && tips.activeInHierarchy);
    } catch (e) {
      connection?.dispose();
      connection = undefined;
      session.close();
      windows?.destroy();
      log.record("loginFailed");
      const kick = session.last.get(10310);
      if (resume && !kick && e instanceof LoginRejectedError && page.password.string) {
        forgetLogin(resume);
        saved = null;
        passwordHint();
        page.setStatus("登录凭证已失效，点「登陆」使用已填密码重新登录", true);
      } else if (kick || e instanceof LoginRejectedError) {
        requireLogin(kick ? String(kick.msg || "服务器已断开本次登录。") : (e as Error).message, entered ?? resume);
      } else {
        page.setStatus((e as Error).message || "登录失败，请重试", true);
        prompt.hide();
      }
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
      saved = null;
      try { localStorage.setItem("account", c.account); } catch { /* Storage may be blocked. */ }
      page.account.string = c.account;
      page.maskPassword();
      passwordHint();
      page.password.string = c.password;
      const stored = page.remember && await rememberPassword(c.account, c.password);
      page.setNote(stored ? "账号和密码已记在本机，点「显示」可查看密码" : "点「显示」查看密码，请先记下账号和密码");
      page.setStatus("注册成功，点「登陆」进入游戏");
    } catch (e) {
      log.record("registerFailed");
      page.setStatus(`注册失败：${(e as Error).message}`, true);
      return;
    } finally {
      setBusy(false);
    }
  });
  h5Timing.loginReady(() => page.root.isValid && page.root.activeInHierarchy);
  const canResume = saved && selected && (saved.srv_id ? selected.server.srv_id === saved.srv_id : !requestedRealm);
  if (saved && canResume && (!requestedRealm || requestedRealm === saved.srv_id) &&
      !query.get("fresh") && (!page.account.string || page.account.string === saved.account)) {
    page.account.string = saved.account;
    void run(saved);
  }
}

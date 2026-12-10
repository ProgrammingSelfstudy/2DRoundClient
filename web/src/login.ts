// The login sequence of the real client: HTTP (account -> token, server list), then on the socket 1164 (role list), 10191 (create a
// role when there is none) and 10192 (enter). Every step reports to `step` so a page can show where it stands.
import type { Msg } from "./proto/codec.ts";
import type { Session } from "./session.ts";
import { fetchWithTimeout } from "./http.ts";

export type Step = (name: string, state: "doing" | "done" | "fail", detail?: string) => void;
export interface Server { srv_id: string; name: string; ip: string; port: number; ws_url?: string; is_maintain: boolean; }
export interface RoleIdentity { rid: number; srv_id: string; }
export interface Entered extends RoleIdentity { name: string; created: boolean; token: string; }
export class LoginRejectedError extends Error {}

const PLATFORM = "symlf";
// the login service puts the accounts that send client=h5 on a platform of their own, so rules for H5 players (their starter hero) never touch the original client's
const CLIENT = "h5";
let HTTP_BASE = "/loginapi"; // the dev server proxies this to the login HTTP service, so the browser stays on one origin
export const setHttpBase = (base: string) => { HTTP_BASE = base; }; // for tests outside a browser, which have no proxy

// the login service answers in Lua-table text: {code=1, msg="..."}
const luaStr = (text: string, key: string) => new RegExp(`${key}="((?:[^"\\\\]|\\\\.)*)"`).exec(text)?.[1];
const luaNum = (text: string, key: string) => {
  const m = new RegExp(`${key}=(-?\\d+)`).exec(text);
  return m ? Number(m[1]) : undefined;
};
const LOGIN_ERRORS: Record<string, string> = { "206": "账号不存在", "207": "密码错误", "208": "账号状态异常，请联系客服" };

function postAccountForm(route: string, account: string, password: string, action: string): Promise<string> {
  const body = new URLSearchParams({ username: account, password, client: CLIENT });
  return fetchWithTimeout(`${HTTP_BASE}/index.php/userlogin/${route}`, {
    method: "POST", body, cache: "no-store", redirect: "error",
  }, async res => {
    if (!res.ok) throw new Error(`${action}服务暂不可用（${res.status}）`);
    return await res.text();
  });
}

export async function httpLogin(account: string, password: string): Promise<string> {
  const text = await postAccountForm("userLogins2", account, password, "登录");
  if (luaNum(text, "code") === 1) {
    const token = luaStr(text, "msg");
    if (token) return token;
  }
  const msg = luaStr(text, "msg") ?? "";
  throw new Error(LOGIN_ERRORS[msg] ?? "登录服务返回异常，请重试");
}

const REG_ERRORS: Record<string, string> = { "200": "账号已存在", "203": "账号只能用 6 到 12 位字母或数字", "204": "密码要 6 到 16 位" };

// the platform registration of the original client: "205" means registered
export async function httpRegister(account: string, password: string): Promise<void> {
  const text = await postAccountForm("userRegs", account, password, "注册");
  const code = luaStr(text, "msg") ?? "";
  if (code !== "205") throw new Error(REG_ERRORS[code] ?? "注册服务返回异常，请重试");
}

// "一键注册": the client makes up an account and a password itself and shows them to the player
export function randomCredentials(): { account: string; password: string } {
  const pick = (n: number) => {
    const chars = "abcdefghjkmnpqrstuvwxyz23456789";
    const bytes = new Uint8Array(n);
    crypto.getRandomValues(bytes);
    let out = "";
    for (let i = 0; i < n; i++) out += chars[bytes[i] % chars.length];
    return out;
  };
  return { account: "u" + pick(8), password: pick(8) };
}

export async function serverList(account: string): Promise<Server[]> {
  const q = new URLSearchParams({ account, platform: PLATFORM, channel: PLATFORM, srv: "" });
  const text = await fetchWithTimeout(`${HTTP_BASE}/api/serverlist?${q}`, { cache: "no-store" }, async res => {
    if (!res.ok) throw new Error(`服务器列表暂不可用（${res.status}）`);
    return await res.text();
  });
  const list = text.slice(text.indexOf("server_list="));
  const out: Server[] = [];
  for (const m of list.matchAll(/\{srv_id="[^}]*\}/g)) {
    const e = m[0];
    out.push({
      srv_id: luaStr(e, "srv_id") ?? "", name: luaStr(e, "name") ?? "", ip: luaStr(e, "ip") ?? "",
      port: luaNum(e, "port") ?? 0, ws_url: luaStr(e, "ws_url"), is_maintain: /is_maintain=true/.test(e),
    });
  }
  if (out.length === 0) throw new Error("服务器列表为空");
  return out;
}

function deviceId(): string {
  try {
    let id = localStorage.getItem("device_id");
    if (!id) localStorage.setItem("device_id", (id = "web-" + Math.random().toString(36).slice(2, 12)));
    return id;
  } catch {
    return "web-anonymous";
  }
}

function loginArgs(account: string, token: string, srvId: string): Msg[] {
  const kv: [string, string][] = [
    ["account", account], ["timestamp", String(Math.floor(Date.now() / 1000))], ["enter_srv_id", srvId], ["platform", PLATFORM],
    ["device_id", deviceId()], ["device_type", "web"], ["token", token], ["channel", PLATFORM], ["os", "web"], ["now_ver", "v8"],
    ["package_name", "web.client"], ["package_version", "0.1"]
  ];
  return kv.map(([key, val]) => ({ key, val }));
}

// A saved token skips password login. A rejoin targets exactly the previous
// server/role and never takes the new-role path.
export async function enterGame(
  session: Session, wsUrl: string, account: string, password: string, step: Step, savedToken?: string, target?: RoleIdentity, selectedServer?: string,
): Promise<Entered> {
  const run = async <T>(name: string, f: () => Promise<{ value: T; detail?: string }>): Promise<T> => {
    step(name, "doing");
    try {
      const { value, detail } = await f();
      step(name, "done", detail);
      return value;
    } catch (e) {
      step(name, "fail", (e as Error).message);
      throw e;
    }
  };

  const token = savedToken ?? await run("账号登录（HTTP）", async () => ({ value: await httpLogin(account, password), detail: "拿到 token" }));
  const srvId = target?.srv_id ?? selectedServer ?? await run("取服务器列表（HTTP）", async () => {
    const list = await serverList(account);
    const srv = list.find(s => !s.is_maintain) ?? list[0];
    return { value: srv.srv_id, detail: list.map(s => `${s.name}（${s.srv_id}）`).join("、") };
  });
  await run("连接网关（WebSocket）", async () => ({ value: await session.open(wsUrl), detail: wsUrl }));

  const roles = await run("角色列表（1164）", async () => {
    const r = await session.request(1164, { args: loginArgs(account, token, srvId) }, 1164);
    const failure = () => String(r.msg || `失败，code=${r.code}`);
    if (r.code === 2) throw new LoginRejectedError(failure());
    if (r.code !== 1) throw new Error(failure());
    const list = r.roles as Msg[];
    return { value: list, detail: list.length ? list.map(x => `${x.name}（rid ${x.rid}，Lv${x.lev}）`).join("、") : "该账号在这个服还没有角色" };
  });

  let role: Msg | undefined = target
    ? roles.find(r => Number(r.rid) === target.rid && r.srv_id === target.srv_id)
    : roles[0];
  if (target && !role) throw new Error("网关没有返回原角色，请检查区服后重试");
  let created = false;
  if (!role) {
    role = await run("创建角色（10191）", async () => {
      const r = await session.request(10191, { sex: 1, name: "", career: 1, playform: PLATFORM }, 10191);
      if (r.code !== 1) throw new Error(String(r.msg || `失败，code=${r.code}`));
      created = true;
      return { value: { rid: r.rid, name: r.name, srv_id: r.srv_id } as Msg, detail: `${r.name}（rid ${r.rid}）` };
    });
  }
  const roleServer = String(role.srv_id || srvId);
  const command = target ? 10193 : 10192;
  await run(`进入游戏（${command}）`, async () => {
    const r = await session.request(command, { rid: role!.rid, srv_id: roleServer }, command);
    if (r.code === 2) throw new LoginRejectedError(String(r.msg || "请重新登录"));
    if (r.code !== 1) throw new Error(String(r.msg || `失败，code=${r.code}`));
    return { value: r, detail: `服务器时间 ${new Date(Number(r.timestamp) * 1000).toLocaleString()}` };
  });
  return { rid: Number(role.rid), name: String(role.name), srv_id: roleServer, created, token };
}

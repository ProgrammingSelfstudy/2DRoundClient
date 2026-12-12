import { fetchWithTimeout } from "./http.ts";

import { sha256Bytes } from "./sha256.ts";

export const CLIENT_VERSION = "0.1";

class UpdateRequired extends Error { readonly name = "UpdateRequired"; }

interface EarlyRelease {
  url: string;
  config: Promise<Response>;
  manifest: Promise<{ url: string; response: Response } | undefined>;
}

declare global { interface Window { roundStartup?: EarlyRelease } }

interface ClientConfig {
  cdn_base: string;
  ws_url?: string;
  notice: string;
  force_update: boolean;
  min_version?: string;
  release: { version: string; manifest_url: string; manifest_hash?: string; boot_manifest_url?: string; boot_manifest_hash?: string } | null;
}

export interface Manifest {
  version: string;
  files: Record<string, { hash: string; ext: string; bytes: number; w: number; h: number }>;
}

type PageAddress = Pick<Location, "protocol" | "host" | "hostname">;

export function gatewayURL(configured: string | undefined, page: PageAddress): string {
  const secure = page.protocol === "https:";
  const value = configured?.trim();
  if (!value) return secure ? `wss://${page.host}/ws` : `ws://${page.hostname}:8802/ws`;
  const url = new URL(value, `${secure ? "wss" : "ws"}://${page.host}/`);
  if ((url.protocol !== "wss:" && (secure || url.protocol !== "ws:")) || url.username || url.password || url.hash) {
    throw new Error("网关地址配置有误");
  }
  return url.href;
}

async function readResource<T>(url: string, label: string, cache: RequestCache, timeout: number,
  read: (response: Response) => Promise<T>, early?: Response): Promise<T> {
  const check = (r: Response) => {
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    return read(r);
  };
  try {
    return early ? await check(early) : await fetchWithTimeout(url, { cache }, check, timeout);
  } catch (error) {
    if (error instanceof Error && error.message.includes("摘要")) throw error;
    throw new Error(`无法读取${label}，请检查网络后重试。`);
  }
}

async function readManifest(response: Response, digest?: string): Promise<Manifest> {
  if (!digest) return response.json();
  const hex = /^(?:sha256:)?([0-9a-f]{64})$/i.exec(digest.trim())?.[1]?.toLowerCase();
  if (!hex) throw new Error("无法验证资源清单的 SHA-256 摘要。");
  const bytes = await response.arrayBuffer();
  const hash = globalThis.crypto?.subtle ? new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)) : sha256Bytes(new Uint8Array(bytes));
  const actual = Array.from(hash, b => b.toString(16).padStart(2, "0")).join("");
  if (actual !== hex) throw new Error("资源清单摘要不匹配，请重试。");
  return JSON.parse(new TextDecoder().decode(bytes));
}

export async function fetchRelease(configURL: string, page: PageAddress, preferBoot = false) {
  const early = typeof window !== "undefined" && window.roundStartup?.url === configURL ? window.roundStartup : undefined;
  if (early) delete window.roundStartup;
  const configResponse = await early?.config.catch(() => undefined);
  const cfg = await readResource<ClientConfig>(configURL, "游戏配置", "no-store", 10000, r => r.json(), configResponse);
  if (!cfg || typeof cfg.cdn_base !== "string" || (cfg.ws_url != null && typeof cfg.ws_url !== "string")) {
    throw new Error("游戏配置格式有误");
  }
  if (cfg.force_update === true) throw new UpdateRequired(`此版本需要更新${cfg.min_version ? `至 ${cfg.min_version}` : ""}。请刷新页面后重新进入。`);
  const release = cfg.release;
  if (!release || typeof release.manifest_url !== "string" || !release.manifest_url.trim() ||
      typeof release.version !== "string" || !release.version.trim()) {
    throw new Error("服务器暂无可用的资源版本");
  }
  let wsUrl: string;
  try { wsUrl = gatewayURL(cfg.ws_url, page); }
  catch { throw new Error("网关地址配置有误"); }

  const boot = preferBoot && !!release.boot_manifest_url;
  if (boot && (!release.boot_manifest_hash || !release.manifest_hash)) {
    throw new Error("启动清单和完整清单均需配置 SHA-256 摘要。");
  }
  const fetched = await early?.manifest.catch(() => undefined);
  async function load(url: string, digest?: string) {
    const value = await readResource(url, "资源清单", "no-cache", 20000,
      response => readManifest(response, digest), fetched?.url === url ? fetched.response : undefined);
    if (!value || value.version !== release!.version || !value.files ||
        typeof value.files !== "object" || Array.isArray(value.files)) {
      throw new Error("资源清单格式或版本有误");
    }
    return value;
  }
  const manifest = boot ? await load(release.boot_manifest_url!, release.boot_manifest_hash) :
    await load(release.manifest_url, release.manifest_hash);
  return {
    manifest, wsUrl,
    ...(boot ? { loadFull: () => load(release.manifest_url, release.manifest_hash) } : {}),
    cdnBase: cfg.cdn_base.replace(/\/$/, ""),
    notice: typeof cfg.notice === "string" ? cfg.notice : "",
    forceUpdate: false,
  };
}

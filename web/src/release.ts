import { fetchWithTimeout } from "./http.ts";

interface ClientConfig {
  cdn_base: string;
  ws_url?: string;
  notice: string;
  force_update: boolean;
  release: { version: string; manifest_url: string } | null;
}

export interface Manifest {
  version: string;
  files: Record<string, { hash: string; ext: string; group?: string; bytes: number; w: number; h: number }>;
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

async function fetchJSON<T>(url: string, label: string, cache: RequestCache, abort?: AbortController, timeoutMs?: number): Promise<T> {
  try {
    // A legacy bookmark may still have credentials in its query; same-origin cookies stay at the default so a gated site still loads.
    return await fetchWithTimeout(url, { cache, referrerPolicy: "no-referrer" }, async res => {
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return await res.json() as T;
    }, timeoutMs, abort);
  } catch {
    throw new Error(`无法读取${label}，请检查网络后重试。`);
  }
}

export async function fetchRelease(configURL: string, page: PageAddress, abort?: AbortController) {
  const cfg = await fetchJSON<ClientConfig>(configURL, "游戏配置", "no-store", abort);
  if (!cfg || typeof cfg.cdn_base !== "string" || (cfg.ws_url != null && typeof cfg.ws_url !== "string")) {
    throw new Error("游戏配置格式有误");
  }
  const release = cfg.release;
  if (!release || typeof release.manifest_url !== "string" || !release.manifest_url.trim() ||
      typeof release.version !== "string" || !release.version.trim()) {
    throw new Error("服务器暂无可用的资源版本");
  }
  let wsUrl: string;
  try { wsUrl = gatewayURL(cfg.ws_url, page); }
  catch { throw new Error("网关地址配置有误"); }

  const manifest = await fetchJSON<Manifest>(release.manifest_url, "资源清单", "no-cache", abort, 20000);
  if (!manifest || manifest.version !== release.version || !manifest.files ||
      typeof manifest.files !== "object" || Array.isArray(manifest.files)) {
    throw new Error("资源清单格式或版本有误");
  }
  return {
    manifest, wsUrl,
    cdnBase: cfg.cdn_base.replace(/\/$/, ""),
    notice: typeof cfg.notice === "string" ? cfg.notice : "",
    forceUpdate: cfg.force_update === true,
  };
}

// The startup flow can claim this request once. A rejected first attempt belongs to the
// existing retry prompt, even if the response arrived before the scene was ready.
export function prefetchRelease(configURL: string, page: PageAddress = globalThis.location) {
  if (!page || (page.protocol !== "http:" && page.protocol !== "https:")) return;
  if (typeof fetch !== "function" || typeof AbortController !== "function") return;
  const expiresAt = Date.now() + 30_000;
  const abort = new AbortController();
  let pending: ReturnType<typeof fetchRelease> | undefined = fetchRelease(configURL, page, abort);
  void pending.catch(() => {}); // Observing it here leaves the original rejection available to retryStartup.
  return () => {
    const first = pending;
    pending = undefined;
    if (!first) return;
    if (Date.now() >= expiresAt) {
      abort.abort();
      return;
    }
    return first;
  };
}

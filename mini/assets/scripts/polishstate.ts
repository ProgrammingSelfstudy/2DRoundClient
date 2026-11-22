export function actionErrorMessage(error: unknown): string {
  if (error instanceof PageAssetError) return "页面素材加载失败，请稍后重试";
  const message = error instanceof Error ? error.message : "";
  if (/^(not connected|connect timed out|connection failed|连接未恢复)/.test(message)) return "游戏连接异常，请检查网络";
  if (/^(no answer \d+|no \d+ within|战斗中等不到)/.test(message)) return "服务器响应超时，请先查看操作结果";
  return "操作未完成，请稍后重试";
}

export class PageAssetError extends Error {
  constructor(path: string, cause?: unknown) {
    super(cause instanceof Error ? `加载素材 ${path}：${cause.message}` : `缺少素材 ${path}`);
  }
}

export function imageSlot<T>(
  load: (path: string) => Promise<T>,
  draw: (image: T | null, fallback: string) => void,
  isAlive: () => boolean,
) {
  let revision = 0;
  return async (paths: readonly string[], fallback = "") => {
    const current = ++revision;
    const valid = () => revision === current && isAlive();
    if (!valid()) return;
    draw(null, "");
    for (const path of paths) {
      if (!valid()) return;
      let image: T;
      try { image = await load(path); }
      catch { continue; }
      if (valid()) draw(image, "");
      return;
    }
    if (valid() && fallback) draw(null, fallback);
  };
}

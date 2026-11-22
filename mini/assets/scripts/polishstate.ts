export function actionErrorMessage(error: unknown): string {
  if (error instanceof PageAssetError) return "页面素材加载失败，请稍后重试";
  const message = error instanceof Error ? error.message : "";
  if (/^(not connected|connect timed out|connection failed|connection closed|连接未恢复)/.test(message)) return "游戏连接异常，请检查网络";
  if (/^(no answer \d+|no \d+ within|战斗中等不到)/.test(message)) return "服务器响应超时，请先查看操作结果";
  if (/^[\u3400-\u9fff]/.test(message)) return message;
  return "操作未完成，请稍后重试";
}

export class PageAssetError extends Error {
  constructor(path: string, cause?: unknown) {
    super(cause instanceof Error ? `加载素材 ${path}：${cause.message}` : `缺少素材 ${path}`);
  }
}

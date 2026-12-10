interface StartupPrompt {
  show(heading: string, detail: string, action: string, busy?: boolean): void;
  dispose(): void;
}

export function retryStartup<T>(load: () => Promise<T>, failed: () => void, mount: (retry: () => void) => StartupPrompt): Promise<T> {
  return new Promise(resolve => {
    let busy = false;
    const tryLoad = async () => {
      if (busy) return;
      busy = true;
      prompt.show("正在加载游戏", "正在检查游戏配置和资源。", "加载中…", true);
      try {
        const result = await load();
        prompt.dispose();
        resolve(result);
      } catch (error) {
        failed();
        busy = false;
        prompt.show("游戏加载失败", error instanceof Error ? error.message : String(error), "重试");
      }
    };
    const prompt = mount(() => { void tryLoad(); });
    void tryLoad();
  });
}

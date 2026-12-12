const style = `
.round-network, .round-network-banner {
  --network-paper: #2a1b13;
  --network-ink: #fff0d5;
  --network-muted: #e1c5a5;
  --network-accent: #efbc72;
  box-sizing: border-box;
  color: var(--network-ink);
  background: var(--network-paper);
  font: 16px/1.5 "Source Sans 3", "PingFang SC", "Microsoft YaHei", sans-serif;
}
.round-network {
  width: min(23rem, calc(100% - 32px));
  max-height: calc(100% - 32px);
  padding: 22px;
  border: 1px solid #8d633d;
  border-radius: 14px;
  overflow: auto;
  overscroll-behavior: contain;
  color-scheme: dark;
}
.round-network::backdrop { background: rgba(16, 10, 7, 0.86); }
.round-network h2 { margin: 0; font-size: 22px; line-height: 1.3; }
.round-network p { margin: 8px 0 18px; overflow-wrap: anywhere; color: var(--network-muted); }
.round-network button {
  display: block;
  width: 100%;
  min-height: 44px;
  padding: 8px 14px;
  border: 0;
  border-radius: 8px;
  background: var(--network-accent);
  color: var(--network-paper);
  font: inherit;
  font-weight: 600;
  cursor: pointer;
  touch-action: manipulation;
}
.round-network button:hover:enabled { background: #ffd89c; }
.round-network button:focus-visible { outline: 2px solid var(--network-accent); outline-offset: 3px; }
.round-network button:disabled { background: #533620; color: var(--network-ink); cursor: default; }
.round-network-banner[hidden] { display: none; }
.round-network-banner {
  position: fixed;
  inset-inline: 0;
  top: calc(env(safe-area-inset-top) + 8px);
  margin: 0 auto;
  width: max-content;
  max-width: calc(100% - 16px);
  padding: 3px 10px;
  border-radius: 6px;
  text-align: center;
  font-size: 14px;
  z-index: 11001;
  pointer-events: none;
}
`;

// HTML controls remain available when the release has no usable game assets.
export function mountNetworkPrompt(onAction: () => void) {
  const dialog = document.createElement("dialog");
  dialog.className = "round-network";
  dialog.setAttribute("aria-labelledby", "round-network-title");
  dialog.setAttribute("aria-describedby", "round-network-message");
  dialog.innerHTML = `
    <h2 id="round-network-title"></h2>
    <p id="round-network-message" role="status"></p>
    <button type="button"></button>`;
  const title = dialog.querySelector("h2")!;
  const message = dialog.querySelector("p")!;
  const button = dialog.querySelector("button")!;
  const banner = document.createElement("div");
  banner.className = "round-network-banner";
  banner.setAttribute("role", "status");
  banner.hidden = true;
  const sheet = document.createElement("style");
  sheet.textContent = style;
  dialog.append(sheet);
  document.body.append(dialog, banner);
  dialog.addEventListener("cancel", event => event.preventDefault());
  button.addEventListener("click", onAction);
  return {
    show(heading: string, detail: string, action: string, busy = false) {
      banner.hidden = true;
      title.textContent = heading;
      message.textContent = detail;
      button.textContent = action;
      button.disabled = busy;
      if (!dialog.open) dialog.showModal();
      if (!busy) button.focus();
    },
    reconnecting() {
      if (dialog.open) dialog.close();
      banner.hidden = false;
      banner.textContent = "正在重新连接…";
    },
    hide() {
      banner.hidden = true;
      if (dialog.open) dialog.close();
    },
    dispose() { dialog.remove(); banner.remove(); },
  };
}

export function retryStartup<T>(load: () => Promise<T>, failed: () => void): Promise<T> {
  return new Promise(resolve => {
    let busy = false;
    let update = false;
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
        update = error instanceof Error && error.name === "UpdateRequired";
        prompt.show(update ? "版本更新" : "游戏加载失败", (error as Error).message, update ? "刷新游戏" : "重试");
      }
    };
    const prompt = mountNetworkPrompt(() => { if (update) location.reload(); else void tryLoad(); });
    void tryLoad();
  });
}

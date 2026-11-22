import { MAX_CHAT_CHARS, chatKey, playerKey } from "./shared/social";
import type { ChatLine, ChatTarget, FriendAction, PublicChannel, SocialPlayer, SocialSession } from "./shared/social";
import { socialStyle } from "./socialstyle";

export type SocialPage = "friends" | "chat";
type RosterTab = "list" | "requests" | "search" | "blocked";
type ChatTab = PublicChannel | "private";

interface PanelOptions {
  connect(): Promise<void>;
  announce(text: string): void;
  showLaunch(): boolean;
}

const clock = new Intl.DateTimeFormat("zh-CN", { hour: "2-digit", minute: "2-digit", hour12: false });
const countText = (n: number) => n > 99 ? "99+" : String(n);

function element<K extends keyof HTMLElementTagNameMap>(tag: K, className = "", text = ""): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  e.className = className;
  e.textContent = text;
  return e;
}

function button(text: string, click: () => void, disabled = false): HTMLButtonElement {
  const b = element("button", "", text);
  b.type = "button";
  b.disabled = disabled;
  b.addEventListener("click", click);
  return b;
}

const setBadge = (owner: HTMLElement, n: number) => {
  const badge = owner.querySelector<HTMLElement>(".badge")!;
  badge.hidden = !n;
  badge.textContent = n ? countText(n) : "";
};

export function mountSocialPanel(social: SocialSession, options: PanelOptions) {
  const root = element("div", "round-social");
  root.innerHTML = `
    <div class="social-launch" hidden>
      <button type="button" data-launch="friends" aria-haspopup="dialog">好友<span class="badge" hidden></span></button>
      <button type="button" data-launch="chat" aria-haspopup="dialog">聊天<span class="badge" hidden></span></button>
    </div>
    <span class="sr-only" role="status"></span>
    <dialog aria-label="好友和聊天">
      <header class="social-header">
        <nav aria-label="好友和聊天">
          <button type="button" data-page="friends">好友<span class="badge" hidden></span></button>
          <button type="button" data-page="chat">聊天<span class="badge" hidden></span></button>
        </nav>
        <button type="button" class="close">关闭</button>
      </header>
      <section class="social-view social-friends" aria-label="好友管理">
        <nav class="social-tabs" aria-label="好友列表">
          <button type="button" data-roster="list">好友列表<span class="badge" hidden></span></button>
          <button type="button" data-roster="requests">申请<span class="badge" hidden></span></button>
          <button type="button" data-roster="search">搜索</button>
          <button type="button" data-roster="blocked">黑名单</button>
        </nav>
        <div class="social-summary"><span></span><button type="button" class="refresh">刷新</button></div>
        <form class="social-search" hidden>
          <input type="search" aria-label="角色名" placeholder="输入角色名" maxlength="24" required>
          <button type="submit" class="primary">搜索</button>
        </form>
        <div class="social-scroll roster" tabindex="0" role="region" aria-label="玩家列表"></div>
      </section>
      <section class="social-view social-chat" aria-label="聊天频道" hidden>
        <nav class="social-tabs" aria-label="频道">
          <button type="button" data-chat="1">世界<span class="badge" hidden></span></button>
          <button type="button" data-chat="private">私聊<span class="badge" hidden></span></button>
          <button type="button" data-chat="4">公会<span class="badge" hidden></span></button>
        </nav>
        <div class="chat-context" hidden></div>
        <div class="social-scroll thread" tabindex="0" role="region" aria-label="聊天记录"></div>
        <form class="compose" hidden>
          <input type="text" aria-label="文字消息" maxlength="200" enterkeyhint="send" autocomplete="off" required>
          <span class="social-count" aria-hidden="true"></span>
          <button type="submit" class="primary">发送</button>
        </form>
      </section>
      <div class="social-confirm" role="group" aria-label="确认操作" hidden>
        <span></span><button type="button" class="cancel">取消</button><button type="button" class="primary confirm"></button>
      </div>
      <p class="social-status" role="status"></p>
    </dialog>`;
  root.append(element("style", "", socialStyle));
  document.body.append(root);

  const get = <T extends HTMLElement>(selector: string) => root.querySelector<T>(selector)!;
  const dialog = get<HTMLDialogElement>("dialog");
  const close = get<HTMLButtonElement>(".close");
  const launch = get(".social-launch");
  const announcement = get(".sr-only");
  const roster = get(".roster");
  const summary = get(".social-summary");
  const refresh = get<HTMLButtonElement>(".refresh");
  const searchForm = get<HTMLFormElement>(".social-search");
  const searchInput = get<HTMLInputElement>(".social-search input");
  const searchButton = get<HTMLButtonElement>(".social-search button");
  const thread = get(".thread");
  const context = get(".chat-context");
  const composer = get<HTMLFormElement>(".compose");
  const input = get<HTMLInputElement>(".compose input");
  const send = get<HTMLButtonElement>(".compose button");
  const confirmation = get(".social-confirm");
  const confirmButton = get<HTMLButtonElement>(".confirm");
  const cancel = get<HTMLButtonElement>(".cancel");
  const status = get(".social-status");

  let page: SocialPage = "friends";
  let rosterTab: RosterTab = "list";
  let chatTab: ChatTab = 1;
  let peer: SocialPlayer | null = null;
  let menuKey = "";
  let pendingConfirm: { action: "remove" | "block"; player: SocialPlayer; button: HTMLButtonElement } | null = null;
  let pendingRoster = false, pendingSearch = false, pendingAction = false, sending = false;
  let results: SocialPlayer[] | null = null;
  let query = "";
  let revision = 0;
  let disposed = false;
  let lastNoticeAt = 0;
  let threadView: { key: number | string; lines: readonly ChatLine[] } | null = null;
  let contextKey = "";
  let inputKey: number | string | null = null;
  const drafts = new Map<number | string, string>();
  const loadingHistory = new Set<PublicChannel>();

  const sayStatus = (text: string, error = false) => {
    status.textContent = text;
    status.dataset.error = String(error);
  };
  const errorText = (error: unknown, fallback: string) => {
    const message = error instanceof Error ? error.message : "";
    return !message || /^(no answer|answer \d+|not connected)/.test(message) ? fallback : message;
  };
  const target = (): ChatTarget | null => {
    if (chatTab === 1) return 1;
    if (chatTab === 4) return social.guildId ? 4 : null;
    return peer && !social.blocked.has(playerKey(peer)) ? peer : null;
  };
  const readCurrent = () => social.read(dialog.open && page === "chat" ? target() : null);
  const badgeTotal = () => social.unread(1) + social.unread(4) + social.unreadPrivate;
  const updateBadges = () => {
    for (const kind of ["friends", "chat"]) {
      const n = kind === "friends" ? social.requests.size + social.pendingGifts : badgeTotal();
      setBadge(get(`[data-launch="${kind}"]`), n);
      const tab = get(`[data-page="${kind}"]`);
      tab.setAttribute("aria-pressed", String(kind === page));
      setBadge(tab, n);
    }
    setBadge(get('[data-roster="list"]'), social.pendingGifts);
    setBadge(get('[data-roster="requests"]'), social.requests.size);
    setBadge(get('[data-chat="1"]'), social.unread(1));
    setBadge(get('[data-chat="4"]'), social.unread(4));
    setBadge(get('[data-chat="private"]'), social.unreadPrivate);
  };
  const selectTabs = (kind: "roster" | "chat", selected: string) => {
    for (const b of root.querySelectorAll<HTMLButtonElement>(`[data-${kind}]`)) {
      b.setAttribute("aria-pressed", String(b.dataset[kind] === selected));
    }
  };

  const changeView = () => {
    revision++;
    sayStatus("");
    pendingConfirm = null;
    confirmation.hidden = true;
    readCurrent();
    render();
  };

  const ask = (action: "remove" | "block", player: SocialPlayer, trigger: HTMLButtonElement) => {
    pendingConfirm = { action, player, button: trigger };
    const block = action === "block";
    get(".social-confirm span").textContent = block
      ? `拉黑 ${player.name}？双方将无法私聊，你将屏蔽对方的频道消息。已有好友关系会解除。`
      : `删除好友 ${player.name}？双方的好友关系将解除。`;
    confirmButton.textContent = block ? "拉黑" : "删除";
    confirmation.hidden = false;
    cancel.focus({ preventScroll: true });
  };

  function renderRoster() {
    selectTabs("roster", rosterTab);
    summary.hidden = rosterTab === "search";
    refresh.disabled = pendingRoster || pendingAction;
    searchForm.hidden = rosterTab !== "search";
    searchButton.disabled = pendingSearch;
    summary.querySelector("span")!.textContent = pendingRoster ? "正在刷新…"
      : rosterTab === "list" ? `友情点 ${social.points} · 可赠 ${social.giftsLeft} · 已领 ${social.giftsDrawn}/${social.giftDrawLimit}` : "";
    const players = rosterTab === "list" ? Array.from(social.friends.values()).sort((a, b) => Number(b.online) - Number(a.online))
      : rosterTab === "requests" ? Array.from(social.requests.values())
      : rosterTab === "blocked" ? Array.from(social.blocked.values()) : results ?? [];
    // Preserve keyboard focus on a row action when a live update redraws its row.
    const focused = roster.contains(document.activeElement) ? (document.activeElement as HTMLElement).dataset.focus : undefined;
    let restoreFocus: HTMLButtonElement | undefined;
    roster.replaceChildren();
    if (!players.length) {
      const empty = {
        list: "暂无好友，可搜索角色名添加。", requests: "暂无好友申请", blocked: "黑名单为空",
        search: pendingSearch ? "正在搜索…" : results ? `没有找到与「${query}」匹配的玩家` : "输入角色名后搜索，支持部分匹配。",
      };
      roster.append(element("p", "empty", pendingRoster && rosterTab !== "search" ? "正在刷新…" : empty[rosterTab]));
      return;
    }
    for (const player of players) {
      const key = playerKey(player);
      const friend = social.friends.get(key);
      const row = element("article", "person-row");
      const head = element("div", "person-head");
      const identity = element("div");
      const meta = player.level ? `Lv.${player.level}` : "";
      identity.append(element("div", "person-name", player.name),
        element("div", "person-meta", rosterTab === "list" ? `${meta} · ${friend?.online ? "在线" : "离线"}` : meta));
      const actions = element("div", "social-actions");
      const extra = element("div", "social-actions social-extra");
      const actionButton = (label: string, fn: (b: HTMLButtonElement) => void, disabled = false, parent = actions) => {
        const b = button(label, () => fn(b), pendingAction || disabled);
        b.dataset.focus = `${key}:${label}`;
        if (b.dataset.focus === focused) restoreFocus = b;
        parent.append(b);
      };
      if (rosterTab === "list" && friend) {
        actionButton("私聊", () => openPeer(player));
        if (friend.hasGift) actionButton("领取", () => { void act("claim", player); });
        actionButton(friend.sentGift ? "已赠" : "赠送", () => { void act("gift", player); }, friend.sentGift || social.giftsLeft <= 0);
        actionButton("管理", () => { menuKey = menuKey === key ? "" : key; renderRoster(); });
        if (menuKey === key) {
          actionButton("删除", b => ask("remove", player, b), false, extra);
          actionButton("拉黑", b => ask("block", player, b), false, extra);
        }
      } else if (rosterTab === "requests") {
        actionButton("接受", () => { void act("accept", player); });
        actionButton("拒绝", () => { void act("decline", player); });
      } else if (rosterTab === "blocked") {
        actionButton("解除拉黑", () => { void act("unblock", player); });
      } else if (social.blocked.has(key)) {
        actions.append(element("span", "person-meta", "已拉黑"));
      } else if (friend) {
        actionButton("私聊", () => openPeer(player));
      } else {
        actionButton("申请好友", () => { void act("apply", player); });
        actionButton("拉黑", b => ask("block", player, b));
      }
      head.append(identity, actions);
      row.append(head);
      if (extra.childElementCount) row.append(extra);
      roster.append(row);
    }
    restoreFocus?.focus({ preventScroll: true });
  }

  function renderConversations() {
    const focused = thread.contains(document.activeElement) ? (document.activeElement as HTMLElement).dataset.focus : undefined;
    const recent = Array.from(social.privateChats.values()).reverse();
    const known = new Set(recent.map(chat => playerKey(chat.player)));
    for (const friend of Array.from(social.friends.values())) {
      if (!known.has(playerKey(friend))) recent.push({ player: friend, lines: [], unread: 0 });
    }
    thread.replaceChildren();
    if (!recent.length) thread.append(element("p", "empty", "暂无私聊。可在好友列表或频道中选择玩家。"));
    for (const chat of recent) {
      const row = element("div", "person-row");
      const entry = button("", () => openPeer(chat.player));
      entry.className = "conversation";
      entry.dataset.focus = playerKey(chat.player);
      const title = element("span", "person-name", chat.player.name);
      title.append(element("span", "badge"));
      const last = chat.lines[chat.lines.length - 1];
      entry.append(title, element("span", "person-meta", last ? `${last.mine ? "我：" : ""}${last.text}` : "开始私聊"));
      setBadge(entry, chat.unread);
      row.append(entry);
      thread.append(row);
      if (focused === entry.dataset.focus) entry.focus({ preventScroll: true });
    }
  }

  function renderChat() {
    selectTabs("chat", String(chatTab));
    const selected = target();
    const key = selected === null ? null : chatKey(selected);
    if (key !== inputKey) {
      inputKey = key;
      input.value = key === null ? "" : drafts.get(key) ?? "";
    }
    const privatePlayer = selected !== null && typeof selected !== "number" ? selected : null;
    const nextContextKey = privatePlayer ? playerKey(privatePlayer) : selected === 4 ? `guild:${social.guildId}:${social.guildName}` : "";
    if (nextContextKey !== contextKey) {
      contextKey = nextContextKey;
      context.hidden = !contextKey;
      context.replaceChildren();
      if (privatePlayer) {
        const block = button("拉黑", () => ask("block", privatePlayer, block));
        block.className = "block-peer";
        context.append(button("返回会话", () => { peer = null; changeView(); }), element("strong", "", privatePlayer.name), block);
      } else if (selected === 4) {
        context.append(element("strong", "", social.guildName || "公会频道"));
      }
    }
    if (privatePlayer) context.querySelector<HTMLButtonElement>(".block-peer")!.disabled = pendingAction;
    composer.hidden = selected === null;
    input.placeholder = privatePlayer ? `发给 ${privatePlayer.name}` : selected === 4 ? "发到公会" : "发到世界";
    updateComposer();
    if (selected === null) {
      if (threadView) thread.scrollTop = 0;
      threadView = null;
      if (chatTab === "private") renderConversations();
      else thread.replaceChildren(element("p", "empty", "加入公会后可在此聊天。"));
      return;
    }
    const lines = social.lines(selected);
    const changedTarget = threadView?.key !== key;
    if (!changedTarget && threadView?.lines === lines) return;
    const atEnd = thread.scrollHeight - thread.scrollTop - thread.clientHeight < 28;
    const scrollTop = thread.scrollTop;
    threadView = { key: key!, lines };
    thread.replaceChildren();
    if (!lines.length) thread.append(element("p", "empty", typeof selected === "number" && loadingHistory.has(selected) ? "正在加载聊天记录…" : "还没有消息"));
    for (const line of lines) {
      const row = element("article", line.mine ? "chat-line mine" : "chat-line");
      const name = line.mine ? element("span", "", "我") :
        privatePlayer ? element("span", "", line.player.name) : button(line.player.name, () => openPeer(line.player));
      if (name instanceof HTMLButtonElement) name.setAttribute("aria-label", `与 ${line.player.name} 私聊`);
      const time = element("time", "", line.tick > 0 ? clock.format(line.tick * 1000) : "");
      row.append(name, time, element("p", "", line.text));
      thread.append(row);
    }
    thread.scrollTop = changedTarget || atEnd ? thread.scrollHeight : scrollTop;
  }

  function render() {
    updateBadges();
    if (!dialog.open) return;
    get(".social-friends").hidden = page !== "friends";
    get(".social-chat").hidden = page !== "chat";
    if (page === "friends") renderRoster();
    else renderChat();
  }

  async function refreshRoster() {
    if (pendingRoster) return;
    const view = revision;
    pendingRoster = true;
    render();
    try {
      await options.connect();
      await social.refreshFriends();
    } catch (error) {
      if (revision === view) sayStatus(errorText(error, "好友列表刷新失败，请重试。"), true);
    } finally {
      pendingRoster = false;
      render();
    }
  }

  async function loadHistory() {
    const selected = target();
    if ((selected !== 1 && selected !== 4) || loadingHistory.has(selected)) return;
    const view = revision;
    const requestedGuild = social.guildId;
    loadingHistory.add(selected);
    if (!social.lines(selected).length) threadView = null;
    render();
    try {
      await options.connect();
      await social.history(selected);
    } catch (error) {
      if (view === revision) sayStatus(errorText(error, "聊天记录加载失败，请再点一次频道。"), true);
    } finally {
      loadingHistory.delete(selected);
      if (target() === selected && !social.lines(selected).length) threadView = null;
      render();
      if (dialog.open && page === "chat" && selected === 4 && target() === 4 && social.guildId !== requestedGuild) void loadHistory();
    }
  }

  async function act(action: FriendAction, player: SocialPlayer) {
    if (pendingAction) return;
    const view = revision;
    pendingAction = true;
    sayStatus("");
    render();
    try {
      await options.connect();
      const message = await social.changeFriend(action, player);
      if (action === "block" && peer && playerKey(peer) === playerKey(player)) {
        drafts.delete(playerKey(player));
        peer = null;
        readCurrent();
      }
      if (view === revision) sayStatus(message);
    } catch (error) {
      if (view === revision) sayStatus(errorText(error, "未收到操作确认，请刷新好友列表后再试。"), true);
    } finally {
      pendingAction = false;
      render();
    }
  }

  function open(next: SocialPage) {
    if (disposed) return;
    page = next;
    if (!dialog.open) {
      dialog.showModal();
      close.focus({ preventScroll: true });
    }
    changeView();
    if (page === "friends") void refreshRoster();
    else void loadHistory();
  }

  function openPeer(player: SocialPlayer) {
    peer = player;
    chatTab = "private";
    open("chat");
  }

  function updateComposer() {
    const count = Array.from(input.value.trim()).length;
    get(".social-count").textContent = count >= MAX_CHAT_CHARS - 10 ? `${count}/${MAX_CHAT_CHARS}` : "";
    send.disabled = sending || count === 0 || count > MAX_CHAT_CHARS;
    send.textContent = sending ? "发送中…" : "发送";
  }

  const trackDraft = () => {
    if (inputKey !== null) {
      if (input.value) drafts.set(inputKey, input.value);
      else drafts.delete(inputKey);
    }
    updateComposer();
  };
  input.addEventListener("input", trackDraft);
  composer.addEventListener("submit", async event => {
    event.preventDefault();
    const selected = target();
    if (selected === null || sending) return;
    const value = input.value;
    const key = chatKey(selected);
    const view = revision;
    sayStatus("");
    sending = true;
    updateComposer();
    try {
      await options.connect();
      await social.say(selected, value);
      if (drafts.get(key) === value) drafts.delete(key);
      if (inputKey === key && input.value === value) input.value = "";
    } catch (error) {
      if (view === revision) sayStatus(errorText(error, "未收到发送确认，已保留输入。"), true);
    } finally {
      sending = false;
      updateComposer();
    }
  });

  searchForm.addEventListener("submit", async event => {
    event.preventDefault();
    if (pendingSearch) return;
    const view = revision;
    query = searchInput.value.trim();
    results = null;
    pendingSearch = true;
    sayStatus("");
    render();
    try {
      await options.connect();
      results = await social.search(query);
    } catch (error) {
      if (view === revision) sayStatus(errorText(error, "搜索失败，请重试。"), true);
    } finally {
      pendingSearch = false;
      render();
    }
  });

  for (const kind of ["friends", "chat"] as const) {
    for (const attribute of ["launch", "page"]) get(`[data-${attribute}="${kind}"]`).addEventListener("click", () => open(kind));
  }
  for (const tab of ["list", "requests", "search", "blocked"] as const) {
    get(`[data-roster="${tab}"]`).addEventListener("click", () => {
      rosterTab = tab;
      menuKey = "";
      roster.scrollTop = 0;
      changeView();
    });
  }
  for (const tab of [1, "private", 4] as const) {
    get(`[data-chat="${tab}"]`).addEventListener("click", () => {
      chatTab = tab;
      if (tab === "private") peer = null;
      changeView();
      void loadHistory();
    });
  }
  refresh.addEventListener("click", () => { void refreshRoster(); });
  cancel.addEventListener("click", () => {
    const trigger = pendingConfirm?.button;
    pendingConfirm = null;
    confirmation.hidden = true;
    (trigger?.isConnected ? trigger : close).focus({ preventScroll: true });
  });
  confirmButton.addEventListener("click", () => {
    const pending = pendingConfirm;
    pendingConfirm = null;
    confirmation.hidden = true;
    if (pending) void act(pending.action, pending.player);
  });
  close.addEventListener("click", () => dialog.close());
  dialog.addEventListener("close", () => {
    if (!dialog.open) changeView();
  });

  const viewport = window.visualViewport;
  const fit = () => {
    root.style.setProperty("--viewport-height", `${viewport?.height ?? window.innerHeight}px`);
    root.style.setProperty("--viewport-top", `${viewport?.offsetTop ?? 0}px`);
  };
  viewport?.addEventListener("resize", fit);
  viewport?.addEventListener("scroll", fit);
  window.addEventListener("resize", fit);
  fit();
  for (const name of ["pointerdown", "pointerup", "touchstart", "touchmove", "touchend", "keydown", "keyup", "click", "wheel"]) {
    root.addEventListener(name, event => event.stopPropagation());
  }

  let guild = social.guildId;
  const unlisten = social.follow((change, notice) => {
    if (notice) {
      announcement.textContent = notice;
      if (!dialog.open && Date.now() - lastNoticeAt > 1600) {
        lastNoticeAt = Date.now();
        options.announce(notice);
      }
    }
    if (change === "role" && guild !== social.guildId) {
      guild = social.guildId;
      readCurrent();
      if (dialog.open && page === "chat" && chatTab === 4) void loadHistory();
    }
    if (dialog.open && (change !== "chat" || page === "chat")) render();
    else updateBadges();
  });
  const showLaunch = () => { launch.hidden = !options.showLaunch(); };
  const timer = setInterval(showLaunch, 250);
  showLaunch();
  updateBadges();

  return { open, dispose() {
    disposed = true;
    unlisten();
    clearInterval(timer);
    viewport?.removeEventListener("resize", fit);
    viewport?.removeEventListener("scroll", fit);
    window.removeEventListener("resize", fit);
    social.read(null);
    if (dialog.open) dialog.close();
    root.remove();
  } };
}

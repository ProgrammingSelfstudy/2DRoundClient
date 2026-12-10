import { Node } from "cc";
import { attempt, type App } from "./app";
import type { MainPage } from "./mainpage";
import { buildFriendSearch, buildFriends, type FriendTab } from "./socialfriends";
import { buildCityChatBubble, buildSocialChat } from "./socialpanel";
import { preference, watchPreferences } from "./profileprefs";
import { buildSocialConfirm, buildSocialProfile } from "./socialprofile";
import { playerKey, type ChatTarget, type FriendAction, type PublicChannel, type SocialPlayer, type SocialSession } from "./shared/social";

export function socialFeature(app: App, main: MainPage, social: SocialSession, showFriends: (on: boolean) => void) {
  const { windows, toast } = app;
  let navigation = 0, changing = false, inspecting = false;
  let bubble: Awaited<ReturnType<typeof buildCityChatBubble>> | undefined;
  const historyRequests = new Set<PublicChannel>();
  const notice = (text: string) => toast(text);
  const connected = async <T>(action: () => Promise<T>) => {
    await app.ensureConnected();
    return action();
  };

  async function result(action: () => Promise<unknown>): Promise<boolean> {
    try { await connected(action); return true; }
    catch (err) {
      app.log.record("actionFailed");
      toast((err as Error).message);
      return false;
    }
  }

  async function change(action: FriendAction, player: SocialPlayer) {
    if (action === "remove") {
      confirm("好友删除后，将清空聊天记录，是否删除好友？", "删除", () => { void mutate(() => social.changeFriend(action, player)); });
      return false;
    }
    return mutate(() => social.changeFriend(action, player));
  }

  async function mutate(action: () => Promise<string>) {
    if (changing) return false;
    changing = true;
    try { return await result(async () => toast(await action())); }
    finally { changing = false; }
  }

  function history(channel: PublicChannel) {
    if (historyRequests.has(channel)) return;
    historyRequests.add(channel);
    void result(() => social.history(channel)).finally(() => historyRequests.delete(channel));
  }

  const chat = windows.define("popup", parent => buildSocialChat(parent, social, {
    close,
    history,
    send: (who, text) => result(() => social.say(who, text)),
    profile: openProfile,
    friends: () => openFriends(),
    dismiss: (_player, dismiss) => confirm("是否从列表中删除该联系人？", "删除", dismiss),
    notice,
  }), w => { w.close(); updateBadges(); });
  const friends = windows.define("full", parent => buildFriends(parent, social, {
    close,
    search: openSearch,
    profile: openProfile,
    chat: openChat,
    change,
    giftBatch: claim => { void mutate(() => social.giftBatch(claim)); },
    notice,
  }), w => {
    if (w.root.active) { w.close(); showFriends(false); }
  });
  const search = windows.define("popup", parent => buildFriendSearch(parent, social, {
    close: () => { navigation++; search.hide(); },
    find: name => connected(() => name === undefined ? social.recommend() : social.search(name)),
    profile: openProfile,
    chat: openChat,
    change,
    notice,
  }), w => w.close());
  const profile = windows.define("popup", parent => buildSocialProfile(parent, social, {
    close: () => { navigation++; profile.hide(); },
    friend: player => {
      if (social.friends.has(playerKey(player))) openChat(player);
      else {
        const version = navigation;
        void mutate(() => social.changeFriend("apply", player)).then(sent => {
          if (sent && version === navigation) profile.hide();
        });
      }
    },
    blacklist: player => {
      if (social.blocked.has(playerKey(player))) { openFriends("blocked"); return; }
      confirm(`被列入黑名单后将无法接收到该玩家发出的消息\n是否确认将${player.name}列入黑名单？\n（若为好友则会把该玩家从好友列表里删除）`, "确定", () => {
        const version = navigation;
        void mutate(() => social.changeFriend("block", player)).then(blocked => {
          if (blocked && version === navigation) profile.hide();
        });
      });
    },
  }), w => w.close());
  const alert = windows.define("popup", buildSocialConfirm, w => w.close());

  function close() {
    navigation++;
    alert.hide();
    profile.hide();
    search.hide();
    chat.hide();
    friends.hide();
  }

  const current = (version: number) => version === navigation && main.root.isValid;

  function openFriends(tab: FriendTab = "friends") {
    close();
    const version = navigation;
    attempt(app, async () => {
      const page = await friends.front();
      if (!current(version)) return;
      showFriends(true);
      page.open(tab);
      void result(() => social.refreshFriends());
    });
  }

  function openChat(target: ChatTarget = 1) {
    if (typeof target === "object" && social.blocked.has(playerKey(target))) { toast("请先将该玩家移出黑名单"); return; }
    close();
    const version = navigation;
    attempt(app, async () => {
      const page = await chat.front();
      if (!current(version)) return;
      page.open(target);
      updateBadges();
    });
  }

  function openSearch() {
    const version = ++navigation;
    attempt(app, async () => {
      const page = await search.front();
      if (current(version)) page.open();
    });
  }

  function openProfile(player: SocialPlayer) {
    if (inspecting || social.role && playerKey(social.role) === playerKey(player)) return;
    const version = ++navigation;
    inspecting = true;
    void result(async () => {
      const [page, data] = await Promise.all([profile.front(), social.profile(player)]);
      if (current(version)) page.open(data);
    }).finally(() => { inspecting = false; });
  }

  function confirm(message: string, caption: string, action: () => void) {
    const version = ++navigation;
    attempt(app, async () => {
      const page = await alert.front();
      if (current(version)) page.open(message, caption, action);
    });
  }

  function updateBadges() {
    main.icons.setFriendAttention(social.pendingGifts + social.requests.size);
    if (!bubble) return;
    bubble.root.active = !chat.ready()?.root.active;
    bubble.count((preference("chat_red_open") ? social.unread(1) : 0) + social.unread(4) + social.unreadPrivate);
  }

  const unfollow = social.follow((change, text) => {
    updateBadges();
    const openChatView = chat.ready();
    openChatView?.render();
    if (change === "role") openChatView?.refreshHistory();
    if (change !== "chat") {
      if (friends.ready()?.root.activeInHierarchy) friends.ready()!.render();
      if (search.ready()?.root.activeInHierarchy) search.ready()!.render();
      if (profile.ready()?.root.activeInHierarchy) profile.ready()!.render();
    }
    if (text && !chat.ready()?.root.activeInHierarchy) toast(text);
  });
  // The other realm writes to the shared friend list through its own gateway.
  const friendRefresh = setInterval(() => {
    if (!document.hidden && friends.ready()?.root.activeInHierarchy) void social.refreshFriends().catch(() => {});
  }, 5000);
  main.root.once(Node.EventType.NODE_DESTROYED, () => clearInterval(friendRefresh));
  main.root.once(Node.EventType.NODE_DESTROYED, unfollow);
  main.root.once(Node.EventType.NODE_DESTROYED, watchPreferences(updateBadges));
  attempt(app, async () => {
    bubble = await buildCityChatBubble(main.icons.root, () => openChat());
    updateBadges();
  });
  return {
    close,
    open(entry: "chat" | "friends") { if (entry === "chat") openChat(); else openFriends(); },
  };
}

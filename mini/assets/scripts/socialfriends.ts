import { Color, Label, Node, Sprite, view } from "cc";
import { spriteFrame } from "./cdn";
import { H, W } from "./design";
import { COMMON, inventoryWindow, loadInventoryLayout, picture, place, sizeOf, touch } from "./inventorydialog";
import { blockInput, buildLayout, type LNode } from "./ui";
import {
  art, at, EMPTY_MARK, FRIEND, FRIEND_INK, outline, playerHead, socialButton, socialInput, socialScroll,
  TAB_OUTLINE, TAB_YELLOW, textAt,
} from "./socialstyle";
import { MAX_SEARCH_CHARS, playerKey, type FriendAction, type SocialFriend, type SocialPlayer, type SocialSession } from "./shared/social";

const TABS = [
  ["friends", "我的好友", "firend_list_panel", 624, "暂无好友"],
  ["gifts", "领取礼物", "friend_award_panel", 684, "暂无好友赠送"],
  ["requests", "申请列表", "friend_apply_panel", 734, "暂无好友申请"],
  ["blocked", "黑名单", "friend_black_panel", 734, "黑名单列表为空"],
] as const;
export type FriendTab = (typeof TABS)[number][0];
type RowKind = FriendTab | "search";
type FriendRows = {
  profile(player: SocialPlayer): void;
  chat(player: SocialPlayer): void;
  change(action: FriendAction, player: SocialPlayer): Promise<boolean>;
};

const label = (node: Node) => node.getComponent(Label)!;
const title = (node: Node, name: string, value: string) => { label(node.getChildByName(name)!).string = value; };
const friendButton = (node: Node, value: string, tap: () => void) => {
  const text = label(node.getChildByName("text")!);
  text.string = value;
  outline(text, new Color(41, 74, 21));
  touch(node, tap);
  return text;
};

function seen(player: SocialPlayer) {
  if (player.online === undefined) return "";
  if (player.online) return "在线";
  const seconds = player.lastSeen ? Math.max(0, Date.now() / 1000 - player.lastSeen) : 259200;
  const days = Math.floor(seconds / 86400);
  if (days >= 3) return "3天以上";
  return days ? `${days}天前` : `${Math.max(1, Math.ceil(seconds / 3600))}小时前`;
}

function friendRows(viewport: Node, tree: LNode, actions: FriendRows, startX: number, stride: number, onError: (text: string) => void, social: SocialSession) {
  const scroll = socialScroll(viewport);
  const [width] = tree.size!;
  let current: Node | undefined, last = "", renderVersion = 0;
  const awaiting = new Set<string>();

  async function makeRow(parent: Node, player: SocialPlayer, index: number, kind: RowKind, deleting: boolean) {
    const { root, byName } = await buildLayout(tree, parent, { panelImages: true });
    const key = playerKey(player);
    root.name = `friend_row_${key}`;
    root.setPosition(startX, -(index + 1) * stride, 0);
    const panel = byName.get("main_panel")!;
    const head = await playerHead(panel, "friend_avatar", 70, 57, 1, [0, 67]);
    head.show(player);
    const rowTap = (n: Node, tap: () => void) => touch(n, () => { if (scroll.moved() < 12) tap(); });
    const crossRealm = Boolean(social.role && player.srvId !== social.role.srvId);
    if (!crossRealm) rowTap(head.holder, () => actions.profile(player));
    outline(textAt(panel, "friend_name", player.name, 145, 70, 240, 31, 24, Color.WHITE, 0, 0), new Color(70, 47, 1));
    const info = crossRealm ? `跨服 · ${player.srvId}` : player.power === undefined ? "" : `战力：${player.power}`;
    textAt(panel, "friend_power", info, 145, 20, crossRealm ? 255 : 182, 30, 24, FRIEND_INK, 0, 0);
    if (!crossRealm) textAt(panel, "friend_online", seen(player), 330, 20, 94, 30, 24, new Color(0, 143, 0), 0, 0);
    const button = async (name: string, title: string, x: number, y: number, w: number, tap: () => void) => {
      const n = await socialButton(panel, name, title, "common_1027", x, y, w, 53);
      rowTap(n, tap);
      return n;
    };
    const change = (action: FriendAction) => () => { void actions.change(action, player); };
    if (kind === "friends" && deleting) {
      await button("remove_friend", "删除好友", 525, 55, 127, change("remove"));
    } else if (kind === "friends" || kind === "gifts") {
      const friend = player as SocialFriend;
      const gift = await art(panel, kind === "friends" ? "gift_friend" : "claim_gift", FRIEND,
        kind === "friends" ? "friend_5" : "friend_2", 460, kind === "friends" ? 55 : 57);
      const giftSprite = gift.getComponent(Sprite)!;
      if (kind === "friends" && friend.sentGift) giftSprite.grayscale = true;
      else rowTap(gift, change(kind === "friends" ? "gift" : "claim"));
      if (kind === "friends") {
        if (!crossRealm) await button("private_chat", "私聊", 550, 55, 96, () => actions.chat(player));
      } else {
        const reply = await button("gift_back", "回礼", 550, 57, 96, () => { if (!friend.sentGift) void actions.change("gift", player); });
        reply.getComponent(Sprite)!.grayscale = friend.sentGift;
      }
    } else if (kind === "requests") {
      await Promise.all([
        button("decline_friend", "拒绝", 435, 55, 96, change("decline")),
        button("accept_friend", "接受", 545, 55, 96, change("accept")),
      ]);
    } else if (kind === "blocked") {
      await button("unblock_friend", "移除", 545, 57, 96, change("unblock"));
    } else {
      const add = await button("apply_friend", awaiting.has(key) ? "等待同意" : "加为好友", 537, 57, 127, () => {
        if (awaiting.has(key)) return;
        void actions.change("apply", player).then(sent => {
          if (!sent) return;
          awaiting.add(key);
          if (add.isValid) {
            add.getComponent(Sprite)!.grayscale = true;
            label(add.getChildByName("label")!).string = "等待同意";
          }
        });
      });
      add.getComponent(Sprite)!.grayscale = awaiting.has(key);
    }
  }

  return {
    render(players: SocialPlayer[], kind: RowKind, deleting = false, reset = false) {
      const signature = JSON.stringify([kind, deleting, players]);
      if (signature === last && !reset) return;
      last = signature;
      const version = ++renderVersion;
      // CSB rows have a lower-left origin. The scroll content starts at the viewport's upper-left.
      const next = at(scroll.content, "friend_rows", 0, 0, width, 0, 0, 1);
      next.active = false;
      void Promise.all(players.map((player, index) => makeRow(next, player, index, kind, deleting))).then(() => {
        if (!viewport.isValid || version !== renderVersion) { next.destroy(); return; }
        if (current) { current.active = false; current.destroy(); }
        current = next;
        scroll.resize(players.length * stride);
        if (reset) scroll.scrollTo(0);
        next.active = true;
      }).catch(err => {
        next.destroy();
        if (version === renderVersion && viewport.isValid) { last = ""; onError((err as Error).message); }
      });
    },
  };
}

interface FriendsActions extends FriendRows {
  close(): void;
  search(): void;
  giftBatch(claim: boolean): void;
  notice(text: string): void;
}

export async function buildFriends(parent: Node, social: SocialSession, actions: FriendsActions) {
  const [shell, rowTree, emptyFrame, background] = await Promise.all([
    loadInventoryLayout("common/common_window_tab"), loadInventoryLayout("friend/friend_item"),
    spriteFrame(EMPTY_MARK), spriteFrame("bg/bigbg_2.webp"),
  ]);
  const { root, byName } = await buildLayout(shell, parent, { panelImages: true });
  root.name = "social_friends";
  root.active = false;
  root.setPosition(-W / 2, -H / 2, 0);
  blockInput(root, W, H);
  const bg = byName.get("background")!;
  const sprite = bg.getComponent(Sprite) ?? bg.addComponent(Sprite);
  sprite.sizeMode = Sprite.SizeMode.CUSTOM;
  sprite.spriteFrame = background;
  const fit = () => {
    const scale = Math.max(1, view.getVisibleSize().height / H);
    bg.setScale(scale, scale, 1);
  };
  fit();
  view.on("design-resolution-changed", fit);
  root.once(Node.EventType.NODE_DESTROYED, () => view.off("design-resolution-changed", fit));
  label(byName.get("win_title")!).string = "好友";
  touch(byName.get("close_btn")!, actions.close);

  const container = byName.get("container")!;
  const panels = await Promise.all(TABS.map(async ([, , layout, height]) => {
    const pane = await buildLayout(await loadInventoryLayout(`friend/${layout}`), container, { panelImages: true });
    place(pane.root, (sizeOf(container).width - 720) / 2, 405 - 400);
    // FriendWindow puts the list on top of the subpanel paper, at (320, 784).
    const viewport = at(pane.root, "friend_viewport", 360, 779, 624, height, .5, 1);
    return { ...pane, list: friendRows(viewport, rowTree, actions, 6, 114, actions.notice, social) };
  }));
  const [friends, gifts, requests, blocked] = panels;
  const counts = [
    textAt(friends.byName.get("main_panel")!, "friend_count", "", 495, 100, 166, 32, 24, FRIEND_INK, 0, 0),
    textAt(gifts.byName.get("main_panel")!, "gift_count", "", 285, 27, 170, 32, 24, FRIEND_INK, 0, 0),
    textAt(requests.byName.get("main_panel")!, "request_count", "", 515, 12, 170, 32, 24, FRIEND_INK, 0, 0),
    textAt(blocked.byName.get("main_panel")!, "blocked_count", "", 670, 12, 180, 32, 24, FRIEND_INK, 1, 0),
  ];
  const friendPoint = label(friends.byName.get("cost_panel")!.getChildByName("num_label")!);
  const giftPoint = label(gifts.byName.get("cost_panel")!.getChildByName("num_label")!);
  const empty = at(container, "friend_empty", 315, 490, 200, 200);
  picture(empty, "empty_mark", 100, 100).spriteFrame = emptyFrame;
  const emptyText = textAt(empty, "empty_label", "", 100, 0, 280, 33, 26, new Color(100, 50, 35), .5, 0);

  let selected: FriendTab = "friends", deleting = false;
  const delText = friendButton(friends.byName.get("btn_del")!, "删除好友", () => { deleting = !deleting; render(); });
  friendButton(friends.byName.get("btn_add")!, "添加好友", actions.search);
  friendButton(friends.byName.get("btn_send")!, "一键赠送", () => actions.giftBatch(false));
  friendButton(gifts.byName.get("btn_send")!, "一键领取", () => actions.giftBatch(true));
  const tabs = TABS.map(([key, value], i) => {
    const node = byName.get(`tab_btn_${i + 1}`)!;
    title(node, "title", value);
    outline(label(node.getChildByName("title")!), TAB_OUTLINE);
    touch(node, () => select(key));
    return node;
  });

  function render(reset = false) {
    const all = Array.from(social.friends.values()).sort((a, b) => Number(b.online) - Number(a.online) || (b.lastSeen ?? 0) - (a.lastSeen ?? 0));
    const sets = [all, all.filter(friend => friend.hasGift), Array.from(social.requests.values()), Array.from(social.blocked.values())];
    friendPoint.string = giftPoint.string = String(social.points);
    counts[0].string = `好友数：${all.length}/100`;
    counts[1].string = `礼物数：${sets[1].length}`;
    counts[2].string = `申请数：${sets[2].length}/99`;
    counts[3].string = `黑名单数：${sets[3].length}/50`;
    delText.string = deleting ? "取消删除" : "删除好友";
    TABS.forEach(([key, , , , whenEmpty], index) => {
      const active = key === selected;
      const tab = tabs[index], pane = panels[index];
      tab.getChildByName("select_bg")!.active = active;
      const normal = tab.getChildByName("unselect_bg");
      if (normal) normal.active = !active;
      label(tab.getChildByName("title")!).color = active ? Color.WHITE : TAB_YELLOW;
      const count = index === 1 || index === 2 ? sets[index].length : 0;
      const red = tab.getChildByName("red_num")!;
      tab.getChildByName("tab_tips")!.active = red.active = count > 0;
      label(red).string = String(Math.min(99, count));
      pane.root.active = active;
      if (active) {
        empty.active = sets[index].length === 0;
        emptyText.string = whenEmpty;
        pane.list.render(sets[index], key, deleting, reset);
      }
    });
  }

  function select(key: FriendTab) {
    if (selected === key) return;
    selected = key;
    deleting = false;
    render(true);
  }

  return {
    root,
    open(key: FriendTab) { selected = key; deleting = false; root.active = true; render(true); },
    close() { root.active = false; },
    render,
  };
}

interface SearchActions extends FriendRows {
  close(): void;
  find(name?: string): Promise<SocialPlayer[]>;
  notice(text: string): void;
}

export async function buildFriendSearch(parent: Node, social: SocialSession, actions: SearchActions) {
  const search = await inventoryWindow(parent, "common/common_window_2", actions.close);
  search.root.name = "social_friend_search";
  search.root.active = false;
  label(search.byName.get("win_title")!).string = "添加好友";
  const [tree, rowTree, emptyFrame] = await Promise.all([
    loadInventoryLayout("friend/friend_find_panel"), loadInventoryLayout("friend/friend_item"), spriteFrame(EMPTY_MARK),
  ]);
  const container = search.byName.get("container")!;
  const pane = await buildLayout(tree, container, { panelImages: true });
  const main = pane.byName.get("main_panel")!;
  const field = await socialInput(main, "friend_search_input", "请输入玩家姓名", COMMON, "common_1021",
    25 + 453 / 2, 730 + 26, 453, 52, 24, MAX_SEARCH_CHARS * 2);
  const status = label(pane.byName.get("recommend_label")!);
  const viewport = at(main, "friend_search_viewport", 322, 98, 620, 570, .5, 0);
  const rows = friendRows(viewport, rowTree, actions, 5, 120, actions.notice, social);
  const empty = at(container, "friend_search_empty", 335, 370, 200, 200);
  picture(empty, "empty_mark", 100, 100).spriteFrame = emptyFrame;
  textAt(empty, "empty_label", "未搜索到玩家", 100, -10, 255, 30, 24, TAB_YELLOW, .5, 0);
  const total = textAt(main, "friend_count", "", 89, 28, 180, 32, 24, FRIEND_INK, 0, 0);
  let revision = 0;
  let players: SocialPlayer[] = [];
  let ready = false;
  function render(reset = false) {
    total.string = `好友数：${social.friends.size}/100`;
    const shown = players.filter(player => {
      const key = playerKey(player);
      return !social.friends.has(key) && !social.blocked.has(key);
    });
    empty.active = ready && shown.length === 0;
    rows.render(shown, "search", false, reset);
  }
  async function find(name?: string) {
    const next = ++revision;
    try {
      const found = await actions.find(name);
      if (next !== revision || !search.root.activeInHierarchy) return;
      players = found;
      ready = true;
      status.string = name === undefined ? "推荐好友" : "搜索结果";
      render(true);
    } catch (err) {
      if (next === revision && search.root.activeInHierarchy) actions.notice((err as Error).message);
    }
  }
  const submit = () => { void find(field.string); };
  friendButton(pane.byName.get("find_btn")!, "查找", submit);
  friendButton(pane.byName.get("flash_btn")!, "刷新", () => { void find(); });
  field.node.on("editing-return", submit);
  return {
    root: search.root,
    open() {
      search.root.active = true;
      field.string = "";
      players = [];
      ready = false;
      status.string = "推荐好友";
      render(true);
      void find();
    },
    close() { revision++; search.root.active = false; },
    render,
  };
}

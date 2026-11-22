import { BlockInputEvents, Color, HorizontalTextAlignment, Label, Node, RichText, Sprite, view } from "cc";
import { spriteFrame } from "./cdn";
import { W, H } from "./design";
import { COMMON, loadInventoryLayout, picture, place, sizeOf, touch } from "./inventorydialog";
import { buildLayout, solidSprite } from "./ui";
import {
  art, at, CHAT_INK, EMPTY_MARK, MAINUI, outline, playerHead, socialButton, socialInput, socialScroll,
  TAB_OUTLINE, TAB_YELLOW, textAt,
} from "./socialstyle";
import { chatKey, MAX_CHAT_CHARS, playerKey, type ChatLine, type ChatTarget, type PublicChannel, type SocialPlayer, type SocialSession } from "./shared/social";

type ChatTab = PublicChannel | "private" | "province" | "cross" | "system";
const CHANNELS: readonly [ChatTab, string][] = [
  ["province", "同省"], ["cross", "跨服"], [1, "世界"], [4, "公会"], ["private", "私聊"], ["system", "系统"],
];
const BOTTOM_HEIGHT = 108;
const TOP_HEIGHT = 97;
const EMPTY_INK = new Color(105, 55, 5);
const TEXT_ESCAPE = { "&": "&amp;", "<": "&lt;", ">": "&gt;" };
const label = (node: Node) => node.getComponent(Label)!;

interface ChatActions {
  close(): void;
  history(channel: PublicChannel): void;
  send(target: ChatTarget, text: string): Promise<boolean>;
  profile(player: SocialPlayer): void;
  friends(): void;
  dismiss(player: SocialPlayer, confirm: () => void): void;
  notice(text: string): void;
}

export async function buildCityChatBubble(parent: Node, open: () => void) {
  const bubble = at(parent, "city_chat_bubble", W - 45, BOTTOM_HEIGHT + 60 + 512, 44, 44);
  await art(bubble, "chat_main_icon", MAINUI, "mainui_chat_main_icon", 22, 22);
  const badge = await art(bubble, "chat_red_container", MAINUI, "mainui_1034", 44, 48);
  const countLabel = textAt(badge, "chat_red_num", "", 18, 14, 34, 26, 18, Color.WHITE);
  badge.active = false;
  let x = W - 45, y = BOTTOM_HEIGHT + 60 + 512, dragged = false;
  const fit = () => place(bubble, x, y - Math.max(0, (view.getVisibleSize().height - H) / 2));
  fit();
  view.on("design-resolution-changed", fit);
  bubble.once(Node.EventType.NODE_DESTROYED, () => view.off("design-resolution-changed", fit));
  bubble.on(Node.EventType.TOUCH_START, () => { dragged = false; });
  bubble.on(Node.EventType.TOUCH_MOVE, (event: {
    getUILocation(): { x: number; y: number }; getUIStartLocation(): { x: number; y: number }; getUIDelta(): { x: number; y: number };
  }) => {
    const now = event.getUILocation(), start = event.getUIStartLocation();
    dragged ||= Math.abs(now.x - start.x) > 30 || Math.abs(now.y - start.y) > 30;
    if (!dragged) return;
    const delta = event.getUIDelta();
    x = Math.min(W - 40, Math.max(40, x + delta.x));
    y = Math.min(view.getVisibleSize().height - TOP_HEIGHT - 60, Math.max(BOTTOM_HEIGHT + 60, y + delta.y));
    fit();
  });
  touch(bubble, () => { if (!dragged) open(); });
  return {
    root: bubble,
    count(count: number) { badge.active = count > 0; countLabel.string = String(Math.min(99, count)); },
  };
}

function messageList(viewport: Node, actions: ChatActions) {
  const scroll = socialScroll(viewport);
  const { width } = sizeOf(viewport);
  let previous: Node | undefined, last: readonly ChatLine[] | undefined, lastKey: number | string | undefined;
  let placeRows: (() => void) | undefined;
  let revision = 0, length = 0;
  const layoutRows = () => {
    if (!viewport.activeInHierarchy || !placeRows) return;
    placeRows();
    placeRows = undefined;
  };

  async function message(parent: Node, line: ChatLine, sender: SocialPlayer, showTime: boolean, index: number) {
    const row = at(parent, "chat_line", 0, 0, width, 0, 0, 1);
    const bodyNode = at(row, "chat_message", 0, 0, 0, 0, line.mine ? 1 : 0, .5);
    const body = bodyNode.addComponent(RichText);
    body.handleTouchEvent = false;
    body.fontSize = 22;
    body.lineHeight = 27;
    body.fontColor = CHAT_INK;
    body.maxWidth = 420;
    body.horizontalAlign = line.mine ? HorizontalTextAlignment.RIGHT : HorizontalTextAlignment.LEFT;
    // Strings from chat are literal, including anything that resembles RichText tags.
    body.string = line.text.replace(/[&<>]/g, character => TEXT_ESCAPE[character as keyof typeof TEXT_ESCAPE]);
    const bg = await art(row, "chat_message_bg", MAINUI, "mainui_chat_bg_0", 0, 0, 64, 64, [20, 30, 1, 1]);
    if (line.mine) bg.setScale(-1, 1, 1);
    bg.setSiblingIndex(0);
    const headX = line.mine ? width - 46 : 52;
    const avatar = await playerHead(row, `chat_avatar_${index}`, headX, 0, .8, undefined, [70, 3]);
    avatar.show(sender);
    touch(avatar.holder, () => { if (!line.mine && scroll.moved() < 12) actions.profile(sender); });
    const name = textAt(row, "chat_sender", sender.name, 0, 0, 392, 25, 20, new Color(78, 32, 12), line.mine ? 1 : 0);
    const time = showTime ? textAt(row, "chat_time", new Date(line.tick * 1000).toLocaleTimeString("zh-CN", {
      hour12: false, timeZone: "Asia/Shanghai",
    }), 0, 0, 150, 24, 20, new Color(78, 32, 12)) : undefined;
    return (top: number) => {
      // RichText lays out its child labels once the staging node becomes active.
      const textWidth = bodyNode.children.reduce((max, child) =>
        Math.max(max, line.mine ? -child.position.x : child.position.x + sizeOf(child).width), 0);
      const bubbleWidth = Math.min(453, Math.max(64, 33 + textWidth));
      const bubbleHeight = Math.max(64, sizeOf(bodyNode).height + 10);
      const height = bubbleHeight + 62;
      const middle = height - 52 - bubbleHeight / 2;
      sizeOf(row).setContentSize(width, height);
      sizeOf(bg).setContentSize(bubbleWidth, bubbleHeight);
      row.setPosition(0, -top, 0);
      place(bg, line.mine ? width - 91 - bubbleWidth / 2 : 97 + bubbleWidth / 2, middle);
      place(bodyNode, line.mine ? width - 114 : 119, middle);
      place(avatar.holder, headX, height - 50);
      place(name.node, line.mine ? width - 106 : 100, height - 30);
      if (time) place(time.node, width / 2, height - 12);
      return height;
    };
  }

  return {
    fit() {
      const pinned = scroll.offset() >= length - sizeOf(viewport).height - 12;
      scroll.resize(length);
      if (pinned) scroll.scrollTo(Infinity);
    },
    render(target: ChatTarget | null, lines: readonly ChatLine[], me: SocialPlayer | null) {
      const key = target === null ? undefined : chatKey(target);
      if (last === lines && lastKey === key) { layoutRows(); return; }
      const switched = lastKey !== key;
      const pinned = switched || scroll.offset() >= length - sizeOf(viewport).height - 12;
      last = lines;
      lastKey = key;
      const stamp = ++revision;
      if ((switched || !lines.length) && previous) { previous.active = false; previous.destroy(); previous = undefined; }
      placeRows = undefined;
      const next = at(scroll.content, "chat_history", 0, 0, width, 0, 0, 1);
      next.active = false;
      void Promise.all(lines.map((line, index) => message(next, line, line.mine && me ? me : line.player,
        typeof target === "object" && target !== null && (index === 0 || line.tick - lines[index - 1].tick >= 300), index))).then(rows => {
        if (stamp !== revision || !viewport.isValid) { next.destroy(); return; }
        if (previous) { previous.active = false; previous.destroy(); }
        previous = next;
        next.active = true;
        placeRows = () => {
          length = rows.reduce((top, placeRow) => top + placeRow(top), 0);
          scroll.resize(length);
          if (pinned) scroll.scrollTo(Infinity);
        };
        layoutRows();
      }).catch(err => {
        next.destroy();
        if (stamp === revision && viewport.isValid) { last = undefined; actions.notice((err as Error).message); }
      });
    },
  };
}

export async function buildSocialChat(parent: Node, social: SocialSession, actions: ChatActions) {
  const [tabTree, emptyFrame] = await Promise.all([loadInventoryLayout("common/common_tab_btn"), spriteFrame(EMPTY_MARK)]);
  const root = at(parent, "social_chat", W / 2, H / 2, W, H);
  root.active = false;
  const shade = at(root, "chat_mask", W / 2, H / 2, W * 3, H * 3);
  solidSprite(shade, new Color(0, 0, 0, 128));
  touch(shade, actions.close);
  // ChatWindow builds these shells in Lua. The free height comes from MainUiView.getFreeSize.
  const stage = at(root, "chat_back_bg", 1, BOTTOM_HEIGHT + 20, W, H - TOP_HEIGHT - BOTTOM_HEIGHT, 0, 0);
  stage.addComponent(BlockInputEvents);
  const bg = await art(stage, "chat_shell", COMMON, "common_1003", 360, 1040, 720, 975, [62, 52, 2, 2]);
  sizeOf(bg).setAnchorPoint(.5, 1);
  const tabBar = at(bg, "chat_tabs", 0, 920, W, 0, 0, .5);
  const tabs = await Promise.all(CHANNELS.map(async ([key, value], i) => {
    const { root: tab, byName } = await buildLayout(tabTree, tabBar, { panelImages: true });
    tab.name = `chat_tab_${key}`;
    sizeOf(tab).setContentSize(120, 60);
    place(tab, 10 + i * 115, -30);
    const input = byName.get("container")!;
    sizeOf(input).setContentSize(120, 60);
    const normal = byName.get("unselect_bg")!, active = byName.get("select_bg")!;
    for (const frame of [normal, active]) {
      sizeOf(frame).setContentSize(120, 60);
      place(frame, 60, 30);
    }
    const badge = byName.get("tab_tips")!, count = byName.get("red_num")!;
    place(badge, 120 * .88, 49);
    place(count, 120 * .88 - 2, 49);
    const title = byName.get("title")!;
    label(title).string = value;
    outline(label(title), TAB_OUTLINE);
    place(title, 60, 25);
    touch(input, () => select(key));
    return { key, active, normal, badge, count, title };
  }));
  const paper = await art(bg, "chat_paper", COMMON, "common_1002", 12, 15, 695, 883, [37, 35, 2, 2]);
  sizeOf(paper).setAnchorPoint(0, 0);
  const interior = await art(paper, "chat_background", MAINUI, "mainui_chat_1004", 2, 2, 691, 875, [24, 24, 107, 89]);
  sizeOf(interior).setAnchorPoint(0, 0);
  const pattern = picture(paper, "chat_pattern", 695 / 2, 6);
  pattern.spriteFrame = await spriteFrame("bg/pattern_3.webp");
  sizeOf(pattern.node).setAnchorPoint(.5, 0);
  const shrink = await art(stage, "chat_close", COMMON, "txt_cn_common_1107", 73, 27);
  touch(shrink, actions.close);

  const compose = await art(paper, "chat_compose", MAINUI, "mainui_chat_bottom_bg", 2, 22, 691, 86, [2, 4, 2, 2]);
  sizeOf(compose).setAnchorPoint(0, 0);
  const input = await socialInput(compose, "chat_input", "请输入信息", MAINUI, "mainui_chat_input_bg",
    78 + 18 + 331 / 2, 43 - 12 - 18 + 30, 331, 60, 22, MAX_CHAT_CHARS * 2);
  const send = await socialButton(compose, "chat_send", "发送", "common_1017", 590, 43, 155, 62, 26, [17, 17, 24, 17]);
  const face = await art(compose, "chat_ref", MAINUI, "mainui_chat_face_icon", 78 + 18 * 2 + 331 + 24, 43);
  touch(face, () => actions.notice("表情和分享暂未开放"));

  const publicView = at(bg, "chat_public_viewport", 20, 123, 679, 761, 0, 0);
  const publicMessages = messageList(publicView, actions);
  const publicEmpty = picture(publicView, "chat_public_empty", 679 / 2, 761 / 2);
  publicEmpty.spriteFrame = emptyFrame;
  publicEmpty.node.setScale(1.2, 1.2, 1);
  const publicEmptyText = textAt(publicView, "chat_empty_label", "暂时没有人说话", 679 / 2, 761 / 2 - 90, 330, 35, 26, EMPTY_INK);

  const privatePanel = at(paper, "chat_private", 695 / 2, 108, 685, 757, .5, 0);
  const contactBg = await art(privatePanel, "chat_contact_bg", MAINUI, "mainui_chat_1003", 685 / 2, 747, 648, 128, [11, 10, 2, 2]);
  sizeOf(contactBg).setAnchorPoint(.5, 1);
  const contactView = at(contactBg, "chat_contact_viewport", 10, 125, 628, 122, 0, 1);
  const contacts = socialScroll(contactView, "x");
  const privateView = at(privatePanel, "chat_private_viewport", 0, 0, 681, 617, 0, 0);
  const privateMessages = messageList(privateView, actions);
  const privateEmpty = picture(privateView, "chat_private_empty", 342, 396);
  privateEmpty.spriteFrame = emptyFrame;
  privateEmpty.node.setScale(1.2, 1.2, 1);
  const privateEmptyText = textAt(privateView, "chat_empty_label", "暂时没有人说话", 342, 306, 330, 35, 24, EMPTY_INK);

  function fit() {
    const extra = Math.max(0, (view.getVisibleSize().height - H) / 2);
    sizeOf(stage).setContentSize(720, 1075 + extra * 2);
    place(stage, 1, BOTTOM_HEIGHT + 20 - extra);
    sizeOf(bg).setContentSize(720, 975 + extra * 2);
    place(bg, 360, 1040 + extra * 2);
    place(tabBar, 0, 920 + extra * 2);
    sizeOf(paper).setContentSize(695, 883 + extra * 2);
    place(paper, 12, 15);
    sizeOf(interior).setContentSize(691, 875 + extra * 2);
    sizeOf(publicView).setContentSize(679, 761 + extra * 2);
    place(publicView, 20, 123);
    place(publicEmpty.node, 679 / 2, 761 / 2 + extra);
    place(publicEmptyText.node, 679 / 2, 761 / 2 + extra - 90);
    sizeOf(privatePanel).setContentSize(685, 757 + extra * 2);
    place(contactBg, 685 / 2, 747 + extra * 2);
    sizeOf(privateView).setContentSize(681, 617 + extra * 2);
    publicMessages.fit();
    privateMessages.fit();
  }
  fit();
  view.on("design-resolution-changed", fit);
  root.once(Node.EventType.NODE_DESTROYED, () => view.off("design-resolution-changed", fit));

  let channel: PublicChannel | "private" = 1;
  let privateTarget: SocialPlayer | null = null;
  let sending = false;
  let contactRows: Node | undefined, contactStamp = 0, contactsSignature = "";
  const target = (): ChatTarget | null => channel === "private" ? privateTarget : channel;
  const recent = () => Array.from(social.privateChats.values()).reverse()
    .filter(chat => !chat.hidden && !social.blocked.has(playerKey(chat.player))).map(chat => chat.player);

  function choose(player: SocialPlayer) {
    privateTarget = player;
    social.read(player);
    render();
  }

  function renderContacts() {
    const players = recent();
    if (privateTarget && !players.some(player => playerKey(player) === playerKey(privateTarget!))) players.unshift(privateTarget);
    const selected = privateTarget ? playerKey(privateTarget) : "";
    const signature = JSON.stringify([selected, players]);
    if (contactsSignature === signature) return;
    contactsSignature = signature;
    const next = at(contacts.content, "chat_contacts", 0, 0, 0, 0, 0, 1);
    next.active = false;
    const stamp = ++contactStamp;
    const list = players.length ? players : [null];
    void Promise.all(list.map(async (player, i) => {
      const node = await art(next, player ? `chat_contact_${playerKey(player)}` : "chat_add_contact",
        MAINUI, "mainui_1027", 70 + 149 * i, -61, 139, 122, [12, 15, 2, 2]);
      const tap = (n: Node, f: () => void) => touch(n, () => { if (contacts.moved() < 12) f(); });
      if (!player) {
        const add = await art(node, "chat_add_friend", COMMON, "common_90026", 70, 60, 62, 64);
        tap(add, actions.friends);
        return;
      }
      if (playerKey(player) !== selected) await art(node, "contact_unselected", MAINUI, "mainui_chat_1002", 69.5, 61, 139, 122, [4, 5, 2, 2]);
      const head = await playerHead(node, "contact_avatar", 71, 61, .9, [6, 66]);
      head.show(player);
      outline(textAt(node, "contact_name", player.name, 69.5, 27.8, 127, 24, 20, new Color(254, 238, 207), .5, 1),
        new Color(31, 19, 9));
      const close = await art(node, "contact_close", COMMON, "common_1028", 128, 100);
      close.setScale(.7, .7, 1);
      tap(node, () => choose(player));
      tap(close, () => actions.dismiss(player, () => {
        if (privateTarget && playerKey(privateTarget) === playerKey(player)) privateTarget = null;
        social.dismissConversation(player);
        render();
      }));
    })).then(() => {
      if (stamp !== contactStamp || !root.isValid) { next.destroy(); return; }
      if (contactRows) { contactRows.active = false; contactRows.destroy(); }
      contactRows = next;
      contacts.resize(list.length * 149);
      const selectedIndex = players.findIndex(player => playerKey(player) === selected);
      const right = selectedIndex * 149 + 140;
      if (right > contacts.offset() + 628) contacts.scrollTo(right - 628);
      if (selectedIndex >= 0 && selectedIndex * 149 < contacts.offset()) contacts.scrollTo(selectedIndex * 149);
      next.active = true;
    }).catch(err => {
      next.destroy();
      if (stamp === contactStamp && root.isValid) { contactsSignature = ""; actions.notice((err as Error).message); }
    });
  }

  function render() {
    if (!root.activeInHierarchy) return;
    if (channel === 4 && !social.guildId) { select(1); return; }
    if (channel === "private" && (!privateTarget || social.blocked.has(playerKey(privateTarget)))) {
      privateTarget = recent()[0] ?? null;
      social.read(privateTarget);
    }
    const direct = channel === "private";
    publicView.active = !direct;
    privatePanel.active = direct;
    for (const tab of tabs) {
      const selected = tab.key === channel;
      const unavailable = tab.key === "province" || tab.key === "cross" || tab.key === "system" || tab.key === 4 && !social.guildId;
      tab.active.active = selected;
      tab.normal.active = !selected;
      tab.normal.getComponent(Sprite)!.grayscale = unavailable;
      label(tab.title).color = selected ? Color.WHITE : TAB_YELLOW;
      const unread = tab.key === "private" ? social.unreadPrivate : typeof tab.key === "number" ? social.unread(tab.key) : 0;
      tab.badge.active = tab.count.active = unread > 0;
      label(tab.count).string = String(Math.min(99, unread));
    }
    const who = target();
    const lines = who === null ? [] : social.lines(who);
    const empty = lines.length === 0;
    if (direct) {
      privateEmpty.node.active = privateEmptyText.node.active = empty;
      privateMessages.render(who, lines, social.role);
      renderContacts();
    } else {
      publicEmpty.node.active = publicEmptyText.node.active = empty;
      publicMessages.render(who, lines, social.role);
    }
  }

  function select(key: ChatTab) {
    if (key !== 1 && key !== 4 && key !== "private") { actions.notice("该频道暂未开放"); return; }
    if (key === 4 && !social.guildId) { actions.notice("您暂时没有加入公会"); return; }
    channel = key;
    if (key === "private" && !privateTarget) privateTarget = recent()[0] ?? null;
    social.read(target());
    render();
    if (key !== "private") actions.history(key);
  }

  const submit = async () => {
    if (sending) return;
    const to = target();
    if (to === null) { actions.notice("请先选择私聊玩家"); return; }
    const draft = input.string;
    sending = true;
    try {
      if (await actions.send(to, draft) && input.isValid && input.string === draft) input.string = "";
    } finally { sending = false; }
  };
  touch(send, () => { void submit(); });
  input.node.on("editing-return", () => { void submit(); });
  return {
    root, render,
    refreshHistory() {
      if (root.activeInHierarchy && channel !== "private") actions.history(channel);
    },
    open(to: ChatTarget = 1) {
      root.active = true;
      if (typeof to === "object") privateTarget = to;
      select(typeof to === "object" ? "private" : to);
    },
    close() {
      root.active = false;
      social.read(null);
    },
  };
}

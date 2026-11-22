import { md5 } from "./md5.ts";
import type { Msg } from "./proto/codec.ts";
import type { Session } from "./session.ts";

export interface SocialPlayer {
  rid: number; srvId: string; name: string; level: number;
  faceId?: number; sex?: number; power?: number; online?: boolean; lastSeen?: number; vip?: number;
}
export interface SocialFriend extends SocialPlayer { online: boolean; sentGift: boolean; hasGift: boolean }
export interface SocialProfile {
  player: SocialPlayer;
  guild: string;
  showVip: boolean;
  heroes: { partner_id: number; bid: number; lev: number; star: number; power: number }[];
}
export interface ChatLine { player: SocialPlayer; mine: boolean; text: string; tick: number }
export interface Conversation { player: SocialPlayer; lines: ChatLine[]; unread: number; hidden?: boolean }
export type PublicChannel = 1 | 4;
export type ChatTarget = PublicChannel | SocialPlayer;
export type FriendAction = "apply" | "accept" | "decline" | "remove" | "block" | "unblock" | "gift" | "claim";
type Change = "role" | "friends" | "chat";
type Listener = (change: Change, notice?: string) => void;
interface ChannelLog { lines: ChatLine[]; unread: Set<string> }

export const MAX_CHAT_CHARS = 100;
export const MAX_SEARCH_CHARS = 14;
const MAX_LINES = 50;
const MAX_CONVERSATIONS = 50;
const emptyChannel = (): ChannelLog => ({ lines: [], unread: new Set() });
const NO_LINES: readonly ChatLine[] = [];
const messages = (value: Msg[string] | undefined): Msg[] => Array.isArray(value) ? value : [];
const playerFrom = (msg: Msg): SocialPlayer => ({
  rid: Number(msg.rid), srvId: String(msg.srv_id ?? ""), name: String(msg.name || "玩家"), level: Number(msg.lev ?? 0),
  faceId: Number(msg.face_id ?? 0), sex: msg.sex === undefined ? undefined : Number(msg.sex), power: msg.power === undefined ? undefined : Number(msg.power),
  online: msg.is_online === undefined ? undefined : Number(msg.is_online) === 1,
  lastSeen: Number(msg.login_out_time ?? 0), vip: Number(msg.is_show_vip) === 1 ? 0 : Number(msg.vip_lev ?? 0),
});
const friendFrom = (msg: Msg): SocialFriend => ({
  ...playerFrom(msg), online: Number(msg.is_online) === 1, sentGift: Number(msg.is_present) === 1, hasGift: Number(msg.is_draw) === 1,
});
export const playerKey = (player: SocialPlayer) => `${player.srvId}:${player.rid}`;
export const chatKey = (target: ChatTarget) => typeof target === "number" ? target : playerKey(target);

const friendCommands: Record<FriendAction, [number, Msg]> = {
  apply: [13303, {}], accept: [13305, { agreed: 1 }], decline: [13305, { agreed: 0 }], remove: [13307, {}],
  block: [13332, {}], unblock: [13333, {}], gift: [13316, { code: 0 }], claim: [13316, { code: 1 }],
};

function textOf(value: string): string {
  const trimmed = value.trim();
  if (!trimmed || Array.from(trimmed).length > MAX_CHAT_CHARS || /[\u0000-\u001f\u007f-\u009f]/.test(trimmed)) {
    throw new Error(`请输入 1 至 ${MAX_CHAT_CHARS} 字的单行消息`);
  }
  return trimmed;
}

function lineKey(line: ChatLine): string {
  return JSON.stringify([playerKey(line.player), line.tick, line.text]);
}

// The gateway appends a channel message before broadcasting it. A history
// response can overlap either side of the live push, even on the same socket.
function mergeChannelLines(lines: ChatLine[]): ChatLine[] {
  const unique = new Map(lines.map(line => [lineKey(line), line]));
  return Array.from(unique.values()).sort((a, b) => a.tick - b.tick).slice(-MAX_LINES);
}

export class SocialSession {
  role: SocialPlayer | null = null;
  guildId = 0;
  guildName = "";
  points = 0;
  giftsLeft = 0;
  giftsDrawn = 0;
  giftDrawLimit = 0;
  readonly friends = new Map<string, SocialFriend>();
  readonly requests = new Map<string, SocialPlayer>();
  readonly blocked = new Map<string, SocialPlayer>();
  readonly privateChats = new Map<string, Conversation>();
  private session: Pick<Session, "on" | "request">;
  private channels = { 1: emptyChannel(), 4: emptyChannel() };
  private reading: string | PublicChannel | null = null;
  private listeners = new Set<Listener>();
  private earlyPushes: [number, Msg][] = [];
  private refreshing?: Promise<void>;
  private readonly storage?: Pick<Storage, "getItem" | "setItem">;

  constructor(session: Pick<Session, "on" | "request">, storage?: Pick<Storage, "getItem" | "setItem">) {
    this.session = session;
    this.storage = storage;
    session.on(10301, msg => this.setRole(msg));
    for (const cmd of [10302, 12721, 12722, 12761, 13300, 13301, 13302, 13304, 13308, 13310, 13311, 13330]) {
      session.on(cmd, msg => {
        if (this.role) this.receive(cmd, msg);
        else {
          this.earlyPushes.push([cmd, msg]);
          if (this.earlyPushes.length > 100) this.earlyPushes.shift();
        }
      });
    }
  }

  follow(fn: Listener): () => void {
    this.listeners.add(fn);
    return () => { this.listeners.delete(fn); };
  }

  private changed(change: Change, notice?: string) {
    this.listeners.forEach(fn => fn(change, notice));
  }

  private setRole(msg: Msg) {
    const role = playerFrom(msg);
    const newRole = !this.role || playerKey(this.role) !== playerKey(role);
    const guildId = Number(msg.gid ?? 0);
    this.guildName = String(msg.gname ?? "");
    if (newRole) {
      this.friends.clear();
      this.requests.clear();
      this.blocked.clear();
      this.privateChats.clear();
      this.points = this.giftsLeft = this.giftsDrawn = this.giftDrawLimit = 0;
      this.channels[1] = emptyChannel();
      this.channels[4] = emptyChannel();
      this.reading = null;
    } else if (guildId !== this.guildId) {
      this.channels[4] = emptyChannel();
    }
    this.role = role;
    this.guildId = guildId;
    if (newRole) this.restoreChats(role);
    for (const [cmd, push] of this.earlyPushes.splice(0)) this.receive(cmd, push);
    this.changed("role");
  }

  get pendingGifts() { return Array.from(this.friends.values()).filter(friend => friend.hasGift).length; }
  get unreadPrivate() { return Array.from(this.privateChats.values()).reduce((sum, chat) => sum + chat.unread, 0); }

  unread(channel: PublicChannel): number { return this.channels[channel].unread.size; }

  lines(target: ChatTarget): readonly ChatLine[] {
    return typeof target === "number" ? this.channels[target].lines : this.privateChats.get(playerKey(target))?.lines ?? NO_LINES;
  }

  read(target: ChatTarget | null): void {
    this.reading = target === null ? null : chatKey(target);
    if (this.reading === null) return;
    if (typeof this.reading === "number") {
      const { unread } = this.channels[this.reading];
      if (!unread.size) return;
      unread.clear();
      this.changed("chat");
      return;
    }
    const chat = this.privateChats.get(this.reading);
    if (chat?.unread || chat?.hidden) {
      chat.unread = 0;
      chat.hidden = false;
      this.saveChats();
      this.changed("chat");
    }
  }

  private receive(cmd: number, msg: Msg) {
    if (cmd === 12761) {
      const channel = Number(msg.channel);
      if (channel !== 1 && channel !== 4) return;
      const line = this.channelLine(channel, msg);
      const chat = this.channels[channel];
      if (!line) return;
      const id = lineKey(line);
      if (chat.lines.some(other => lineKey(other) === id)) return;
      if (!line.mine && this.reading !== channel) chat.unread.add(id);
      this.setChannelLines(chat, mergeChannelLines([...chat.lines, line]));
      this.changed("chat");
      return;
    }
    if (cmd === 12721 || cmd === 12722) {
      if (cmd === 12721) {
        const flag = Number(msg.flag);
        if ((flag === 1 || flag === 2) && this.addPrivate(playerFrom(msg), msg, flag === 1)) {
          this.saveChats();
          this.changed("chat", flag === 2 ? "收到新的私聊消息" : undefined);
        }
      } else {
        let received = false;
        for (const from of messages(msg.offline_list)) {
          const player = playerFrom(from);
          for (const line of messages(from.msg_list)) if (this.addPrivate(player, line, false)) received = true;
        }
        if (received) {
          this.saveChats();
          this.changed("chat", "收到离线私聊消息");
        }
      }
      return;
    }

    const key = playerKey(playerFrom(msg));
    let notice: string | undefined;
    switch (cmd) {
      case 10302:
        this.points = Number(msg.friend_point ?? 0);
        break;
      case 13300:
        this.giftsLeft = Number(msg.present_count);
        this.giftsDrawn = Number(msg.draw_count);
        this.giftDrawLimit = Number(msg.draw_all);
        this.friends.clear();
        for (const row of messages(msg.friend_list)) {
          const friend = friendFrom(row);
          const friendKey = playerKey(friend);
          if (this.blocked.has(friendKey)) continue;
          this.friends.set(friendKey, friend);
        }
        break;
      case 13301: {
        const friend = this.friends.get(key);
        if (!friend) return;
        friend.online = Number(msg.is_online) === 1;
        friend.lastSeen = Number(msg.login_out_time ?? 0);
        break;
      }
      case 13302: {
        const previous = this.friends.get(key);
        if (!previous) return;
        const friend = friendFrom(msg);
        if (friend.hasGift && !previous.hasGift) notice = "收到新的友情赠礼";
        this.friends.set(key, friend);
        break;
      }
      case 13304:
        if (this.blocked.has(key)) return;
        if (!this.requests.has(key)) notice = "收到新的好友申请";
        this.requests.set(key, playerFrom(msg));
        break;
      case 13308:
        this.friends.delete(key);
        this.requests.delete(key);
        break;
      case 13310:
        if (this.blocked.has(key)) return;
        this.friends.set(key, friendFrom(msg));
        this.requests.delete(key);
        break;
      case 13311:
        this.requests.clear();
        for (const row of messages(msg.friend_req_list)) {
          const player = playerFrom(row);
          if (!this.blocked.has(playerKey(player))) this.requests.set(playerKey(player), player);
        }
        break;
      case 13330:
        this.blocked.clear();
        for (const row of messages(msg.black_list)) this.block(playerFrom(row));
        break;
    }
    this.changed("friends", notice);
  }

  private block(player: SocialPlayer) {
    const key = playerKey(player);
    this.blocked.set(key, player);
    this.friends.delete(key);
    this.requests.delete(key);
    if (this.privateChats.delete(key)) this.saveChats();
    for (const chat of Object.values(this.channels)) {
      const visible = chat.lines.filter(line => playerKey(line.player) !== key);
      if (visible.length !== chat.lines.length) this.setChannelLines(chat, visible);
    }
  }

  private setChannelLines(chat: ChannelLog, lines: ChatLine[]) {
    chat.lines = lines;
    const visible = new Set(lines.map(lineKey));
    chat.unread.forEach(id => { if (!visible.has(id)) chat.unread.delete(id); });
  }

  private textLine(player: SocialPlayer, msg: Msg, mine: boolean): ChatLine | null {
    const text = typeof msg.msg === "string" ? msg.msg : "";
    if (!player.rid || !player.srvId || this.blocked.has(playerKey(player)) || Number(msg.len) !== 0 || !text.trim()) return null;
    return { player, mine, text, tick: Number(msg.tick) };
  }

  private channelLine(channel: PublicChannel, msg: Msg): ChatLine | null {
    const who = messages(msg.role_list)[0];
    if (!who || (channel === 4 && (!this.guildId || Number(who.gid) !== this.guildId))) return null;
    const player = playerFrom(who);
    return this.textLine(player, msg, !!this.role && playerKey(this.role) === playerKey(player));
  }

  private addPrivate(player: SocialPlayer, msg: Msg, mine: boolean): boolean {
    const line = this.textLine(player, msg, mine);
    if (!line) return false;
    const key = playerKey(player);
    const old = this.privateChats.get(key);
    const unread = (old?.unread ?? 0) + Number(!mine && this.reading !== key);
    const lines = [...(old?.lines ?? []), line].sort((a, b) => a.tick - b.tick).slice(-MAX_LINES);
    this.privateChats.delete(key);
    this.privateChats.set(key, { player, unread: Math.min(unread, MAX_LINES), lines });
    if (this.privateChats.size > MAX_CONVERSATIONS) {
      const oldest = this.privateChats.keys().next().value;
      if (oldest !== undefined) this.privateChats.delete(oldest);
    }
    return true;
  }

  private chatStorageKey(role: SocialPlayer) { return `2dround.social.private.${playerKey(role)}`; }

  private restoreChats(role: SocialPlayer) {
    if (!this.storage) return;
    try {
      const saved: unknown = JSON.parse(this.storage.getItem(this.chatStorageKey(role)) ?? "null");
      if (!Array.isArray(saved)) return;
      for (const chat of saved.slice(-MAX_CONVERSATIONS) as Conversation[]) {
        const player = chat?.player;
        if (!player?.rid || typeof player.srvId !== "string" || typeof player.name !== "string" || !Array.isArray(chat.lines)) continue;
        const lines = chat.lines.slice(-MAX_LINES).filter(line => typeof line?.text === "string" &&
          typeof line.mine === "boolean" && Number.isFinite(line.tick)).map(line => ({ ...line, player }));
        const unread = Math.min(lines.length, Math.max(0, Number(chat.unread) || 0));
        this.privateChats.set(playerKey(player), { player, lines, unread, hidden: chat.hidden === true });
      }
    } catch { /* Private chat still works when storage is unavailable. */ }
  }

  private saveChats() {
    if (!this.role || !this.storage) return;
    try { this.storage.setItem(this.chatStorageKey(this.role), JSON.stringify(Array.from(this.privateChats.values()))); }
    catch { /* Keep the current session's conversations. */ }
  }

  dismissConversation(player: SocialPlayer) {
    const key = playerKey(player);
    const chat = this.privateChats.get(key);
    if (!chat) return;
    if (this.friends.has(key)) {
      chat.unread = 0;
      chat.hidden = true;
    } else this.privateChats.delete(key);
    this.saveChats();
    this.changed("chat");
  }

  refreshFriends(): Promise<void> {
    return this.refreshing ??= Promise.all([13300, 13311, 13330].map(cmd => this.session.request(cmd, {}, cmd)))
      .then(() => {}).finally(() => { this.refreshing = undefined; });
  }

  async search(value: string): Promise<SocialPlayer[]> {
    const name = value.trim();
    if (!name || Array.from(name).length > MAX_SEARCH_CHARS) throw new Error(`请输入 1 至 ${MAX_SEARCH_CHARS} 字的角色名`);
    const reply = await this.session.request(13314, { name }, 13314);
    return messages(reply.role_list).map(playerFrom).filter(player => !this.role || playerKey(player) !== playerKey(this.role));
  }

  async recommend(): Promise<SocialPlayer[]> {
    const reply = await this.session.request(13320, {}, 13320);
    return messages(reply.recommend_list).map(playerFrom);
  }

  async profile(player: SocialPlayer): Promise<SocialProfile> {
    const reply = await this.session.request(10315, { rid: player.rid, srv_id: player.srvId }, 10315);
    const found = playerFrom(reply);
    if (playerKey(found) !== playerKey(player)) throw new Error("未收到该玩家的资料");
    return {
      player: found, guild: String(reply.gname ?? ""),
      showVip: Number(reply.is_show_vip) !== 1,
      heroes: messages(reply.partner_list).map(row => ({
        partner_id: Number(row.id), bid: Number(row.bid), lev: Number(row.lev), star: Number(row.star), power: 0,
      })),
    };
  }

  async changeFriend(action: FriendAction, player: SocialPlayer): Promise<string> {
    const [cmd, fields] = friendCommands[action];
    const reply = await this.session.request(cmd, { rid: player.rid, srv_id: player.srvId, ...fields }, cmd);
    const key = playerKey(player);
    // 13305 uses code 0 for a successful refusal, as well as for rejected requests.
    const declined = action === "decline" && String(reply.msg) === "已拒绝申请";
    if (Number(reply.code) !== 1 && !declined) throw new Error(String(reply.msg || "操作失败"));
    if (action === "decline") this.requests.delete(key);
    if (action === "remove") {
      this.friends.delete(key);
      if (this.privateChats.delete(key)) this.saveChats();
    }
    if (action === "block") this.block(player);
    if (action === "unblock") this.blocked.delete(key);
    if (action === "gift" || action === "claim") {
      this.giftsLeft = Number(reply.present_count);
      this.giftsDrawn = Number(reply.draw_count);
      const friend = this.friends.get(key);
      if (friend) {
        friend.sentGift = Number(reply.is_present) === 1;
        friend.hasGift = Number(reply.is_draw) === 1;
      }
    }
    this.changed("friends");
    return String(reply.msg || "操作成功");
  }

  async giftBatch(claim: boolean): Promise<string> {
    const list = Array.from(this.friends.values()).filter(friend => claim ? friend.hasGift : !friend.sentGift)
      .map(friend => ({ rid: friend.rid, srv_id: friend.srvId }));
    if (!list.length) throw new Error(claim ? "暂无可领取礼物" : "暂无可赠送的好友");
    const reply = await this.session.request(13317, { code: Number(claim), list }, 13317);
    if (Number(reply.code) !== 1) throw new Error(String(reply.msg || "操作失败"));
    await this.refreshFriends();
    return String(reply.msg || "操作成功");
  }

  async history(channel: PublicChannel): Promise<void> {
    const guildId = this.guildId;
    if (channel === 4 && !guildId) return;
    const chat = this.channels[channel];
    const reply = await this.session.request(12766, { channel }, 12766);
    if (Number(reply.channel) !== channel || chat !== this.channels[channel]) return;
    const history = messages(reply.msg_list).flatMap(msg => {
      const line = this.channelLine(channel, msg);
      return line ? [line] : [];
    });
    this.setChannelLines(chat, mergeChannelLines([...history, ...chat.lines]));
    this.changed("chat");
  }

  async say(target: ChatTarget, value: string): Promise<void> {
    const msg = textOf(value);
    const role = this.role;
    if (!role) throw new Error("请先进入游戏");
    let reply: Msg;
    if (typeof target === "number") {
      if (target === 4 && !this.guildId) throw new Error("你还没有加入公会");
      const sign = md5(`${role.rid}${role.srvId}${target}0${msg}____`);
      reply = await this.session.request(12762, { channel: target, len: 0, msg, sign }, 12762);
    } else {
      if (this.blocked.has(playerKey(target))) throw new Error("请先将该玩家移出黑名单");
      reply = await this.session.request(12720, { to_rid: target.rid, to_srv_id: target.srvId, len: 0, msg }, 12720);
    }
    if (Number(reply.code) !== 1) throw new Error(String(reply.msg || "消息发送失败"));
  }
}

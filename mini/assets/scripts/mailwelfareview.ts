import { Color, EditBox, Graphics, HorizontalTextAlignment, Label, Node, Sprite, UITransform } from "cc";
import type { EventMouse } from "cc";
import { hasFile, loadJson, spriteFrame } from "./cdn";
import { H, W } from "./design";
import { INK, WHITE, plainText, uiLabel, uiNode, uiScroll } from "./moduleui";
import { blockInput } from "./ui";
import { CHECKIN_REWARD, LOGIN_DAY_REWARDS, canDeleteMail } from "./mailwelfaredata";
import type { Checkin, LoginDay, MailDetail, MailSummary, Notice, Reward, WelfareTab } from "./mailwelfaredata";

type Content =
  | { kind: "message"; text: string; retry?: boolean }
  | { kind: "inbox"; mails: MailSummary[] }
  | { kind: "mail"; mail: MailSummary; detail: MailDetail; confirmingDelete: boolean }
  | { kind: "notices"; notices: Notice[] }
  | { kind: "notice"; notice: Notice }
  | { kind: "checkin"; checkin: Checkin }
  | { kind: "loginDay"; days: LoginDay[] }
  | { kind: "redeem" };

interface Actions {
  close(): void;
  select(tab: WelfareTab): void;
  refresh(): void;
  back(): void;
  readMail(mail: MailSummary): void;
  claimMail(mail: MailSummary): void;
  claimAll(): void;
  confirmDelete(confirm: boolean): void;
  deleteMail(mail: MailSummary): void;
  readNotice(id: number): void;
  signIn(): void;
  claimLoginDay(day: number): void;
  redeem(code: string): void;
}

const PAPER = new Color(249, 232, 197);
const LINE = new Color(219, 187, 142);
const SUBTLE = new Color(110, 80, 57);
const TEAL = new Color(28, 97, 93);
const PENDING = new Color(141, 72, 25);
const WIDTH = 600;
const VIEW_HEIGHT = 736;
const mailTabs = [["mail", "邮件"], ["notice", "公告"]] as const;
const benefitTabs = [["checkin", "每日签到"], ["loginDay", "八日登录"], ["redeem", "兑换码"]] as const;
const dateFormat = new Intl.DateTimeFormat("zh-CN", { timeZone: "Asia/Shanghai", year: "numeric", month: "2-digit", day: "2-digit" });
const date = (seconds: number) => seconds > 0 ? dateFormat.format(seconds * 1000) : "";
type ItemTable = Record<string, [name: string, icon: number]>;

function surface(node: Node, width: number, height: number, color: Color, radius = 0) {
  const g = node.addComponent(Graphics);
  g.fillColor = color;
  g.roundRect(-width / 2, -height / 2, width, height, radius);
  g.fill();
}

function button(parent: Node, text: string, x: number, y: number, width: number, onTap?: () => void, primary = false) {
  const n = uiNode(parent, text, x, y, width, 82);
  surface(n, width, 82, primary ? (onTap ? TEAL : new Color(72, 108, 96)) : new Color(234, 207, 162), 10);
  uiLabel(n, "label", text, 0, 0, width - 14, 54, 25, primary ? WHITE : onTap ? INK : SUBTLE);
  if (onTap) n.on(Node.EventType.TOUCH_END, onTap);
}

function leftLabel(parent: Node, text: string, y: number, size: number, color = INK, width = WIDTH - 28, x = WIDTH / 2) {
  const label = uiLabel(parent, "text", text, x, y, width, size + 10, size, color);
  label.horizontalAlign = HorizontalTextAlignment.LEFT;
  label.enableWrapText = false;
  return label;
}

function shorten(text: string, limit: number) {
  const chars = Array.from(plainText(text).replace(/\s+/g, " ").trim());
  return chars.length > limit ? chars.slice(0, limit).join("") + "…" : chars.join("");
}

function clear(parent: Node) {
  for (const child of parent.children.slice()) { child.removeFromParent(); child.destroy(); }
}

export function buildMailWelfareView(parent: Node, actions: Actions) {
  const root = uiNode(parent, "mail_welfare", 0, 0, W, H);
  blockInput(root, W, H);
  const shade = root.getChildByName("block")!;
  shade.setPosition(0, 0, 0);
  surface(shade, W * 3, H * 3, new Color(24, 16, 14, 192));
  const panel = uiNode(root, "panel", 0, 0, 652, 1072);
  surface(panel, 652, 1072, PAPER, 22);
  const header = uiNode(panel, "header", 0, 472, 612, 82);
  surface(header, 612, 82, new Color(99, 62, 40), 12);
  const title = uiLabel(header, "title", "", 0, 0, 300, 54, 36, WHITE);
  button(header, "关闭", -236, 0, 112, actions.close);
  const nav = uiNode(panel, "tabs", 0, 374, WIDTH, 74);
  const footer = uiNode(panel, "actions", 0, -478, WIDTH, 74);
  const viewport = uiNode(panel, "list", 0, -48, WIDTH, VIEW_HEIGHT);
  const scroll = uiScroll(viewport);
  let contentHeight = 0;
  const setOffset = (offset: number) => {
    const limit = Math.max(0, contentHeight - VIEW_HEIGHT);
    scroll.content.setPosition(-WIDTH / 2, VIEW_HEIGHT / 2 + Math.max(0, Math.min(limit, offset)), 0);
  };
  viewport.on(Node.EventType.MOUSE_WHEEL, (e: EventMouse) => {
    setOffset(scroll.content.position.y - VIEW_HEIGHT / 2 - e.getScrollY() / 2);
  });

  let items: ItemTable = {};
  const redeem = uiNode(panel, "redeem_form", 0, 0, WIDTH, 180);
  const code = uiNode(redeem, "code", 0, 30, 510, 80);
  surface(code, 510, 80, new Color(255, 251, 238), 10);
  const inputLabel = (hint: string, color: Color) => {
    const label = uiLabel(code, "input_label", hint, 0, 0, 488, 80, 26, color);
    label.node.getComponent(UITransform)!.setAnchorPoint(0, 1);
    label.horizontalAlign = HorizontalTextAlignment.LEFT;
    label.enableWrapText = false;
    label.overflow = Label.Overflow.CLAMP;
    return label;
  };
  const edit = code.addComponent(EditBox);
  edit.inputMode = EditBox.InputMode.SINGLE_LINE;
  edit.returnType = EditBox.KeyboardReturnType.DONE;
  edit.textLabel = inputLabel("", INK);
  edit.placeholderLabel = inputLabel("输入 4 至 32 位字母或数字", SUBTLE);
  edit.maxLength = 64; // allow outer spaces in pasted codes, validated after trimming
  edit.node.on("editing-return", () => actions.redeem(edit.string));
  redeem.active = false;
  root.active = false;

  const reward = (item: Reward, x: number, y: number, width: number) => {
    const row = items[String(item.id)];
    const iconPath = `icons/item/${row?.[1]}.webp`;
    if (hasFile(iconPath)) {
      const n = uiNode(scroll.content, "reward_icon", x + 33, y, 64, 64);
      const sprite = n.addComponent(Sprite);
      sprite.sizeMode = Sprite.SizeMode.CUSTOM;
      void spriteFrame(iconPath).then(frame => { if (n.isValid && n.parent) sprite.spriteFrame = frame; }, () => {});
    }
    const size = width - 82;
    leftLabel(scroll.content, row?.[0] ?? `${item.asset ? "货币" : "道具"} ${item.id}`, y + 15, 26, INK, size, x + 77 + size / 2);
    leftLabel(scroll.content, `×${item.quantity.toLocaleString("zh-CN")}`, y - 17, 22, SUBTLE, size, x + 77 + size / 2);
  };

  const divider = (y: number) => surface(uiNode(scroll.content, "divider", WIDTH / 2, y, WIDTH - 28, 2), WIDTH - 28, 2, LINE);
  const row = (y: number, name: string, detail: string, status: string, onTap?: () => void) => {
    const n = uiNode(scroll.content, "list_row", WIDTH / 2, y, WIDTH, 110);
    leftLabel(n, shorten(name, 17), 21, 29, INK, 428, -72);
    leftLabel(n, shorten(detail, 28), -20, 23, SUBTLE, 562, 0);
    uiLabel(n, "status", status, 223, 21, 130, 38, 22, PENDING);
    divider(y - 55);
    if (onTap) n.on(Node.EventType.TOUCH_END, () => { if (scroll.moved() < 12) onTap(); });
  };

  // Lay out body text at its readable font size. Split very long notices so a
  // single label texture cannot exceed the GPU's maximum texture height.
  const bodyText = (text: string, top: number, size: number) => {
    for (const line of plainText(text).split(/\r?\n/)) {
      const chars = Array.from(line);
      if (!chars.length) top += size;
      for (let i = 0; i < chars.length; i += 480) {
        const label = leftLabel(scroll.content, chars.slice(i, i + 480).join(""), -top, size);
        const transform = label.node.getComponent(UITransform)!;
        transform.setAnchorPoint(.5, 1);
        label.enableWrapText = true;
        label.overflow = Label.Overflow.RESIZE_HEIGHT;
        label.lineHeight = size + 12;
        label.updateRenderData(true);
        top += transform.height;
      }
    }
    return top + 14;
  };

  const message = (text: string) => uiLabel(scroll.content, "message", text, WIDTH / 2, -160, WIDTH - 40, 80, 28, SUBTLE);
  let lastContentKey = "";
  let repaint: (() => void) | undefined;
  void loadJson<ItemTable>("tables/items.json").then(table => {
    items = table;
    if (root.activeInHierarchy) repaint?.();
  }, () => {});

  const draw = (tab: WelfareTab, content: Content, busy: boolean) => {
    repaint = () => draw(tab, content, busy);
    const mailbox = tab === "mail" || tab === "notice";
    title.string = mailbox ? "信箱" : "福利";
    const detail = content.kind === "mail" || content.kind === "notice";
    const contentKey = content.kind === "mail" ? `mail:${content.mail.srv_id}:${content.mail.id}`
      : content.kind === "notice" ? `notice:${content.notice.id}` : `${tab}:${content.kind}`;
    const offset = lastContentKey === contentKey ? scroll.content.position.y - VIEW_HEIGHT / 2 : 0;
    lastContentKey = contentKey;
    clear(nav); clear(footer); clear(scroll.content);
    if (detail) {
      button(nav, "返回列表", -218, 0, 164, busy ? undefined : actions.back);
    } else {
      const tabs = mailbox ? mailTabs : benefitTabs;
      const cell = WIDTH / tabs.length;
      tabs.forEach(([id, text], i) => button(nav, text, -WIDTH / 2 + cell * (i + .5), 0, cell - 10,
        busy ? undefined : () => actions.select(id), tab === id));
    }
    redeem.active = content.kind === "redeem";
    viewport.active = !redeem.active;
    if (!redeem.active) edit.blur();
    const action = (text: string, onTap?: () => void) => button(footer, text, 0, 0, 248, busy ? undefined : onTap, !!onTap);
    let height = 0;
    switch (content.kind) {
      case "message":
        message(content.text);
        if (content.retry) action("重试", actions.refresh);
        break;
      case "inbox":
        if (!content.mails.length) message("暂无邮件");
        content.mails.forEach((m, i) => row(-55 - 110 * i, m.subject, [m.sender, date(m.sentAt)].filter(Boolean).join(" · "),
          m.hasItems ? "待领附件" : m.status === 2 ? "已领取" : m.status === 0 ? "未读" : "", busy ? undefined : () => actions.readMail(m)));
        height = content.mails.length * 110;
        action("一键领取", content.mails.some(m => m.hasItems) ? actions.claimAll : undefined);
        break;
      case "mail": {
        const m = content.mail;
        height = bodyText(m.subject, 6, 32);
        leftLabel(scroll.content, [m.sender, date(m.sentAt)].filter(Boolean).join(" · "), -height - 14, 23, SUBTLE);
        height = bodyText(content.detail.body, height + 54, 27);
        if (m.hasItems) {
          leftLabel(scroll.content, "邮件附件", -height - 18, 25);
          height += 46;
          for (const item of content.detail.rewards) { reward(item, 14, -height - 41, WIDTH - 28); height += 82; }
          action("领取附件", () => actions.claimMail(m));
        } else if (content.confirmingDelete) {
          button(footer, "取消", -119, 0, 208, busy ? undefined : () => actions.confirmDelete(false));
          button(footer, "确认删除", 119, 0, 208, busy ? undefined : () => actions.deleteMail(m), true);
        } else if (canDeleteMail(m)) {
          button(footer, "删除邮件", 0, 0, 224, busy ? undefined : () => actions.confirmDelete(true));
        }
        break;
      }
      case "notices":
        if (!content.notices.length) message("暂无公告");
        content.notices.forEach((n, i) => row(-55 - 110 * i, n.title, n.summary || date(n.startAt), n.read ? "" : "未读",
          busy ? undefined : () => actions.readNotice(n.id)));
        height = content.notices.length * 110;
        break;
      case "notice":
        height = bodyText(content.notice.title, 6, 32);
        leftLabel(scroll.content, date(content.notice.startAt), -height - 14, 23, SUBTLE);
        height = bodyText(content.notice.body, height + 54, 27);
        break;
      case "checkin":
        leftLabel(scroll.content, `本月已签到 ${content.checkin.count} 天`, -60, 34);
        leftLabel(scroll.content, "每日 00:00（UTC+8）刷新", -111, 24, SUBTLE);
        divider(-151);
        reward(CHECKIN_REWARD, 14, -214, WIDTH - 28);
        action(content.checkin.signedToday ? "今日已签到" : "签到", content.checkin.signedToday ? undefined : actions.signIn);
        break;
      case "loginDay":
        content.days.forEach(({ day, status }, i) => {
          const y = -58 - i * 116;
          leftLabel(scroll.content, `第 ${day} 天`, y, 26, INK, 94, 14 + 47);
          const item = LOGIN_DAY_REWARDS[day - 1];
          if (item) reward(item, 122, y, 292);
          if (status === "available") {
            button(scroll.content, "领取", 506, y, 148, busy ? undefined : () => { if (scroll.moved() < 12) actions.claimLoginDay(day); }, true);
          } else uiLabel(scroll.content, "status", status === "claimed" ? "已领取" : "未解锁", 506, y, 148, 44, 23, SUBTLE);
          divider(y - 58);
        });
        if (!content.days.length) message("暂无登录奖励");
        height = content.days.length * 116;
        break;
      case "redeem":
        action(busy ? "兑换中…" : "兑换", () => actions.redeem(edit.string));
        break;
    }
    contentHeight = height;
    scroll.resize(height);
    setOffset(offset);
  };
  return {
    root, draw,
    clearCode() { edit.string = ""; },
    hide() { edit.blur(); edit.string = ""; root.active = false; lastContentKey = ""; repaint = undefined; },
  };
}

export type WelfareContent = Content;

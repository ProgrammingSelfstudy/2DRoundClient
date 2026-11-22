import { Color, HorizontalTextAlignment, Label, Node, Sprite, UIOpacity, UITransform, type SpriteFrame } from "cc";
import { atlasFrame, spriteFrame } from "./cdn";
import { H, W } from "./design";
import {
  addRichText, buildGoodsCell, buildInventoryDialog, caption, COMMON, inventoryWindow, loadInventoryArt,
  loadInventoryLayout, picture, place, sizeOf, touch,
} from "./inventorydialog";
import { plainText, uiLabel, uiNode, uiScroll } from "./moduleui";
import { buildRewardTip } from "./inventorytips";
import { buildLayout, setRawSprite } from "./ui";
import { canDeleteMail, mailNeedsAttention, type MailDetail, type MailSummary, type Notice } from "./mailwelfaredata";

export type InboxTab = "mail" | "notice";
export type InboxDetail = { mail: MailSummary; detail: MailDetail } | { notice: Notice };
interface InboxState {
  tab: InboxTab;
  mails: MailSummary[];
  notices: Notice[];
  detail?: InboxDetail;
  loading: boolean;
  failed: boolean;
}
interface InboxActions {
  close(): void;
  back(): void;
  select(tab: InboxTab): void;
  readMail(mail: MailSummary): void;
  readNotice(id: number): void;
  claimMail(mail: MailSummary): void;
  claimAll(): void;
  deleteMail(mail: MailSummary): void;
  deleteRead(): void;
  notice(text: string): void;
}

const MAIL_ATLAS = "ui/mail/mail.json";
const EMPTY_INK = new Color(100, 50, 35);
const TAB_INK = new Color(248, 194, 60);
const TAB_OUTLINE = new Color(2, 0, 25);
const CLAIM_OUTLINE = new Color(108, 43, 0), DELETE_OUTLINE = new Color(43, 97, 13);
const BUTTON_CAP = [17, 17, 30, 29];

const label = (node: Node) => node.getComponent(Label)!;
const text = (node: Node, value: string) => { label(node).string = plainText(value); };

function fitText(node: Node, value: string, width: number, align: HorizontalTextAlignment) {
  const l = label(node);
  sizeOf(node).setContentSize(width, l.lineHeight);
  l.horizontalAlign = align;
  l.enableWrapText = false;
  l.string = plainText(value);
}

function duration(seconds: number): string {
  if (seconds >= 86400) return `${Math.floor(seconds / 86400)}天`;
  if (seconds >= 3600) return `${Math.floor(seconds / 3600)}小时`;
  if (seconds >= 60) return `${Math.floor(seconds / 60)}分钟`;
  return `${Math.max(0, Math.floor(seconds))}秒`;
}

const relativeTime = (sentAt: number) => sentAt > 0 ? `${duration(Date.now() / 1000 - sentAt)}前` : "";

function letterFrame(frames: SpriteFrame[], mail: MailSummary) {
  if (mail.status === 0) return frames[mail.hasItems ? 1 : 0];
  return frames[mail.hasItems ? 3 : 2];
}

function buttonCaption(node: Node, value: string, outline: Color) {
  caption(node, value);
  const l = label(node.getChildByName("text")!);
  l.outlineColor = outline;
  l.outlineWidth = 2;
}

function wheel(view: Node, scroll: ReturnType<typeof uiScroll>) {
  view.on(Node.EventType.MOUSE_WHEEL, (e: { getScrollY(): number }) => scroll.scrollTo(scroll.offset() - e.getScrollY()));
}

export async function buildMailWelfareView(parent: Node, popup: Node, actions: InboxActions) {
  const root = uiNode(parent, "mail_welfare_inbox", 0, 0, W, H);
  root.active = false;
  try {
    const [inbox, inboxTree, rowTree, frames, emptyFrame] = await Promise.all([
      inventoryWindow(root, "common/common_window_tab", actions.close),
      loadInventoryLayout("mail/mail_window"),
      loadInventoryLayout("mail/mail_item"),
      Promise.all(Array.from({ length: 4 }, (_, i) => atlasFrame(MAIL_ATLAS, `mail_icon${i + 1}.png`))),
      spriteFrame("bg/bigbg_3.webp"),
    ]);
    inbox.root.name = "mail_window";
    inbox.byName.get("background")!.active = false; // BaseView hides the placeholder background on WinType.Full.
    fitText(inbox.byName.get("win_title")!, "邮箱", 200, HorizontalTextAlignment.CENTER);
    for (const i of [3, 4]) inbox.byName.get(`tab_btn_${i}`)!.active = false;
    const tabs = (["mail", "notice"] as const).map((key, i) => {
      const node = inbox.byName.get(`tab_btn_${i + 1}`)!;
      const title = node.getChildByName("title")!;
      text(title, key === "mail" ? "邮件" : "公告");
      label(title).outlineColor = TAB_OUTLINE;
      touch(node, () => actions.select(key));
      return { key, title, selected: node.getChildByName("select_bg")!, badge: node.getChildByName("tab_tips")!,
        count: node.getChildByName("red_num")! };
    });
    const contents = await buildLayout(inboxTree, inbox.byName.get("container")!, { panelImages: true });
    place(contents.root, 10, 30); // MailWindow.open_callback measures from the container's lower left.
    const viewport = contents.byName.get("good_cons")!, paper = contents.byName.get("scrollCon")!;
    const [rowWidth, rowHeight] = rowTree.size!;
    // The CSB viewport is 615 px wide. The 616 px cell fits between the paper's 3 px margins.
    const listWidth = Math.max(sizeOf(viewport).width, rowWidth);
    const get = contents.byName.get("get_btn")!, del = contents.byName.get("del_btn")!;
    buttonCaption(get, "一键领取", CLAIM_OUTLINE);
    buttonCaption(del, "删除已读", DELETE_OUTLINE);
    touch(get, actions.claimAll);
    touch(del, actions.deleteRead);
    const scroll = uiScroll(viewport);
    wheel(viewport, scroll);

    const container = contents.byName.get("main_container")!;
    const empty = picture(container, "empty_mark", 311, 505);
    sizeOf(empty.node).setAnchorPoint(.5, 1);
    empty.spriteFrame = emptyFrame;
    const emptyText = uiLabel(empty.node, "empty_label", "", 0, 0, 330, 34, 26, EMPTY_INK);
    sizeOf(emptyText.node).setAnchorPoint(.5, 0);
    place(emptyText.node, sizeOf(empty.node).width / 2, -35);

    let previous: (MailSummary | Notice)[] = [];
    let activeTab: InboxTab | undefined;
    let revision = 0;
    let retry = false;
    touch(empty.node, () => { if (retry && activeTab) actions.select(activeTab); });
    async function cell(staging: Node, row: MailSummary | Notice, index: number) {
      const { root: rowRoot, byName } = await buildLayout(rowTree, staging, { panelImages: true });
      const isMail = "subject" in row;
      rowRoot.name = isMail ? `mail_${row.srv_id}_${row.id}` : `notice_${row.id}`;
      const mail = byName.get("mail_con")!, notice = byName.get("notice_con")!;
      mail.active = isMail;
      notice.active = !isMail;
      rowRoot.addComponent(UIOpacity).opacity = (isMail ? row.status !== 0 : row.read) ? 178 : 255;
      if (isMail) {
        setRawSprite(mail.getChildByName("icon")!, letterFrame(frames, row));
        fitText(mail.getChildByName("title")!, row.subject, 361, HorizontalTextAlignment.LEFT);
        fitText(mail.getChildByName("time")!, relativeTime(row.sentAt), 92, HorizontalTextAlignment.RIGHT);
        const unread = mail.getChildByName("unread")!;
        fitText(unread, "未读", 70, HorizontalTextAlignment.CENTER);
        unread.active = row.status === 0;
      } else {
        fitText(notice.getChildByName("title")!, row.title, 550, HorizontalTextAlignment.LEFT);
        fitText(notice.getChildByName("content")!, row.summary, 550, HorizontalTextAlignment.LEFT);
      }
      rowRoot.setPosition(0, -(index + 1) * rowHeight, 0); // The CSB cell origin is at its bottom left.
      touch(rowRoot, () => {
        if (scroll.moved() > 20) return;
        if (isMail) actions.readMail(row);
        else actions.readNotice(row.id);
      });
      return rowRoot;
    }

    const detailLayer = uiNode(popup, "mail_detail_layer", 0, 0, W, H);
    detailLayer.active = false;
    root.once(Node.EventType.NODE_DESTROYED, () => detailLayer.destroy());
    const detail = await buildMailDetail(detailLayer, frames, actions);
    function draw(state: InboxState) {
      for (const tab of tabs) {
        const selected = tab.key === state.tab;
        tab.selected.active = selected;
        label(tab.title).color = selected ? Color.WHITE : TAB_INK;
        const count = tab.key === "mail" ? state.mails.filter(mailNeedsAttention).length
          : state.notices.filter(n => !n.read).length;
        tab.badge.active = tab.count.active = count > 0;
        text(tab.count, String(count));
      }
      const isMail = state.tab === "mail";
      get.active = del.active = isMail;
      const rows = state.loading || state.failed ? [] : isMail ? state.mails : state.notices;
      const switched = activeTab !== state.tab;
      if (switched || rows.length !== previous.length || rows.some((row, i) => row !== previous[i])) {
        const offset = switched ? 0 : scroll.offset();
        activeTab = state.tab;
        previous = rows;
        const drawing = ++revision;
        for (const child of scroll.content.children) child.active = false;
        scroll.clear();
        sizeOf(paper).setContentSize(622, isMail ? 711 : 775);
        sizeOf(viewport).setContentSize(listWidth, isMail ? 696 : 761);
        scroll.resize(rows.length * rowHeight);
        scroll.scrollTo(offset);
        if (rows.length) {
          const staging = new Node("mail_rows");
          staging.layer = root.layer;
          void Promise.all(rows.map((row, index) => cell(staging, row, index))).then(nodes => {
            if (drawing !== revision || !root.isValid) { staging.destroy(); return; }
            nodes.forEach((node, index) => node.setSiblingIndex(index));
            scroll.content.addChild(staging);
          }, () => {
            staging.destroy();
            if (drawing === revision && root.activeInHierarchy) actions.notice("邮件列表资源加载失败");
          });
        }
      }
      retry = state.failed;
      empty.node.active = !rows.length;
      emptyText.string = state.loading ? "正在加载…" : state.failed ? "加载失败，点击重试"
        : isMail ? "暂时没有邮件" : "暂时没有公告";
      if (state.detail && !detailLayer.active) detailLayer.setSiblingIndex(popup.children.length - 1);
      detailLayer.active = !!state.detail;
      detail.draw(state.detail);
    }

    return { root, draw, hide() {
      detailLayer.active = false;
      detail.draw();
      root.active = false;
    } };
  } catch (error) { root.destroy(); throw error; }
}

async function buildMailDetail(parent: Node, frames: SpriteFrame[], actions: InboxActions) {
  const [built, art, takeFrame, deleteFrame] = await Promise.all([
    inventoryWindow(parent, "mail/mail_info_window", actions.back),
    loadInventoryArt(),
    atlasFrame(COMMON, "common_1017.png", BUTTON_CAP),
    atlasFrame(COMMON, "common_1018.png", BUTTON_CAP),
  ]);
  const tip = await buildInventoryDialog(parent);
  const { root, byName } = built;
  root.name = "mail_info_window";
  root.active = false;
  byName.get("goods_reple")!.active = false;
  const info = byName.get("info_container")!, heading = byName.get("title_container")!;
  const goods = info.getChildByName("goods_container")!, expiry = info.getChildByName("youxiao")!;
  const title = heading.getChildByName("title")!, time = heading.getChildByName("time")!, icon = heading.getChildByName("icon")!;
  const action = byName.get("btn")!;
  const goodsView = uiNode(goods, "goods_scroll", 0, 0, sizeOf(info).width - 10, 120);
  sizeOf(goodsView).setAnchorPoint(0, 0);
  place(goodsView, 5, 35);
  const attachments = uiScroll(goodsView, "x");
  const bodyView = uiNode(info, "mail_body_scroll", 0, 0, sizeOf(info).width, 330);
  sizeOf(bodyView).setAnchorPoint(0, 0);
  const body = uiScroll(bodyView);
  wheel(bodyView, body);
  body.content.addChild(expiry);
  text(goods.getChildByName("goods_title")!, "领取奖励");

  let shown: InboxDetail | undefined;
  let revision = 0;
  touch(action, () => {
    if (!shown || !("mail" in shown)) return;
    if (shown.mail.hasItems) actions.claimMail(shown.mail);
    else actions.deleteMail(shown.mail);
  });
  function draw(next?: InboxDetail) {
    root.active = !!next;
    const same = next && shown && ("mail" in next
      ? "mail" in shown && shown.mail === next.mail && shown.detail === next.detail
      : "notice" in shown && shown.notice === next.notice);
    if (same) return;
    tip.close();
    shown = next;
    const drawing = ++revision;
    for (const child of attachments.content.children) child.active = false;
    attachments.clear();
    for (const child of body.content.children.slice()) {
      if (child !== expiry) { child.active = false; child.destroy(); }
    }
    if (!next) return;

    const mail = "mail" in next ? next.mail : undefined;
    const notice = "notice" in next ? next.notice : undefined;
    const rewards = "mail" in next && mail?.hasItems && mail.type !== 3 ? next.detail.rewards : [];
    const hasRewards = rewards.length > 0;
    const bodyText = "mail" in next ? next.detail.body : next.notice.body;
    text(byName.get("win_title")!, mail ? "邮件" : "公告");
    fitText(title, mail?.subject ?? notice!.title, 335, HorizontalTextAlignment.LEFT);
    time.active = !!mail;
    fitText(time, mail ? relativeTime(mail.sentAt) : "", 132, HorizontalTextAlignment.RIGHT);
    setRawSprite(icon, mail ? letterFrame(frames, mail) : frames[notice!.read ? 2 : 0]);
    goods.active = hasRewards;
    action.active = hasRewards || (!!mail && mail.type !== 3 && canDeleteMail(mail));
    action.getComponent(Sprite)!.spriteFrame = hasRewards ? takeFrame : deleteFrame;
    buttonCaption(action, hasRewards ? "领取" : "删除", hasRewards ? CLAIM_OUTLINE : DELETE_OUTLINE);
    const bagSlots = rewards.filter(item => !item.asset).length;
    const takeLabel = goods.getChildByName("take_label")!;
    takeLabel.active = bagSlots > 0;
    fitText(takeLabel, `占用背包空间：${bagSlots}`, 300, HorizontalTextAlignment.CENTER);

    // MailInfoWindow switches the scroll between its 330 px and 522 px viewports.
    place(bodyView, 0, hasRewards ? 194 : 4);
    const height = hasRewards ? 330 : sizeOf(info).height - 8;
    sizeOf(bodyView).setContentSize(sizeOf(info).width, height);
    const top = mail ? 50 : 5;
    const rich = bodyText.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&#039;/g, "'")
      .replace(/&quot;/g, '"').replace(/fontcolor=(['"]?)([\da-f]{6})(?=[ "'>])/gi, "fontcolor=$1#$2");
    const bodyLabel = addRichText(body.content, rich, 20, -top, 525, 24, Color.WHITE);
    expiry.active = !!mail?.expiresAt;
    fitText(expiry, mail?.expiresAt ? `有效期：${duration(mail.expiresAt - Date.now() / 1000)}` : "", 275, HorizontalTextAlignment.RIGHT);
    place(expiry, sizeOf(info).width - 20, -25);
    body.resize(Math.max(height, sizeOf(bodyLabel).height + top));
    body.scrollTo(0);

    if (hasRewards) {
      // BackPackItem positions alternate around the centre of the original 120 px horizontal scroll.
      const pitch = 119 + 16;
      const width = Math.max(rewards.length * (119 + 10), sizeOf(goodsView).width);
      attachments.resize(Math.max(width, rewards.length * pitch));
      const staging = new Node("mail_attachments");
      staging.layer = root.layer;
      const transform = staging.addComponent(UITransform);
      transform.setContentSize(0, 0);
      transform.setAnchorPoint(0, 1);
      void Promise.all(rewards.map(async (reward, i) => {
        const item = await buildGoodsCell(staging, art);
        const center = Math.max(width, rewards.length * pitch) / 2;
        const dx = rewards.length % 2 ? Math.ceil(i / 2) * (i % 2 ? -pitch : pitch)
          : (Math.floor(i / 2) + .5) * (i % 2 ? pitch : -pitch);
        item.move(center + dx, -60);
        item.root.name = `attachment_${i + 1}`;
        item.show({ base_id: reward.id, quantity: reward.quantity }, { count: true });
        touch(item.root, () => {
          if (attachments.moved() > 20) return;
          const scope = tip.open(root);
          void scope.push(target => buildRewardTip(target, scope.back, art, reward.id, reward.quantity))
            .catch(() => { if (scope.active()) actions.notice("附件详情资源加载失败"); });
        });
      })).then(() => {
        if (drawing !== revision || !root.isValid) { staging.destroy(); return; }
        attachments.content.addChild(staging);
      }, () => {
        staging.destroy();
        if (drawing === revision && root.activeInHierarchy) actions.notice("邮件附件图片加载失败");
      });
    }
  }
  return { draw };
}

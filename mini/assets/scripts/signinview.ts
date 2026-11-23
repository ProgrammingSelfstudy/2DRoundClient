import { BlockInputEvents, Color, EditBox, HorizontalTextAlignment, Label, Mask, Node, VerticalTextAlignment, view } from "cc";
import { atlasFrame, hasFile, loadJson, spriteFrame } from "./cdn";
import { H, W } from "./design";
import {
  buildGoodsCell, caption, COMMON, loadInventoryArt, loadInventoryLayout, picture, place, sizeOf, touch,
} from "./inventorydialog";
import { uiLabel, uiNode, uiScroll, WHITE } from "./moduleui";
import { spineNode } from "./spine";
import { blockInput, buildLayout, setRawSprite } from "./ui";
import { dragScroll } from "./widgets";
import type { Checkin, WelfareArt } from "./mailwelfaredata";

interface SignInActions {
  close(): void;
  retry(): void;
  sign(): void;
  redeem(code: string): void;
  notice(text: string): void;
}

const READY_EFFECT = "spine/fx/E31314/action"; // EffectData 262 in SignItem.

export async function buildSignInView(parent: Node, popup: Node, actions: SignInActions) {
  const [mainTree, tabTree, signTree, cellTree, config, items, background, paper, strip, banner, selected] = await Promise.all([
    loadInventoryLayout("welfare/welfare_main_view"), loadInventoryLayout("welfare/welfare_tab"),
    loadInventoryLayout("welfare/sign_panel"), loadInventoryLayout("welfare/sign_item"),
    loadJson<WelfareArt>("tables/mail_welfare_ui.json"), loadInventoryArt(),
    spriteFrame("bg/welfare/welfare_bg.webp"), spriteFrame("bg/welfare/welfare_bg_1.webp"),
    spriteFrame("bg/welfare/welfare_tab.webp"), spriteFrame("ui/welfare/welfare_banner/txt_cn_welfare_banner2.webp"),
    atlasFrame("ui/welfaretab/welfaretab.json", "welfaretab_1.png"),
  ]);
  const root = uiNode(parent, "welfare", 0, 0, W, H);
  root.active = false;
  try {
    const { root: page, byName } = await buildLayout(mainTree, root, { panelImages: true });
    page.name = "welfare_main_view";
    page.setPosition(-W / 2, -H / 2, 0);
    blockInput(page, W, H);
    const backdrop = byName.get("background")!;
    setRawSprite(backdrop, background);
    setRawSprite(byName.get("tab_sprite_bg")!, paper);
    setRawSprite(byName.get("sprite_tab")!, strip);
    const body = page.getChildByName("main_container")!, close = byName.get("close_btn")!;
    const tabs = byName.get("scroll_container")!;
    const fitScreen = () => {
      const height = view.getVisibleSize().height;
      const extra = (height - H) / 2;
      place(tabs, W / 2, H + extra);
      place(body, W / 2, H + extra - 196);
      place(close, 89, 108 + 20 + 25 - extra); // MainUiView.getBottomHeight adds 20 to the 108 px bar.
      const scale = Math.max(1, height / H);
      backdrop.setScale(scale, scale, 1);
    };
    fitScreen();
    view.on("design-resolution-changed", fitScreen);
    page.once(Node.EventType.NODE_DESTROYED, () => view.off("design-resolution-changed", fitScreen));
    touch(close, actions.close);
    const panel = await buildLayout(signTree, byName.get("container")!, { panelImages: true });
    place(panel.root, -40, -40); // SignPanel.configUI.
    setRawSprite(panel.byName.get("title_img")!, banner);
    touch(panel.byName.get("tips_btn")!, () => actions.notice("每天可签到一次，签到次数按北京时间每月重置"));
    const viewport = panel.byName.get("goods_con")!, empty = panel.byName.get("empty_tips")!;
    const emptyText = empty.getChildByName("label")!.getComponent(Label)!;
    sizeOf(emptyText.node).setContentSize(330, emptyText.lineHeight);
    const scroll = uiScroll(viewport);
    viewport.on(Node.EventType.MOUSE_WHEEL, (e: { getScrollY(): number }) => scroll.scrollTo(scroll.offset() - e.getScrollY()));
    let state: Checkin | undefined;
    let activeMonth = -1;
    let failed = false;
    touch(empty, () => { if (failed) actions.retry(); });

    const redeem = await buildRedeemDialog(popup, actions.redeem);
    root.once(Node.EventType.NODE_DESTROYED, () => redeem.root.destroy());
    const tabInfo = [
      { title: "签到", icon: 3, tap: redeem.hide },
      { title: "礼包兑换", icon: 83, tap: redeem.open },
    ];
    const { width, height } = sizeOf(tabs);
    const inset = 50, step = 78 + inset, centerY = 79; // WelfareMainWindow.createSubType.
    const innerWidth = Math.max(width, tabInfo.length * step + inset);
    // Like the Lua createScrollView, both the mask and inner container start at the viewport's lower left.
    const tabClip = uiNode(tabs, "scroll_clip", 0, 0, width, height);
    sizeOf(tabClip).setAnchorPoint(0, 0);
    place(tabClip, 0, 0);
    tabClip.addComponent(Mask).type = Mask.Type.GRAPHICS_RECT;
    const inner = uiNode(tabClip, "tab_inner", 0, 0, innerWidth, height);
    sizeOf(inner).setAnchorPoint(0, 0);
    const tabScroll = dragScroll(tabClip, inner, "x");
    tabScroll.range(width - innerWidth, 0);
    const [tabWidth, tabHeight] = tabTree.size!;
    await Promise.all(tabInfo.map(async (tab, i) => {
      const button = uiNode(inner, i === 0 ? "sign_tab" : "redeem_tab", 0, 0, tabWidth, tabHeight);
      sizeOf(button).setAnchorPoint(0, .5); // WelfareTab.ctor wraps the CSB at its lower left.
      place(button, inset + i * step, centerY);
      const { root: art, byName: parts } = await buildLayout(tabTree, button, { panelImages: true });
      place(art, 0, 0);
      parts.get("name")!.getComponent(Label)!.string = tab.title;
      parts.get("red_point")!.active = false;
      const frame = await spriteFrame(`ui/welfare/action_icon/welfare_icon_${tab.icon}.webp`);
      setRawSprite(parts.get("icon")!, frame);
      const glow = setRawSprite(parts.get("select")!, selected).node;
      const glowTop = centerY - tabHeight / 2 + glow.position.y + sizeOf(glow).height;
      // The raw frame is 211 px tall and extends 3 px beyond the viewport at the CSB position.
      glow.setPosition(glow.position.x, glow.position.y - Math.max(0, glowTop - height), 0);
      glow.active = i === 0;
      touch(button, tab.tap);
    }));
    for (const name of ["top_sprite1", "top_sprite2"]) {
      const node = byName.get(name)!;
      node.setSiblingIndex(tabs.children.length - 1);
    }

    const cells = await Promise.all(Array.from({ length: Math.max(...config.checkin.map(days => days.length)) }, async (_, i) => {
      const { root: cell, byName: parts } = await buildLayout(cellTree, scroll.content, { panelImages: true });
      cell.name = `sign_day_${i + 1}`;
      const holder = parts.get("main_container")!, stamp = parts.get("get")!;
      parts.get("get2")!.active = false;
      const item = await buildGoodsCell(holder, items, .9);
      item.move(53.5, 53.5);
      stamp.setSiblingIndex(holder.children.length - 1);
      const day = uiLabel(cell, "sign_day_label", "", 53.5, 117, 130, 20, 16, WHITE);
      day.enableWrapText = false;
      day.enableOutline = true;
      day.outlineColor = new Color(60, 30, 10);
      day.outlineWidth = 2;
      // SignPanel uses five columns, 107 px tiles and 28/30 px gutters.
      cell.setPosition(25 + i % 5 * 135, -21 - Math.floor(i / 5) * 137 - 107, 0);
      cell.setSiblingIndex(i);
      touch(cell, () => {
        if (!state || scroll.moved() > 20) return;
        if (i === state.count && !state.signedToday) actions.sign();
        else if (i >= state.count) actions.notice("未达到签到天数");
        else actions.notice(state.signedToday && i === state.count - 1 ? "今天已经签到过了" : "该档签到奖励已领取");
      });
      return { cell, holder, item, stamp, day };
    }));
    const ready = hasFile(`${READY_EFFECT}.json`)
      ? (await spineNode(READY_EFFECT, "action", scroll.content)).node : undefined;
    if (ready) ready.name = "sign_available";

    function draw(checkin: Checkin | undefined, loadFailed: boolean, now: number) {
      state = checkin;
      failed = loadFailed;
      const month = new Date(now + 8 * 3_600_000).getUTCMonth();
      const days = config.checkin[month];
      const available = checkin && !checkin.signedToday ? checkin.count : -1;
      if (ready) ready.active = available >= 0 && available < days.length;
      cells.forEach(({ cell, holder, item, stamp, day }, i) => {
        cell.active = !!checkin && i < days.length;
        if (!cell.active) return;
        const [bid, count] = days[i][0];
        if (activeMonth !== month) item.show({ base_id: bid, quantity: count }, { count: true });
        stamp.active = i < checkin.count;
        day.string = `第${i + 1}天${stamp.active ? "" : i === available ? " 开始签到" : " 未到"}`;
        if (ready && i === available) {
          holder.addChild(ready);
          place(ready, 53.5, 53.5);
        }
      });
      if (checkin) activeMonth = month;
      scroll.resize(21 + (Math.ceil(days.length / 5) - 1) * 137 + 107);
      empty.active = !checkin;
      emptyText.string = loadFailed ? "加载失败，点击重试" : "正在加载…";
    }
    return { root, draw, hide() { redeem.hide(); root.active = false; }, redeemed: redeem.hide };
  } catch (error) { root.destroy(); throw error; }
}

async function buildRedeemDialog(parent: Node, submit: (code: string) => void) {
  const [tree, inputFrame] = await Promise.all([
    loadInventoryLayout("common/common_alert"), atlasFrame(COMMON, "common_1021.png", [13, 16, 14, 18]),
  ]);
  const { root, byName } = await buildLayout(tree, parent, { panelImages: true });
  root.name = "redeem_dialog";
  root.active = false;
  root.setPosition(-W / 2, -H / 2, 0);
  blockInput(root, W, H);
  const shade = byName.get("background_panel")!;
  byName.get("main_panel")!.addComponent(BlockInputEvents);
  sizeOf(shade).setContentSize(W * 3, H * 3);
  const hide = () => { root.active = false; edit.string = ""; };
  touch(shade, hide);
  touch(byName.get("close_btn")!, hide);
  for (const name of ["line", "cancel_btn", "title_container"]) byName.get(name)!.active = false;
  const panel = byName.get("main_container")!;
  const ok = byName.get("ok_btn")!;
  place(ok, sizeOf(panel).width / 2 + 16, 62);
  caption(ok, "兑换");
  // CommonAlert.createInputContainer places the field from the content panel's lower left.
  const field = picture(panel, "code_input", sizeOf(panel).width / 2, 105, 300, 60).node;
  const editLabel = (name: string, color: Color) => {
    const label = uiLabel(field, name, "", 0, 0, 300, 60, 25, color);
    sizeOf(label.node).setAnchorPoint(0, 1); // EditBox positions its labels by their top-left corner.
    label.horizontalAlign = HorizontalTextAlignment.LEFT;
    label.overflow = Label.Overflow.CLAMP;
    return label;
  };
  const edit = field.addComponent(EditBox);
  edit.backgroundImage = inputFrame; // EditBox sets the Sprite's frame when it is enabled.
  edit.textLabel = editLabel("code", new Color(105, 55, 7));
  edit.placeholderLabel = editLabel("placeholder", new Color(70, 90, 120));
  edit.placeholder = "请输入正确的兑换码";
  edit.maxLength = 32;
  edit.inputMode = EditBox.InputMode.SINGLE_LINE;
  edit.textLabel.verticalAlign = VerticalTextAlignment.CENTER;
  edit.returnType = EditBox.KeyboardReturnType.DONE;
  touch(ok, () => submit(edit.string));
  return {
    root, hide, open() {
      root.setSiblingIndex(parent.children.length - 1);
      root.active = true;
    },
  };
}

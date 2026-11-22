import { BlockInputEvents, Color, EditBox, HorizontalTextAlignment, Label, Node, VerticalTextAlignment } from "cc";
import { atlasFrame, loadJson, spriteFrame } from "./cdn";
import { H, W } from "./design";
import {
  buildGoodsCell, caption, COMMON, loadInventoryArt, loadInventoryLayout, picture, place, sizeOf, touch,
} from "./inventorydialog";
import { uiLabel, uiNode, uiScroll } from "./moduleui";
import { blockInput, buildLayout, setRawSprite } from "./ui";
import type { Checkin, WelfareArt } from "./mailwelfaredata";

interface SignInActions {
  close(): void;
  retry(): void;
  sign(): void;
  redeem(code: string): void;
  notice(text: string): void;
}

export async function buildSignInView(parent: Node, actions: SignInActions) {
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
    setRawSprite(byName.get("background")!, background);
    setRawSprite(byName.get("tab_sprite_bg")!, paper);
    setRawSprite(byName.get("sprite_tab")!, strip);
    place(page.getChildByName("main_container")!, W / 2, H - 196);
    touch(byName.get("close_btn")!, actions.close);
    const tabs = byName.get("scroll_container")!;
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
    let failed = false;
    touch(empty, () => { if (failed) actions.retry(); });

    const redeem = await buildRedeemDialog(root, actions.redeem);
    const tabInfo = [
      { title: "签到", icon: 3, tap: redeem.hide },
      { title: "礼包兑换", icon: 83, tap: redeem.open },
    ];
    for (const [i, tab] of tabInfo.entries()) {
      const { root: button, byName: parts } = await buildLayout(tabTree, tabs, { panelImages: true });
      button.name = i === 0 ? "sign_tab" : "redeem_tab";
      place(button, 50 + i * 128, 79 - 166 / 2);
      parts.get("name")!.getComponent(Label)!.string = tab.title;
      parts.get("red_point")!.active = false;
      const frame = await spriteFrame(`ui/welfare/action_icon/welfare_icon_${tab.icon}.webp`);
      setRawSprite(parts.get("icon")!, frame);
      setRawSprite(parts.get("select")!, selected).node.active = i === 0;
      touch(button, tab.tap);
    }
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
      // SignPanel uses five columns, 107 px tiles and 28/30 px gutters.
      cell.setPosition(25 + i % 5 * 135, -21 - Math.floor(i / 5) * 137 - 107, 0);
      cell.setSiblingIndex(i);
      touch(cell, () => {
        if (!state || scroll.moved() > 20) return;
        if (i === state.count && !state.signedToday) actions.sign();
        else actions.notice(i < state.count ? "今天已经签到过了" : "未达到签到天数");
      });
      return { cell, item, stamp };
    }));

    function draw(checkin: Checkin | undefined, loadFailed: boolean, now: number) {
      state = checkin;
      failed = loadFailed;
      const month = new Date(now + 8 * 3_600_000).getUTCMonth();
      const days = config.checkin[month];
      cells.forEach(({ cell, item, stamp }, i) => {
        cell.active = !!checkin && i < days.length;
        if (!cell.active) return;
        const [bid, count] = days[i][0];
        item.show({ base_id: bid, quantity: count }, { count: true });
        stamp.active = i < checkin.count;
      });
      scroll.resize(21 + (Math.ceil(days.length / 5) - 1) * 137 + 107);
      empty.active = !checkin;
      emptyText.string = loadFailed ? "加载失败，点击重试" : "正在加载…";
    }
    return { root, draw, hide() { redeem.hide(); root.active = false; }, redeemed: redeem.hide };
  } catch (error) { root.destroy(); throw error; }
}

async function buildRedeemDialog(parent: Node, submit: (code: string) => void) {
  const [tree, inputFrame] = await Promise.all([
    loadInventoryLayout("common/common_alert"), atlasFrame(COMMON, "common_1021.png"),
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
  const field = picture(panel, "code_input", sizeOf(panel).width / 2, 105, 300, 60);
  field.spriteFrame = inputFrame;
  const editLabel = (name: string, color: Color) => {
    const label = uiLabel(field.node, name, "", 0, 0, 280, 60, 25, color);
    label.horizontalAlign = HorizontalTextAlignment.LEFT;
    label.verticalAlign = VerticalTextAlignment.CENTER;
    label.overflow = Label.Overflow.CLAMP;
    label.enableWrapText = false;
    return label;
  };
  const edit = field.node.addComponent(EditBox);
  edit.textLabel = editLabel("code", new Color(51, 29, 15));
  edit.placeholderLabel = editLabel("placeholder", new Color(135, 119, 102));
  edit.placeholder = "请输入正确的兑换码";
  edit.maxLength = 32;
  edit.inputMode = EditBox.InputMode.SINGLE_LINE;
  edit.returnType = EditBox.KeyboardReturnType.DONE;
  touch(ok, () => submit(edit.string));
  return {
    hide, open() {
      root.setSiblingIndex(parent.children.length - 1);
      root.active = true;
    },
  };
}

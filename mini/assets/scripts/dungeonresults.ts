import { Color, Node, RichText, Sprite, Vec3, type EventTouch } from "cc";
import { atlasFrame } from "./cdn";
import { H, W } from "./design";
import type { DungeonReward } from "./dungeonrules";
import {
  COMMON, dungeonEffect, dungeonImage, dungeonRewardGrid, dungeonTap, dungeonText, dungeonWindow, fitDungeonBackground,
} from "./dungeonwidgets";
import { place, sizeOf } from "./inventorydialog";
import { uiButton, uiImage, uiLabel, uiNode } from "./moduleui";
import { blockInput, solidSprite } from "./ui";

export async function buildDungeonConfirm(parent: Node) {
  let done: ((value: boolean) => void) | undefined;
  const close = (accepted = false) => {
    root.active = false;
    done?.(accepted);
    done = undefined;
  };
  const { root, byName } = await dungeonWindow(parent, "common/common_alert", true, () => close());
  const body = byName.get("main_container")!;
  const copy = uiLabel(body, "dungeon_confirm_text", "", 0, 0, 518, 162, 26, new Color(93, 58, 34));
  dungeonText(byName.get("title_label")!, "提示");
  const ok = byName.get("ok_btn")!, cancel = byName.get("cancel_btn")!;
  dungeonText(ok.getChildByName("label")!, "确定");
  dungeonText(cancel.getChildByName("label")!, "取消");
  dungeonTap(ok, () => close(true));
  dungeonTap(cancel, () => close());
  dungeonTap(byName.get("close_btn")!, () => close());
  return {
    root, close,
    open(message: string) {
      close();
      copy.string = message;
      root.active = true;
      return new Promise<boolean>(resolve => { done = resolve; });
    },
  };
}

export async function buildDungeonRuleTip(parent: Node) {
  const root = uiNode(parent, "dungeon_rule_tip", -W / 2, -H / 2, W, H);
  sizeOf(root).setAnchorPoint(0, 0);
  root.active = false;
  blockInput(root, W, H);
  dungeonTap(root.getChildByName("block")!, () => { root.active = false; });
  const panel = await uiImage(root, "rule_frame", COMMON, "common_1092.png", 0, 0, 480, 160, [18, 18, 10, 10]);
  const message = uiNode(panel, "rule_text", 0, 0, 0, 0).addComponent(RichText);
  sizeOf(message.node).setAnchorPoint(0, 1);
  message.fontColor = new Color(197, 185, 158);
  message.fontSize = 24;
  message.lineHeight = 30;
  message.handleTouchEvent = false;
  return {
    root,
    open(text: string, button: Node, event: EventTouch, width: number) {
      const hit = event.getUILocation();
      const anchor = sizeOf(root).convertToNodeSpaceAR(new Vec3(hit.x, hit.y, 0));
      message.maxWidth = width;
      root.active = true;
      message.string = text;
      const { height } = sizeOf(message.node);
      sizeOf(panel).setContentSize(width + 80, height + 70);
      const x = Math.max((width + 80) / 2 + 8, Math.min(W - (width + 80) / 2 - 8, anchor.x));
      const y = Math.min(H - height / 2 - 39, anchor.y - sizeOf(button).height / 2 - height / 2 - 35);
      place(panel, x, Math.max(height / 2 + 39, y));
      place(message.node, 37, height + 35);
    },
  };
}

export async function buildDungeonSettlement(parent: Node, won: boolean) {
  const layout = won ? "battle/battle_result_view" : "battle/battle_fail_view";
  const { root, byName } = await dungeonWindow(parent, layout, true);
  const title = byName.get("title_container")!;
  const background = byName.get("background")!;
  const animation = won ? "action2" : "action";
  if (!won) {
    solidSprite(background, new Color(0, 0, 0, 204));
    solidSprite(byName.get("black_panel")!, new Color(0, 0, 0, 178));
  }
  fitDungeonBackground(root, background);
  if (won) {
    await Promise.all([
      dungeonImage(byName.get("Sprite_1")!, "bg/bigbg_97.webp"),
      dungeonImage(byName.get("Sprite_2")!, "bg/bigbg_98.webp"),
    ]);
  }
  const effect = await dungeonEffect(title, won ? "E51300" : "E51301", animation, 100, 20);
  const titleLine = uiLabel(root, "dungeon_result_source", "", 360, won ? 820 : 797.5, 640, 34, 24, new Color(255, 238, 172));
  const rewardsView = uiNode(root, "dungeon_result_rewards", 360, 623, 720, 210);
  const caption = uiLabel(root, "dungeon_result_rewards_label", won ? "获得物品" : "失败，不要气馁",
    360, won ? 775 : 732.5, 218, 38, won ? 22 : 20, Color.WHITE);
  if (won) {
    const left = await uiImage(root, "reward_divider_left", COMMON, "common_1094.png", 320, 790);
    left.setScale(-1, 1, 1);
    await uiImage(root, "reward_divider_right", COMMON, "common_1094.png", 400, 790);
    caption.node.setSiblingIndex(root.children.length - 1);
  }
  const timeLabel = uiLabel(root, "dungeon_auto_close", "", 365, 420, 450, 36, 22, Color.WHITE);
  const harm = byName.get("harm_btn")!;
  let statistics: (() => void) | undefined;
  let paused = false;
  dungeonTap(harm, () => statistics?.());
  let finished: (() => void) | undefined;
  let timer: ReturnType<typeof setInterval> | undefined;
  const close = () => {
    clearInterval(timer);
    root.active = false;
    statistics = undefined;
    paused = false;
    finished?.();
    finished = undefined;
  };
  const ok = await uiButton(root, "dungeon_result_confirm", "确 定", 360, 470, 162, 62, close);
  if (!won) {
    const back = await uiButton(root, "dungeon_result_return", "返回玩法", 590, 307.5, 162, 62, close);
    back.getComponent(Sprite)!.spriteFrame = await atlasFrame(COMMON, "common_1018.png", [17, 20, 24, 11]);
  }
  ok.setSiblingIndex(root.children.length - 1);
  const open = async (source: string, loot: DungeonReward[], current: () => boolean, autoSweep = false, onStats?: () => void) => {
    close();
    titleLine.string = source;
    place(ok, won ? (autoSweep ? 365 : 360) : 130, won ? 470 : 307.5);
    place(timeLabel.node, autoSweep ? 364 : 365, autoSweep ? 416 : won ? 420 : 407.5);
    const rewardsY = autoSweep ? 517.5 + 115 : 623;
    place(rewardsView, 360, rewardsY);
    sizeOf(rewardsView).setContentSize(720, autoSweep ? 230 : 210);
    for (const child of rewardsView.children.slice()) { child.removeFromParent(); child.destroy(); }
    if (loot.length) await dungeonRewardGrid(rewardsView, loot, 4, 149, autoSweep ? 1 : 1.3);
    if (!current()) return;
    if (autoSweep) timeLabel.string = source;
    else {
      let seconds = 10;
      timeLabel.string = `${seconds}秒后关闭`;
      timer = setInterval(() => {
        if (paused) return;
        seconds--;
        timeLabel.string = `${seconds}秒后关闭`;
        if (seconds <= 0) close();
      }, 1000);
    }
    statistics = onStats;
    harm.active = !!onStats;
    titleLine.node.active = !autoSweep;
    root.active = true;
    effect.setAnimation(0, animation, false);
    return new Promise<void>(resolve => { finished = resolve; });
  };
  root.once(Node.EventType.NODE_DESTROYED, close);
  return { root, open, close, pause(on: boolean) { paused = on; } };
}

export async function buildDungeonGains(parent: Node) {
  const { root, byName } = await dungeonWindow(parent, "mainui/item_exhibition_view", true, undefined, ["close_btn", "fun_btn"]);
  const title = byName.get("title_container")!, view = byName.get("scroll_view")!;
  const effect = await dungeonEffect(title, "E51020", "action3", 180, 39);
  let done: (() => void) | undefined;
  const close = () => {
    root.active = false;
    done?.();
    done = undefined;
  };
  dungeonTap(byName.get("background")!, close);
  dungeonTap(byName.get("confirm_btn")!, close);
  return {
    root, close,
    async open(loot: DungeonReward[], current: () => boolean) {
      close();
      for (const child of view.children.slice()) { child.removeFromParent(); child.destroy(); }
      await dungeonRewardGrid(view, loot, 5, 139, 1);
      if (!current()) return;
      root.active = true;
      effect.setAnimation(0, "action3", false);
      return new Promise<void>(resolve => { done = resolve; });
    },
  };
}

import { Color, Node, Sprite } from "cc";
import { atlasFrame } from "./cdn";
import { COMMON, dungeonEffect, dungeonImage, dungeonRewardGrid, dungeonTap, dungeonText, dungeonWindow, fitDungeonBackground } from "./dungeonwidgets";
import { place, sizeOf } from "./inventorydialog";
import { uiButton, uiImage, uiNode } from "./moduleui";
import { practiseLabel, type RewardPreview } from "./practisetowerpage";
import type { PractiseResult } from "./practisetowerrules";

interface ResultActions { close(): void; retry(): void; statistics(): void; preview: RewardPreview }

export async function buildPractiseResult(parent: Node, actions: ResultActions) {
  const { root, byName } = await dungeonWindow(parent, "battle/battle_result_view", true);
  root.name = "practise_tower_result";
  const at = (name: string) => byName.get(name)!;
  const panel = at("container"), title = at("title_container");
  fitDungeonBackground(root, at("background"));
  const [win, loss, damageBack, left, right, ok, retry, retryFrame] = await Promise.all([
    dungeonEffect(title, "E51300", "action2", 100, 20), dungeonEffect(title, "E51301", "action", 100, 52),
    uiImage(panel, "damage_background", COMMON, "common_90044.png", 0, 0),
    uiImage(panel, "result_divider_left", COMMON, "common_1094.png", 0, 0),
    uiImage(panel, "result_divider_right", COMMON, "common_1094.png", 0, 0),
    uiButton(root, "practise_result_confirm", "确定", 360, 470, 162, 62, actions.close),
    uiButton(root, "practise_result_retry", "重新挑战", 530, 470, 162, 62, actions.retry),
    atlasFrame(COMMON, "common_1018.png", [17, 20, 24, 11]),
    dungeonImage(at("Sprite_1"), "bg/bigbg_97.webp"), dungeonImage(at("Sprite_2"), "bg/bigbg_98.webp"),
  ]);
  retry.getComponent(Sprite)!.spriteFrame = retryFrame;
  dungeonText(ok.getChildByName("label")!, "确定").outlineColor = new Color(108, 43, 0);
  dungeonText(retry.getChildByName("label")!, "重新挑战").outlineColor = new Color(43, 97, 13);
  place(damageBack, 360, 415);
  damageBack.setScale(5, 1, 1);
  place(left, 320, 368);
  sizeOf(left).setAnchorPoint(0, .5);
  left.setScale(-1, 1, 1);
  place(right, 400, 368);
  sizeOf(right).setAnchorPoint(0, .5);
  const wheat = new Color(255, 238, 172);
  const fight = practiseLabel(panel, "practise_result_floor", 360, 455, 580, 24, wheat);
  const damage = practiseLabel(panel, "practise_result_damage", 360, 415, 485, 24, wheat);
  const caption = practiseLabel(panel, "practise_result_caption", 360, 368, 164, 22, wheat);
  const tip = practiseLabel(panel, "practise_result_tip", 360, 250, 650, 24, wheat);
  tip.string = "选择重新挑战后将再次挑战本次Boss关卡\n（不会额外消耗挑战次数，但本次挑战结果将失效）";
  const countdown = practiseLabel(root, "practise_result_countdown", 365, 420, 235, 22, Color.WHITE);
  const remaining = practiseLabel(root, "practise_result_retries", 530, 420, 200, 24, wheat);
  const rewards = uiNode(panel, "practise_result_rewards", 0, 0, 720, 230);
  place(rewards, 360, 245);
  const harm = at("harm_btn");
  dungeonText(at("harm_lab"), "数据统计", 130);
  dungeonTap(harm, actions.statistics);
  let timer: ReturnType<typeof setInterval> | undefined;
  let paused = false;
  const close = () => {
    clearInterval(timer);
    root.active = false;
    paused = false;
  };
  root.once(Node.EventType.NODE_DESTROYED, () => clearInterval(timer));
  return {
    root, close,
    pause(on: boolean) { paused = on; },
    async open(result: PractiseResult, canRetry: boolean, hasStats: boolean, current: () => boolean) {
      close();
      rewards.children.slice().forEach(child => { child.removeFromParent(); child.destroy(); });
      if (result.rewards.length) await dungeonRewardGrid(rewards, result.rewards, 4, 149, 1.3, item => actions.preview(root, item));
      if (!current()) return;
      const { won } = result;
      at("Sprite_1").active = at("Sprite_2").active = win.node.active = won;
      loss.node.active = !won;
      damage.string = `本次造成伤害：${result.damage}`;
      fight.string = `当前战斗：兔丼监狱 · 第${result.floor}层`;
      caption.string = won ? "获得物品" : "战斗提示";
      tip.node.active = retry.active = remaining.node.active = !won && canRetry;
      remaining.string = `剩余：${result.retries}次`;
      rewards.active = result.rewards.length > 0;
      harm.active = hasStats;
      place(ok, retry.active ? 190 : 360, 470);
      countdown.node.active = won;
      root.active = true;
      if (won) {
        win.setAnimation(0, "action2", false);
        let seconds = 10;
        countdown.string = `${seconds}秒后关闭`;
        timer = setInterval(() => {
          if (paused) return;
          countdown.string = `${--seconds}秒后关闭`;
          if (seconds <= 0) actions.close();
        }, 1000);
      } else loss.setAnimation(0, "action", false);
    },
  };
}

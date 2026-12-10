import { Color, Node, Sprite } from "cc";
import {
  ARENA_CHESTS, arenaAttemptCost, arenaChestStatus, type ArenaArt, type ArenaLobby, type ArenaOpponent,
  type ArenaRewards, type AttemptCost,
} from "./arenadata";
import { buildArenaRank } from "./arenarank";
import {
  COMMON, TICKET, arenaGoods, arenaHead, arenaImage, arenaLayout, arenaLine, arenaRows, arenaTabWindow, arenaTap,
  arenaText,
} from "./arenawidgets";
import { place, sizeOf } from "./inventorydialog";
import { WHITE, uiImage, uiNode } from "./moduleui";
import { playSpine, spineNode } from "./spine";

interface ArenaActions {
  close(): void;
  refresh(): void;
  defense(): void;
  buy(): void;
  reports(): void;
  rank(): void;
  shop(): void;
  challenge(opponent: ArenaOpponent): void;
  detail(opponent: ArenaOpponent): void;
  chest(count: number): void;
  skip(): void;
  unavailable(): void;
}

const TABS = ["挑战", "排名榜", "日常奖励", "排名奖励"];
const GREEN_OUTLINE = new Color(41, 74, 21);
const textTime = (sec: number) => [Math.floor(sec / 3600), Math.floor(sec / 60) % 60, sec % 60]
  .map(part => String(part).padStart(2, "0")).join(":");

export async function buildArenaPage(parent: Node, art: ArenaArt, actions: ArenaActions) {
  const w = await arenaTabWindow(parent, "arena_page", "竞技场", `bg/battle/${art.map}/b_bg.webp`, actions.close);
  const [panel, rank, row] = await Promise.all([
    arenaLayout(w.container, "arena/arena_loop_challenge_panel", ["add_times_bg_0", "tips"]),
    buildArenaRank(w.container),
    arenaLayout(w.container, "arena/arean_loop_challenge_item", ["same_guild", "Image_1"]),
  ]);
  panel.root.name = "arena_challenge_panel";
  place(panel.root, 0, 0);
  place(rank.root, 0, 0);
  const view = panel.node("scroll_container");
  const rows = arenaRows(view, row.root, 10, 5, 4);
  const statusLabel = arenaLine(view, "arena_list_status", "", 317, 211, 570, 24);
  const refresh = panel.node("refresh_btn");
  const refreshLabel = arenaText(refresh.getChildByName("label")!, "刷新", 144);
  const ticketLabel = arenaText(panel.node("text_add_time"), "", 112);
  const seasonLabel = arenaText(panel.node("time_label"), "", 116);
  const lootProgress = panel.node("box_bar").getComponent(Sprite)!;
  const weeklyCount = arenaText(panel.node("change_num"), "", 157);
  const skipCheck = panel.node("check_jump_fight");
  const log = panel.node("my_log_btn");
  const logTip = log.getChildByName("tips")!;
  arenaText(log.getChildByName("label")!, "挑战记录", 100);
  arenaText(panel.node("challenge_shop").getChildByName("label")!, "竞技商城", 100);
  arenaText(panel.node("time_label_0"), "距离结束:", 108);
  arenaText(panel.node("title"), "积分：", 70);
  arenaTap(refresh, actions.refresh);
  arenaTap(panel.node("protect_btn"), actions.defense);
  arenaTap(panel.node("addtimes_btn"), actions.buy);
  arenaTap(log, actions.reports);
  arenaTap(panel.node("challenge_shop"), actions.shop);
  arenaTap(panel.node("btn_jump_fight"), actions.skip);
  arenaTap(panel.node("Text_1"), actions.skip);
  await Promise.all([
    arenaImage(panel.node("Sprite_8"), "bg/bigbg_4.webp"),
    arenaImage(panel.node("add_times_sprite"), TICKET, .5),
    arenaImage(row.node("icon"), TICKET, .4),
  ]);

  const chestBox = panel.node("box_panel");
  const barWidth = sizeOf(chestBox.getChildByName("Image_2")!).width;
  const boxes = await Promise.all(ARENA_CHESTS.map(async (chest, i) => {
    const box = chestBox.getChildByName(`box_${i + 1}`)!;
    place(box, barWidth * (i + 1) / ARENA_CHESTS.length, box.position.y);
    arenaText(box.getChildByName("num")!, chest.count, 60);
    arenaTap(box, () => actions.chest(chest.count));
    const effect = await spineNode(`spine/fx/${art.chestEffects[i]}/action`, "action1", box);
    place(effect.node, sizeOf(box).width / 2, 15);
    return { box, effect, animation: "action1" };
  }));
  const preview = uiNode(panel.root, "arena_chest_preview", 0, 0, 640, 800);
  sizeOf(preview).setAnchorPoint(0, 0);
  place(preview, 0, 0);
  preview.active = false;
  arenaTap(preview, () => { preview.active = false; });
  const previewFrame = await uiImage(preview, "chest_reward", COMMON, "common_1056.png", 0, 0, 169, 169, [16, 14, 17, 15]);
  const previewItems = await Promise.all(ARENA_CHESTS.map(chest => arenaGoods(previewFrame, chest.bid, 0, 78, 100, .8)));
  const previewQuantity = arenaLine(previewFrame, "chest_quantity", "", 78, 58, 100, 22, WHITE);

  let cost: AttemptCost = "none";
  let renderActions: Array<(cost: AttemptCost) => void> = [];
  function setTab(index: 0 | 1) {
    preview.active = false;
    w.markTab(index);
    panel.root.active = index === 0;
    rank.root.active = index === 1;
  }
  w.configureTabs(TABS, index => {
    if (index === 0) setTab(0);
    else if (index === 1) actions.rank();
    else actions.unavailable();
  });
  setTab(0);
  return {
    ...w, rank, setTab,
    reportAttention(on: boolean) { logTip.active = on; },
    previewChest(count: number) {
      const i = ARENA_CHESTS.findIndex(chest => chest.count === count);
      if (i < 0) return;
      const x = boxes[i].box.position.x;
      sizeOf(previewFrame).setAnchorPoint(x + 169 > 640 ? 1 : .5, 0);
      place(previewFrame, x, 108);
      previewItems.forEach((item, j) => { item.active = j === i; });
      previewQuantity.string = `x${ARENA_CHESTS[i].quantity}`;
      preview.active = true;
    },
    async setLobby(data: ArenaLobby | null, status: string) {
      arenaText(panel.node("rank"), data?.standing.rank ? `排名: ${data.standing.rank}名` : "排名: —", 132);
      arenaText(panel.node("score"), data?.standing.score ?? "—", 71);
      statusLabel.string = status || (data && !data.opponents.length ? "暂无可挑战的对手" : "");
      renderActions = [];
      await rows.fill(data?.opponents ?? [], async (root, o, i) => {
        root.name = `arena_opponent_${o.slot}`;
        const box = root.getChildByName("container")!;
        arenaText(box.getChildByName("role_name")!, o.name, 285);
        arenaText(box.getChildByName("role_score")!, o.score || "???", 102);
        arenaText(box.getChildByName("role_power")!, o.power || "???", 120);
        const button = box.getChildByName("challenge_btn")!;
        const icon = button.getChildByName("icon")!;
        const caption = arenaLine(button, "challenge_cost", "", 62.5, 26.5, 117, 24, WHITE);
        caption.enableOutline = true;
        caption.outlineColor = GREEN_OUTLINE;
        button.active = !o.fought;
        box.getChildByName("finish_img")!.active = o.fought;
        arenaTap(button, () => actions.challenge(o));
        renderActions[i] = next => {
          icon.active = next !== "free";
          place(caption.node, next === "free" ? 62.5 : 74, 26.5);
          caption.string = next === "free" ? "免费挑战" : "1 挑战";
          caption.color = next === "none" ? new Color(255, 160, 151) : WHITE;
        };
        renderActions[i](cost);
        const head = await arenaHead(box, 74, 66, .95);
        head.set(o.face, o.level);
        arenaTap(head.node, () => actions.detail(o));
      });
    },
    setControls(data: ArenaLobby | null, tickets: number, cooldown: number) {
      cost = arenaAttemptCost(data?.standing.free ?? 0, tickets);
      ticketLabel.string = data ? `免费${data.standing.free} · ${tickets}` : String(tickets);
      refreshLabel.string = cooldown ? textTime(cooldown) : "刷新";
      refresh.getComponent(Sprite)!.grayscale = cooldown > 0;
      seasonLabel.string = textTime(Math.max(0, (data?.standing.seasonEnd ?? 0) - Math.floor(Date.now() / 1000)));
      renderActions.forEach(update => update(cost));
    },
    setRewards(data: ArenaRewards | null, checked: boolean) {
      skipCheck.active = checked && (data?.fights ?? 0) >= art.skipCount;
      weeklyCount.string = data ? `( 挑战${data.fights}次 )` : "";
      const segment = data ? ARENA_CHESTS.findIndex(chest => chest.count > data.fights) : 0;
      const start = segment > 0 ? ARENA_CHESTS[segment - 1].count : 0;
      const limit = ARENA_CHESTS[segment]?.count ?? 1;
      lootProgress.fillRange = segment === -1 ? 1 : (segment + ((data?.fights ?? 0) - start) / (limit - start)) / ARENA_CHESTS.length;
      boxes.forEach((box, i) => {
        const state = data ? arenaChestStatus(ARENA_CHESTS[i].count, data) : "locked";
        const animation = state === "ready" ? "action2" : state === "claimed" ? "action3" : "action1";
        if (box.animation === animation) return;
        box.animation = animation;
        playSpine(box.effect, animation, true);
      });
    },
  };
}

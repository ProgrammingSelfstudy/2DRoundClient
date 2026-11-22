import type { Node } from "cc";
import { uiNode, uiScroll } from "./moduleui";
import {
  ARENA_GOLD, ARENA_GREEN, ARENA_LIGHT, ARENA_MUTED, ARENA_RED,
  arenaBlock, arenaButton, arenaChange, arenaDate, arenaFace, arenaFrame, arenaLabel, arenaLineup, arenaNumber,
} from "./arenapage";
import {
  ARENA_CHESTS, ARENA_TICKET_PRICE, RANKINGS, arenaChestStatus, type ArenaOpponent, type ArenaReport, type ArenaResult,
  type ArenaRewards, type AttemptCost, type RankList, type Ranking,
} from "./arenadata";
import type { PartnerTable } from "./herocell";

type ItemName = (bid: number) => string;

export function buildArenaOpponent(parent: Node, heroes: PartnerTable | null, close: () => void, fight: () => void) {
  const frame = arenaFrame(parent, "arena_opponent", "防守阵容", 600, close);
  const portrait = uiNode(frame.body, "player", 0, 0, 1, 1);
  const action = arenaButton(frame.body, "挑战", 0, -219, 292, 88, fight, true);
  arenaLabel(frame.body, "出战沿用主线阵容", 0, -145, 560, 42, 24, ARENA_MUTED);
  return {
    ...frame,
    set(o: ArenaOpponent, cost: AttemptCost) {
      for (const child of portrait.children.slice()) child.destroy();
      frame.heading.string = o.name;
      arenaFace(portrait, o.name, o.face, -217, 100, 94);
      arenaLabel(portrait, `等级 ${o.level} · 积分 ${arenaNumber(o.score)}`, 39, 123, 400, 46, 30, ARENA_LIGHT, true);
      const prediction = o.fought ? "" : ` · 胜利可得 ${o.points} 分`;
      arenaLabel(portrait, `战力 ${arenaNumber(o.power)}${prediction}`, 39, 75, 400, 44, 24, ARENA_MUTED, true);
      arenaLabel(portrait, "对手防守阵容", -171, 0, 230, 42, 26, ARENA_GOLD, true);
      arenaLineup(portrait, heroes, o.heroes, -286, -77, 90);
      action.set(!o.fought && cost !== "none", o.fought ? "已挑战" : cost === "free" ? "免费挑战" : cost === "ticket" ? "使用 1 张挑战券" : "挑战次数不足");
    },
  };
}

export function buildArenaPurchase(parent: Node, close: () => void, buy: () => void) {
  const frame = arenaFrame(parent, "arena_purchase", "购买挑战券", 465, close);
  arenaLabel(frame.body, `使用 ${ARENA_TICKET_PRICE} 钻石购买 1 张竞技挑战券`, 0, 58, 596, 64, 28).isBold = true;
  const balance = arenaLabel(frame.body, "", 0, -11, 596, 54, 25, ARENA_MUTED);
  const button = arenaButton(frame.body, "确认购买", 0, -138, 246, 88, buy, true);
  return {
    ...frame,
    set(gems: number, tickets: number, busy: boolean) {
      balance.string = `钻石余额 ${arenaNumber(gems)} · 持有 ${tickets} 张`;
      button.set(!busy && gems >= ARENA_TICKET_PRICE, busy ? "正在购买…" : gems < ARENA_TICKET_PRICE ? "钻石不足" : "确认购买");
    },
  };
}

export function buildArenaResult(parent: Node, name: ItemName, close: () => void, replay: (id: number) => void) {
  const frame = arenaFrame(parent, "arena_result", "竞技场结算", 548, close);
  const score = arenaLabel(frame.body, "", 0, 75, 580, 58, 35, ARENA_GOLD);
  score.isBold = true;
  const opponent = arenaLabel(frame.body, "", 0, 125, 574, 46, 27, ARENA_MUTED);
  const rewards = arenaLabel(frame.body, "", 0, -47, 576, 122, 28);
  rewards.enableWrapText = true;
  let replayId = 0;
  const play = arenaButton(frame.body, "观看录像", 0, -190, 242, 88, () => replay(replayId), true);
  return {
    ...frame,
    set(r: ArenaResult) {
      frame.heading.string = r.won ? "挑战胜利" : "挑战失利";
      opponent.string = `对手 ${r.opponent}`;
      score.string = `积分 ${arenaNumber(r.score)}（${arenaChange(r.change)}）`;
      rewards.string = r.rewards.map(item => `${name(item.bid)} × ${arenaNumber(item.quantity)}`).join("\n") || "本场无掉落";
      replayId = r.replay;
      play.set(replayId > 0, replayId > 0 ? "观看录像" : "录像不可用");
    },
  };
}

export function buildArenaRewards(parent: Node, name: ItemName, close: () => void, claim: (count: number) => void) {
  const frame = arenaFrame(parent, "arena_rewards", "赛季奖励", 1080, close);
  const progress = arenaLabel(frame.body, "", 0, 380, 616, 50, 29, ARENA_GOLD);
  progress.isBold = true;
  const buttons = ARENA_CHESTS.map((chest, i) => {
    const row = arenaBlock(frame.body, "chest", 0, 289 - i * 113, 606, 102);
    arenaLabel(row, `累计挑战 ${chest.count} 场`, -85, 23, 374, 42, 27, ARENA_LIGHT, true).isBold = true;
    arenaLabel(row, `${name(chest.bid)} × ${chest.quantity}`, -85, -22, 374, 37, 24, ARENA_MUTED, true);
    return arenaButton(row, "领取", 212, 0, 142, 84, () => claim(chest.count), true);
  });
  return {
    ...frame,
    set(rewards: ArenaRewards, busy: boolean) {
      progress.string = `本赛季已挑战 ${arenaNumber(rewards.fights)} 场`;
      ARENA_CHESTS.forEach((chest, i) => {
        const status = arenaChestStatus(chest.count, rewards);
        buttons[i].set(status === "ready" && !busy, status === "claimed" ? "已领取" : status === "ready" ? "领取" : "未达成");
      });
    },
  };
}

export function buildArenaReports(parent: Node, close: () => void, replay: (id: number) => void) {
  const frame = arenaFrame(parent, "arena_reports", "竞技战报", 1080, close);
  const scroll = uiScroll(uiNode(frame.body, "reports", 0, -61, 616, 818));
  return {
    ...frame,
    set(reports: ArenaReport[]) {
      scroll.clear();
      if (!reports.length) arenaLabel(scroll.content, "暂无战报", 308, -102, 580, 68, 28, ARENA_MUTED);
      reports.forEach((r, i) => {
        const row = arenaBlock(scroll.content, "report", 308, -60 - i * 120, 606, 109);
        arenaFace(row, r.name, r.face, -251, 0, 68);
        arenaLabel(row, r.name, -36, 28, 326, 39, 28, ARENA_LIGHT, true).isBold = true;
        arenaLabel(row, `${r.defense ? "防守" : "挑战"}${r.won ? "胜利" : "失利"}　${arenaChange(r.change)} 分`,
          -36, -9, 326, 35, 24, r.won ? ARENA_GREEN : ARENA_RED, true);
        arenaLabel(row, arenaDate(r.time), -36, -39, 326, 24, 20, ARENA_MUTED, true);
        const button = arenaButton(row, "重播", 215, 0, 132, 84, () => { if (scroll.moved() < 10) replay(r.replay); });
        button.set(r.replay > 0, r.replay > 0 ? "重播" : "无录像");
      });
      scroll.resize(reports.length * 120);
    },
  };
}

export function buildArenaRank(parent: Node, stageName: (id: number) => string, close: () => void, switchTo: (kind: Ranking) => void) {
  const frame = arenaFrame(parent, "arena_rank", "本服排行榜", 1120, close);
  const tabs = RANKINGS.map(({ id, title }, i) => arenaButton(frame.body, title, (i - 1.5) * 154, 377, 142, 84, () => switchTo(id)));
  const yourRank = arenaLabel(frame.body, "", 0, 294, 606, 52, 27, ARENA_GOLD);
  yourRank.isBold = true;
  arenaLabel(frame.body, "排名", -253, 226, 94, 45, 23, ARENA_MUTED);
  arenaLabel(frame.body, "玩家", -117, 226, 184, 45, 23, ARENA_MUTED, true);
  const column = arenaLabel(frame.body, "", 198, 226, 198, 45, 23, ARENA_MUTED);
  const scroll = uiScroll(uiNode(frame.body, "ranks", 0, -152, 616, 708));
  const value = (kind: Ranking, n: number) => kind === 2 ? n > 0 ? stageName(n) : "—"
    : kind === 3 ? `第 ${arenaNumber(n)} 层` : arenaNumber(n);
  return {
    ...frame,
    set(kind: Ranking, list: RankList | null, status: string) {
      const entry = RANKINGS.find(row => row.id === kind)!;
      tabs.forEach((tab, i) => tab.set(true, RANKINGS[i].title, RANKINGS[i].id === kind));
      yourRank.string = !list ? "" : list.rank > 0 ? `我的排名 ${list.rank}　·　${entry.value} ${value(kind, list.value)}` : "我的排名 · 未上榜";
      column.string = entry.value;
      scroll.clear();
      const empty = status || (!list?.rows.length ? "暂无排行记录" : "");
      if (empty) arenaLabel(scroll.content, empty, 308, -89, 580, 68, 28, ARENA_MUTED);
      (list?.rows ?? []).forEach((r, i) => {
        const row = arenaBlock(scroll.content, "rank", 308, -48 - i * 96, 606, 87);
        arenaLabel(row, String(r.rank), -253, 0, 71, 64, 33, r.rank <= 3 ? ARENA_GOLD : ARENA_LIGHT).isBold = r.rank <= 3;
        arenaFace(row, r.name, r.face, -177, 0, 60);
        arenaLabel(row, r.name, -22, 16, 220, 39, 27, ARENA_LIGHT, true).isBold = true;
        arenaLabel(row, `等级 ${r.level}`, -22, -22, 220, 29, 22, ARENA_MUTED, true);
        arenaLabel(row, value(kind, r.value), 198, 0, 193, 61, 27);
      });
      scroll.resize((list?.rows.length ?? 0) * 96);
    },
  };
}

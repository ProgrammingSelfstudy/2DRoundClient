import { Label, Node, Sprite, instantiate } from "cc";
import { child, plusList } from "./arenapluswidgets";
import { COMMON, arenaImage, arenaLayout, arenaLine, arenaTap, arenaText, arenaWindow } from "./arenawidgets";
import { atlasFrame } from "./cdn";
import { dungeonEffect } from "./dungeonwidgets";
import { place, sizeOf } from "./inventorydialog";
import { INK, WHITE, uiButton, uiImage, uiLabel } from "./moduleui";
import { shopNumber } from "./shoppage";

const csb = (name: string) => "arenapeakchampion/arenapeakchampion_" + name;
const tabs = ["排行榜", "对战记录", "赛季奖励"];
const calendar = new Intl.DateTimeFormat("zh-CN", {
  timeZone: "Asia/Shanghai", month: "short", day: "numeric", hour: "2-digit", minute: "2-digit", hour12: false,
});
const date = (seconds: number) => calendar.format(seconds * 1000);

type Entrant = { rid: number; name: string; rank: number; power: number; score: number; wins: number; matches: number; available: boolean };
export type PeakMatch = { season: number; winner: number; replay: number; at: number; opponent: string };
export type PeakReward = { season: number; rank: number; gold: number };
export type PeakData = { season: number; end: number; role: number; own: Entrant | null; standings: Entrant[]; recent: PeakMatch[]; rewards: PeakReward[] };

interface Actions {
  close(): void;
  refresh(): void;
  defense(): void;
  join(season: number): void;
  challenge(season: number, rid: number): void;
  replay(match: PeakMatch): void;
  claim(season: number): void;
  predictions(): void;
  trials(): void;
}

type Row = { key: string; title: string; detail: string; button: string; rank?: number; run?: () => void };

export async function buildPeakTournament(parent: Node, actions: Actions) {
  const home = await arenaWindow(parent, csb("main_window"), "peak_tournament", actions.close, ["shop_btn", "zone_btn"]);
  try {
    const at = home.node;
    const host = at("container"), top = at("top_panel"), bottom = at("bottom_panel");
    const podium = at("head_panel");
    const first = child(top, "lay_head_1");
    const [flag, winner] = await Promise.all([
      dungeonEffect(at("spine_node"), "E27401", "action", 0, -242, true),
      dungeonEffect(first, "E27405", "action", 90, 90, true),
      arenaImage(at("background"), "bg/elitematch/elitematch_matching_bg.webp"),
    ]);
    flag.node.name = "peak_flags";
    winner.node.name = "peak_winner_effect";
    winner.node.setSiblingIndex(first.children.indexOf(child(first, "title_img")));

    arenaText(child(top, "name"), "本服周赛", 184);
    const heading = arenaText(at("rank_info"), "我的排名", 256);
    const join = at("fight_btn"), joinText = arenaText(child(join, "label"), "参赛报名", 195);
    join.name = "join";
    child(join, "Sprite_1").active = false;
    place(joinText.node, sizeOf(join).width / 2, sizeOf(join).height / 2);
    const defense = at("form_btn");
    defense.name = "defense";
    place(defense, 654, 172);
    buttonTitle(defense, "防守布阵");
    const rankButton = at("rank_btn");
    place(rankButton, 654, 86);
    buttonTitle(rankButton, "排行榜");
    const report = at("report_btn");
    place(report, 546, 172);
    buttonTitle(report, "对战记录");
    const rewards = at("recrod_btn");
    rewards.active = true;
    place(rewards, 654, -8);
    buttonTitle(rewards, "赛季奖励");
    const rewardMarker = await uiImage(rewards, "reward_marker", COMMON, "common_1102.png", 25, 27, 22, 22);
    const labels = [
      [at("match_key"), "战绩", 320],
      [at("time_key"), "结算", 287],
      [at("condition_key"), "参赛资料", 255],
    ] as const;
    const facts = labels.map(([key, title, y], index) => {
      place(key, 75, y);
      arenaText(key, title, 105).color = WHITE;
      const label = arenaLine(bottom, "peak_fact_" + index, "", 378, y, 483, 24, WHITE);
      label.horizontalAlign = Label.HorizontalAlign.LEFT;
      return label;
    });
    const statusLabel = uiLabel(bottom, "peak_status", "", 0, 432, 588, 36, 23, WHITE);
    statusLabel.enableOutline = true;
    statusLabel.outlineColor = INK;
    statusLabel.outlineWidth = 3;

    const ranks = [first, ...Array.from({ length: 7 }, (_, i) => child(podium, "lay_head_" + (i + 2)))];
    const slots = ranks.map((rank, index) => {
      const mirroredHalf = child(rank, "title_img").getChildByName("title_img_0");
      // Cocos2d-x flips the picture in place. Creator's negative scale pivots at the node anchor.
      if (mirroredHalf) sizeOf(mirroredHalf).setAnchorPoint(1, .5);
      const question = child(rank, "tip_img");
      const name = arenaText(child(rank, "name"), "", index === 0 ? 140 : 126);
      const score = uiLabel(rank, "score", "", question.position.x, question.position.y, 103, 48, index === 0 ? 29 : 26, WHITE);
      score.enableOutline = true;
      score.outlineColor = INK;
      score.outlineWidth = 3;
      child(rank, "srv_name").active = false;
      return (player?: Entrant) => {
        question.active = !player;
        name.string = player?.name ?? "虚位以待";
        score.string = player ? player.score + "分" : "";
      };
    });

    const details = await arenaWindow(host, csb("mymatch_panel"), "peak_details", () => details.show(false));
    arenaText(details.node("win_title"), "巅峰赛", 188);
    details.node("tips_label").active = false;
    const tabBar = details.node("tab_btn");
    const buttons = [details.node("tab_btn_1"), details.node("tab_btn_2")];
    buttons.push(instantiate(buttons[1]));
    tabBar.addChild(buttons[2]);
    sizeOf(tabBar).setContentSize(596, 70);
    place(tabBar, 360, 1026);
    buttons.forEach((button, i) => {
      button.name = "peak_tab_" + i;
      place(button, 99 + i * 199, 66);
      buttonTitle(button, tabs[i]);
      arenaTap(button, () => showDetails(i));
    });

    const paper = await arenaLayout(details.node("container_node"), csb("mymatch_tab_record"));
    paper.root.setPosition(-360, -640);
    const plate = paper.node("panel_bg_0"), viewport = paper.node("scroll_container");
    place(plate, 360, 952);
    sizeOf(plate).setContentSize(621, 676);
    place(viewport, 360, 942);
    sizeOf(viewport).setContentSize(606, 654);
    const { root: prototype } = await arenaLayout(viewport, "rank/rank_item");
    const detailLabel = arenaLine(prototype, "detail", "", 284, 43, 295, 22);
    const nameLabel = arenaLine(prototype, "name", "", 281, 80, 302, 28);
    nameLabel.horizontalAlign = detailLabel.horizontalAlign = Label.HorizontalAlign.LEFT;
    arenaLine(prototype, "rank_label", "", 68, 60, 100, 27);
    const medal = await uiImage(prototype, "rank_medal", COMMON, "common_3001.png", 68, 63, 54, 64);
    const action = await uiImage(prototype, "row_action", COMMON, "common_1017.png", 515, 60, 128, 56, [17, 17, 24, 17]);
    const actionText = uiLabel(action, "label", "", 0, 0, 119, 46, 22, INK);
    actionText.enableWrapText = false;
    const medals = await Promise.all([1, 2, 3].map(rank => atlasFrame(COMMON, "common_300" + rank + ".png")));
    const list = plusList(viewport, prototype, 7, 4);
    const empty = uiLabel(viewport, "peak_empty", "", 0, 0, 510, 58, 26);
    place(empty.node, 303, 526);

    const rules = await arenaWindow(host, "common/common_explain_view", "peak_rules", () => rules.show(false));
    arenaText(rules.node("win_title"), "巅峰赛规则", 260);
    const ruleText = uiLabel(rules.node("scroll_view"), "peak_rule_text",
      "本服周赛在55级开启。报名时保存当前竞技场防守阵容。\n\n报名后可挑战本服已参赛的玩家，每赛季和同一玩家交手一次。胜得3分，负得1分。\n\n赛季结束后，可在赛季奖励页领取已结算的奖励。",
      0, 0, 555, 550, 28);
    ruleText.horizontalAlign = Label.HorizontalAlign.LEFT;
    ruleText.verticalAlign = Label.VerticalAlign.TOP;
    place(ruleText.node, 308, 326);

    const footer = [
      ["refresh", "刷新", -136, 130, actions.refresh],
      ["predictions", "巅峰竞猜", 43, 162, actions.predictions],
      ["trials", "进阶历练", 221, 162, actions.trials],
    ] as const;
    await Promise.all([
      ...footer.map(([name, caption, x, width, run]) => uiButton(bottom, name, caption, x, 65, width, 54, run)),
      uiButton(details.node("container"), "refresh_details", "刷新", 0, -408, 142, 53, actions.refresh),
    ]);
    arenaTap(at("look_btn"), () => rules.show(true));
    arenaTap(rankButton, () => showDetails(0));
    arenaTap(report, () => showDetails(1));
    arenaTap(rewards, () => showDetails(2));
    arenaTap(defense, () => { if (enabled) actions.defense(); });
    arenaTap(join, () => { if (enabled && data) actions.join(data.season); });

    let data: PeakData | undefined;
    let enabled = false, tab = 0, message = "";
    function drawList(keepPosition: boolean) {
      if (!details.root.active) return;
      buttons.forEach((button, i) => {
        child(button, "select_img").active = i === tab;
        child(button, "normal_img").active = i !== tab;
      });
      buttonTitle(buttons[2], data?.rewards.length ? "赛季奖励 " + data.rewards.length : tabs[2]);
      const rows = data ? tournamentRows(data, tab, actions) : [];
      empty.string = rows.length ? "" : message || ["本周暂无玩家报名", "还没有对战记录", "暂无可领取的赛季奖励"][tab];
      list.draw(rows, (row, entry) => {
        row.name = entry.key;
        arenaText(child(row, "name"), entry.title, 302);
        arenaText(child(row, "detail"), entry.detail, 295);
        const marker = child(row, medal.name), rankText = child(row, "rank_label");
        const frame = medals[(entry.rank ?? 0) - 1];
        marker.active = !!frame;
        if (frame) marker.getComponent(Sprite)!.spriteFrame = frame;
        rankText.active = !!entry.rank && !frame;
        arenaText(rankText, entry.rank ?? "", 100);
        const button = child(row, action.name);
        button.name = tab === 0 ? "challenge" : tab === 1 ? "replay" : "claim";
        arenaText(child(button, "label"), entry.button, 119);
        button.getComponent(Sprite)!.grayscale = !enabled || !entry.run;
        const run = entry.run;
        if (run) arenaTap(button, () => { if (enabled) run(); });
      }, keepPosition);
    }
    function showDetails(index: number) {
      if (details.root.active && tab === index) return;
      tab = index;
      details.show(true);
      drawList(false);
    }
    return {
      root: home.root,
      show(on: boolean) {
        if (!on) { details.show(false); rules.show(false); }
        home.show(on);
      },
      showRecords() { showDetails(1); },
      paint(current: PeakData | undefined, ready: boolean, status: string) {
        data = current;
        enabled = ready;
        message = status;
        const own = current?.own;
        heading.string = own ? "我的排名　第" + own.rank + "名" : "我的排名　未上榜";
        facts[0].string = own ? own.score + "分 · " + own.wins + "胜 / " + own.matches + "场" :
          current ? "报名后可挑战已参赛的本服玩家" : "等待赛季资料";
        facts[1].string = current ? date(current.end) + "（北京时间）" : "—";
        facts[2].string = "使用已保存的竞技场防守阵容";
        joinText.string = own ? "更新参赛阵容" : "参赛报名";
        join.getComponent(Sprite)!.grayscale = !enabled;
        defense.getComponent(Sprite)!.grayscale = !enabled;
        rewardMarker.active = !!current?.rewards.length;
        statusLabel.string = status || (current?.standings.length === 0 ? "本周暂无玩家报名" : "");
        winner.node.active = !!current?.standings.length;
        slots.forEach((set, i) => set(current?.standings[i]));
        drawList(true);
      },
    };
  } catch (error) {
    home.root.destroy();
    throw error;
  }
}

function buttonTitle(button: Node, text: string) {
  arenaText(child(button, "label"), text, Math.max(sizeOf(button).width, 111));
}

function tournamentRows(data: PeakData, tab: number, actions: Actions): Row[] {
  if (tab === 0) return data.standings.map(player => {
    const own = player.rid === data.role, canFight = !!data.own && player.available && !own;
    const button = own ? "自己" : !player.available ? "不可挑战" : canFight ? "挑战" : "报名后挑战";
    return {
      key: "peak_player_" + player.rid, title: player.name, rank: player.rank, button,
      detail: player.score + "分 · " + player.wins + "胜 / " + player.matches + "场 · 战力 " + shopNumber(player.power),
      run: canFight ? () => actions.challenge(data.season, player.rid) : undefined,
    };
  });
  if (tab === 1) return data.recent.map(match => ({
    key: "peak_replay_" + match.replay,
    title: (match.winner === data.role ? "胜　" : "负　") + match.opponent,
    detail: date(match.at), button: match.replay > 0 ? "看录像" : "暂无录像",
    run: match.replay > 0 ? () => actions.replay(match) : undefined,
  }));
  return data.rewards.map(reward => ({
    key: "peak_reward_" + reward.season, title: date(reward.season) + "赛季　第" + reward.rank + "名",
    detail: shopNumber(reward.gold) + " 贝里", button: "领取", run: () => actions.claim(reward.season),
  }));
}

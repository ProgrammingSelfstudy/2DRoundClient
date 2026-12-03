import { Color, Label, Node, RichText, Sprite, sp } from "cc";
import { atlasFrame, hasFile, loadJson } from "./cdn";
import { COMMON, dungeonLayout, dungeonScroll, dungeonTap, dungeonText, dungeonWindow, fitDungeonBackground } from "./dungeonwidgets";
import { frame, image, list, note, part } from "./festivalwidgets";
import { growthRewardAllowed, growthTime } from "./growthactivitydata";
import type { PartnerTable } from "./herocell";
import { addRichText, buildGoodsCell, itemIcon, loadInventoryArt, picture, place, sizeOf, type InventoryArt } from "./inventorydialog";
import { buildPlayerHead } from "./mainpage";
import { INK, WHITE, uiNode } from "./moduleui";
import { playSpine, setModel, spineData } from "./spine";
import type { Role } from "./store";
import { DAYSRANK_TABLE, daysRankClaimable, type DaysRankBoard, type DaysRankConfig, type DaysRankReward,
  type DaysRankTab, type DaysRankTask } from "./shared/daysrank";

const WINDOW = "action/action_seven_rank_window", TAB = "action/action_seven_rank_tab", ITEM = "action/action_seven_rank_item";
const WELFARE = "ui/welfare/welfare.json", SELECT = "ui/welfaretab/welfaretab.json";
const TAB_WIDTH = 123, TAB_PITCH = TAB_WIDTH + 10, ROW_HEIGHT = 124;

type ViewState = {
  id: number; endAt: number; now: number; busy: boolean;
  tabs: readonly DaysRankTab[]; board?: DaysRankBoard; tasks: ReadonlyMap<number, DaysRankTask>;
};
type Actions = {
  close(): void; select(id: number): void; claim(id: number): void; detail(): void; rules(): void;
  go(): void; recharge(): void; notice(text: string): void;
};
type RewardRow = { desc: string; rewards: DaysRankReward[]; task?: DaysRankTask; progress?: string; canClaim?: boolean; expired?: boolean };

function button(node: Node, title: string) {
  return dungeonText(node.getChildByName("label") ?? node.getChildByName("text")!, title, sizeOf(node).width - 12);
}

function rewardStrip(viewport: Node, art: InventoryArt, notice: Actions["notice"]) {
  const scroll = dungeonScroll(viewport, "x");
  const scale = .7, side = 119 * scale, pitch = side + 6, inset = 10;
  return async (rewards: readonly DaysRankReward[]) => {
    scroll.clear();
    const batch = uiNode(scroll.content, "daysrank_rewards", 0, 0, 0, 0);
    scroll.resize(inset * 2 + Math.max(0, rewards.length * pitch - 6));
    await Promise.all(rewards.map(async ([bid, amount], index) => {
      const item = art.items[bid];
      const visible = item && growthRewardAllowed(item[4], art.art.items[bid]?.[3] ?? 0) && hasFile(itemIcon(art.items, bid));
      const cell = await buildGoodsCell(batch, art, scale);
      cell.root.name = visible ? `reward_${bid}` : `empty_reward_${index}`;
      cell.move(inset + index * pitch + side / 2, -4 - side / 2);
      cell.show({ id: 0, base_id: visible ? bid : 0, quantity: visible ? amount : 0, bind: 1 }, { count: visible });
      if (visible) dungeonTap(cell.root, () => notice(`${item[0]} × ${amount}`));
    }));
  };
}

export async function buildDaysRankView(parent: Node, actions: Actions) {
  const [built, ranks, art] = await Promise.all([
    dungeonWindow(parent, WINDOW, true), loadJson<DaysRankConfig[]>(DAYSRANK_TABLE), loadInventoryArt(),
  ]);
  const get = (name: string) => part(built, name);
  const description = get("desc_con"), rankTitle = get("rank_name"), tip = get("tips_button");
  const copy = addRichText(description, "", 15, 120, 440, 22, new Color(2, 54, 86)).getComponent(RichText)!;
  dungeonText(get("rank_title"), "排名");
  dungeonText(get("reward_title"), "奖励");
  dungeonText(get("name_title"), "玩家姓名");
  dungeonText(get("my_rank_title"), "我的排名：");
  dungeonText(get("rank_time_title"), "结算时间：");
  const myRank = get("my_rank"), rankTime = get("rank_time");
  button(get("goto_btn"), "前往");
  button(get("detail_btn"), "详细排行");
  dungeonTap(get("close_btn"), actions.close);
  dungeonTap(tip, actions.rules);
  dungeonTap(get("goto_btn"), actions.go);
  dungeonTap(get("uplev_btn"), actions.recharge);
  dungeonTap(get("detail_btn"), actions.detail);

  const background = get("background");
  await Promise.all([
    image(background, "bg/welfare/welfare_bg.webp"), image(get("tab_sprite_bg"), "bg/welfare/welfare_bg_1.webp"),
    image(get("sprite_tab"), "bg/welfare/welfare_tab.webp"),
  ]);
  fitDungeonBackground(built.root, background);

  const tabBox = get("tab_container"), tabScroll = dungeonScroll(tabBox, "x");
  const tabs = await Promise.all(ranks.map(async rank => {
    const { root, byName } = await dungeonLayout(tabScroll.content, TAB);
    root.name = `daysrank_tab_${rank.id}`;
    dungeonText(byName.get("name")!, rank.name, 114);
    dungeonText(byName.get("day")!, `第${rank.id}天`, 104);
    const icon = byName.get("icon")!, selected = byName.get("select")!, status = byName.get("status_bg")!;
    selected.setPosition(selected.position.x, selected.position.y - 10);
    icon.setScale(.8, .8, 1);
    const red = picture(root, "red_point", 113, 120);
    await Promise.all([
      image(icon, `ui/welfare/action_icon/welfare_icon_${rank.icon}.webp`), frame(selected, SELECT, "welfaretab_1.png"),
      frame(status, WELFARE, "txt_cn_welfare_title_bg2.png"), frame(red.node, COMMON, "common_1014.png"),
    ]);
    dungeonTap(byName.get("main_container")!, () => actions.select(rank.id));
    return { rank, root, selected, red: red.node };
  }));

  const podium = await Promise.all([1, 2, 3].map(async rank => {
    const card = get(`no${rank}_con`), strip = card.getChildByName("srcoll_con")!;
    const name = card.getChildByName("name")!, crown = card.getChildByName("crown");
    if (rank === 1) {
      strip.setPosition(strip.position.x, strip.position.y + 20);
      card.getChildByName("title_img")!.active = false;
    }
    const head = uiNode(card, "rank_head", 0, 0, 108, 108);
    place(head, 595, rank === 1 ? 85 : 74);
    head.setScale(.8, .8, 1);
    crown?.setSiblingIndex(card.children.length - 1);
    const face = await buildPlayerHead(head, false, undefined, false);
    return { rank, name, crown, head, face, rewards: rewardStrip(strip, art, actions.notice) };
  }));

  const viewport = get("scroll_con"), leaders = get("top_3_view");
  const rowsSize = sizeOf(viewport), leadersSize = sizeOf(leaders);
  const rowInset = (leadersSize.width - rowsSize.width) / 2;
  // Extend the top-anchored viewport up to the first-place card, keeping its bottom above the navigation.
  viewport.setPosition(viewport.position.x, viewport.position.y + leadersSize.height, 0);
  rowsSize.setContentSize(leadersSize.width, rowsSize.height + leadersSize.height);
  const drawRows = list<RewardRow>(viewport, ROW_HEIGHT, ITEM, async (row, data) => {
    const title = part(row, "rank_num"), progress = part(row, "desc_value"), claim = part(row, "get_btn");
    dungeonText(title, data.desc, 150);
    place(title, 85, data.task ? 82 : 62);
    progress.active = claim.active = part(row, "quest_icon").active = !!data.task;
    if (data.task) {
      row.root.name = `daysrank_task_${data.task.id}`;
      dungeonText(progress, data.progress ?? "", 150);
      const title = button(claim, data.expired ? "已结束" : data.task.status === 1 ? "领取" : "未达成");
      title.enableOutline = !!data.canClaim;
      const skin = claim.getComponent(Sprite);
      if (skin) skin.grayscale = !data.canClaim;
      if (data.canClaim) dungeonTap(claim, () => actions.claim(data.task!.id));
    } else row.root.name = `daysrank_tier_${data.desc}`;
    await rewardStrip(part(row, "srcoll_con"), art, actions.notice)(data.rewards);
  }, rowInset, 0, leaders);

  let previous = 0;
  return {
    root: built.root,
    ranks,
    clock(remaining: number) { dungeonText(rankTime, remaining ? growthTime(remaining) : "已结束", 109); },
    paint(state: ViewState, reset = false) {
      const rank = ranks.find(entry => entry.id === state.id);
      if (!rank) return;
      const order = state.tabs.map(tab => tab.id);
      tabScroll.resize(TAB_PITCH * order.length);
      if (reset && !built.root.active) tabScroll.scrollTo(0);
      const canClaim = (task?: DaysRankTask, endAt = state.endAt) => !state.busy && daysRankClaimable(task, endAt, state.now);
      tabs.forEach(tab => {
        const index = order.indexOf(tab.rank.id);
        tab.root.active = index >= 0;
        tab.root.setPosition(10 + index * TAB_PITCH, 2 - sizeOf(tabBox).height, 0);
        tab.selected.active = tab.rank.id === state.id;
        const endAt = tab.rank.id === state.id ? state.endAt : state.tabs[index]?.endAt ?? 0;
        tab.red.active = tab.rank.tasks.some(task => canClaim(state.tasks.get(task.id), endAt));
      });
      dungeonText(myRank, state.board ? state.board.ownRank || "未上榜" : "查询中…", 180);
      if (rank.id !== previous) {
        const label = dungeonText(rankTitle, rank.name, 150);
        place(tip, 13.81 + label.fontSize * rank.name.length + 30, 137);
        copy.string = rank.desc.replace(/<div fontcolor=(#[\da-f]+)>/gi, "<color=$1>").replace(/<\/div>/g, "</color>");
        podium.forEach(card => {
          const rewards = rank.tiers.find(tier => tier.low === card.rank)?.rewards ?? [];
          void card.rewards(rewards).catch(console.warn);
        });
        previous = rank.id;
      }
      podium.forEach(card => {
        const player = state.board?.players.find(row => row.place === card.rank);
        const label = dungeonText(card.name, player?.name ?? "虚位以待", 150);
        label.color = new Color(2, 54, 86);
        place(card.name, card.rank === 1 ? 592.28 : 592.5, player ? (card.rank === 1 ? 35 : 25) : 75);
        card.head.active = !!player;
        card.face(player?.face ?? 0);
        if (card.crown) card.crown.active = !!player;
      });
      const rows: RewardRow[] = [];
      rank.tasks.forEach(quest => {
        const task = state.tasks.get(quest.id);
        if (!task || task.status === 2) return;
        rows.push({ desc: quest.desc, rewards: quest.rewards, task, canClaim: canClaim(task),
          expired: state.endAt <= state.now || !!task.endAt && task.endAt <= state.now,
          progress: task.value === undefined ? "" : quest.progress.replace("%s", String(task.value)) });
      });
      rank.tiers.filter(tier => tier.high > 3).forEach(tier => rows.push({ desc: `第${tier.low}~${tier.high}名`, rewards: tier.rewards }));
      drawRows(rows, reset);
      built.root.active = true;
    },
  };
}

// The event board supplies a face ID. Match hero portraits to their base-star model.
async function daysRankModels() {
  const [partners, models] = await Promise.all([
    loadJson<PartnerTable>("tables/partners.json"), loadJson<{ p: Record<string, string> }>("tables/battle_models.json"),
  ]);
  const byFace = new Map<number, string>();
  for (const [bid, base] of Object.entries(partners.base)) {
    const key = `${bid}_${base[2]}`;
    if (models.p[key]) byFace.set(partners.head[key] ?? Number(bid), models.p[key]);
  }
  return byFace;
}

export async function buildDaysRankDetail(parent: Node, close: () => void) {
  const built = await dungeonWindow(parent, "rank/rank_window", true, close);
  const get = (name: string) => part(built, name);
  const panel = get("main_container"), headings = get("rank_panel"), own = get("my_rank");
  dungeonTap(get("close_btn"), close);
  await image(get("top_bg"), "bg/rank/rank_2.webp");
  note(headings, "rank_heading", "排名", 65, 475, 80, 32);
  note(headings, "player_heading", "玩家姓名", 287, 475, 165, 32);
  note(headings, "level_heading", "等级", 525, 475, 120, 32);
  dungeonText(own.getChildByName("title")!, "我的排名", 106);
  const ownRank = dungeonText(get("rank_id"), "", 104);
  const ownName = note(own, "my_rank_name", "", 285, 56, 150, 36);
  const ownLevel = note(own, "my_rank_level", "", 520, 56, 120, 36);
  const models = daysRankModels().catch(() => new Map<number, string>());
  const leaders = await Promise.all([359.5, 133.5, 593.5].map(async (x, index) => {
    const podium = uiNode(panel, `daysrank_leader_${index + 1}`, 0, 0, 0, 0);
    place(podium, x, index ? 706 : 712);
    const head = uiNode(podium, "leader_head", 0, 94, 108, 108);
    const face = await buildPlayerHead(head);
    const actor = uiNode(podium, "leader_model", 0, 74, 0, 0);
    actor.active = false;
    const skeleton = actor.addComponent(sp.Skeleton);
    const badge = picture(panel, "daysrank_medal", x, index ? 930 : 943);
    badge.node.setScale(.7, .7, 1);
    await frame(badge.node, COMMON, `common_300${index + 1}.png`);
    const label = note(podium, "leader_name", "", 0, 0, 200, 36, 24, WHITE);
    let revision = 0;
    return async (player?: DaysRankBoard["players"][number]) => {
      const request = ++revision;
      label.string = player?.name ?? "虚位以待";
      actor.active = false;
      head.active = !!player;
      if (!player) return;
      face(player.face);
      const id = player.face > 10000000 ? Math.floor(player.face / 10000) : player.face;
      const model = (await models).get(id);
      if (!model || request !== revision || !actor.isValid) return;
      const base = `spine/hero/${model}`;
      const pose = ["show", "stand2"].find(anim => hasFile(`${base}/${anim}.json`) && hasFile(`${base}/${anim}.atlas`));
      if (!pose) return;
      const data = await spineData(`${base}/${pose}`);
      if (request !== revision || !actor.isValid) return;
      const bounds = (data.skeletonJson as { skeleton?: { width: number; height: number } } | null)?.skeleton;
      const scale = Math.min(.4, 194 / (bounds?.width || 1), 180 / (bounds?.height || 1));
      actor.setScale(scale, scale, 1);
      setModel(skeleton, data);
      playSpine(skeleton, pose, true);
      actor.active = true;
      head.active = false;
    };
  }));

  const viewport = uiNode(panel, "daysrank_detail_viewport", 0, 0, 640, 430);
  place(viewport, 365, 385);
  const scroll = dungeonScroll(viewport);
  const skin = await atlasFrame(COMMON, "common_1029.png", [11, 11, 2, 2]);
  return {
    root: built.root,
    show(board: DaysRankBoard, name: string, player: Role) {
      dungeonText(get("title_label"), name, 245);
      ownRank.string = String(board.ownRank || "未上榜");
      ownName.string = player.name;
      ownLevel.string = String(player.lev);
      leaders.forEach((show, index) => {
        void show(board.players.find(row => row.place === index + 1)).catch(console.warn);
      });
      scroll.clear();
      board.players.forEach((row, index) => {
        const tile = picture(scroll.content, `daysrank_place_${row.place}`, 315, -60 - index * 126, 630, 120);
        tile.type = Sprite.Type.SLICED;
        tile.spriteFrame = skin;
        note(tile.node, "place", String(row.place), 50, 60, 80, 40, 30);
        note(tile.node, "player", row.name, 272, 60, 300, 40).overflow = Label.Overflow.SHRINK;
        note(tile.node, "level", String(row.level), 510, 60, 120, 40);
      });
      scroll.resize(board.players.length * 126 - 6);
      built.root.active = true;
    },
  };
}

export async function buildDaysRankRules(parent: Node, close: () => void) {
  const built = await dungeonWindow(parent, "common/common_alert", true, close, ["cancel_btn"]);
  const body = part(built, "main_container"), ok = part(built, "ok_btn");
  button(ok, "确定");
  place(ok, sizeOf(body).width / 2, ok.position.y + sizeOf(body).anchorY * sizeOf(body).height);
  dungeonTap(ok, close);
  dungeonTap(part(built, "close_btn"), close);
  const message = note(body, "daysrank_rules", "", sizeOf(body).width / 2, 185, 550, 200, 24, INK);
  message.enableWrapText = true;
  message.overflow = Label.Overflow.SHRINK;
  return { root: built.root, show(tips: string) { message.string = tips; built.root.active = true; } };
}

import { Label, Node, Sprite } from "cc";
import { atlasFrame } from "./cdn";
import { RANKINGS, type RankList, type RankRow, type Ranking, type RankLeader } from "./arenadata";
import {
  COMMON, arenaHead, arenaImage, arenaLayout, arenaLine, arenaRows, arenaTabWindow, arenaTap, arenaText, arenaWindow,
} from "./arenawidgets";
import { place, sizeOf } from "./inventorydialog";
import { WHITE, uiImage, uiNode } from "./moduleui";
import type { Role } from "./store";

async function buildRankPlace(image: Node, x: number, y: number) {
  const labels = await Promise.all([1, 2, 3].map(rank => atlasFrame(COMMON, `common_200${rank}.png`)));
  const number = arenaLine(image.parent!, "rank_number", "", x, y, 101, 23);
  const sprite = image.getComponent(Sprite)!;
  return (rank: number, absent = "未上榜") => {
    const frame = labels[rank - 1];
    image.active = !!frame;
    if (frame) sprite.spriteFrame = frame;
    number.node.active = !frame;
    number.string = rank ? String(rank) : absent;
  };
}

export async function buildArenaRank(parent: Node) {
  const panel = await arenaLayout(parent, "arena/arena_loop_rank_panel");
  const template = await arenaLayout(parent, "arena/arean_loop_rank_item");
  panel.root.name = "arena_rank_panel";
  panel.root.active = false;
  const view = panel.node("scroll_container");
  const rows = arenaRows(view, template.root, 4, 4, 10);
  const status = arenaLine(view, "arena_rank_status", "", 311, 318, 560, 24);
  const mine = panel.node("my_container");
  const myRank = await buildRankPlace(mine.getChildByName("rank_img")!, 59, 67);
  const myHead = await arenaHead(mine, 150, 65, .95, true, true);
  const myScore = arenaLine(mine, "arena_rank_score", "", 520, 38, 180, 20);
  arenaText(mine.getChildByName("my_rank_title")!, "我的排名", 108);

  function showIdentity(row: Node, entry: Pick<RankRow, "name" | "power" | "value" | "worship">, score: Label) {
    arenaText(row.getChildByName("role_name")!, entry.name, 215);
    arenaText(row.getChildByName("role_power")!, entry.power, 100);
    arenaText(row.getChildByName("wish_container")!.getChildByName("num")!, entry.worship, 68);
    score.string = `段位积分:${entry.value}`;
  }

  return {
    root: panel.root,
    async set(data: RankList | null, role: Role, message: string) {
      status.string = message || (data && !data.rows.length ? "暂无排行记录" : "");
      mine.active = !!data;
      if (data) {
        myRank(data.rank);
        myHead.set(role.faceId, role.lev);
        showIdentity(mine, { name: role.name, power: role.power, value: data.value, worship: data.worship }, myScore);
      }
      await rows.fill(data?.rows ?? [], async (row, entry) => {
        row.name = `arena_rank_${entry.rank}`;
        const box = row.getChildByName("container")!;
        const score = arenaLine(box, "arena_rank_score", "", 520, 38, 180, 20);
        showIdentity(box, entry, score);
        const [position, portrait] = await Promise.all([
          buildRankPlace(box.getChildByName("rank_img")!, 59, 67),
          arenaHead(box, 150, 65, .95, true, true),
        ]);
        position(entry.rank);
        portrait.set(entry.face, entry.level);
      });
    },
  };
}

export async function buildRankMenu(parent: Node, close: () => void, select: (kind: Ranking) => void, unavailable: () => void) {
  const w = await arenaTabWindow(parent, "rank_menu", "排行榜", "bg/bigbg_2.webp", close);
  const [panel, template] = await Promise.all([
    arenaLayout(w.container, "rank/rank_main", ["world_lv_title", "world_lv_txt", "world_lv_btn", "arrow"]),
    arenaLayout(w.container, "rank/rank_main_item"),
  ]);
  place(panel.root, 0, -15);
  const view = uiNode(panel.node("main_panel"), "rank_menu_scroll", 0, 0, 630, 750);
  place(view, 331, 410);
  const rows = arenaRows(view, template.root, 0, 6, 0, 5);
  w.configureTabs(["本服排行", "跨服排行"], index => { if (index) unavailable(); });
  w.markTab(0);
  return {
    ...w,
    async set(leaders: RankLeader[]) {
      await rows.fill(Array.from(RANKINGS), async (cell, { id }) => {
        cell.name = `rank_menu_${id}`;
        const body = cell.getChildByName("main_panel")!;
        const top = leaders.find(entry => entry.kind === id);
        arenaText(body.getChildByName("name")!, top?.name || "暂无排名", 230);
        cell.getChildByName("first_icon")!.active = !!top;
        arenaTap(cell, () => select(id));
        await arenaImage(body.getChildByName("bg")!, `bg/rank/txt_cn_rank_${id}.webp`);
        if (top) {
          const head = await arenaHead(body, 79, 90, 1, false, true);
          head.set(top.face);
        }
      });
    },
  };
}

export async function buildGlobalRank(parent: Node, stageName: (id: number) => string, close: () => void) {
  const w = await arenaWindow(parent, "rank/rank_window", "global_rank", close);
  const body = w.node("main_container"), rankBox = w.node("rank_panel"), mine = w.node("my_rank");
  arenaText(mine.getChildByName("title")!, "我的排名", 110);
  await arenaImage(w.node("top_bg"), "bg/rank/rank_2.webp");
  const status = arenaLine(rankBox, "global_rank_status", "", 325, 230, 585, 24);
  arenaLine(rankBox, "rank_header_rank", "排名", 67, 475, 67, 24);
  arenaLine(rankBox, "rank_header_name", "玩家名称", 255, 475, 200, 24);
  const column = arenaLine(rankBox, "rank_header_value", "", 529, 475, 175, 24);
  const myName = arenaLine(mine, "my_rank_name", "", 285, 56, 145, 24);
  const myValue = arenaLine(mine, "my_rank_value", "", 539, 46, 176, 24);
  const index = arenaText(mine.getChildByName("rank_id")!, "", 103);
  const myHead = await arenaHead(mine, 160, 60, .9, true, true);
  const podium = await Promise.all([359.5, 133.5, 593.5].map(async (x, i) => {
    const badge = await uiImage(body, "podium", COMMON, `common_300${i + 1}.png`, 0, 0);
    place(badge, x, i === 0 ? 943 : 930);
    badge.setScale(.7, .7, 1);
    const name = arenaLine(body, "podium_name", "", x, i === 0 ? 712 : 706, 200, 24, WHITE);
    const head = await arenaHead(body, x, i === 0 ? 807 : 793, 1, true, true);
    return { name, head };
  }));

  const view = uiNode(body, "global_rank_scroll", 0, 0, 640, 430);
  place(view, 365, 385);
  const template = await uiImage(w.root, "rank_row", COMMON, "common_1029.png", 0, 0, 630, 120, [11, 11, 2, 2]);
  sizeOf(template).setAnchorPoint(0, 0);
  const rows = arenaRows(view, template, 0, 6);
  const shownValue = (kind: Ranking, n: number) => kind === 2 && n > 0 ? stageName(n) : String(n);

  return {
    ...w,
    async set(kind: Ranking, data: RankList | null, role: Role, message: string) {
      const board = RANKINGS.find(row => row.id === kind)!;
      arenaText(w.node("title_label"), `${board.title}排行`, 266);
      status.string = message || (data && !data.rows.length ? "暂无排行记录" : "");
      column.string = board.value;
      mine.active = !!data;
      index.string = String(data?.rank || "未上榜");
      myName.string = role.name;
      myHead.set(role.faceId, role.lev);
      myValue.string = data ? shownValue(kind, data.value) : "";
      podium.forEach(({ name, head }, i) => {
        const entry = data?.rows.find(row => row.rank === i + 1);
        name.string = entry?.name ?? "虚位以待";
        head.node.active = !!entry;
        if (entry) head.set(entry.face, entry.level);
      });
      await rows.fill(data?.rows ?? [], async (row, entry) => {
        row.name = `global_rank_${entry.rank}`;
        const rank = arenaLine(row, "rank_index", String(entry.rank), 50, 60, 80, 27);
        if (entry.rank <= 3) {
          const medal = await uiImage(row, "rank_medal", COMMON, `common_200${entry.rank}.png`, 0, 0);
          place(medal, 50, 60);
          rank.node.active = false;
        }
        arenaLine(row, "rank_name", entry.name, 263, 60, 173, 24);
        arenaLine(row, "rank_value", shownValue(kind, entry.value), 511, 60, 183, 24);
        const head = await arenaHead(row, 133, 60, .8, true, true);
        head.set(entry.face, entry.level);
      });
    },
  };
}

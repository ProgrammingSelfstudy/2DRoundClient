import { Color, Node, type SpriteFrame } from "cc";
import { arenaHead } from "./arenawidgets";
import { atlasFrame } from "./cdn";
import { dungeonRows } from "./dungeonrules";
import { COMMON, dungeonImage, dungeonLayout, dungeonTap, dungeonText, dungeonWindow } from "./dungeonwidgets";
import { place, sizeOf } from "./inventorydialog";
import { INK } from "./moduleui";
import { PRACTISE_LAYOUT, practiseLabel, practiseList, practiseLoot, type RewardPreview } from "./practisetowerpage";
import type { PractiseTowerArt } from "./practisetowerrules";
import type { Msg } from "./shared/proto/codec";
import type { Role } from "./store";
import { setRawSprite } from "./ui";

const DATE = new Intl.DateTimeFormat("zh-CN", { month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hour12: false });

async function rankPlayer(container: Node, medals: SpriteFrame[], own = false) {
  const child = (name: string) => container.getChildByName(name)!;
  const mark = child("rank_img");
  const rank = practiseLabel(container, "rank_number", own ? 48 : 43, own ? 90 : 80, 72, 28, INK);
  const head = await arenaHead(container, 150, own ? 76 : 65, own ? .9 : .95);
  child("voide_btn").active = false;
  return (position: number, face: number, level: number, name: string, floor: number, time: number) => {
    mark.active = position > 0 && position <= medals.length;
    if (mark.active) setRawSprite(mark, medals[position - 1]);
    rank.node.active = position > medals.length;
    rank.string = String(position);
    if (own) child("no_rank").active = position <= 0;
    dungeonText(child("role_name"), name, 186);
    dungeonText(child("role_power"), `通关层数：${floor}层`, 180);
    const finished = child("time_lab");
    finished.active = time > 0;
    if (finished.active) dungeonText(finished, DATE.format(time * 1000), 132);
    head.set(face, level);
  };
}

export async function buildPractiseRank(parent: Node, art: PractiseTowerArt, dismiss: () => void, preview: RewardPreview) {
  const [{ root, byName }, medals] = await Promise.all([
    dungeonWindow(parent, PRACTISE_LAYOUT + "rank_window", true, dismiss),
    Promise.all([1, 2, 3].map(rank => atlasFrame(COMMON, `common_200${rank}.png`))),
  ]);
  const at = (name: string) => byName.get(name)!;
  const host = at("container");
  dungeonText(at("win_title"), "排行榜", 280);
  dungeonTap(at("close_btn"), dismiss);
  const timerLabel = at("time_lab");
  const [ranking, awards] = await Promise.all([
    dungeonLayout(host, PRACTISE_LAYOUT + "rank_panel"), dungeonLayout(host, PRACTISE_LAYOUT + "awards_panel"),
  ]);
  [ranking, awards].forEach(panel => place(panel.root, 0, 0));
  const tabs = [at("tab_btn_1"), at("tab_btn_2")];
  function select(index: number) {
    ranking.root.active = index === 0;
    awards.root.active = index === 1;
    tabs.forEach((tab, i) => {
      tab.getChildByName("select_bg")!.active = i === index;
      tab.getChildByName("unselect_bg")!.active = i !== index;
      dungeonText(tab.getChildByName("title")!, i === 0 ? "排行榜" : "排行奖励", 145).color =
        i === index ? new Color(255, 237, 214) : new Color(207, 181, 147);
    });
  }
  tabs.forEach((tab, index) => dungeonTap(tab, () => select(index)));
  const r = (name: string) => ranking.byName.get(name)!;
  ["排名", "玩家信息", "回放", "通关时间"].forEach((text, i) => dungeonText(r(`title_${i + 1}`), text, 142));
  const empty = r("empty_bg");
  await dungeonImage(empty, "bg/bigbg_3.webp");
  place(r("desc_label"), sizeOf(empty).width / 2, 0);
  const [own, list, prizes] = await Promise.all([
    rankPlayer(r("my_container"), medals, true),
    practiseList<Msg>(r("scroll_container"), 137, async content => {
      const { root: row, byName: nodes } = await dungeonLayout(content, PRACTISE_LAYOUT + "rank_item");
      const draw = await rankPlayer(nodes.get("container")!, medals);
      return {
        root: row,
        draw(player) {
          row.name = `practise_rank_${player.rank}`;
          draw(Number(player.rank), Number(player.face_id), Number(player.lev), String(player.name), Number(player.val), Number(player.unixtime));
        },
      };
    }),
    practiseList<PractiseTowerArt["rankRewards"][number]>(awards.byName.get("scroll_container")!, 137, async content => {
      const { root: row, byName: nodes } = await dungeonLayout(content, PRACTISE_LAYOUT + "awards_item");
      const show = await practiseLoot(nodes.get("item_container")!, 3, .9, item => preview(root, item));
      const medal = nodes.get("rank_img")!, label = nodes.get("rank_label")!;
      return {
        root: row,
        draw(reward) {
          row.name = `practise_rank_reward_${reward.min}`;
          medal.active = reward.min <= medals.length;
          label.active = !medal.active;
          if (medal.active) setRawSprite(medal, medals[reward.min - 1]);
          else dungeonText(label, `${reward.min}~${reward.max}`, 130);
          show(reward.items);
        },
      };
    }),
  ]);
  prizes.fill(art.rankRewards);
  let timer: ReturnType<typeof setInterval> | undefined;
  const close = () => { clearInterval(timer); root.active = false; };
  root.once(Node.EventType.NODE_DESTROYED, () => clearInterval(timer));
  return {
    root, close,
    open(reply: Msg, role: Role, ends: number) {
      const rows = dungeonRows(reply.practise_role_rank);
      list.fill(rows, 0);
      empty.active = !rows.length;
      own(Number(reply.role_rank), role.faceId, role.lev, role.name, Number(reply.role_val), Number(reply.role_unixtime));
      select(0);
      root.active = true;
      const clock = () => {
        const left = Math.floor(ends - Date.now() / 1000);
        const days = Math.floor(left / 86400), hours = Math.floor(left / 3600) % 24, mins = Math.floor(left / 60) % 60;
        dungeonText(timerLabel, left > 0 ? `剩余时间：${days}天${hours}小时${mins}分` : "", 345);
      };
      clock();
      clearInterval(timer);
      timer = setInterval(clock, 60000);
    },
  };
}

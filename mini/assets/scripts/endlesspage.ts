import { Color, Node, type EventTouch } from "cc";
import { dungeonImage, dungeonLayout, dungeonTap, dungeonText, dungeonWindow, fitDungeonBackground } from "./dungeonwidgets";
import { ENDLESS_CLASSIC, ENDLESS_LAYOUT, type EndlessArt } from "./endlessdata";
import { buttonText, h5Loot, labelIn, nodeAt } from "./explorationui";
import { loadInventoryArt, place } from "./inventorydialog";
import { uiNode } from "./moduleui";
import { practiseLoot } from "./practisetowerpage";
import type { Msg } from "./shared/proto/codec";

interface Actions {
  back(): void;
  tab(rotating: boolean): void;
  start(): void;
  support(): void;
  rank(): void;
  rewards(): void;
  claim(): void;
  rules(button: Node, event: EventTouch): void;
}

export async function buildEndlessPage(parent: Node, art: EndlessArt, actions: Actions) {
  const { root, byName } = await dungeonWindow(parent, ENDLESS_LAYOUT + "main_window", true);
  const at = nodeAt(byName);
  await dungeonImage(at("background"), "bg/bigbg_51.webp");
  fitDungeonBackground(root, at("background"));
  dungeonTap(at("close_btn"), actions.back);
  dungeonText(at("titile_lab_1"), "排\n行\n奖\n励");
  dungeonText(at("titile_lab_2"), "首\n通\n奖\n励");
  const tabs = [at("tab_btn_1"), at("tab_btn_2")];
  tabs.forEach((tab, index) => dungeonTap(tab, () => actions.tab(index === 1)));
  const items = await loadInventoryArt();
  const panels = await Promise.all(["window", "camp_panel"].map(async (suffix, index) => {
    const panel = await dungeonLayout(at("container"), ENDLESS_LAYOUT + suffix, ["Image_16", "friend_container"]);
    const get = nodeAt(panel.byName);
    place(panel.root, 0, 0);
    place(get("top_panel"), 0, 1043);
    place(get("bottom_panel"), 0, 180);
    buttonText(get("friend_btn"), "好友助阵", 115);
    buttonText(get("ack_btn"), "开始挑战");
    buttonText(get("get_btn"), "领取");
    const help = get("tips_button");
    dungeonTap(help, event => actions.rules(help, event));
    dungeonTap(get("friend_btn"), actions.support);
    dungeonTap(get("ack_btn"), actions.start);
    dungeonTap(get("rank_info_btn"), actions.rank);
    dungeonTap(get("info_touch"), actions.rewards);
    dungeonTap(get("get_btn"), actions.claim);
    const bottom = get("bottom_panel"), first = get("first_container");
    labelIn(get("info_touch"), "reward_details", 50, 25, 105, "奖励详情", 22, new Color(36, 144, 3));
    const firstLabel = labelIn(first, "first_reward_title", 114, 109, 228, "", 22);
    const firstStatus = labelIn(first, "first_reward_status", 265, 43, 126, "", 20);
    const lootHost = uiNode(first, "first_reward_items", 0, 0, 210, 88);
    place(lootHost, 110, 46);
    const loot = await practiseLoot(lootHost, 2, .65, () => {});
    const record = labelIn(get("my_round_container"), "personal_record", 150, 34.5, 93, "", 27, Color.WHITE);
    const from = labelIn(bottom, "from_round", 358, 115, 250, "", 22);
    const faction = index === 1;
    dungeonText(get("rank_desc_label"), "闯关排行榜", 212);
    dungeonText(get("my_title"), "我的排名:", 102);
    dungeonText(get("round_desc_label"), "个人记录", 90);
    dungeonText(get("can_reward_label"), "（已获所有日常结算奖励）", 275); // original text and width; its full-width "（" absorbs the -10.71 left offset
    const rankLines = [1, 2, 3].map((rank, row) => labelIn(get("rank_container"), `endless_top_${rank}`,
      142, 176 - 51 * row, 226, "", 22, Color.WHITE));
    return {
      root: panel.root,
      draw(info: Msg, reward: Msg, mode: number, resume: boolean) {
        const prefix = faction ? "new_" : "";
        const rows = Array.isArray(info[`${prefix}rank_list`]) ? info[`${prefix}rank_list`] as Msg[] : [];
        rankLines.forEach((line, i) => { line.string = rows[i] ? `${i + 1}  ${rows[i].name}  ${rows[i].val}关` : "—"; });
        const limit = Number(info[`${prefix}day_pass_round`]) >= art.dailyCount;
        const next = Object.values(art.first[mode] ?? {}).find(row => row.id === Number(reward.id));
        const remaining = Math.max(0, Number(next?.limit_id ?? 0) - Number(reward.max_id));
        const allTaken = next && remaining === 0 && Number(reward.status) !== 1;
        dungeonText(get("my_rank"), Number(info[`${prefix}my_idx`]) || "未上榜", 84);
        record.string = String(info[`${prefix}max_round`] ?? 0);
        from.string = `从第${info[`${prefix}current_round`] || 1}关开始`;
        get("can_reward_label").active = limit;
        firstLabel.string = next ? `第${next.limit_id}关首通奖励` : "首通奖励";
        loot(h5Loot(items, next?.items ?? []));
        get("get_btn").active = Number(reward.status) === 1;
        firstStatus.node.active = !get("get_btn").active;
        firstStatus.string = allTaken ? "已领取" : `还差${remaining}关`;
        buttonText(get("ack_btn"), resume ? "继续试炼" : "开始挑战");
        if (faction) {
          dungeonText(get("time_title"), "轮换倒计时", 105);
          dungeonText(get("time_lab"), "", 130);
        }
      },
      time(seconds: number) {
        if (!faction) return;
        const hours = Math.floor(seconds / 3600);
        const minutes = Math.floor(seconds % 3600 / 60);
        dungeonText(get("time_lab"), `${hours}时${minutes}分`, 130);
      },
    };
  }));
  let ends = 0;
  const timer = setInterval(() => {
    if (root.activeInHierarchy && panels[1].root.active) panels[1].time(Math.max(0, Math.ceil((ends - Date.now()) / 1000)));
  }, 1000);
  root.once(Node.EventType.NODE_DESTROYED, () => clearInterval(timer));
  return {
    root,
    draw(info: Msg, reward: Msg, mode: number, level: number, resume: boolean, rotationEnds: number) {
      ends = rotationEnds;
      const selected = mode === ENDLESS_CLASSIC ? 0 : 1;
      at("tab_container").active = level >= art.showLevel;
      const rotating = art.modes.find(row => row.id === Number(info.select_type));
      tabs.forEach((tab, index) => {
        tab.getChildByName("select_bg")!.active = index === selected;
        tab.getChildByName("unselect_bg")!.active = index !== selected;
        dungeonText(tab.getChildByName("title")!, index === 0 ? "综合试炼" : rotating?.title ?? "系试炼", 180);
      });
      panels.forEach((panel, i) => { panel.root.active = i === selected; });
      panels[selected].draw(info, reward, mode, resume);
      panels[selected].time(Math.max(0, Math.ceil((ends - Date.now()) / 1000)));
    },
  };
}

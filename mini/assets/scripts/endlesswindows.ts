import { Color, Node } from "cc";
import { arenaHead, arenaTabWindow } from "./arenawidgets";
import { dungeonHero, dungeonRows, isDungeonHero } from "./dungeonrules";
import { COMMON, dungeonLayout, dungeonScroll, dungeonTap, dungeonText, dungeonWindow } from "./dungeonwidgets";
import { ENDLESS_LAYOUT, type EndlessArt, type EndlessReward } from "./endlessdata";
import { atScrollTop, buttonText, h5Loot, insetViewport, labelIn, nodeAt, originalImage, wrapped } from "./explorationui";
import { heroCellMaker, type Hero, type PartnerTable } from "./herocell";
import { loadInventoryArt, place, sizeOf } from "./inventorydialog";
import { uiImage, WHITE } from "./moduleui";
import { practiseList, practiseLoot } from "./practisetowerpage";
import type { Msg } from "./shared/proto/codec";
import type { Role } from "./store";

export async function buildEndlessBuffs(parent: Node, art: EndlessArt, team: PartnerTable,
  select: (id: number) => void, leave: () => void) {
  const win = await dungeonWindow(parent, ENDLESS_LAYOUT + "buff_view", true);
  const at = nodeAt(win.byName);
  dungeonText(at("win_title"), "增益选择", 250);
  dungeonText(at("desc_label"), "选择一个增益才能继续挑战", 435);
  at("close_btn").active = true;
  dungeonTap(at("close_btn"), leave);
  const heroes = at("partner_container"), makeHero = heroCellMaker(team, heroes.layer, undefined, true);
  const viewport = at("buff_container"), list = dungeonScroll(viewport);
  const slots = await Promise.all(Array.from({ length: 3 }, async (_, index) => {
    const { root, byName } = await dungeonLayout(list.content, ENDLESS_LAYOUT + "buff_item");
    const get = nodeAt(byName);
    atScrollTop(root, 2, index * 149);
    const description = labelIn(get("root"), "buff_description", 253, 74.5, 246, "", 23);
    wrapped(description, 95);
    dungeonText(get("select_label"), "选择并挑战", 170);
    let choice = 0;
    dungeonTap(get("select_btn"), () => { if (choice) select(choice); });
    return async (buff: Msg | undefined) => {
      root.active = !!buff;
      choice = Number(buff?.buff_id ?? 0);
      root.name = `endless_buff_${choice}`;
      const config = art.buffs[choice];
      description.string = config?.desc ?? "";
      await originalImage(get("buff_icon"), `ui/bufficon/${config?.icon ?? ""}.webp`);
    };
  }));
  let portraits: Node[] = [];
  return {
    root: win.root,
    async draw(reply: Msg) {
      dungeonText(at("desc_label_1"), `即将挑战第${reply.round}关`, 290);
      dungeonText(at("form_label"), `阵法 Lv.${reply.formation_lev}`, 124);
      await originalImage(at("form_icon"), "");
      const picks = dungeonRows(reply.list);
      list.resize(picks.length * 149);
      await Promise.all(slots.map((slot, i) => slot(picks[i])));
      portraits.forEach(node => node.destroy());
      portraits = dungeonRows(reply.partner).map(dungeonHero).filter(hero => isDungeonHero(team, hero)).map((hero, i) => {
        const cell = makeHero(hero), scale = .63;
        heroes.addChild(cell);
        cell.setScale(scale, scale, 1);
        place(cell, 61 + i * 98, sizeOf(heroes).height / 2 - 10);
        return cell;
      });
    },
  };
}

type RewardRow = { title: string; items: EndlessReward["items"]; status?: string; claim?: number };

export async function buildEndlessRewards(parent: Node, dismiss: () => void, claim: (id: number) => void) {
  const [{ root, byName }, items] = await Promise.all([
    dungeonWindow(parent, ENDLESS_LAYOUT + "reward_window", true, dismiss), loadInventoryArt(),
  ]);
  const at = nodeAt(byName);
  dungeonText(at("win_title"), "奖励一览", 260);
  dungeonText(at("desc"), "累计通关越多，获得奖励越多", 510);
  dungeonTap(at("close_btn"), dismiss);
  const view = insetViewport(at("scroll_list"), 0, 10, 607, 580);
  const list = await practiseList<RewardRow>(view, 175, async content => {
    const row = await dungeonLayout(content, ENDLESS_LAYOUT + "reward_item");
    const get = nodeAt(row.byName);
    get("receive_level").active = false;
    buttonText(get("btn_receive"), "领取");
    const show = await practiseLoot(get("reward_container"), 3, .68, () => {});
    let accept = 0;
    dungeonTap(get("btn_receive"), () => { if (accept) claim(accept); });
    return {
      root: row.root,
      draw(reward, index) {
        atScrollTop(row.root, 10, index * 175);
        row.root.name = `endless_reward_${index + 1}`;
        dungeonText(get("title_label"), reward.title, 355);
        show(h5Loot(items, reward.items));
        accept = reward.claim ?? 0;
        get("btn_receive").active = !!accept;
        get("receive_txt").active = !accept && !!reward.status;
        dungeonText(get("receive_txt"), reward.status ?? "", 140);
      },
    };
  });
  let data: RewardRow[][] = [], selected = 2;
  const tabs = await Promise.all(["日常奖励", "排行奖励", "首通奖励"].map(async (name, i) => {
    const host = at("btn_panel"), x = 80 + i * 160;
    const edge = i === 0 || i === 2;
    const normal = await uiImage(host, `endless_reward_tab_${i}`, COMMON, edge ? "common_2023.png" : "common_2022.png",
      0, 0, 160, 50, [5, 11, 4, 27]);
    const bright = await uiImage(normal, "selected", COMMON, edge ? "common_2021.png" : "common_2024.png",
      0, 0, 160, 50, [5, 11, 4, 27]);
    if (i === 2) normal.setScale(-1, 1, 1);
    place(normal, x, 30);
    const title = labelIn(host, `endless_reward_tab_label_${i}`, x, 30, 156, name);
    dungeonTap(normal, () => select(i));
    title.node.setSiblingIndex(host.children.length - 1);
    return bright;
  }));
  function select(index: number, reset = true) {
    selected = index;
    tabs.forEach((mark, i) => { mark.active = i === index; });
    list.fill(data[index] ?? [], reset ? 0 : undefined);
  }
  return {
    root,
    draw(art: EndlessArt, mode: number, start: number, first: Msg, reset = true, tab = 2) {
      const max = Number(first.max_id), ready = Number(first.status) === 1;
      const taken = new Set(dungeonRows(first.rewarded).map(row => Number(row.id)));
      data = [Object.values(art.daily[mode] ?? {}).filter(row => row.id >= start).slice(0, art.dailyCount).map(row => ({
        title: `第${row.id}关`, items: row.items,
      })), Object.values(art.ranks[mode] ?? {}).slice().sort((left, right) => left.min! - right.min!).map(row => ({
        title: row.min === row.max ? `第${row.min}名` : `第${row.min}–${row.max}名`, items: row.items,
      })), Object.values(art.first[mode] ?? {}).map(row => ({
        title: `第${row.limit_id}关首通奖励`, items: row.items,
        status: taken.has(row.id) ? "已领取" : `还差${Math.max(0, row.limit_id! - max)}关`,
        claim: !taken.has(row.id) && ready && row.limit_id! <= max ? row.id : undefined,
      }))];
      select(reset ? tab : selected, reset);
      if (reset && tab === 2 && Number(first.id) > 1) list.reveal(Number(first.id) - 1, 0);
    },
  };
}

export async function buildEndlessRanks(parent: Node, close: () => void, rewards: () => void) {
  const shell = await arenaTabWindow(parent, "endless_rank_window", "无尽试炼排行榜", "bg/bigbg_2.webp", close);
  shell.configureTabs(["排行榜", "奖励一览"], index => { if (index === 1) rewards(); });
  shell.markTab(0);
  const layout = await dungeonLayout(shell.container, ENDLESS_LAYOUT + "rank_panel");
  const at = nodeAt(layout.byName);
  const width = sizeOf(shell.container).width, height = sizeOf(shell.container).height;
  place(layout.root, (width - 640) / 2, (height - 800) / 2);
  const scroll = at("scroll_container");
  const view = insetViewport(scroll, 0, 5, 622, 616);
  await originalImage(at("empty_bg"), "bg/bigbg_3.webp");
  place(at("desc_label"), sizeOf(at("empty_bg")).width / 2, 0);
  dungeonText(at("desc_label"), "暂无记录", 210);
  const own = at("my_container");
  const mineHead = await arenaHead(own, 150, 65, .9);
  const mine = labelIn(own, "endless_self_rank", 59, 57, 96, "", 23);
  const score = labelIn(own, "endless_self_score", 500, 44, 208, "", 22);
  at("rank_img").active = at("no_rank").active = false;
  dungeonText(at("my_rank_title"), "我的排名", 126);
  const list = await practiseList<Msg>(view, 125, async content => {
    const row = await dungeonLayout(content, ENDLESS_LAYOUT + "rank_item", ["rank_img", "Image_1", "Sprite_1", "role_power"]);
    const get = nodeAt(row.byName), box = get("container");
    const position = labelIn(box, "endless_rank_number", 59, 57, 80, "", 28);
    const progress = labelIn(box, "endless_rank_score", 497, 43, 202, "", 22);
    return {
      root: row.root,
      draw(entry, index) {
        atScrollTop(row.root, 4, index * 125);
        row.root.name = `endless_rank_${entry.idx}`;
        position.string = String(entry.idx);
        dungeonText(get("role_name"), String(entry.name), 285);
        progress.string = `最大通关数：${entry.val}`;
      },
    };
  });
  return {
    root: shell.root,
    draw(reply: Msg, role: Role, cleared: number) {
      const rows = dungeonRows(reply.rank_list);
      at("empty_bg").active = !rows.length;
      mineHead.set(role.faceId, role.lev);
      mine.string = Number(reply.my_idx) ? String(reply.my_idx) : "未上榜";
      score.string = `最大通关数：${cleared}`;
      dungeonText(at("role_name"), role.name, 270);
      dungeonText(at("role_power"), role.power, 140);
      list.fill(rows, 0);
    },
  };
}

export interface EndlessSupportRow { hero: Hero; name?: string; row?: Msg; selected: boolean }

export async function buildEndlessSupport(parent: Node, team: PartnerTable, dismiss: () => void,
  tab: (own: boolean) => void, act: (own: boolean, row: EndlessSupportRow) => void) {
  const { root, byName } = await dungeonWindow(parent, ENDLESS_LAYOUT + "friend_help_window", true, dismiss, ["red_point"]);
  const at = nodeAt(byName);
  dungeonText(at("win_title"), "好友支援", 275);
  dungeonTap(at("close_btn"), dismiss);
  const tabs = [at("tab_btn_1"), at("tab_btn_2")];
  tabs.forEach((button, index) => dungeonTap(button, () => tab(index === 1)));
  const host = at("scroll_container");
  const panels = await Promise.all([false, true].map(async own => {
    const panel = await dungeonLayout(host, ENDLESS_LAYOUT + (own ? "me_help_panel" : "help_me_panel"));
    const get = nodeAt(panel.byName);
    place(panel.root, -8, own ? -20 : -24);
    const viewport = get("scroll_container");
    const view = insetViewport(viewport, 4, 5, 604, sizeOf(viewport).height - 10);
    const make = heroCellMaker(team, view.layer, undefined, true);
    dungeonText(get("desc_label"), own ? "好友使用派遣英雄后可获得友情点" : "支援英雄战力不可超过自身最高战力的120%", 590);
    if (own) {
      dungeonText(get("desc_title"), "可选英雄", 108);
      dungeonText(get("my_desc_title"), "当前已选", 108);
      get("item_container").active = false;
    }
    const empty = labelIn(viewport, "support_empty", sizeOf(viewport).width / 2, sizeOf(viewport).height / 2, 540, "暂无支援英雄");
    const pitch = own ? 124 : 149;
    const list = await practiseList<EndlessSupportRow>(view, pitch, async content => {
      const row = await dungeonLayout(content, ENDLESS_LAYOUT + (own ? "friend_help_item_2" : "friend_help_item"),
        ["career_icon", "career_name", "return_icon", "lock_panel"]);
      const node = nodeAt(row.byName);
      let model: EndlessSupportRow | undefined, portrait: Node | undefined;
      dungeonTap(node("help_button"), () => { if (model) act(own, model); });
      return {
        root: row.root,
        draw(value, index) {
          atScrollTop(row.root, 0, index * pitch);
          row.root.name = `endless_support_${value.hero.partner_id}`;
          model = value;
          if (portrait) { portrait.removeFromParent(); portrait.destroy(); }
          portrait = make(value.hero);
          node("container").addChild(portrait);
          portrait.setScale(.83, .83, 1);
          place(portrait, own ? 68 : 80, own ? 63 : 75);
          place(node("role_name"), own ? 155 : 151, own ? 88 : 115);
          dungeonText(node("role_name"), team.base[value.hero.bid]?.[0] ?? value.hero.bid, 283);
          dungeonText(node("role_power"), value.hero.power, 120);
          if (!own) dungeonText(node("firend_label"), value.name ?? "", 267);
          dungeonText(node("help_label"), own ? (value.selected ? "已派遣" : "派遣") : (value.selected ? "归还" : "雇佣"), 115);
          node("help_button").active = !own || !value.selected;
        },
      };
    });
    return { panel, list, empty, get };
  }));
  return {
    root,
    draw(own: boolean, rows: EndlessSupportRow[], reset: boolean) {
      tabs.forEach((button, index) => {
        dungeonText(button.getChildByName("title")!, index === 0 ? "支援我的" : "我的支援", 116).color = index === Number(own) ? WHITE : new Color(222, 186, 133);
      });
      panels.forEach(({ panel }, index) => { panel.root.active = index === Number(own); });
      const { list, empty, get } = panels[Number(own)];
      empty.node.active = !rows.length;
      if (own) {
        const sent = rows.find(row => row.selected);
        dungeonText(get("no_label"), sent ? `已派遣：${team.base[sent.hero.bid]?.[0] ?? "英雄"}` : "暂无派遣支援英雄", 470);
      }
      list.fill(rows, reset ? 0 : undefined);
    },
  };
}

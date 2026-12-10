import { Color, Node, Sprite, Vec3, type EventTouch } from "cc";
import { championMatch, chipAmount, clockText, countdown, number, rows, text, type ChampionBase, type ChampionMatch, type ChampionMode,
  type ChampionRole, type MatchSide, type RankAward } from "./arenaplusdata";
import { child, chinaDate, lookModel, plusFrame, plusHeroes, plusImage, plusList, plusModal, plusModelSlot, plusPlayerPortrait,
  rankLabel, title } from "./arenapluswidgets";
import { COMMON, arenaLayout, arenaLine, arenaTap, arenaText, arenaWindow, clearChildren } from "./arenawidgets";
import { dungeonRewardGrid } from "./dungeonwidgets";
import { place, sizeOf } from "./inventorydialog";
import { WHITE, uiNode } from "./moduleui";
import type { Msg } from "./shared/proto/codec";

const csb = (name: string) => `arena/arena_champion_${name}`;
const CHAMP = "ui/arenachampion/arenachampion.json", FORM = "ui/form/form.json";
export const phaseName = { closed: "尚未开启", announced: "等待开赛", ready: "准备阶段", betting: "竞猜阶段", fight: "战斗阶段", finished: "比赛结束" };
export const stepName = (step: number, round: number) => {
  if (step === 4 && round === 3) return "季军赛";
  const name = step === 32 ? "32强赛" : step === 4 ? "4强赛" : step === 1 ? "积分赛" : "";
  return round && name ? `${name}第${round}回合` : name;
};
export type ChampTab = "mine" | "guess" | "bracket" | "rank";
const tabs: ChampTab[] = ["mine", "guess", "bracket", "rank"];
type Person = { name: string; power: number; faceId: number };

async function mount(parent: Node, path: string, hide?: string[]) {
  const view = await arenaLayout(parent, path, hide);
  place(view.root, 0, 0);
  view.root.active = false;
  return view;
}
const backdrop = (map: number) => `bg/battle/${map}/b_bg.webp`;
async function chips(node: Node, mode: ChampionMode, size: number) {
  await plusImage(node, `icons/item/${mode === "weekly" ? 33 : 19}.webp`);
  node.setScale(size / 105, size / 105, 1);
}

export async function buildChampionHome(parent: Node, mode: ChampionMode, map: number, looks: Record<number, string>, actions: {
  close(): void; arena(): void; enter(): void; prepare(): void; ranking(): void; rules(): void;
}) {
  const isLocal = mode === "local";
  const view = await arenaWindow(parent, isLocal ? "arena/arena_enter_window" : "crosschampion/crosschampion_main_window",
    isLocal ? "champion" : "weekly_champion", actions.close, ["set_btn", "shop_btn", "worship", "worship_num", "worship_btn", "honor"]);
  await plusImage(view.node("background"), backdrop(map));
  const content = isLocal ? await mount(view.node("panel_container"), "arena/arena_enter_champion_view",
    ["worship", "worship_num", "worship_btn", "honor"]) : view;
  content.root.active = isLocal;
  const { node } = content, dec = node("dec_container");
  if (isLocal) {
    const tabsBox = view.node("tab_container");
    child(child(tabsBox, "loop_btn"), "select_bg").active = false;
    child(child(tabsBox, "rank_btn"), "select_bg").active = true;
    arenaTap(child(tabsBox, "loop_btn"), actions.arena);
    arenaTap(node("close_btn"), actions.close);
  }
  const schedule = arenaLine(dec, "schedule", "", 278, 175, 223, 25, WHITE);
  const dates = arenaLine(dec, "season", "", 352, 66, 400, 24, WHITE);
  title(node("enter_btn"), "进入比赛");
  ["enter_btn", "tips_btn", "guess_btn"].forEach((name, index) => arenaTap(node(name), [actions.enter, actions.rules, actions.prepare][index]));
  const rankButton = child(node(isLocal ? "Panel_9" : "stage_panel"), "rank_btn");
  arenaTap(rankButton, actions.ranking);
  const podium = ["statue_2_0_0", "statue_2", "statue_2_0"].map(name => child(node(isLocal ? "Panel_9" : "stage_panel"), name));
  const slots = [1, 2, 3].map(index => child(isLocal ? content.root : node("main_container"), `statue_${index}`));
  const modelSlots = slots.map(slot => plusModelSlot(child(slot, "model"), 100, isLocal ? 55 : 75, isLocal ? .4 : .5));
  return { ...view, set(base: ChampionBase, role: ChampionRole, standing: Msg[], loaded: boolean) {
    schedule.string = loaded ? phaseName[base.phase] : "正在读取…";
    dates.string = base.start ? `${chinaDate(base.start)}  ${chinaDate(base.end, true).slice(11)}` : "";
    arenaText(node("my_rank_lable"), rankLabel(role.rank), 220);
    arenaText(node("my_total_rank"), rankLabel(role.best), 220);
    arenaText(node("notice_label"), isLocal ? "周三、周六 21:05（北京时间）" : "周日 12:00（北京时间）", 445);
    podium.forEach((stand, index) => {
      const slot = slots[index];
      const entry = standing.find(row => number(row.rank) === index + 1);
      child(slot, "role_name").active = !!entry;
      child(slot, "desc").active = !entry;
      child(stand, "Sprite_8").active = !!entry;
      arenaText(child(slot, "role_name"), text(entry?.name), 186);
      modelSlots[index](lookModel(looks, number(entry?.lookid)));
    });
  } };
}

async function matchSides(view: Awaited<ReturnType<typeof arenaLayout>>, replay: () => void) {
  const { node } = view, roles = [node("role_container_1"), node("role_container_2")];
  const hero = await plusHeroes(view.root.layer);
  place(roles[0], -2, 471);
  place(roles[1], 722, 379);
  const divider = node("Sprite_2"), vs = node("vs"), watch = node("check_btn"), badge = node("success_img");
  place(divider, 359, 683);
  const renderers = roles.map((slot, index) => {
    const left = index === 0;
    const power = arenaLine(slot, "power", "", left ? 220 : 234, left ? 333 : 168, 107, 21, WHITE);
    const portrait = uiNode(slot, "portrait_slot", 0, 0, 76, 76);
    place(portrait, left ? 86 : 102, left ? 438 : 74);
    const cards = uiNode(slot, "lineup_slots", 0, 0, 416, 502);
    place(cards, 208, 251);
    ["elfin_bg", "elfin_tree_bg", "elfin_tree_lv", "form_lev"].forEach(name => { child(slot, name).active = false; });
    const icon = child(child(slot, "form_bg"), "form_icon");
    icon.setScale(.31, .31, 1);
    return (side: MatchSide) => {
      arenaText(child(slot, "role_name"), side.name, 148);
      arenaText(child(slot, "role_lev"), side.level ? `${side.level}级` : "", 99);
      power.string = side.power ? String(side.power) : "";
      clearChildren(portrait);
      clearChildren(cards);
      plusPlayerPortrait(portrait, side.face, 67);
      icon.active = side.formation > 0;
      if (icon.active) void plusFrame(icon, FORM, `form_icon_${side.formation}.png`);
      side.heroes.forEach(unit => {
        const spot = (unit.pos - 1) % 10;
        if (spot < 0 || spot > 8) return;
        const x = 38 + 86 * Math.floor(spot / 3);
        hero(cards, unit, left ? 306 - x : 110 + x, (left ? 78 : 232) + 86 * (spot % 3), .68);
      });
    };
  });
  arenaTap(watch, replay);
  let last: ChampionMatch | undefined;
  return (match?: ChampionMatch) => {
    roles.forEach(slot => { slot.active = !!match; });
    divider.active = vs.active = !!match;
    watch.active = !!match?.replay;
    vs.active = !!match && !watch.active;
    if (watch.active) void plusFrame(watch, CHAMP, "arenachampion_1029.png");
    badge.active = match?.result === 1 || match?.result === 2;
    if (badge.active) place(badge, match!.result === 1 ? 272 : 463, match!.result === 1 ? 454 : 887);
    if (match && match !== last) { renderers[0](match.a); renderers[1](match.b); }
    last = match;
  };
}

function rankList(template: Node, pane: Node, empty: Node, my: Node, person: () => Person) {
  function row(node: Node, rank: number, name: string, power: number, face: number, score?: number) {
    arenaText(child(node, "role_name"), name, 230);
    arenaText(child(node, "role_power"), power, 110);
    const badge = child(node, "rank_img");
    badge.active = rank > 0 && rank <= 3;
    if (badge.active) void plusFrame(badge, COMMON, `common_300${rank}.png`);
    if (!node.getChildByName("rank_text")) {
      arenaLine(node, "rank_text", "", badge.position.x + sizeOf(node).width * sizeOf(node).anchorX,
        badge.position.y + sizeOf(node).height * sizeOf(node).anchorY, 90, 25, WHITE);
    }
    const rankText = child(node, "rank_text");
    rankText.active = !badge.active;
    arenaText(rankText, rankLabel(rank), 93);
    const wish = child(node, "wish_container");
    wish.active = false;
    let portrait = node.getChildByName("rank_head");
    if (!portrait) { portrait = uiNode(node, "rank_head", 0, 0, 74, 74); place(portrait, 145, 69); }
    clearChildren(portrait);
    plusPlayerPortrait(portrait, face, 72);
    if (score !== undefined) arenaLine(node, "score", `积分: ${score}`, sizeOf(node).width - 97, 69, 151, 23, WHITE);
  }
  const list = plusList(pane, template, 0, 2);
  return (msg?: Msg) => {
    const entries = rows(msg?.rank_list), player = person();
    empty.active = !entries.length;
    arenaText(child(empty, "desc"), msg ? "暂无排行" : "正在读取…", 250);
    row(my, number(msg?.rank), player.name, number(msg?.power) || player.power, player.faceId);
    list.draw(entries, (node, entry) => row(node, number(entry.rank), text(entry.name), number(entry.power), number(entry.face), number(entry.score)));
  };
}

async function buildBrackets(parent: Node, actions: { group(by: number): void; finals(on: boolean): void; detail(group: number, pos: number): void; guess(): void }) {
  const view = await mount(parent, csb("top_32_panel"));
  const { node } = view, page = node("page_container");
  const groupView = await mount(page, csb("top_32_item")), finalsView = await mount(page, csb("top_32_2_view"));
  const nav = [node("tab_btn_1"), node("tab_btn_2")];
  nav.forEach((btn, index) => arenaTap(btn, () => actions.finals(index === 1)));
  const hint = arenaLine(page, "bracket_status", "", 360, 773, 465, 22, new Color(255, 141, 85));
  let group = 1, paging = false;
  page.on(Node.EventType.TOUCH_END, (event: EventTouch) => {
    if (!paging) return;
    const start = event.getUIStartLocation(), end = event.getUILocation(), delta = end.x - start.x;
    if (Math.abs(delta) >= 45 && Math.abs(delta) > Math.abs(end.y - start.y)) actions.group(delta < 0 ? 1 : -1);
  });
  const painters = [groupView, finalsView].map((board, index) => {
    const checks = Array.from({ length: index ? 3 : 7 }, (_, slot) => slot * 2 + 1);
    checks.forEach(pos => arenaTap(board.node(`check_btn_${pos}`), () => actions.detail(index ? 0 : group, pos)));
    const bet = board.node("guess_btn");
    arenaTap(bet, actions.guess);
    board.byName.forEach((sprite, key) => {
      if (key.startsWith("pos_line")) sprite.children.forEach(segment => { segment.active = !segment.name.startsWith("select"); });
    });
    const champion = index ? board.node("champion_container") : undefined;
    const winnerName = champion ? arenaLine(champion, "winner", "", 77, 0, 185, 22, WHITE) : undefined;
    return (entries: Msg[], guess?: Msg, canGuess = false) => {
      const byPos = new Map(entries.map(entry => [number(entry.pos), entry]));
      Array.from({ length: index ? 6 : 14 }, (_, slot) => slot + 1).forEach(pos => {
        const entry = byPos.get(pos), panel = board.node(`role_pos_${pos}`), label = board.node(`role_name_${pos}`);
        if (label) arenaText(label, text(entry?.name), index ? 153 : 143);
        if (panel?.getChildByName("select")) child(panel, "select").active = number(entry?.ret) === 1;
      });
      bet.active = false;
      checks.forEach(pos => {
        const btn = board.node(`check_btn_${pos}`);
        btn.active = byPos.has(pos) && byPos.has(pos + 1);
        if (btn.active && canGuess && guess && number(guess.group) === (index ? 0 : group) && number(guess.pos) === pos) {
          bet.setPosition(btn.position);
          bet.active = true;
          btn.active = false;
        }
      });
      if (champion && winnerName) {
        const winner = byPos.get(7), head = child(champion, "head_container");
        champion.active = !!winner;
        clearChildren(head);
        if (winner) plusPlayerPortrait(head, number(winner.face), 81);
        winnerName.string = text(winner?.name);
      }
    };
  });
  return { ...view, set(groups: Msg[], finalRows: Msg[], slot: number, final: boolean, guessing?: Msg, canGuess = false) {
    group = slot;
    groupView.root.active = !final;
    finalsView.root.active = final;
    nav.forEach((btn, index) => void plusFrame(btn, CHAMP, index === Number(final) ? "arenachampion_1023.png" : "arenachampion_1022.png"));
    arenaText(child(nav[0], "title"), "32强赛", 211);
    arenaText(child(nav[1], "title"), "4强赛", 211);
    const entries = final ? finalRows : rows(groups.find(entry => number(entry.group) === slot)?.pos_list);
    paging = !final && groups.length > 1;
    hint.string = final ? (entries.length ? "" : "4强赛尚未开始") : groups.length ?
      `第 ${slot} 组 / ${groups.length} 组${paging ? "   左右滑动" : ""}` : "32强赛尚未开始";
    painters[Number(final)](entries, guessing, canGuess);
  } };
}

export async function buildChampionMatch(parent: Node, mode: ChampionMode, map: number, person: () => Person, actions: {
  back(): void; tab(tab: ChampTab): void; rules(): void; prepare(): void; bets(): void; reports(): void; awards(): void;
  replay(tab: "mine" | "guess"): void; bet(side: 1 | 2): void; group(by: number): void; finals(on: boolean): void; detail(group: number, pos: number): void;
}) {
  const view = await arenaWindow(parent, csb("match_window"), `${mode}_champion_match`, actions.back, ["shop_btn"]);
  const { node } = view;
  await plusImage(node("background"), backdrop(map));
  const container = node("container");
  const [own, guess, ready, rank, bracket] = await Promise.all([
    mount(container, csb("my_match_panel")), mount(container, csb("cur_guess_panel")), mount(container, csb("my_match_ready_panel")),
    mount(container, csb("cur_rank_panel")), buildBrackets(container, { ...actions, guess: () => actions.tab("guess") }),
  ]);
  const [ownSides, guessSides] = await Promise.all([matchSides(own, () => actions.replay("mine")), matchSides(guess, () => actions.replay("guess"))]);
  const boardTabs = tabs.map((tab, index) => {
    const btn = child(node("tab_container"), `tab_btn_${index + 1}`);
    arenaText(child(btn, "title"), ["我的竞赛", "竞猜", "32强赛", "排行榜"][index], 126);
    arenaTap(btn, () => actions.tab(tab));
    return btn;
  });
  arenaTap(node("explain_btn"), actions.rules);
  arenaTap(node("awards_btn"), actions.awards);
  title(node("my_guess_btn"), "我的竞猜");
  arenaTap(node("my_guess_btn"), actions.bets);
  arenaTap(own.node("my_log_btn"), actions.reports);
  arenaTap(ready.node("info_panel"), actions.prepare);
  const rankData = rankList(rank.node("item"), rank.node("good_cons"), rank.node("empty_tips"), rank.node("my_container"), person);
  const buttons = [guess.node("left_guess_btn"), guess.node("right_guess_btn")];
  buttons.forEach((btn, index) => arenaTap(btn, () => actions.bet(index === 0 ? 1 : 2)));
  await chips(guess.node("item_img_2"), mode, 28);
  let oldOwn: ChampionMatch | undefined, oldGuess: ChampionMatch | undefined;
  return { ...view, mark(tab: ChampTab, base: ChampionBase, clock: number) {
    const examining = tab === "mine" || tab === "guess";
    node("panel_title").active = node("match_time_label").active = examining;
    arenaText(node("panel_title"), stepName(base.step, base.round), 454);
    const duration = base.until ? `  ${clockText(countdown(base.until, clock))}` : "";
    arenaText(node("match_time_label"), `${phaseName[base.phase]}${duration}`, 450);
    own.root.active = tab === "mine";
    ready.root.active = tab === "mine" && !oldOwn;
    guess.root.active = tab === "guess";
    rank.root.active = tab === "rank";
    bracket.root.active = tab === "bracket";
    boardTabs.forEach((btn, index) => {
      const selected = tabs[index] === tab;
      if (btn.getComponent(Sprite)) btn.getComponent(Sprite)!.enabled = selected;
      const dot = btn.getChildByName("red_point");
      if (dot) dot.active = !selected && (index === 1 ? base.phase === "betting" : base.step >= 4);
    });
  }, setOwn(match: ChampionMatch | undefined, notice: string) {
    oldOwn = match;
    ownSides(match);
    own.node("notice_label").active = !!match && !!notice;
    arenaText(own.node("notice_label"), notice, 545);
    arenaText(ready.node("notice_label"), notice || "尚未配对", 436);
  }, setGuess(match: ChampionMatch | undefined, role: ChampionRole, canBet: boolean) {
    if (match !== oldGuess) { guessSides(match); oldGuess = match; }
    guess.node("guess_container").active = !!match;
    if (!match) return;
    arenaText(guess.node("guess_value"), role.chips, 82);
    arenaText(guess.node("left_name"), match.a.name, 166);
    arenaText(guess.node("right_name"), match.b.name, 166);
    arenaText(guess.node("left_total_value"), match.betSide === 1 ? `已投:${match.bet}` : `奖池:${match.aPool}`, 182);
    arenaText(guess.node("right_total_value"), match.betSide === 2 ? `已投:${match.bet}` : `奖池:${match.bPool}`, 182);
    buttons.forEach(btn => { btn.active = canBet; });
    const progress = guess.node("progress_bar").getComponent(Sprite);
    if (progress) progress.fillRange = match.aPool + match.bPool ? match.aPool / (match.aPool + match.bPool) : .5;
  }, setRank: rankData, setBracket: bracket.set };
}

export async function buildChampionBet(parent: Node, mode: ChampionMode, close: () => void, submit: (amount: number) => void) {
  const view = await plusModal(parent, csb("guess_window"), close);
  const { node } = view;
  const rail = node("Image_4"), slider = node("slider");
  const knob = uiNode(slider, "slider_thumb", 0, 0, 42, 42);
  await plusFrame(knob, COMMON, "common_1046.png");
  await Promise.all([chips(node("Sprite_1"), mode, 32), chips(node("Sprite_2"), mode, 32)]);
  arenaText(node("win_title"), "竞猜", 154);
  title(node("set_max"), "最大");
  let amount = 0, cap = 0, step = 1, odds = 0;
  function set(value: number) {
    amount = chipAmount(value, cap, step);
    arenaText(node("set_value"), amount, 130);
    arenaText(node("get_value"), Math.floor(amount * odds / 1000), 98);
    node("guess_max_title").active = amount >= cap;
    const width = sizeOf(slider).width;
    place(knob, cap ? width * amount / cap : 0, sizeOf(slider).height / 2);
  }
  const drag = (event: EventTouch) => {
    event.propagationStopped = true;
    const point = event.getUILocation(), box = sizeOf(rail), local = box.convertToNodeSpaceAR(new Vec3(point.x, point.y));
    set((local.x / box.width + box.anchorX) * cap);
  };
  for (const event of [Node.EventType.TOUCH_START, Node.EventType.TOUCH_MOVE, Node.EventType.TOUCH_END]) slider.on(event, drag);
  arenaTap(node("cancel_btn"), close);
  arenaTap(node("set_left"), () => set(amount - step));
  arenaTap(node("set_right"), () => set(amount + step));
  arenaTap(node("set_max"), () => set(cap));
  arenaTap(node("confirm_btn"), () => { if (amount >= step) submit(amount); });
  return { ...view, set(name: string, limit: number, increment: number, price: number) {
    cap = Math.floor(limit / increment) * increment;
    step = increment;
    odds = price;
    arenaText(node("guess_role"), `竞猜胜利方: ${name}`, 520);
    arenaText(node("guess_value"), cap, 92);
    set(step);
  } };
}

export async function buildChampionHistory(parent: Node, mode: ChampionMode, bets: boolean, actions: {
  close(): void; detail(match: ChampionMatch): void; replay(match: ChampionMatch): void;
}) {
  const view = await plusModal(parent, csb(bets ? "my_guess_window" : "my_log_window"), actions.close);
  const { node } = view;
  const list = plusList(node("list_view"), node("item"), 0, 3);
  arenaText(node("win_title"), bets ? "我的竞猜" : "我的战报", 184);
  return { ...view, set(entries?: Msg[]) {
    node("empty_tips").active = !entries?.length;
    arenaText(child(node("empty_tips"), "desc"), !entries ? "正在读取…" : bets ? "暂无竞猜记录" : "暂无比赛记录", 249);
    list.draw(entries ?? [], (row, entry) => {
      const match = championMatch(entry)!;
      if (!match) { row.active = false; return; }
      plusPlayerPortrait(child(row, "left_role"), match.a.face, 58);
      plusPlayerPortrait(child(row, "right_role"), match.b.face, 58);
      arenaText(child(row, "left_name"), match.a.name, 128);
      arenaText(child(row, "right_name"), match.b.name, 128);
      arenaText(child(row, "match_step_label"), stepName(match.step, match.round), 218);
      const success = child(row, "success_img");
      if (bets) {
        const selected = number(entry.target), won = match.result === selected;
        success.active = !!match.result && won;
        const target = selected === 1 ? match.a : match.b;
        arenaText(child(row, "role_name"), target.name, 152);
        const assets = child(row, "assets_container");
        void chips(child(assets, "Image_53"), mode, 27);
        arenaText(child(assets, "value"), `${number(entry.bet)} → ${match.result ? number(entry.get_bet) : "待结算"}`, 112);
      } else {
        success.active = match.result === 1;
        const outcome = !match.result ? "比赛进行中" : `获得积分: ${number(entry.score)}`;
        arenaText(child(row, "result_label"), outcome, 206);
      }
      const watch = child(row, "check_fight_btn");
      watch.active = match.replay > 0;
      arenaTap(watch, () => actions.replay(match));
      arenaTap(child(row, "info_btn"), () => actions.detail(match));
    });
  } };
}

export async function buildChampionRank(parent: Node, person: () => Person, close: () => void) {
  const view = await plusModal(parent, csb("rank_window"), close);
  const { node } = view;
  arenaText(node("win_title"), "排行榜", 205);
  return { ...view, set: rankList(node("item"), node("list_view"), node("empty_tips"), node("my_container"), person) };
}

export async function buildChampionAwards(parent: Node, close: () => void) {
  const view = await plusModal(parent, csb("rank_awards_window"), close);
  const template = await arenaLayout(view.root, "arena/arean_loop_awards_item");
  const list = plusList(view.node("list_view"), template.root, 0);
  arenaText(view.node("win_title"), "排名奖励", 205);
  return { ...view, set(entries: RankAward[]) {
    list.draw(entries, (row, entry) => {
      const badge = child(row, "rank_img"), label = child(row, "rank_label"), holder = child(row, "item_container");
      badge.active = entry.min === entry.max && entry.min >= 1 && entry.min <= 3;
      if (badge.active) void plusFrame(badge, COMMON, `common_300${entry.min}.png`);
      label.active = !badge.active;
      arenaText(label, entry.min === entry.max ? entry.min : `${entry.min}~${entry.max}`, 180);
      sizeOf(holder).setContentSize(352, 107);
      void dungeonRewardGrid(holder, entry.items, 5, 68, .6).catch(() => {});
    });
  } };
}

export async function buildChampionOverview(parent: Node, mode: ChampionMode, map: number, close: () => void, replay: () => void) {
  const view = await arenaWindow(parent, csb("match_window"), `${mode}_champion_overview`, close,
    ["tab_container", "my_guess_btn", "awards_btn", "shop_btn"]);
  await plusImage(view.node("background"), backdrop(map));
  const detail = await mount(view.node("container"), csb("check_fight_info_view"));
  const sides = await matchSides(detail, replay);
  detail.root.active = true;
  return { ...view, set(match: ChampionMatch) {
    arenaText(view.node("panel_title"), stepName(match.step, match.round), 457);
    arenaText(view.node("match_time_label"), match.result ? `${match.result === 1 ? match.a.name : match.b.name} 获胜` : "对阵详情", 440);
    sides(match);
  } };
}

export async function buildChampionResult(parent: Node, mode: ChampionMode, close: () => void) {
  const view = await plusModal(parent, csb("best_info_window"), close);
  const { node } = view;
  const body = node("container"), info = node("info_panel");
  if (mode === "local") {
    await Promise.all([plusImage(child(body, "Image_1"), "bg/bigbg_46.webp"), plusImage(child(body, "Image_2"), "bg/bigbg_46.webp")]);
  } else {
    child(body, "Image_1").active = child(body, "Image_2").active = false;
    await plusFrame(child(info, "Image_3"), CHAMP, "txt_cn_arenachampion_1002.png");
    const flag = plusModelSlot(body, 222, 0, 1);
    flag("spine/fx/E24901/action", "action");
    info.setSiblingIndex(body.children.length - 1);
  }
  arenaTap(body, close);
  const notice = arenaLine(info, "result_role", "", 224, 249, 300, 26, WHITE);
  return { ...view, set(msg: Msg, name: string) {
    notice.string = `恭喜${name}`;
    arenaText(node("rank_value"), rankLabel(number(msg.rank)), 166);
    arenaText(node("times_value"), number(msg.cnum), 149);
    arenaText(node("win_value"), number(msg.win), 149);
  } };
}

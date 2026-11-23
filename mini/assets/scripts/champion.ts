import { Node } from "cc";
import { attempt, type App } from "./app";
import type { ArenaCombat } from "./arenacombat";
import { CHAMPION_COMBAT, CHAMPION_FORM, WEEKLY_COMBAT, betCeiling, championApi, championBase, championCommands, championMatchInRound,
  championPhaseKey, championRoundKey, chipAmount, countdown, number, rows, text,
  type ArenaPlusArt, type ChampionMatch, type ChampionMode } from "./arenaplusdata";
import { arenaPlusVisit, plusConfirm, sessionClock } from "./arenapluswidgets";
import { buildChampionAwards, buildChampionBet, buildChampionHistory, buildChampionHome, buildChampionMatch, buildChampionOverview,
  buildChampionRank, buildChampionResult, type ChampTab } from "./championview";
import type { FormationFeature } from "./formation";
import type { Msg } from "./shared/proto/codec";

export function championFeature(app: App, formation: FormationFeature, combat: ArenaCombat, art: () => Promise<ArenaPlusArt>,
  mode: ChampionMode, openArena: () => void) {
  const { session, store, windows } = app;
  const cmd = championCommands(mode), api = championApi(session, mode), visit = arenaPlusVisit(app);
  const layer = windows.layer("popup"), now = sessionClock(session, layer), person = () => store.role;
  const isLocal = mode === "local", title = isLocal ? "冠军赛" : "周冠军赛", unlock = isLocal ? 8 : 55;
  let generation = 0, opened = false, loaded = false, dirty = false, onBoard = false, tab: ChampTab = "mine";
  let config: ArenaPlusArt, base = championBase(), role = { rank: 0, best: 0, chips: 0, group: 0 }, podium: Msg[] = [];
  let mine: ChampionMatch | undefined, guess: ChampionMatch | undefined, inspecting: ChampionMatch | undefined;
  let groups: Msg[] = [], finals: Msg[] = [], bracketGuess: Msg | undefined, group = 0, final = false;
  let standings: Msg | undefined, balance: Msg | undefined, betTarget: { side: 1 | 2; key: string } | undefined;
  let auto = "", played = "", resultAsked = 0, nextProbe = 0, nextHydrate = 0;
  let tick: ReturnType<typeof setInterval>, lastHistory = 0;

  const map = () => config.maps[isLocal ? CHAMPION_COMBAT : WEEKLY_COMBAT] ?? 0;
  const rules = () => config.champion[isLocal ? 0 : 1];
  const ceiling = () => betCeiling(base, role, guess, rules().limit, now());
  const canBet = () => loaded && ceiling() >= rules().increment;
  const act = (work: (current: () => boolean) => Promise<void>) => { if (opened) attempt(app, () => visit.run(generation, work)); };
  const home = windows.define("popup", parent => buildChampionHome(parent, mode, map(), config.looks, {
    close, arena: openArena, enter, prepare, ranking: showRanking, rules: showRules,
  }), view => view.show(false));
  const board = windows.define("popup", parent => buildChampionMatch(parent, mode, map(), person, {
    back, tab: select, rules: showRules, prepare, bets: () => history(true), reports: () => history(false), awards: showAwards,
    replay: panel => watch(panel === "mine" ? mine : guess), bet: offerBet, group: moveGroup, finals: showFinals, detail: bracketDetail,
  }), view => view.show(false));
  const betBox = windows.define("popup", parent => buildChampionBet(parent, mode, () => betBox.hide(), placeBet), view => {
    betTarget = undefined;
    view.show(false);
  });
  const logBox = (bets: boolean) => windows.define("popup", parent => buildChampionHistory(parent, mode, bets, {
    close: () => (bets ? betLog : matchLog).hide(), detail: showDetails, replay: watch,
  }), view => { ++lastHistory; view.show(false); });
  const betLog = logBox(true), matchLog = logBox(false);
  const explain = windows.define("popup", parent => plusConfirm(parent, () => explain.hide(), () => explain.hide()), view => view.show(false));
  const awards = windows.define("popup", parent => buildChampionAwards(parent, () => awards.hide()), view => view.show(false));
  const ranking = windows.define("popup", parent => buildChampionRank(parent, person, () => ranking.hide()), view => view.show(false));
  const detail = windows.define("popup", parent => buildChampionOverview(parent, mode, map(), () => detail.hide(), () => watch(inspecting)),
    view => { inspecting = undefined; view.show(false); });
  const result = windows.define("popup", parent => buildChampionResult(parent, mode, () => result.hide()), view => view.show(false));

  function close() {
    opened = loaded = onBoard = dirty = false;
    visit.advance();
    clearInterval(tick);
    for (const window of [home, board, betBox, betLog, matchLog, explain, awards, ranking, detail, result]) window.hide();
    balance = undefined;
    auto = "";
  }
  function back() {
    onBoard = false;
    auto = "";
    board.hide();
  }
  function paint() {
    home.ready()?.set(base, role, podium, loaded);
    if (!onBoard) return;
    const view = board.ready();
    if (!view) return;
    const notice = !loaded ? "正在读取比赛…" : base.phase === "announced" ? "等待开赛，点击可调整布阵" : base.phase === "closed" ?
      "比赛尚未开启，点击可调整布阵" : !mine ? (role.rank ? "等待本轮配对" : "您未能参与本次比赛") :
      !championMatchInRound(mine, base) ? "上一场比赛" : "";
    if (tab === "mine") view.setOwn(mine, notice);
    if (tab === "guess") view.setGuess(guess, role, canBet());
    view.mark(tab, base, now());
  }
  function paintBracket() {
    const slot = groups.some(entry => number(entry.group) === group) ? group : number(groups[0]?.group) || 1;
    group = slot;
    if (onBoard && tab === "bracket") board.ready()?.setBracket(groups, finals, group, final, bracketGuess, canBet() || base.phase === "betting" && !guess?.betSide);
  }
  function handleBase(msg: Msg) {
    const incoming = championBase(msg), changed = championPhaseKey(base) !== championPhaseKey(incoming);
    if (incoming.phase !== "fight" || championRoundKey(incoming) !== championRoundKey(base)) auto = "";
    if (incoming.start !== base.start) {
      mine = guess = undefined;
      groups = finals = [];
      standings = bracketGuess = undefined;
      group = 0;
    } else if (championRoundKey(incoming) !== championRoundKey(base)) guess = undefined;
    base = incoming;
    if (base.flag === 2 && base.phase === "fight" && onBoard && (tab === "mine" || tab === "guess") && boardOnTop()) {
      const key = championRoundKey(base);
      if (played !== key) auto = key;
    }
    if (betTarget && (betTarget.key !== championPhaseKey(base) || base.phase !== "betting")) betBox.hide();
    if (changed || auto) dirty = true;
    paint();
  }
  const stops = [session.on(cmd.base, msg => { if (opened) handleBase(msg); }),
    session.on(cmd.pool, msg => {
      if (!opened || base.phase !== "betting" || !guess || !championMatchInRound(guess, base)) return;
      Object.assign(guess, { aPool: number(msg.a_bet), bPool: number(msg.b_bet), aOdds: number(msg.a_bet_ratio), bOdds: number(msg.b_bet_ratio) });
      paint();
    }),
    session.on(cmd.top, msg => { if (opened && rows(msg.rank_list).length) { podium = rows(msg.rank_list); paint(); } }),
    session.on(cmd.result, msg => { if (opened && base.phase === "finished" && number(msg.rank)) balance = msg; }),
    session.onDisconnect(() => {
      if (!opened) return;
      loaded = false;
      dirty = true;
      auto = "";
      betBox.hide();
      nextProbe = now() + 2;
      paint();
    })];
  layer.once(Node.EventType.NODE_DESTROYED, () => { close(); stops.forEach(stop => stop()); });

  function boardOnTop() {
    const visible = layer.children.filter(node => node.active);
    return board.ready()?.root === visible[visible.length - 1];
  }
  async function queryBase(current: () => boolean) {
    const msg = await api.base();
    if (current()) handleBase(msg);
  }
  async function sync(current: () => boolean, query: boolean, statues = false) {
    if (query) await queryBase(current);
    if (!current()) return;
    const nextRole = await api.role();
    if (!current()) return;
    loaded = true;
    dirty = false;
    role = nextRole;
    if (base.phase === "finished" && role.rank && resultAsked !== base.start) {
      session.send(cmd.result);
      resultAsked = base.start;
    }
    const pending = statues ? api.statues() : Promise.resolve(undefined);
    const [nextPodium] = await Promise.all([pending, loadTab(current)]);
    if (current()) {
      if (nextPodium) podium = nextPodium;
      paint();
    }
  }
  function pulse() {
    if (!opened) return;
    const time = now();
    if (betTarget && !canBet()) betBox.hide();
    paint();
    if (visit.busy() || combat.fighting()) return;
    if (balance) {
      if (onBoard && !boardOnTop()) return;
      const data = balance;
      act(async current => {
        const view = await result.front();
        if (current()) { balance = undefined; view.set(data, store.role.name); view.show(true); }
      });
      return;
    }
    const expired = base.until > 0 && countdown(base.until, time) === 0;
    if (time >= nextProbe && (!loaded || expired || base.phase === "closed" || base.phase === "finished")) {
      nextProbe = time + (expired || !loaded ? 6 : 30);
      act(current => sync(current, true));
    } else if (dirty && loaded && time >= nextHydrate) {
      nextHydrate = time + 3;
      act(current => sync(current, false));
    }
  }
  async function loadTab(current: () => boolean) {
    if (!onBoard) return;
    const requested = tab, phase = championPhaseKey(base);
    const valid = () => current() && onBoard && requested === tab && phase === championPhaseKey(base);
    if (requested === "rank") {
      const data = await api.ranking();
      if (valid()) { standings = data; board.ready()?.setRank(data); }
      return;
    }
    if (requested === "bracket") {
      const [newGroups, newFinals, slot] = await Promise.all([api.groups(), api.finals(), api.guessAt()]);
      if (valid()) {
        groups = newGroups;
        finals = newFinals;
        bracketGuess = slot;
        if (!group) group = role.group || number(slot.group) || number(groups[0]?.group);
        paintBracket();
      }
      return;
    }
    const match = await (requested === "mine" ? api.mine() : api.guess());
    if (!valid()) return;
    if (requested === "mine") mine = match;
    else guess = match && championMatchInRound(match, base) ? match : undefined;
    paint();
    if (auto && auto === championRoundKey(base) && base.phase === "fight") {
      played = auto;
      auto = "";
      if (match?.replay && championMatchInRound(match, base) && boardOnTop()) await play(match, current);
    }
  }
  function enter() {
    act(async current => {
      const view = await board.front();
      if (!current()) return;
      tab = "mine";
      onBoard = true;
      paint();
      view.show(true);
      await loadTab(current);
    });
  }
  function select(panel: ChampTab) {
    if (!onBoard) return;
    tab = panel;
    auto = "";
    paint();
    if (tab === "rank") board.ready()?.setRank(standings);
    if (tab === "bracket") paintBracket();
    if (visit.busy()) { dirty = true; return; }
    act(loadTab);
  }
  function moveGroup(delta: number) {
    if (groups.length < 2) return;
    const offset = Math.max(0, groups.findIndex(entry => number(entry.group) === group));
    group = number(groups[(offset + delta + groups.length) % groups.length].group);
    paintBracket();
  }
  function showFinals(on: boolean) { final = on; paintBracket(); }
  function prepare() {
    if (base.phase === "fight") { app.toast("战斗中，阵容将在下一轮生效"); return; }
    act(current => formation.open(undefined, { kind: CHAMPION_FORM, onlyTab: "队伍", isOpen: current }));
  }
  function offerBet(side: 1 | 2) {
    act(async current => {
      if (!canBet() || !guess) return;
      const key = championPhaseKey(base), offered = guess, window = await betBox.front();
      if (!current() || key !== championPhaseKey(base) || !canBet()) return;
      betTarget = { side, key };
      window.set(side === 1 ? offered.a.name : offered.b.name, ceiling(), rules().increment, side === 1 ? offered.aOdds : offered.bOdds);
      window.show(true);
    });
  }
  function placeBet(amount: number) {
    act(async current => {
      const target = betTarget;
      if (!target || !canBet() || target.key !== championPhaseKey(base) || amount !== chipAmount(amount, ceiling(), rules().increment) || !amount) {
        betBox.hide();
        app.toast("当前不可竞猜");
        return;
      }
      const msg = await api.bet(target.side, amount);
      if (!current()) return;
      betBox.hide();
      app.toast(text(msg.msg) || "竞猜成功");
      if (target.key === championPhaseKey(base) && guess) {
        role.chips = number(msg.can_bet);
        guess.bet = number(msg.bet_val);
        guess.betSide = number(msg.bet_type);
        paint();
      }
      dirty = true;
    });
  }
  async function play(match: ChampionMatch, current: () => boolean) {
    await combat.replay(match.replay, store.role.srvId, map(), current, isLocal ? CHAMPION_COMBAT : [CHAMPION_COMBAT, WEEKLY_COMBAT]);
  }
  function watch(match?: ChampionMatch) { if (match?.replay) act(current => play(match, current)); }
  async function displayDetails(current: () => boolean, match: ChampionMatch) {
    const view = await detail.front();
    if (current()) { inspecting = match; view.set(match); view.show(true); }
  }
  function showDetails(match: ChampionMatch) { act(current => displayDetails(current, match)); }
  function bracketDetail(groupId: number, position: number) {
    act(async current => {
      const match = await api.matchAt(groupId, position);
      if (current()) { if (match) await displayDetails(current, match); else app.toast("对阵尚未开始"); }
    });
  }
  function history(bets: boolean) {
    act(async current => {
      const view = await (bets ? betLog : matchLog).front(), serial = ++lastHistory;
      if (!current()) return;
      view.set();
      view.show(true);
      const data = await (bets ? api.bets() : api.reports());
      if (current() && serial === lastHistory) view.set(data);
    });
  }
  function showRules() {
    act(async current => {
      const view = await explain.front();
      if (!current()) return;
      view.set(`${title}自动配对和战斗；准备阶段可以查看对阵。竞猜阶段每回合可投注一次，比赛结束后发放排名奖励。`);
      view.show(true);
    });
  }
  function showAwards() { act(async current => { const view = await awards.front(); if (current()) { view.set(rules().awards); view.show(true); } }); }
  function showRanking() {
    act(async current => {
      const [view, data] = await Promise.all([ranking.front(), api.ranking()]);
      if (current()) { standings = data; view.set(data); view.show(true); }
    });
  }

  return { close, async open() {
    if (opened) return;
    if (store.role.lev < unlock) { app.toast(`${title}需达到 ${unlock} 级`); return; }
    opened = true;
    const at = generation = visit.advance();
    base = championBase();
    role = { rank: 0, best: 0, chips: 0, group: 0 };
    podium = groups = finals = [];
    mine = guess = undefined;
    standings = bracketGuess = undefined;
    group = 0;
    final = false;
    try {
      const next = await art();
      if (!visit.current(at)) return;
      config = next;
      const view = await home.front();
      if (!visit.current(at)) return;
      paint();
      view.show(true);
      nextProbe = now() + 10;
      tick = setInterval(pulse, 1000);
      await visit.idle();
      await visit.run(at, current => sync(current, true, true));
    } catch (error) {
      if (visit.current(at)) { if (!home.ready()?.root.active) close(); throw error; }
    }
  } };
}

// The game after login: the main city under everything, the top bar and the bottom tabs over the pages, and the pages of the tabs. Each feature
// (heroes, campaign, ...) defines its own windows and talks to the server itself; this file only puts them together.
import { Node, screen } from "cc";
import { App, attempt } from "./app";
import { arenaFeature } from "./arena";
import { arenaCombatFeature } from "./arenacombat";
import { ARENA_UI } from "./arenadata";
import { ARENA_PLUS_UI, type ArenaPlusArt } from "./arenaplusdata";
import { inventoryFeature } from "./inventoryfeature";
import { campaignFeature } from "./campaign";
import { hasFile, loadJson } from "./cdn";
import { championFeature } from "./champion";
import { buildCityScene } from "./citybg";
import { dailyDungeonFeature, type DungeonSection } from "./dailydungeons";
import { treasureFeature } from "./treasure";
import { daysRankFeature } from "./daysrank";
import { devtools } from "./devtools";
import { festivalActivityFeature } from "./festivalactivity";
import { FESTIVAL_TABLE } from "./festivalactivitydata";
import { escortFeature } from "./escort";
import { formationFeature } from "./formation";
import { growthActivityFeature } from "./growthactivity";
import { growthIconFor, growthTarget } from "./growthactivitydata";
import { guildFeature } from "./guild";
import { heroFeature } from "./heroes";
import { ladderFeature } from "./ladder";
import { buildMainPage } from "./mainpage";
import { mailWelfareFeature } from "./mailwelfare";
import { payFeature } from "./pay";
import { isPayEntry, payEntryForIcon } from "./paydata";
import { peakTournamentFeature } from "./peaktournament";
import { peerMarketFeature } from "./peermarket";
import { mountCityPolish } from "./polishcity";
import { campaignEntry, competitiveIconEntry, DAYSRANK_ICON, entryId, entryLock, entryUnavailable, festivalIcon, festivalTarget } from "./polishnav";
import { playerProfileFeature } from "./playerprofile";
import { mountCityMusic } from "./profileprefs";
import { recordingsFeature } from "./recordings";
import { DAYSRANK_TABLE } from "./shared/daysrank";
import { SocialSession } from "./shared/social";
import { shopFeature } from "./shop";
import { socialFeature } from "./social";
import { starTowerFeature } from "./startower";
import { summonFeature } from "./summon";
import { varietyFeature } from "./varietystore";
import { seerFeature } from "./seerpalace";
import { altarFeature } from "./altar";
import { trialHubFeature } from "./trialhub";
import { isTrialSection } from "./trialpanels";
import { trainingCampFeature } from "./trainingcamp";
import type { Win } from "./windows";

const buildingEntries: Readonly<Record<number, string>> = { 1: "shop", 3: "arena", 4: "tower", 5: "summon", 7: "altar", 8: "seer", 10: "variety" };

export async function enterCity(app: App, social = new SocialSession(app.session)): Promise<void> {
  const { store, windows, query, log } = app;

  const [city, main] = await Promise.all([buildCityScene(windows.layer("scene")), buildMainPage(windows.layer("bar"))]);
  screen.on("window-resize", city.relayout);
  city.root.once(Node.EventType.NODE_DESTROYED, () => screen.off("window-resize", city.relayout));

  const formation = formationFeature(app);
  const combat = arenaCombatFeature(app);
  const arena = arenaFeature(app, formation, combat, () => attempt(app, shop.openArena));
  let navigate = (_target: string) => {};
  let arenaPlusArt: Promise<ArenaPlusArt> | undefined;
  const art = () => arenaPlusArt ??= loadJson<ArenaPlusArt>(ARENA_PLUS_UI).catch(error => { arenaPlusArt = undefined; throw error; });
  const competitive = {
    recordings: recordingsFeature(app, combat, art), ladder: ladderFeature(app, formation, combat, art),
    champion: championFeature(app, formation, combat, art, "local", () => navigate("arena")),
    "weekly-champion": championFeature(app, formation, combat, art, "weekly", () => navigate("arena")),
    peak: peakTournamentFeature(app, formation, combat, () => navigate("advanced-trials"), () => navigate("peak-predictions")),
  };
  const closeCompetitive = (except?: string) => Object.entries(competitive).forEach(([entry, feature]) => { if (entry !== except) feature.close(); });
  const campaign = campaignFeature(app, target => navigate(target), () => cityPolish.challenge(), text => cityPolish.autoStatus(text));
  const inventory = inventoryFeature(app, () => navigate("heroes"));
  const heroes = heroFeature(app, formation, inventory.gear, bid => attempt(app, () => altar.open(bid)));
  const bag = inventory.page;
  const guild = guildFeature(app, formation, () => navigate("guild-redbags"));

  let tab = 1;
  let socialShown = false, welfareShown = false, towerShown = false, summonShown = false, growthShown = false, festivalShown = false;
  let escortShown = false, campShown = false, daysRankShown = false, treasureShown = false, altarShown = false;
  const syncCity = () => {
    if (!city.root.isValid) return;
    city.root.active = !socialShown && !welfareShown;
    main.root.active = !towerShown;
    main.icons.show(tab === 1 && city.root.active && !towerShown && !summonShown && !growthShown && !festivalShown && !escortShown && !campShown && !daysRankShown && !treasureShown && !altarShown);
  };
  const socialPanel = socialFeature(app, main, social, shown => {
    socialShown = shown;
    syncCity();
  });
  const welfare = mailWelfareFeature(app, heroes.inspectRewardHero, main.icons.setMailAttention, shown => {
    welfareShown = shown;
    syncCity();
  });
  const tower = starTowerFeature(app, formation, shown => { towerShown = shown; syncCity(); });
  const growth = growthActivityFeature(app, target => navigate(target), shown => { growthShown = shown; syncCity(); });
  const festival = festivalActivityFeature(app, target => navigate(target), shown => { festivalShown = shown; syncCity(); });
  const daysRank = daysRankFeature(app, target => navigate(target), shown => { daysRankShown = shown; syncCity(); });
  const treasure = treasureFeature(app, shown => { treasureShown = shown; syncCity(); });
  const dungeons = dailyDungeonFeature(app);
  const escort = escortFeature(app, shown => { escortShown = shown; syncCity(); });
  const camp = trainingCampFeature(app, shown => { campShown = shown; syncCity(); });
  const summon = summonFeature(app, shown => { summonShown = shown; syncCity(); },
    () => attempt(app, () => campaign.modules.open("stronger", 3)));
  const shop = shopFeature(app, () => navigate("market"));
  const market = peerMarketFeature(app);
  const variety = varietyFeature(app);
  const altar = altarFeature(app, heroes.inspectCatalog, visible => { altarShown = visible; syncCity(); });
  // 伟大召唤处: 声望商城 opens the shop's prestige tab, 特权商店 the privilege page of the recharge window
  const seer = seerFeature(app, () => { seer.close(); attempt(app, shop.openPrestige); }, () => { seer.close(); navigate("privilege"); });
  const pay = payFeature(app, heroes.inspectRewardHero);
  const trialHub = trialHubFeature(app, combat, formation, () => navigate("advanced-trials"), () => navigate("guild"),
    (product, name, cents) => attempt(app, () => pay.orderProduct(product, { name, cents })));
  const profile = playerProfileFeature(app);
  const fighting = () => tower.fighting() || arena.fighting() || combat.fighting() || guild.fighting() || dungeons.fighting() || escort.fighting() || camp.fighting();
  main.onAvatar(() => { if (tab === 1 && !fighting()) attempt(app, profile.open); });
  main.onRecharge(target => navigate(target));
  city.root.once(Node.EventType.NODE_DESTROYED, mountCityMusic());
  city.onBuilding(bd => {
    if (tab !== 1 || fighting()) return;
    const target = buildingEntries[bd.bid];
    if (target) navigate(target);
    else app.toast(`${bd.name.replace(/图标$/, "")}：暂未开放`);
  });
  const devLev = query.get("lev"); // ?lev= is a dev override to see the icons of a higher level
  let iconLev = -1;
  const stopRole = store.follow("role", () => {
    main.setRole(store.role);
    const lev = Number(devLev ?? store.role.lev);
    if (lev !== iconLev) main.icons.setLevel((iconLev = lev)); // the icon bar is laid out again only when the level changes
  });
  const stopAssets = store.follow("assets", () => main.setAssets(store.assets));
  const stopIcons = store.follow("icons", () => main.icons.setPushed(store.icons));
  main.root.once(Node.EventType.NODE_DESTROYED, () => { stopRole(); stopAssets(); stopIcons(); });
  main.icons.onIcon((id, name) => {
    if (tab !== 1 || fighting() || !main.icons.root.activeInHierarchy) return;
    if (id === DAYSRANK_ICON || festivalIcon(id)) { navigate(String(id)); return; }
    if (welfare.openIcon(id) || growth.openIcon(id)) return;
    if (id === 1) { navigate("friends"); return; }
    navigate(payEntryForIcon(id) ?? competitiveIconEntry(id) ?? name);
  });

  // Training, Guild and Hallows manage their own windows.
  const pages: { [tab: number]: Win<{ root: Node; show(on: boolean): void }> } = { 2: heroes.page, 3: bag, 4: campaign.page };
  const cityPolish = mountCityPolish(app, main, campaign.modules);
  let tabVisit = 0;
  const selectTab = (t: number, dungeon: DungeonSection = "dungeons") => {
    if (fighting() || (t === 4 && tab === 4)) return;
    const visit = ++tabVisit;
    tab = t;
    cityPolish.showTab(t === 1 ? 1 : 0);
    arena.close();
    closeCompetitive();
    market.close();
    trialHub.close();
    guild.close();
    campaign.modules.cancel();
    socialPanel.close();
    welfare.close();
    growth.close();
    festival.close();
    daysRank.close();
    treasure.close();
    summon.close();
    tower.close();
    dungeons.close();
    altar.close();
    escort.close();
    camp.close();
    shop.close(); variety.close(); seer.close();
    pay.close();
    profile.close();
    if (t === 1) log.record("city");
    else if (t === 2) log.record("heroes");
    else if (t === 3) log.record("backpack");
    else if (t === 4) log.record("campaign");
    else log.record("otherTab", t);
    windows.hideLayer("full");
    windows.hideLayer("page");
    windows.hideLayer("popup");
    main.select(t);
    syncCity();
    if (t === 5) { attempt(app, () => dungeons.open(dungeon)); return; }
    if (t === 6) { attempt(app, guild.open); return; }
    if (t === 7) { attempt(app, () => campaign.modules.open("hallows")); return; }
    const page = pages[t];
    if (!page) return;
    if (t === 2) store.refreshHeroes().catch(e => console.warn("hero list:", (e as Error).message));
    attempt(app, async () => {
      const p = await page.get();
      if (tabVisit === visit) {
        p.show(true);
        cityPolish.showTab(t);
      }
    });
  };
  main.onTab(selectTab);
  navigate = target => {
    if (fighting()) return;
    target = payEntryForIcon(Number(target)) ?? entryId(target);
    if (target !== "market") market.close();
    if (!isTrialSection(target)) trialHub.close();
    // These windows can start another combat on the same server battle channel.
    if (tab === 4 && ["arena", "rank", "tower", "ladder", "recordings", "champion", "weekly-champion", "peak"].includes(target)) selectTab(1);
    if (target !== "altar") altar.close();
    if (target !== "treasure") treasure.close();
    if (target === "daysrank") {
      if (!store.icons.includes(DAYSRANK_ICON) || !hasFile(DAYSRANK_TABLE)) { app.toast(entryUnavailable(target)); return; }
      const locked = entryLock(target, { level: store.role.lev, maxStage: Number(store.drama?.max_dun_id ?? 0) });
      if (locked) { app.toast(locked); return; }
      if (tab !== 1) selectTab(1);
      arena.close(); closeCompetitive(); campaign.modules.cancel(); summon.close(); tower.close(); shop.close(); variety.close(); seer.close(); pay.close(); profile.close();
      socialPanel.close(); welfare.close(); growth.close(); festival.close(); escort.close(); camp.close();
      daysRank.open();
      return;
    }
    daysRank.close();
    const activity = festivalTarget(target);
    if (activity) {
      if (!store.icons.includes(activity.icon) || !hasFile(FESTIVAL_TABLE)) { app.toast(entryUnavailable(activity.target)); return; }
      const locked = entryLock(activity.target, { level: store.role.lev, maxStage: Number(store.drama?.max_dun_id ?? 0) });
      if (locked) { app.toast(locked); return; }
      if (tab !== 1) selectTab(1);
      arena.close(); closeCompetitive(); campaign.modules.cancel(); summon.close(); tower.close(); shop.close(); variety.close(); seer.close(); pay.close(); profile.close();
      socialPanel.close(); welfare.close(); growth.close();
      festival.open(activity);
      return;
    }
    festival.close();
    if (target !== "escort") escort.close();
    if (target !== "trainingcamp") camp.close();
    if (growthTarget(target)) {
      const icon = growthIconFor(target, store.icons);
      if (icon === undefined) { app.toast(entryUnavailable(target)); return; }
      if (tab !== 1) selectTab(1);
      growth.openIcon(icon);
      return;
    }
    const locked = entryLock(target, { level: store.role.lev, maxStage: Number(store.drama?.max_dun_id ?? 0) });
    if (locked) { app.toast(locked); return; }
    if (isPayEntry(target)) {
      arena.close(); campaign.modules.cancel(); summon.close(); tower.close(); shop.close(); variety.close(); seer.close(); profile.close();
      socialPanel.close(); welfare.close();
      attempt(app, () => pay.open(target));
      return;
    }
    pay.close();
    if (target === "rank" && !hasFile(ARENA_UI)) { app.toast(entryUnavailable(target)); return; }
    if (target === "recordings" || target === "ladder" || target === "champion" || target === "weekly-champion" || target === "peak") {
      if (target !== "peak" && !hasFile(ARENA_PLUS_UI)) { app.toast(entryUnavailable(target)); return; }
      arena.close(); closeCompetitive(target);
      campaign.modules.cancel(); summon.close(); tower.close(); shop.close(); variety.close(); seer.close();
      attempt(app, competitive[target].open);
      return;
    }
    closeCompetitive();
    if (isTrialSection(target)) {
      if (tab === 4) selectTab(1);
      arena.close();
      campaign.modules.cancel();
      socialPanel.close();
      attempt(app, () => trialHub.open(target));
      return;
    }
    if (target === "advanced-trials") {
      attempt(app, () => campaign.modules.open("tasks", 3));
      return;
    }
    if (target === "market") {
      arena.close();
      campaign.modules.cancel();
      attempt(app, market.open);
      return;
    }
    if (target === "arena" || target === "rank") {
      campaign.modules.cancel(); summon.close(); tower.close(); shop.close(); variety.close(); seer.close();
      attempt(app, target === "arena" ? arena.open : arena.openRank);
      return;
    }
    if (target === "dungeons" || target === "stone" || target === "expedition" || target === "practisetower" || target === "planesafk" || target === "endless" || target === "smashegg") {
      selectTab(5, target); return;
    }
    if (target === "escort" || target === "trainingcamp") {
      selectTab(1);
      attempt(app, target === "escort" ? escort.open : camp.open);
      return;
    }
    if (target === "guild") { selectTab(6); return; }
    arena.close();
    if (target === "friends" || target === "chat") { socialPanel.open(target); return; }
    if (target === "shop") {
      campaign.modules.cancel();
      summon.close();
      tower.close();
      attempt(app, shop.open);
      return;
    }
    if (target === "treasure") {
      selectTab(1);
      attempt(app, treasure.open);
      return;
    }
    if (target === "altar") {
      selectTab(1);
      attempt(app, () => altar.open());
      return;
    }
    if (target === "seer") { // 伟大召唤处: the seer palace
      campaign.modules.cancel();
      summon.close();
      tower.close();
      shop.close(); variety.close(); seer.close();
      seer.open();
      return;
    }
    if (target === "variety") { // 酒吧柜台: the tavern's random shop
      campaign.modules.cancel();
      summon.close();
      tower.close();
      shop.close(); variety.close(); seer.close();
      variety.open();
      return;
    }
    if (target === "summon") {
      campaign.modules.cancel();
      tower.close();
      shop.close(); variety.close(); seer.close();
      attempt(app, summon.open);
      return;
    }
    if (target === "tower") {
      campaign.modules.cancel();
      summon.close();
      shop.close(); variety.close(); seer.close();
      attempt(app, tower.open);
      return;
    }
    const entry = campaignEntry(target);
    if (entry) { attempt(app, () => campaign.modules.open(entry)); return; }
    if (target === "quick") {
      const visit = tabVisit;
      attempt(app, () => campaign.openQuick(() => visit === tabVisit));
      return;
    }
    if (target === "campaign") { selectTab(4); return; }
    if (target === "heroes") { selectTab(2); return; }
    if (target === "backpack") { selectTab(3); return; }
    if (target === "city") { selectTab(1); return; }
    app.toast(entryUnavailable(target));
  };

  // A direct entry for reviewing a recovered module against live account data.
  const module = entryId(query.get("module") ?? "");
  const pageParam = query.get("page");
  if (pageParam === "campaign" || campaignEntry(module) || module === "quick") selectTab(4);
  if (module || pageParam === "summon" || pageParam === "tower") {
    cityPolish.showTab(0);
    navigate(module || pageParam!);
  }

  devtools(app, campaign);
}

// The game after login: the main city under everything, the top bar and the bottom tabs over the pages, and the pages of the tabs. Each feature
// (heroes, campaign, ...) defines its own windows and talks to the server itself; this file only puts them together.
import { Node, screen } from "cc";
import { App, attempt } from "./app";
import { arenaFeature } from "./arena";
import { ARENA_UI } from "./arenadata";
import { inventoryFeature } from "./inventoryfeature";
import { campaignFeature } from "./campaign";
import { hasFile } from "./cdn";
import { buildCityScene } from "./citybg";
import { dailyDungeonFeature, type DungeonSection } from "./dailydungeons";
import { devtools } from "./devtools";
import { formationFeature } from "./formation";
import { guildFeature } from "./guild";
import { heroFeature } from "./heroes";
import { buildMainPage } from "./mainpage";
import { mailWelfareFeature } from "./mailwelfare";
import { SocialSession } from "./shared/social";
import { shopFeature } from "./shop";
import { socialFeature } from "./social";
import { starTowerFeature } from "./startower";
import { summonFeature } from "./summon";
import type { Win } from "./windows";
import type { CampaignEntry } from "./campaignhud";

export async function enterCity(app: App, social = new SocialSession(app.session)): Promise<void> {
  const { store, windows, query, log } = app;

  const city = await buildCityScene(windows.layer("scene"));
  screen.on("window-resize", city.relayout);

  const formation = formationFeature(app);
  const arena = arenaFeature(app, formation);
  let navigate = (_target: string) => {};
  const campaign = campaignFeature(app, formation, target => navigate(target));
  const inventory = inventoryFeature(app, () => navigate("heroes"));
  const heroes = heroFeature(app, formation, inventory.gear);
  const bag = inventory.page;
  const guild = guildFeature(app, formation);

  const main = await buildMainPage(windows.layer("bar"));
  let tab = 1;
  const socialPanel = socialFeature(app, main, social, shown => {
    if (!city.root.isValid) return;
    city.root.active = !shown;
    main.icons.show(!shown && tab === 1);
  });
  const welfare = mailWelfareFeature(app, heroes.inspectRewardHero, main.icons.setMailAttention, shown => {
    if (!city.root.isValid) return;
    city.root.active = !shown;
    main.icons.show(!shown && tab === 1);
  });
  const tower = starTowerFeature(app, formation, shown => main.icons.show(!shown && tab === 1));
  const dungeons = dailyDungeonFeature(app);
  const summon = summonFeature(app, shown => main.icons.show(!shown && tab === 1),
    () => attempt(app, () => campaign.modules.open("stronger", 3)));
  const shop = shopFeature(app);
  const fighting = () => tower.fighting() || arena.fighting() || guild.fighting() || dungeons.fighting();
  city.onBuilding(bd => {
    if (bd.bid === 5) navigate("summon");
    else if (bd.bid === 4) navigate("tower");
    else if (bd.bid === 3) navigate("arena");
    else if (bd.bid === 1) {
      if (fighting()) return;
      arena.close();
      campaign.modules.cancel();
      attempt(app, shop.open);
    }
    else app.toast(`${bd.name.replace("图标", "")}：暂未开放`);
  });
  const devLev = query.get("lev"); // ?lev= is a dev override to see the icons of a higher level
  let iconLev = -1;
  store.follow("role", () => {
    main.setRole(store.role);
    const lev = Number(devLev ?? store.role.lev);
    if (lev !== iconLev) main.icons.setLevel((iconLev = lev)); // the icon bar is laid out again only when the level changes
  });
  store.follow("assets", () => main.setAssets(store.assets));
  store.follow("icons", () => main.icons.setPushed(store.icons));
  const iconModules: Record<string, CampaignEntry> = { "日常": "tasks", "日常任务": "tasks", "远航": "voyage", "在线礼包": "online", "神技": "hallows", "我要变强": "stronger", "通关奖励": "milestones" };
  main.icons.onIcon((id, name) => {
    if (tab !== 1 || !main.icons.root.activeInHierarchy) return;
    if (welfare.openIcon(id)) return;
    if (id === 1) { navigate("friends"); return; }
    if (name === "召唤" || name === "高级召唤" || name === "招募") { navigate("summon"); return; }
    if (name === "排行榜" && hasFile(ARENA_UI)) { navigate("rank"); return; }
    const entry = iconModules[name];
    if (entry) attempt(app, () => campaign.modules.open(entry));
    else app.toast(`${name}：暂未开放`);
  });

  // Training, Guild and Hallows manage their own windows.
  const pages: { [tab: number]: Win<{ root: Node; show(on: boolean): void }> } = { 2: heroes.page, 3: bag, 4: campaign.page };
  const selectTab = (t: number, dungeon: DungeonSection = "dungeons") => {
    if (fighting()) return;
    tab = t;
    arena.close();
    guild.close();
    campaign.modules.cancel();
    socialPanel.close();
    welfare.close();
    summon.close();
    tower.close();
    dungeons.close();
    shop.close();
    if (t === 1) log.record("city");
    else if (t === 2) log.record("heroes");
    else if (t === 3) log.record("backpack");
    else if (t === 4) log.record("campaign");
    else log.record("otherTab", t);
    windows.hideLayer("full");
    windows.hideLayer("page");
    windows.hideLayer("popup");
    main.select(t);
    if (t === 5) { attempt(app, () => dungeons.open(dungeon)); return; }
    if (t === 6) { attempt(app, guild.open); return; }
    if (t === 7) { attempt(app, () => campaign.modules.open("hallows")); return; }
    const page = pages[t];
    if (!page) return;
    if (t === 2) store.refreshHeroes().catch(e => console.warn("hero list:", (e as Error).message));
    attempt(app, async () => {
      const p = await page.get();
      if (tab === t) p.show(true); // the player may have gone to another tab while the page was being built
    });
  };
  main.onTab(selectTab);
  navigate = target => {
    if (fighting()) return;
    if (target === "arena" || target === "rank") {
      campaign.modules.cancel(); summon.close(); tower.close(); shop.close();
      attempt(app, target === "arena" ? arena.open : arena.openRank);
      return;
    }
    if (target === "dungeons" || target === "stone" || target === "expedition") { selectTab(5, target); return; }
    if (target === "guild") { selectTab(6); return; }
    arena.close();
    if (target === "friends" || target === "chat") { socialPanel.open(target); return; }
    if (target === "summon" || target === "recruit") {
      campaign.modules.cancel();
      tower.close();
      shop.close();
      attempt(app, summon.open);
      return;
    }
    if (target === "tower") {
      campaign.modules.cancel();
      summon.close();
      shop.close();
      attempt(app, tower.open);
      return;
    }
    const modules: Record<string, CampaignEntry> = { tasks: "tasks", daily: "tasks", milestones: "milestones", online: "online", hallows: "hallows", voyage: "voyage", stronger: "stronger", map: "map", world: "world" };
    if (modules[target]) { attempt(app, () => campaign.modules.open(modules[target])); return; }
    if (target === "quick") { attempt(app, campaign.openQuick); return; }
    if (target === "campaign") { selectTab(4); return; }
    if (target === "heroes") { selectTab(2); return; }
    if (target === "backpack") { selectTab(3); return; }
    const names: Record<string, string> = { arena: "竞技场", guild: "公会", forge: "锻造", friends: "好友" };
    app.toast(`${names[target] ?? target}页面尚未接入`);
  };

  // A direct entry for reviewing a recovered module against live account data.
  const module = query.get("module");
  if (query.get("page") === "campaign" || (module && !["tower", "summon", "recruit", "arena", "rank", "friends", "chat", "guild", "dungeons", "stone", "expedition"].includes(module))) selectTab(4);
  if (module) navigate(module);
  else if (query.get("page") === "summon") navigate("summon");
  else if (query.get("page") === "tower") navigate("tower");

  devtools(app, campaign);
}

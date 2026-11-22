// The game after login: the main city under everything, the top bar and the bottom tabs over the pages, and the pages of the tabs. Each feature
// (heroes, campaign, ...) defines its own windows and talks to the server itself; this file only puts them together.
import { Node, screen } from "cc";
import { App, attempt } from "./app";
import { buildBackpackPage } from "./backpackpage";
import { campaignFeature } from "./campaign";
import { buildCityScene } from "./citybg";
import { devtools } from "./devtools";
import { formationFeature } from "./formation";
import { heroFeature } from "./heroes";
import { buildMainPage } from "./mainpage";
import { mountCityPolish } from "./polishcity";
import { campaignEntry, entryId, entryLock, entryUnavailable, sideTabEntry } from "./polishnav";
import { starTowerFeature } from "./startower";
import { summonFeature } from "./summon";
import type { Win } from "./windows";

export async function enterCity(app: App): Promise<void> {
  const { store, windows, query, log } = app;

  const city = await buildCityScene(windows.layer("scene"));
  screen.on("window-resize", city.relayout);

  const formation = formationFeature(app);
  let navigate = (_target: string) => {};
  const campaign = campaignFeature(app, formation, target => navigate(target));
  const heroes = heroFeature(app, formation);
  const bag = windows.define("page", async parent => {
    const b = await buildBackpackPage(parent);
    store.follow("bag", () => b.setItems(store.items, store.equips));
    return b;
  }, w => w.show(false));

  const main = await buildMainPage(windows.layer("bar"));
  let tab = 1;
  const tower = starTowerFeature(app, formation, shown => main.icons.show(!shown && tab === 1));
  const summon = summonFeature(app, shown => main.icons.show(!shown && tab === 1),
    () => attempt(app, () => campaign.modules.open("stronger", 3)));
  city.onBuilding(bd => navigate(bd.name));
  const devLev = query.get("lev"); // ?lev= is a dev override to see the icons of a higher level
  let iconLev = -1;
  store.follow("role", () => {
    main.setRole(store.role);
    const lev = Number(devLev ?? store.role.lev);
    if (lev !== iconLev) main.icons.setLevel((iconLev = lev)); // the icon bar is laid out again only when the level changes
  });
  store.follow("assets", () => main.setAssets(store.assets));
  store.follow("icons", () => main.icons.setPushed(store.icons));
  main.icons.onIcon(name => navigate(name));

  // tab 1 is the main city, 2 the heroes, 3 the backpack, 4 the stages; the other tabs have no page yet
  const pages: { [tab: number]: Win<{ root: Node; show(on: boolean): void }> } = { 2: heroes.page, 3: bag, 4: campaign.page };
  const showGuide = mountCityPolish(app, main, campaign.modules, target => navigate(target));
  const selectTab = (t: number) => {
    if (tower.fighting()) return;
    const page = pages[t];
    if (t !== 1 && !page) return navigate(sideTabEntry(t));
    campaign.modules.cancel();
    summon.close();
    tower.close();
    main.select(t);
    if (t === 1) log.record("city");
    else if (t === 2) log.record("heroes");
    else if (t === 3) log.record("backpack");
    else if (t === 4) log.record("campaign");
    else log.record("otherTab", t);
    tab = t;
    windows.hideLayer("full");
    windows.hideLayer("page");
    windows.hideLayer("popup");
    showGuide(t === 1 ? t : 0);
    if (!page) return;
    if (t === 2) store.refreshHeroes().catch(e => console.warn("hero list:", (e as Error).message));
    attempt(app, async () => {
      const p = await page.get();
      if (tab === t) { p.show(true); showGuide(t); } // the player may have gone to another tab while the page was being built
    });
  };
  main.onTab(selectTab);
  navigate = target => {
    if (tower.fighting()) return;
    target = entryId(target);
    const locked = entryLock(target, { level: store.role.lev, maxStage: Number(store.drama?.max_dun_id ?? 0) });
    if (locked) return app.toast(locked);
    if (target === "summon") {
      campaign.modules.cancel();
      tower.close();
      attempt(app, summon.open);
      return;
    }
    if (target === "tower") {
      campaign.modules.cancel();
      summon.close();
      attempt(app, tower.open);
      return;
    }
    const entry = campaignEntry(target);
    if (entry) { attempt(app, () => campaign.modules.open(entry)); return; }
    if (target === "quick") { attempt(app, campaign.openQuick); return; }
    if (target === "campaign") { selectTab(4); return; }
    if (target === "heroes") { selectTab(2); return; }
    if (target === "backpack") { selectTab(3); return; }
    if (target === "city") { selectTab(1); return; }
    app.toast(entryUnavailable(target));
  };

  // A direct entry for reviewing a recovered module against live account data.
  const module = entryId(query.get("module") ?? "");
  if (query.get("page") === "campaign" || (module && !["tower", "summon"].includes(module))) selectTab(4);
  if (module) navigate(module);
  else if (query.get("page") === "summon") navigate("summon");
  else if (query.get("page") === "tower") navigate("tower");

  devtools(app, campaign);
}

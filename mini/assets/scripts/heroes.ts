// The heroes: the hero page of the second tab, the hero info window (11063 fills its attributes) and the library.
import { Node } from "cc";
import { App, attempt } from "./app";
import type { FormationFeature } from "./formation";
import { loadJson } from "./cdn";
import { buildHeroDetail, type HeroDetail, type HeroInfo } from "./herodetail";
import { buildHeroSkillTip } from "./heroskilltip";
import { listedHeroes } from "./herofilter";
import type { PartnerTable } from "./herocell";
import { heroGrowth } from "./herogrowth";
import { HeroPage, buildHeroPage } from "./heropage";
import { buildSkillPreview } from "./skillpreview";
import type { HeroEquipmentFeature } from "./inventoryfeature";
import type { Win } from "./windows";

export interface HeroFeature {
  page: Win<HeroPage>;
  inspectCatalog(bid: number, star: number): Promise<void>;
  inspectRewardHero(bid: number, source: Node): Promise<void>;
}

export function heroFeature(app: App, formation: FormationFeature, gear: HeroEquipmentFeature, openAltar?: (bid: number) => void): HeroFeature {
  const { session, store, windows, log } = app;

  const preview = windows.define("popup", parent => buildSkillPreview(parent, log), w => w.close());
  const skillTip = windows.define("popup", buildHeroSkillTip, w => w.close());

  async function openOwned(d: HeroDetail, hero: HeroInfo) {
    d.open(hero, null);
    const attrs = await session.request(11063, { partner_id: hero.partner_id }, 11063);
    if (d.isShowing(hero)) d.setAttrs(Number(attrs.partner_id), attrs);
  }
  const attachGrowth = heroGrowth(app, openOwned, openAltar);

  const makeDetail = async (parent: Node) => {
    const d = await buildHeroDetail(parent, gear);
    d.onPreview(h => attempt(app, async () => (await preview.front()).open(h.bid, h.star)));
    d.onSkill((id, info, locked, source) => attempt(app, async () => {
      const tip = await skillTip.front();
      if (source.isValid && source.activeInHierarchy) tip.open(id, info, locked);
    }));
    d.root.once(Node.EventType.NODE_DESTROYED, store.follow("assets", () => d.setAssets(store.assets)));
    d.onNotice(text => app.toast(text));
    // the arrows step to the next or the last hero of the hero page's list
    d.onSwitch((dir, from) => attempt(app, async () => {
      const table = await loadJson<PartnerTable>("tables/partners.json");
      if (!d.isShowing(from)) return;
      const list = listedHeroes(table, store.heroes);
      const at = list.findIndex(x => x.partner_id === from.partner_id);
      if (at < 0 || list.length < 2) return;
      const h = list[(at + dir + list.length) % list.length];
      log.record("hero", h.bid);
      await openOwned(d, h);
    }));
    attachGrowth(d);
    return d;
  };
  const detail = windows.define("full", makeDetail, w => w.close());
  const formationDetail = windows.define("popup", makeDetail, w => w.close());
  formation.onInspect((h, isOpen) => attempt(app, async () => {
    if (!isOpen()) return;
    const d = await formationDetail.front();
    if (isOpen()) { log.record("hero", h.bid); await openOwned(d, h); }
  }));

  const page = windows.define("page", async parent => {
    const p = await buildHeroPage(parent);
    store.follow("heroes", () => p.setHeroes(store.heroes, store.heroCap));
    p.onTab(i => {
      app.toast("暂未开放"); // the hero and library tabs are the page's own modes; the others have no page yet
    });
    // A catalogue card carries the preview for its displayed star, independently of the player's roster.
    p.onLibraryHero((bid, star) => attempt(app, async () => {
      log.record("hero", bid);
      (await detail.front()).openCatalog(bid, star);
    }));
    // tapping a hero opens its info window at once with what the list has, then fills the attribute list from 11063
    p.onHero(h => attempt(app, async () => {
      log.record("hero", h.bid);
      const d = await detail.front();
      await openOwned(d, h);
    }));
    p.onEmbattle(() => {
      log.record("formation");
      attempt(app, () => formation.open());
    });
    return p;
  }, w => w.show(false));

  return {
    page,
    async inspectCatalog(bid, star) { (await formationDetail.front()).openCatalog(bid, star); },
    async inspectRewardHero(bid, source) {
      if (!source.activeInHierarchy) return;
      const d = await formationDetail.front();
      if (source.isValid && source.activeInHierarchy) d.openCatalog(bid, 5);
    },
  };
}

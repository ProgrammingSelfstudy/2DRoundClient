// What the client knows about the player, kept in one place and kept up to date: the store listens to the server's frames itself (the answer to
// a request and a push are the same frame), turns them into plain typed values and tells whoever watches a topic that it changed. A page
// reads the store and watches its topic; it does not keep its own copy and nobody has to tell it to refresh.
import type { Hero } from "./herocell";
import { readGrowthHero, removedHeroIds } from "./herogrowthrules";
import type { City } from "./shared/city";
import type { Msg } from "./shared/proto/codec";
import type { GameplaySession } from "./shared/session";
import { EQUIPMENT_BAG, ITEM_BAG, patchBag, readBagSlot, type Slot } from "./inventorymodel";
export type { Slot } from "./inventorymodel";

export interface Role {
  rid: number; srvId: string; name: string; guildName: string; sex: number; firstRename: boolean;
  lev: number; exp: number; expMax: number; power: number; vipLev: number; vipExp: number; faceId: number; fans: number;
  autoPK: boolean; avatarFrameId: number; backdropId: number; titleId: number; boardAccess: number;
}
export interface Assets { coin: number; gold: number; heroExp: number; expeditionMedal: number; klb: number }

// heroes also: 11002 (one hero changed)   role: 10301 (and the level, exp and power the server sends apart: 10302, 10306)   assets: 10302   heroes: 11025
// bag: 10500 (items), 10501 (equipment)   drama: 13000, 13001   icons: 10922, 10924, 10923
export type Topic = "role" | "assets" | "heroes" | "bag" | "drama" | "icons";

const num = (v: unknown) => Number(v ?? 0);

export class Store {
  role: Role = {
    rid: 0, srvId: "", name: "", guildName: "", sex: 2, firstRename: false,
    lev: 0, exp: 0, expMax: 0, power: 0, vipLev: 0, vipExp: 0, faceId: 0, fans: 0,
    autoPK: false, avatarFrameId: 0, backdropId: 0, titleId: 0, boardAccess: 1,
  };
  assets: Assets = { coin: 0, gold: 0, heroExp: 0, expeditionMedal: 0, klb: 0 };
  heroes: Hero[] = [];
  heroCap = 0; // the hero bag's capacity
  items: Slot[] = [];
  equips: Slot[] = [];
  drama: Msg | undefined; // the main-line progress as the server sends it
  icons: number[] = []; // ids of the activity icons the server says are open

  private watchers = new Map<Topic, Array<() => void>>();
  private pinned: Topic[] = [];
  private session: GameplaySession;
  private powerKnown = false;

  constructor(session: GameplaySession) {
    this.session = session;
    session.on(10301, m => this.set("role", () => this.readRole(m)));
    session.on(10302, m => { this.set("assets", () => this.readAssets(m)); this.set("role", () => { this.role = { ...this.role, lev: num(m.lev), exp: num(m.exp) }; }); });
    session.on(10303, m => this.set("assets", () => { this.assets = { ...this.assets, klb: num(m.klb) }; }));
    session.on(10306, m => {
      const power = num(m.power);
      if (power > 0) this.set("role", () => this.setPower(power));
    });
    session.on(10327, m => {
      if (num(m.code) === 1) this.set("role", () => { this.role = { ...this.role, faceId: num(m.face_id) }; });
    });
    session.on(10318, m => { if (num(m.code) === 1) this.patchRole({ autoPK: num(m.auto_pk) === 1 }); });
    session.on(10329, m => { if (num(m.code) === 1) this.patchRole({ backdropId: num(m.backdrop_id) }); });
    session.on(21501, m => this.patchRole({ avatarFrameId: num(m.base_id) }));
    session.on(23300, m => this.patchRole({ titleId: num(m.base_id) }));
    session.on(23301, m => this.patchRole({ titleId: num(m.base_id) }));
    session.on(25839, m => { if (num(m.result) === 1) this.patchRole({ boardAccess: num(m.type) }); });
    session.on(10343, m => {
      if (num(m.code) === 1) this.set("role", () => {
        this.role = { ...this.role, name: String(m.name), sex: num(m.sex), firstRename: num(m.is_first_rename) === 1 };
      });
    });
    session.on(11025, m => this.set("heroes", () => this.readHeroes(m)));
    session.on(11002, m => this.changeHeroes(() => { // one hero changed (level, break): replace it in the list
      const h = readGrowthHero(m);
      const i = this.heroes.findIndex(x => x.partner_id === h.partner_id);
      if (i >= 0) this.heroes[i] = h; else this.heroes.push(h);
    }));
    session.on(11012, m => this.changeHeroes(() => {
      const i = this.heroes.findIndex(h => h.partner_id === num(m.partner_id));
      if (i >= 0) this.heroes[i] = { ...this.heroes[i], power: num(m.power) };
    }));
    session.on(11001, m => this.changeHeroes(() => {
      const incoming: Msg[] = (m.partners as Msg[] | undefined) ?? [];
      for (const p of incoming) {
        const hero = readGrowthHero(p);
        if (!this.heroes.some(h => h.partner_id === hero.partner_id)) this.heroes.push(hero);
      }
    }));
    session.on(11006, m => this.changeHeroes(() => {
      const removed = removedHeroIds(m);
      this.heroes = this.heroes.filter(h => !removed.has(h.partner_id));
    }));
    session.on(10500, m => this.set("bag", () => { this.items = slots(m); }));
    session.on(10501, m => this.set("bag", () => { this.equips = slots(m); }));
    for (const cmd of [10510, 10511, 10512]) session.on(cmd, m => this.set("bag", () => {
      this.items = patchBag(this.items, ITEM_BAG, m, cmd === 10511);
      this.equips = patchBag(this.equips, EQUIPMENT_BAG, m, cmd === 10511);
    }));
    session.on(13000, m => this.set("drama", () => { this.drama = m; }));
    session.on(13001, m => this.set("drama", () => { this.drama = { ...(this.drama || {}), ...m }; })); // the new stage after a win: the fields 13000 has too
    session.on(10922, () => this.set("icons", () => this.readIcons()));
    session.on(10924, () => this.set("icons", () => this.readIcons()));
    session.on(10923, m => this.set("icons", () => {
      const id = num(m.id);
      this.icons = this.icons.filter(i => i !== id);
      if (num(m.status) !== 0) this.icons.push(id);
    }));
  }

  // everything the login read (loadMainCity); the frames that came before the store listened are in it
  load(city: City): void {
    const last = this.session.last;
    const role = last.get(10301), assets = last.get(10302), power = last.get(10306), heroes = last.get(11025);
    if (role) this.readRole(role, false);
    if (assets) { this.readAssets(assets); this.role = { ...this.role, lev: num(assets.lev) || this.role.lev, exp: num(assets.exp) }; }
    const klb = last.get(10303);
    if (klb) this.assets = { ...this.assets, klb: num(klb.klb) };
    if (!this.powerKnown) {
      const initialPower = num(power?.power) || num(role?.power);
      if (initialPower > 0) this.setPower(initialPower);
    }
    if (heroes) this.readHeroes(heroes);
    this.set("bag", () => { this.items = city.items.map(readBagSlot); this.equips = city.equips.map(readBagSlot); });
    this.drama = city.drama;
    this.icons = city.icons.slice();
  }

  // call `f` whenever the topic changes; the function it returns stops the calls
  watch(topic: Topic, f: () => void): () => void {
    const list = this.watchers.get(topic) || [];
    list.push(f);
    this.watchers.set(topic, list);
    return () => { const i = list.indexOf(f); if (i >= 0) list.splice(i, 1); };
  }

  // the same, and once right away: what a page does to draw itself and then follow the changes
  follow(topic: Topic, f: () => void): () => void {
    f();
    return this.watch(topic, f);
  }

  // dev pages put made-up values in a topic; the server's frames then leave it alone
  pin(topic: Topic, change: () => void): void {
    change();
    this.pinned.push(topic);
    this.tell(topic);
  }

  // the hero list read at login goes stale (summons, grants): read it again; the answer comes in through the 11025 listener
  async refreshHeroes(): Promise<void> {
    if (this.pinned.indexOf("heroes") >= 0) return;
    await this.session.request(11025, {}, 11025);
  }

  private set(topic: Topic, change: () => void) {
    if (this.pinned.indexOf(topic) >= 0) return;
    change();
    this.tell(topic);
  }

  private patchRole(fields: Partial<Role>) {
    this.set("role", () => { this.role = { ...this.role, ...fields }; });
  }

  private tell(topic: Topic) {
    const list = this.watchers.get(topic);
    if (!list) return;
    for (const f of list.slice()) {
      try { f(); } catch (e) { console.warn(`store ${topic}: ${(e as Error).stack || e}`); } // one page's fault must not stop the others
    }
  }

  private readRole(m: Msg, updatePower = true) {
    // 10301 has no exp: it stays what 10302 said
    this.role = {
      ...this.role, rid: num(m.rid), srvId: String(m.srv_id ?? ""), name: String(m.name ?? ""),
      guildName: String(m.gname ?? ""), sex: num(m.sex), firstRename: num(m.is_first_rename) === 1,
      lev: num(m.lev), expMax: num(m.exp_max), vipLev: num(m.vip_lev), vipExp: num(m.vip_exp), faceId: num(m.face_id), fans: num(m.fans_num),
      autoPK: num(m.auto_pk) === 1, avatarFrameId: num(m.avatar_base_id), backdropId: num(m.backdrop_id),
      boardAccess: num(m.room_bbs_set) === 2 ? 2 : 1,
    };
    const power = num(m.power);
    if (updatePower && power > 0) this.setPower(power); // Guild identity pushes carry zero here.
  }

  private setPower(power: number) {
    this.role = { ...this.role, power };
    this.powerKnown = true;
  }

  private rosterPower() {
    // Same aggregate as the server's rolePower: the five strongest eligible heroes.
    return this.heroes.filter(h => h.star >= 5).map(h => h.power).sort((a, b) => b - a).slice(0, 5)
      .reduce((total, power) => total + power, 0);
  }

  private changeHeroes(change: () => void) {
    this.set("heroes", () => {
      const before = this.rosterPower();
      change();
      const power = this.rosterPower();
      if (power !== before) this.set("role", () => this.setPower(power));
    });
  }

  private readAssets(m: Msg) {
    this.assets = { ...this.assets, coin: num(m.coin), gold: num(m.gold), heroExp: num(m.hero_exp), expeditionMedal: num(m.expedition_medal) };
  }

  private readHeroes(m: Msg) {
    const list = (m.partners as Msg[] | undefined) || [];
    this.heroes = list.map(readGrowthHero);
    this.heroCap = num(m.num);
  }

  // 10922 (asked at login) and 10924 both list {id, status}; status 0 is "not open". The same id in both is one icon.
  private readIcons() {
    const ids: number[] = [];
    for (const cmd of [10922, 10924]) {
      const list = this.session.last.get(cmd)?.act_list as Msg[] | undefined;
      if (list) for (const a of list) if (num(a.status) !== 0 && ids.indexOf(num(a.id)) < 0) ids.push(num(a.id));
    }
    this.icons = ids;
  }
}

const slots = (m: Msg): Slot[] => ((m.item_list as Msg[] | undefined) || []).map(readBagSlot);

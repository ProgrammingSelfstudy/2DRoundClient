import { Color, Node, sp, type EventTouch } from "cc";
import { altarCamps, altarGrid, altarMark, type AltarArt } from "./altarwidgets";
import { atlasFrame, hasFile, loadJson, spriteFrame } from "./cdn";
import { isDungeonHero } from "./dungeonrules";
import { COMMON, dungeonLayout, dungeonTap, dungeonText, fitDungeonBackground } from "./dungeonwidgets";
import { catalogEntry, heroCellMaker, type CatalogGrowth, type Hero, type PartnerTable } from "./herocell";
import { STAR_RECIPES } from "./herogrowthdata";
import { clearGrowthNodes, drawGrowthStars, type GrowthItems, type StarPicker } from "./herogrowthpanel";
import { matchesMaterial, materialSlots, materialSoul, starRequest, type MaterialPicks, type MaterialSlot, type StarRequest } from "./herogrowthrules";
import { place, sizeOf } from "./inventorydialog";
import { uiLabel } from "./moduleui";
import { playSpine, setModel, spineData } from "./spine";
import { setRawSprite } from "./ui";

interface FusionActions {
  roster(): Hero[];
  protectedIds(): ReadonlySet<number>;
  changing(): number;
  count(id: number): number;
  notice(text: string): void;
  rules(button: Node, event: EventTouch): void;
  inspect(bid: number, star: number): void;
  picker(hero: Hero, picker: StarPicker): void;
  submit(request: StarRequest): void;
  busy(): boolean;
}

export async function buildAltarFusion(parent: Node, art: AltarArt, partners: PartnerTable, actions: FusionActions) {
  const [built, growth, models, heads, items] = await Promise.all([
    dungeonLayout(parent, "hero/hero_upgrade_star_fuse_window"), loadJson<CatalogGrowth>("tables/hero_growth.json"),
    loadJson<{ p: Record<string, string> }>("tables/battle_models.json"),
    loadJson<{ randomHeads: Record<number, number> }>("tables/hero_growth_ui.json"),
    loadJson<GrowthItems>("tables/items.json"),
  ]);
  const { root, byName } = built;
  root.name = "hero_upgrade_star_fuse_window";
  place(root, 0, 0);
  const at = (name: string) => byName.get(name)!;
  const cost = uiLabel(at("synthesis_btn"), "fusion_cost", "", 0, -52, 208, 36, 19, Color.WHITE);
  const stage = at("mode_node");
  const heroBox = sizeOf(stage.parent!);
  stage.setPosition(stage.position.x, 30 - heroBox.height * heroBox.anchorY, 0);
  const card = heroCellMaker(partners, root.layer, undefined, true);
  const targets = Object.entries(art.targets).flatMap(([id, ranks]) => ranks
    .filter(star => isDungeonHero(partners, { bid: Number(id), star: star - 1 }) && STAR_RECIPES[Number(id)]?.[star])
    .map(star => catalogEntry(growth, Number(id), star).hero));
  const campOf = (h: Hero) => partners.base[h.bid][1];
  let camp = 0, chosen: Hero | undefined, main = 0, generation = 0;
  let slots: MaterialSlot[] = [], picks: MaterialPicks[] = [];
  const mains = (h: Hero) => actions.roster().filter(v => v.bid === h.bid && v.star === h.star - 1 && !v.resonating && !v.temporary && v.partner_id !== actions.changing())
    .sort((a, b) => b.lev - a.lev || a.partner_id - b.partner_id);
  const materials = () => actions.roster().filter(h => !actions.protectedIds().has(h.partner_id));
  function chooseMats(h: Hero) {
    slots = materialSlots(STAR_RECIPES[h.bid][h.star]);
    const used = new Set([main]);
    const taken = new Map<number, number>();
    picks = slots.map(slot => {
      const heroes = materials().filter(v => !v.locked && !used.has(v.partner_id) && matchesMaterial(slot, v, main, partners))
        .sort((a, b) => a.lev - b.lev || a.partner_id - b.partner_id).slice(0, slot.count).map(v => v.partner_id);
      heroes.forEach(id => used.add(id));
      const soul = materialSoul(slot);
      const souls = soul ? Math.min(slot.count - heroes.length, Math.max(0, actions.count(soul) - (taken.get(soul) ?? 0))) : 0;
      taken.set(soul, (taken.get(soul) ?? 0) + souls);
      return { heroes, souls };
    });
  }
  function pick(index: number) {
    if (!chosen || actions.busy()) return;
    const h = chosen;
    if (index === 0) {
      actions.picker(h, {
        slot: { kind: "specific", id: h.bid, star: h.star - 1, count: 1 }, soul: 0, hasSource: false,
        initial: { heroes: main ? [main] : [], souls: 0 }, heroes: () => mains(h).map(v => ({ ...v, locked: false })), soulCount: () => 0,
        commit(value) { main = value.heroes[0] ?? 0; chooseMats(h); paintSlots(); },
      });
      return;
    }
    const i = index - 1, slot = slots[i], soul = materialSoul(slot);
    const reserved = new Set(picks.flatMap((p, n) => n === i ? [] : p.heroes));
    actions.picker(h, { slot, initial: picks[i], soul, hasSource: false,
      heroes: () => materials().filter(v => !reserved.has(v.partner_id) && matchesMaterial(slot, v, main, partners)),
      soulCount: () => Math.min(slot.count, Math.max(0, actions.count(soul) - picks.reduce((n, p, j) =>
        n + (j !== i && materialSoul(slots[j]) === soul ? p.souls : 0), 0))),
      commit(value) { picks[i] = value; paintSlots(); },
    });
  }
  function paintSlots() {
    const box = at("centre_hero_node");
    clearGrowthNodes(box);
    if (!chosen) return;
    const h = chosen;
    const requirements: MaterialSlot[] = [{ kind: "specific", id: h.bid, star: h.star - 1, count: 1 }, ...slots];
    requirements.forEach((slot, index) => {
      const bid = slot.kind === "specific" ? slot.id : 0;
      const cell = card({ ...h, bid, star: slot.star }, bid ? undefined : { camp: slot.id, itemIcon: heads.randomHeads[slot.star] });
      const amount = index ? picks[index - 1].heroes.length + picks[index - 1].souls : Number(!!main);
      cell.name = "altar_slot_" + index;
      box.addChild(cell);
      cell.getChildByName("lev")!.active = false;
      const x = index ? 20 + index * 120 : 0;
      cell.setPosition(x, index ? -16 : 0, 0);
      if (index) cell.setScale(0.8, 0.8, 1);
      uiLabel(cell, "count", amount + "/" + slot.count, 0, 4, 92, 28, 22, Color.WHITE);
      uiLabel(box, "material_name", bid ? partners.base[bid][0] : "同系英雄", x, -80, 135, 28, 21, Color.WHITE);
      dungeonTap(cell, () => pick(index));
    });
  }
  const grid = altarGrid<Hero>(at("lay_scrollview"), 144, h => {
    const cell = card(h);
    cell.name = "altar_recipe_" + h.bid + "_" + h.star;
    cell.getChildByName("lev")!.active = false;
    uiLabel(cell, "name", partners.base[h.bid][0], 0, -72, 128, 25, 19, Color.WHITE);
    altarMark(cell).active = h === chosen;
    dungeonTap(cell, () => { if (!actions.busy()) select(h); });
    return cell;
  });
  async function portrait(h: Hero, visit: number) {
    const c = campOf(h), skin = Math.min(5, c);
    const model = models.p[h.bid + "_" + h.star];
    const pose = hasFile("spine/hero/" + model + "/show.json") ? "show" : "stand2";
    const update = async (node: Node, frame: ReturnType<typeof spriteFrame>) => {
      const sf = await frame;
      if (visit === generation && node.isValid) setRawSprite(node, sf);
    };
    clearGrowthNodes(stage);
    const campFrames = ["", "common_90067", "common_90068", "common_90069", "common_90070", "common_90079"];
    const bg = at("hero_camp_bg");
    place(bg, 360, [0, 766, 739, 540, 798, 497][skin]);
    const tasks = [update(at("background"), spriteFrame("bg/hero/hero_info_bg_" + skin + ".webp")),
      update(bg, spriteFrame("bg/hero/hero_camp_" + skin + ".webp"))];
    if (c !== 7) tasks.push(update(at("camp_icon"), atlasFrame(COMMON, campFrames[skin] + ".png")));
    at("camp_icon").active = c !== 7;
    await Promise.all(tasks);
    if (!model || !hasFile("spine/hero/" + model + "/" + pose + ".json") || generation !== visit) return;
    const data = await spineData("spine/hero/" + model + "/" + pose);
    if (generation !== visit || !stage.isValid) return;
    const holder = new Node("altar_hero_model");
    holder.layer = root.layer;
    stage.addChild(holder);
    holder.setScale(0.7, 0.7, 1);
    const skeleton = holder.addComponent(sp.Skeleton);
    setModel(skeleton, data);
    playSpine(skeleton, pose, true);
  }
  function select(h: Hero) {
    chosen = h;
    main = mains(h)[0]?.partner_id ?? 0;
    chooseMats(h);
    paintSlots();
    dungeonText(at("name"), partners.base[h.bid][0]);
    const fees = STAR_RECIPES[h.bid][h.star][2];
    cost.node.active = fees.length > 0;
    cost.string = fees.map(([id, num]) => items[id][0] + " × " + num).join("、");
    drawGrowthStars(at("star_node"), h.star);
    const { attrs } = catalogEntry(growth, h.bid, h.star);
    dungeonText(at("level_label"), "等级:" + h.lev);
    ["atk", "hp", "def", "speed"].forEach((key, i) => dungeonText(at("attr_label" + (i + 1)), attrs?.[key] ?? "—"));
    void portrait(h, ++generation).catch(error => console.warn("altar portrait", error));
    grid.update((node, row) => { node.getChildByName("selected")!.active = row === h; });
  }
  const ring = altarCamps(at("camp_node"), id => { if (!actions.busy()) show(id); });
  function show(id = 0, preferred?: number) {
    camp = id;
    ring(id);
    const owned = new Set(actions.roster().map(h => h.bid + "_" + (h.star + 1)));
    const rank = (h: Hero) => Number(owned.has(h.bid + "_" + h.star));
    const list = targets.filter(h => !id || id === campOf(h)).sort((a, b) =>
      rank(b) - rank(a) || campOf(a) - campOf(b) || a.star - b.star || a.bid - b.bid);
    grid.set(list);
    at("no_vedio_label").active = at("no_vedio_image").active = !list.length;
    dungeonText(at("no_vedio_label"), "暂无此类型英雄");
    for (const name of ["lay_hero", "look_btn", "attr_node", "synthesis_btn", "centre_hero_node", "hero_camp_bg"]) at(name).active = !!list.length;
    const hero = list.find(h => h.bid === preferred) ?? list[0];
    if (hero) select(hero);
    else { chosen = undefined; ++generation; }
  }
  dungeonTap(at("synthesis_btn"), () => {
    if (!chosen || actions.busy()) return;
    const request = starRequest(main, slots, picks, actions.roster(), partners, actions.count);
    if (!request || picks.some(p => p.heroes.some(id => actions.protectedIds().has(id)))) { actions.notice("请放入所需英雄或材料"); return; }
    const missing = STAR_RECIPES[chosen.bid][chosen.star][2].find(([id, num]) => actions.count(id) < num);
    if (missing) { actions.notice(items[missing[0]][0] + "不足"); return; }
    actions.submit(request);
  });
  dungeonTap(at("explain_btn"), event => actions.rules(at("explain_btn"), event));
  dungeonTap(at("look_btn"), () => { if (chosen) actions.inspect(chosen.bid, chosen.star); });
  fitDungeonBackground(root, at("background"));
  await Promise.all(["common_90021", "common_90022", "common_90023", "common_90038"].map(async (frame, i) =>
    setRawSprite(at("attr_icon" + (i + 1)), await atlasFrame(COMMON, frame + ".png"))));
  return { root, show, refresh() { show(camp, chosen?.bid); } };
}

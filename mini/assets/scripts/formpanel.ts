// The hero formation dialog from hero/form_go_fight_panel. The hero page edits saved teams. The campaign saves its team before starting a fight.
import { Color, Label, Mask, Node, Sprite, UITransform, Vec3, instantiate, sp, type EventMouse, type EventTouch } from "cc";
import { ARENA_DEFENSE, ARENA_MIN_HERO_STAR } from "./arenadata";
import { CHAMPION_FORM } from "./arenaplusdata";
import { atlasFrame, hasFile, loadJson, spriteFrame } from "./cdn";
import { COMMON_ATLAS, FORM_ATLAS, FORMATIONS, buildFormationHallows, buildFormationHalo, buildFormationPicker, formDialog, formText, isTap } from "./formdialogs";
import type { HallowsChoice, Halo, HaloRule } from "./formdialogs";
import { GUILD_FORM, isH5GuildHero } from "./guildmodel";
import { CELL, heroCellMaker, type Hero, type PartnerTable } from "./herocell";
import { listed } from "./herofilter";
import { INK, WHITE, uiImage, uiLabel, uiNode } from "./moduleui";
import type { Msg } from "./shared/proto/codec";
import { playSpine, setModel, spineData } from "./spine";
import { solidSprite } from "./ui";
import { dragScroll } from "./widgets";

export interface Formation { kind: number; formation_type: number; hallows_id: number; slots: (Hero | null)[] }
export interface FormOptions {
  onlyTab?: string;
  arenaAttack?: boolean;
  hideHallows?: boolean;
  maxHeroes?: number;
  tip?: string;
  include?(hero: Hero): boolean;
  decorate?(cell: Node, hero: Hero): void;
  priority?(hero: Hero): number;
  blocked?(hero: Hero, slots: (Hero | null)[]): string;
}
export interface FormPanel {
  root: Node;
  open(formation: Msg, heroes: Hero[], fight?: () => Promise<void>, options?: FormOptions): void;
  setHeroes(heroes: Hero[]): void;
  close(): void;
  onTab(f: (kind: number) => Promise<Msg>): void;
  onSave(f: (formation: Formation) => Promise<boolean>): void;
  onInspect(f: (hero: Hero, isOpen: () => boolean) => void): void;
  onHallows(f: (refresh: boolean) => Promise<HallowsChoice[]>): void;
}

// The supported single-team tabs from data_partner_form.
const TABS = [{ kind: 0, name: "主线剧情" }, { kind: 1, name: "竞技场防守" }, { kind: 6, name: "冠军赛防守" }, { kind: 9, name: "天梯赛防守" }];
const COLS = 5, PITCH = 128, SLOT_COUNT = 6;
const SLOT_HIT = 124;
const nine = (cell: number) => ({ x: [134, 0, -134][Math.floor((cell - 1) / 3)], y: [-84, 60, 194][(cell - 1) % 3] });
const MODEL_SCALE: Record<string, number> = {
  H30121: 1.4, H30119: .8, H50022: .6, H30122: 1.2, H_taotu: .7, h_yutian: .6,
  h_dahe: 1.3, pf_dakouzhenshen: 1.3, h_suolonghezhiguo: 1.3, h_apu: 1.25, h_guangyueshi: 1.25,
};
interface Models { p: Record<string, string> }
interface FormData { positions: Record<string, number>; halos: Halo[]; icons: Record<string, [number, number[]]>; groups?: HaloRule[][] }

export async function buildFormPanel(canvas: Node, notify: (text: string) => void, roleLevel = () => 1): Promise<FormPanel> {
  const configPath = "tables/formation_ui.json";
  const [dialog, table, models, config, checkmark, blankEquip] = await Promise.all([
    formDialog(canvas, "layouts/hero/form_go_fight_panel.json", 170, ["team_tab_btn", "checkbox", "elfin_btn"]),
    loadJson<PartnerTable>("tables/partners.json"), loadJson<Models>("tables/battle_models.json"),
    hasFile(configPath) ? loadJson<FormData>(configPath) : undefined,
    atlasFrame(COMMON_ATLAS, "common_1043.png"), atlasFrame(COMMON_ATLAS, "common_1005.png"),
  ]);
  const { root, byName, shade } = dialog;
  root.name = "formation_panel";
  const node = (name: string) => byName.get(name)!;
  const stage = node("fight_hero_node");
  const main = node("main_container");
  const title = node("win_title"), closeButton = node("close_btn");
  title.setSiblingIndex(main.children.length - 1);
  closeButton.setSiblingIndex(main.children.length - 1);
  formText(title, "英雄出战", 300, 26);
  const tips = node("pos_tips");
  const defaultTip = "从列表选择英雄，长按英雄可查看英雄详细信息";
  const tipLabel = formText(tips, defaultTip, 640, 24);
  formText(node("no_vedio_label"), "暂无该类型英雄", 440, 24);
  const emptyArt = node("no_vedio_image");
  if (hasFile("bg/bigbg_3.webp")) {
    const sprite = emptyArt.getComponent(Sprite) ?? emptyArt.addComponent(Sprite);
    sprite.sizeMode = Sprite.SizeMode.CUSTOM;
    sprite.spriteFrame = await spriteFrame("bg/bigbg_3.webp");
  }
  let picker: Awaited<ReturnType<typeof buildFormationPicker>> | undefined;
  let hallows: Awaited<ReturnType<typeof buildFormationHallows>> | undefined;
  let haloDialog: Awaited<ReturnType<typeof buildFormationHalo>> | undefined;
  let revision = 0, pending = false, changingTab = false, campFilter = 0;
  let everyone: Hero[] = [], team: Formation;
  let options: FormOptions | undefined;
  let startFight: (() => Promise<void>) | undefined;
  const teams = new Map<number, Formation>();
  let saveFn: (f: Formation) => Promise<boolean> = async () => false;
  let tabFn: (kind: number) => Promise<Msg> = async () => ({});
  let inspect: (hero: Hero, isOpen: () => boolean) => void = () => {};
  let hallowsFn: (refresh: boolean) => Promise<HallowsChoice[]> = async () => [];
  const interactive = () => root.activeInHierarchy && !pending && !changingTab;
  const stillOpen = (version: number) => () => root.activeInHierarchy && revision === version;
  const close = () => {
    ++revision;
    root.active = false;
    picker?.close();
    hallows?.close();
    haloDialog?.close();
  };
  shade.on(Node.EventType.TOUCH_END, close);
  closeButton.on(Node.EventType.TOUCH_END, close);

  const save = node("save_btn"), fight = node("fight_btn"), keyUp = node("key_up_btn");
  for (const [button, label] of [[save, "保存布阵"], [fight, "开 战"], [keyUp, "一键上阵"]] as const) {
    formText(button.getChildByName("label")!, label, 150, 26, WHITE, 1);
  }
  const power = uiLabel(node("power_click"), "power", "", -76, 6, 180, 34, 25, new Color(255, 192, 99));
  power.node.getComponent(UITransform)!.setAnchorPoint(0, .5);
  power.horizontalAlign = Label.HorizontalAlign.LEFT;
  power.isBold = true;
  power.enableOutline = true;
  power.outlineColor = new Color(131, 66, 33);
  power.outlineWidth = 1.5;

  const change = node("form_change_btn");
  const formIcon = change.getChildByName("form_icon")!.getComponent(Sprite)!;
  formText(change.getChildByName("label")!, "更换", 84, 21, WHITE, 1);
  const formIcons = await Promise.all(FORMATIONS.map((_, i) => atlasFrame(FORM_ATLAS, `form_icon_${i + 1}.png`)));
  change.on(Node.EventType.TOUCH_END, async () => {
    if (!interactive()) return;
    pending = true;
    const isOpen = stillOpen(revision);
    try {
      picker ??= await buildFormationPicker(canvas, notify);
      if (isOpen()) picker.open(team.formation_type, roleLevel(), type => {
        team.formation_type = type;
        redraw();
      });
    } catch (e) { if (isOpen()) notify((e as Error).message); }
    finally { if (isOpen()) pending = false; }
  });

  const halo = node("halo_btn");
  const haloSprite = halo.getComponent(Sprite)!;
  const defaultHalo = hasFile("ui/campicon/campicon_1000.webp") ? await spriteFrame("ui/campicon/campicon_1000.webp") : haloSprite.spriteFrame;
  const haloLabel = formText(halo.getChildByName("label")!, "阵型", 88, 21, WHITE, 1);
  const haloCounts = await Promise.all([[0, 27], [0, -27], [21, -21]].map(async ([x, y], i) => {
    const badge = await uiImage(halo, `halo_count_${i + 1}`, COMMON_ATLAS, i ? "common_90089.png" : "common_90088.png", x, y);
    const count = uiLabel(halo, `count_${i + 1}`, "", x - 1, y, 24, 23, 20, WHITE);
    if (i === 2) badge.angle = 45;
    return { badge, count };
  }));
  let haloRows: Halo[] = [];
  let haloIcon = 0;
  function updateHalo() {
    const counts = new Map<number, number>();
    for (const h of team.slots) {
      const camp = h && table.base[h.bid]?.[1];
      if (camp) counts.set(camp, (counts.get(camp) ?? 0) + 1);
    }
    const matches = config?.halos.filter(row => row.pos_info.every(([camp, count]) => counts.get(camp) === count)) ?? [];
    haloRows = matches.filter(row => !matches.some(match => match.id === row.condition));
    const key = haloRows.map(row => row.id).sort((a, b) => a - b).slice(0, 3).map(id => String(id).padStart(2, "0")).join("");
    const [icon, countLabels] = config?.icons[String(Number(key))] ?? [1000, []];
    haloCounts.forEach(({ badge, count }, i) => {
      badge.active = count.node.active = (countLabels[i] ?? 0) > 0;
      count.string = String(countLabels[i] ?? "");
    });
    haloLabel.node.active = icon === 1000;
    if (icon === haloIcon) return;
    haloIcon = icon;
    haloSprite.spriteFrame = defaultHalo;
    const file = `ui/campicon/campicon_${icon}.webp`;
    if (icon !== 1000 && hasFile(file)) void spriteFrame(file).then(frame => {
      if (haloSprite.isValid && haloIcon === icon) haloSprite.spriteFrame = frame;
    }, () => {});
  }
  halo.on(Node.EventType.TOUCH_END, async () => {
    if (!interactive()) return;
    pending = true;
    const isOpen = stillOpen(revision);
    try {
      haloDialog ??= await buildFormationHalo(canvas, config?.groups ?? []);
      if (isOpen()) haloDialog.open(haloRows);
    } catch (e) { if (isOpen()) notify((e as Error).message); }
    finally { if (isOpen()) pending = false; }
  });

  const equip = node("equip_btn");
  equip.getComponent(UITransform)!.setContentSize(96, 96);
  const item = equip.getComponent(Sprite) ?? equip.addComponent(Sprite);
  item.sizeMode = Sprite.SizeMode.CUSTOM;
  item.spriteFrame = blankEquip;
  const plus = await uiImage(equip, "add", COMMON_ATLAS, "common_90026.png", 0, 0, 50, 51);
  const itemIcon = uiNode(equip, "hallows_icon", 0, 0, 88, 88).addComponent(Sprite);
  itemIcon.sizeMode = Sprite.SizeMode.CUSTOM;
  const equipLabel = formText(equip.getChildByName("label")!, "点击装配", 112, 21, INK);
  const equipPos = equipLabel.node.position;
  equipLabel.node.setPosition(equipPos.x, -56, 0);
  let hallowsChoices: HallowsChoice[] = [];
  function updateHallows() {
    const id = team.hallows_id, choice = hallowsChoices.find(h => h.id === id);
    equipLabel.string = id ? "点击更换" : "点击装配";
    plus.active = !id;
    itemIcon.spriteFrame = null;
    const file = `icons/item/${choice?.icon}.webp`;
    if (choice?.icon && hasFile(file)) void spriteFrame(file).then(frame => {
      if (itemIcon.isValid && team.hallows_id === id) itemIcon.spriteFrame = frame;
    }, () => {});
  }
  equip.on(Node.EventType.TOUCH_END, async () => {
    if (!interactive()) return;
    const isOpen = stillOpen(revision);
    pending = true;
    try {
      hallowsChoices = await hallowsFn(true);
      if (!isOpen()) return;
      hallows ??= await buildFormationHallows(canvas);
      await hallows.open(hallowsChoices, team.hallows_id, id => { team.hallows_id = id; updateHallows(); }, isOpen);
    } catch (e) { if (isOpen()) notify((e as Error).message); }
    finally { if (isOpen()) pending = false; }
  });

  // `TOUCH_CANCEL` is also how Creator delivers a finger lifted outside its original hitbox.
  // A drag that ends over another slot moves or swaps the hero, and only a short stationary press is a tap.
  function heroPress(n: Node, read: () => Hero | null, onTap: (h: Hero) => void, drag?: { move(event: EventTouch): void; end(event: EventTouch): void }) {
    let touch: number | null = null, pressed: Hero | null = null, moved = false, held = false, version = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;
    n.on(Node.EventType.TOUCH_START, (event: EventTouch) => {
      if (version !== revision) { clearTimeout(timer); touch = null; }
      if (touch !== null || !interactive()) return;
      pressed = read();
      if (!pressed) return;
      touch = event.getID();
      version = revision;
      moved = held = false;
      timer = setTimeout(() => {
        if (version !== revision || !n.activeInHierarchy || !interactive() || !pressed) return;
        held = true;
        inspect(pressed, stillOpen(version));
      }, 600);
    });
    n.on(Node.EventType.TOUCH_MOVE, (event: EventTouch) => {
      if (touch !== event.getID() || version !== revision || held || !interactive()) return;
      if (!moved && isTap(event, 17)) return;
      moved = true;
      clearTimeout(timer);
      drag?.move(event);
    });
    const finish = (event: EventTouch, cancelled: boolean) => {
      if (touch !== event.getID()) return;
      clearTimeout(timer);
      touch = null;
      if (version === revision && interactive() && !held && pressed) {
        if (moved && drag) drag.end(event);
        else if (!moved && !cancelled && isTap(event, 17)) onTap(pressed);
      }
      pressed = null;
    };
    n.on(Node.EventType.TOUCH_END, (event: EventTouch) => finish(event, false));
    n.on(Node.EventType.TOUCH_CANCEL, (event: EventTouch) => finish(event, true));
    n.once(Node.EventType.NODE_DESTROYED, () => clearTimeout(timer));
  }

  const makeCell = heroCellMaker(table, root.layer, undefined, true);
  const stageTransform = stage.getComponent(UITransform)!;
  const local = (p: { x: number; y: number }) => stageTransform.convertToNodeSpaceAR(new Vec3(p.x, p.y, 0));
  const positions = Array.from({ length: SLOT_COUNT }, (_, index) => {
    const bar = stage.getChildByName(`hero_info_21_${index + 1}`)!;
    const hit = uiNode(stage, `slot_${index + 1}`, 0, 0, SLOT_HIT, SLOT_HIT);
    return { bar, hit, mount: undefined as Node | undefined, hero: null as Hero | null };
  });
  const moving = uiNode(stage, "moving_hero", 0, 0, 0, 0);
  positions.forEach((pos, index) => heroPress(pos.hit, () => team.slots[index], toggle, {
    move(event) {
      if (!pos.mount) return;
      pos.mount.parent = moving;
      const p = local(event.getUILocation());
      const start = local(event.getUIStartLocation());
      pos.mount.setPosition(pos.hit.position.x + p.x - start.x - 1, pos.hit.position.y + p.y - start.y - 67, 0);
    },
    end(event) {
      const p = local(event.getUILocation());
      const target = positions.findIndex(({ hit }) => Math.abs(hit.position.x - p.x) <= SLOT_HIT / 2 && Math.abs(hit.position.y - p.y) <= SLOT_HIT / 2);
      if (target >= 0 && target !== index) [team.slots[index], team.slots[target]] = [team.slots[target], team.slots[index]];
      redraw();
    },
  }));

  function createStand(h: Hero, bar: Node): Node {
    const mount = uiNode(bar, `standing_${h.partner_id}`, -1, 3, 0, 0);
    const portrait = makeCell(h);
    portrait.setScale(.76, .76, 1);
    portrait.setPosition(0, 56, 0);
    mount.addChild(portrait);
    const model = models.p[`${h.bid}_${h.star}`];
    const path = `spine/hero/${model}/stand2`;
    if (model && hasFile(`${path}.json`)) void spineData(path).then(data => {
      if (!mount.isValid) return;
      const host = uiNode(mount, "spine", 0, 0, 0, 0);
      const scale = MODEL_SCALE[model] ?? 1;
      host.setScale(scale, scale, 1);
      const skeleton = host.addComponent(sp.Skeleton);
      setModel(skeleton, data);
      playSpine(skeleton, "stand2", true);
      portrait.destroy();
    }).catch(e => console.warn(`formation ${model}:`, (e as Error).message));
    return mount;
  }

  const view = node("lay_scrollview");
  const vt = view.getComponent(UITransform)!;
  vt.setContentSize(640, 270);
  view.addComponent(Mask).type = Mask.Type.GRAPHICS_RECT;
  const top = vt.height / 2;
  const content = uiNode(view, "content", 0, top, 0, 0);
  const scroll = dragScroll(view, content, "y");
  const selectedCards = new Map<number, Node>();
  const tabs: { cell: Node; kind: number }[] = [];
  let lastScroll = top;
  view.on(Node.EventType.MOUSE_WHEEL, (event: EventMouse) => {
    const y = Math.min(lastScroll, Math.max(top, content.position.y - event.getScrollY()));
    content.setPosition(0, y, 0);
  });

  function byStar(a: Hero, b: Hero) {
    const priority = options?.priority;
    return (priority ? priority(b) - priority(a) : 0) || b.star - a.star || b.power - a.power || b.lev - a.lev
      || (table.base[b.bid]?.[4] ?? 0) - (table.base[a.bid]?.[4] ?? 0) || a.partner_id - b.partner_id;
  }
  function updateChecks() {
    const selected = new Set(team.slots.map(h => h?.partner_id));
    selectedCards.forEach((mark, id) => { mark.active = selected.has(id); });
  }
  function drawList(reset: boolean) {
    content.children.slice().forEach(n => n.destroy());
    selectedCards.clear();
    const candidates = everyone.filter(h => include(h) && (!campFilter || table.base[h.bid]?.[1] === campFilter)).sort(byStar);
    emptyArt.active = node("no_vedio_label").active = candidates.length === 0;
    if (candidates.length === 0 && !emptyArt.getComponent(Sprite)?.spriteFrame) emptyArt.active = false;
    candidates.forEach((h, i) => {
      const cell = makeCell(h);
      const x = (i % COLS - (COLS - 1) / 2) * PITCH, y = -4 - (Math.floor(i / COLS) + .5) * PITCH;
      cell.setScale(.9, .9, 1);
      cell.setPosition(x, y, 0);
      const mark = uiNode(cell, "selected", 0, 0, CELL, CELL);
      solidSprite(mark, new Color(0, 0, 0, 150));
      const icon = uiNode(mark, "check", 0, 0, 43, 45).addComponent(Sprite);
      icon.spriteFrame = checkmark;
      selectedCards.set(h.partner_id, mark);
      options?.decorate?.(cell, h);
      content.addChild(cell);
      heroPress(cell, () => h, toggle);
    });
    lastScroll = top + Math.max(0, Math.ceil(candidates.length / COLS) * PITCH + 8 - vt.height);
    scroll.range(top, lastScroll);
    content.setPosition(0, reset ? top : Math.min(lastScroll, content.position.y), 0);
    updateChecks();
  }

  function redraw() {
    const cells = FORMATIONS[team.formation_type - 1].cells;
    formIcon.spriteFrame = formIcons[team.formation_type - 1];
    positions.forEach((pos, i) => {
      const p = nine(cells[i]), h = team.slots[i];
      pos.bar.setPosition(p.x, p.y - 70, 0);
      pos.hit.setPosition(p.x, p.y, 0);
      pos.hit.active = !!h;
      if (pos.hero !== h) {
        pos.mount?.destroy();
        pos.mount = h ? createStand(h, pos.bar) : undefined;
        pos.hero = h;
      } else if (pos.mount?.parent === moving) {
        pos.mount.parent = pos.bar;
        pos.mount.setPosition(-1, 3, 0);
      }
    });
    // Draw farthest to nearest so feet, models and their shadows stay in the same depth order.
    const depth = positions.slice().sort((a, b) => b.bar.position.y - a.bar.position.y);
    depth.forEach(p => p.bar.setSiblingIndex(stage.children.length - 1));
    moving.setSiblingIndex(stage.children.length - 1);
    depth.forEach(p => p.hit.setSiblingIndex(stage.children.length - 1));
    power.string = String(team.slots.reduce((sum, h) => sum + (h?.power ?? 0), 0));
    updateChecks();
    updateHalo();
    updateHallows();
    tabs.forEach(tab => {
      tab.cell.getChildByName("select_img")!.active = tab.kind === team.kind;
      tab.cell.getChildByName("normal_img")!.active = tab.kind !== team.kind;
    });
  }

  function preferredPosition(h: Hero, slots: (Hero | null)[]) {
    const preference = config?.positions[h.bid] ?? 1;
    const cells = FORMATIONS[team.formation_type - 1].cells;
    if (preference === 3) {
      for (let i = slots.length - 1; i >= 0; --i) if (!slots[i]) return i;
    }
    if (preference === 2) {
      const middle = slots.findIndex((hero, i) => !hero && Math.ceil(cells[i] / 3) === 2);
      if (middle >= 0) return middle;
    }
    return slots.indexOf(null);
  }
  const arenaTeam = (kind: number) => kind === ARENA_DEFENSE || kind === CHAMPION_FORM || (kind === 0 && options?.arenaAttack);
  const arenaHero = (hero: Hero) => hero.star >= ARENA_MIN_HERO_STAR && !!table.base[hero.bid] && !table.removed?.includes(hero.bid);
  const include = (hero: Hero) => listed(table, hero.bid, hero.star)
    && (arenaTeam(team.kind) ? arenaHero(hero) : (options?.include?.(hero) ?? true));
  function toggle(h: Hero) {
    const index = team.slots.findIndex(s => s?.partner_id === h.partner_id);
    if (index >= 0) team.slots[index] = null;
    else {
      if (team.slots.filter(Boolean).length >= (options?.maxHeroes ?? SLOT_COUNT)) { notify("上阵人数已满"); return; }
      const blocked = options?.blocked?.(h, team.slots);
      if (blocked) { notify(blocked); return; }
      if (team.slots.some(s => s?.bid === h.bid)) { notify("同一英雄不可重复上阵"); return; }
      const pos = preferredPosition(h, team.slots);
      if (pos < 0) { notify("上阵人数已满"); return; }
      team.slots[pos] = h;
    }
    redraw();
  }
  keyUp.on(Node.EventType.TOUCH_END, () => {
    if (!interactive()) return;
    const candidates = everyone.filter(include).sort((a, b) => b.power - a.power || byStar(a, b));
    if (!candidates.length) { notify("没有英雄"); return; }
    const slots: (Hero | null)[] = Array(SLOT_COUNT).fill(null);
    const bids = new Set<number>();
    for (const hero of candidates) {
      if (bids.size >= (options?.maxHeroes ?? SLOT_COUNT)) break;
      if (bids.has(hero.bid)) continue;
      const pos = preferredPosition(hero, slots);
      if (pos < 0) break;
      bids.add(hero.bid);
      slots[pos] = hero;
    }
    team.slots = slots;
    redraw();
  });

  const camps = node("camp_node");
  const ring = camps.getChildByName("img_select")!;
  function selectCamp(camp: number) {
    campFilter = camp;
    const b = camps.getChildByName(`camp_btn${camp}`)!;
    ring.setPosition(b.position.x - .5, b.position.y + 1, 0);
    drawList(true);
  }
  for (const camp of [0, 1, 2, 3, 4, 5, 7]) {
    camps.getChildByName(`camp_btn${camp}`)!.on(Node.EventType.TOUCH_END, () => {
      if (interactive() && camp !== campFilter) selectCamp(camp);
    });
  }

  function readTeam(formation: Msg, kind: number): Formation {
    const type = Number(formation.formation_type);
    const slots: (Hero | null)[] = Array(SLOT_COUNT).fill(null);
    const eligible = arenaTeam(kind) ? everyone.filter(arenaHero) : everyone;
    const roster = new Map(eligible.map(h => [h.partner_id, h]));
    const placed = (formation.pos_info ?? []) as Msg[];
    for (const { pos, id } of placed) {
      const i = Number(pos) - 1;
      if (i >= 0 && i < SLOT_COUNT) slots[i] = roster.get(Number(id)) ?? null;
    }
    // The server fills an empty filtered team in roster order, before the view sorts the picker by star and power.
    if (arenaTeam(kind) && !slots.some(Boolean)) eligible.slice(0, SLOT_COUNT).forEach((hero, i) => { slots[i] = hero; });
    const result = { kind, formation_type: FORMATIONS[type - 1] ? type : 1, hallows_id: Number(formation.hallows_id) || 0, slots };
    teams.set(kind, result);
    return result;
  }
  const tabBox = node("tab_btn");
  const tabCell = tabBox.getChildByName("tab_btn_1")!;
  const tabFrames = await Promise.all([
    atlasFrame(COMMON_ATLAS, "common_1012.png", [23, 14, 1, 15]), atlasFrame(COMMON_ATLAS, "common_1011.png", [22, 15, 1, 42]),
  ]);
  function drawTabs() {
    tabs.splice(0).forEach(t => t.cell.destroy());
    const name = options?.onlyTab ?? (startFight ? "队伍" : undefined);
    const data = name ? [{ kind: team.kind, name }] : TABS;
    data.forEach(({ kind, name }, i) => {
      const cell = instantiate(tabCell);
      cell.name = `formation_tab_${kind}`;
      cell.active = true;
      const width = startFight ? 150 : 160;
      const half = width / 2;
      cell.setPosition(half + i * width, tabCell.position.y, 0);
      cell.getComponent(UITransform)!.setContentSize(width, 61);
      ["normal_img", "select_img"].forEach((name, i) => {
        const bg = cell.getChildByName(name)!;
        bg.getComponent(UITransform)!.setContentSize(width, 61);
        bg.getComponent(Sprite)!.type = Sprite.Type.SLICED;
        bg.getComponent(Sprite)!.spriteFrame = tabFrames[i];
      });
      formText(cell.getChildByName("label")!, name, width - 18, 27, new Color(233, 240, 255), 2.5);
      cell.getChildByName("red_point")!.active = false;
      cell.on(Node.EventType.TOUCH_END, async () => {
        if (!interactive() || kind === team.kind) return;
        changingTab = true;
        const isOpen = stillOpen(revision);
        try {
          let next = teams.get(kind);
          if (!next) {
            const reply = await tabFn(kind);
            if (!isOpen()) return;
            next = readTeam(reply, kind);
          }
          team = next;
          drawList(false);
          redraw();
        } catch (e) { if (isOpen()) notify((e as Error).message); }
        finally { if (isOpen()) changingTab = false; }
      });
      tabBox.addChild(cell);
      tabs.push({ cell, kind });
    });
  }

  const submit = async () => {
    if (!interactive()) return;
    if (!team.slots.some(Boolean)) { notify("至少需要上阵一个英雄"); return; }
    pending = true;
    const isOpen = stillOpen(revision);
    const battle = startFight;
    try {
      if (!(await saveFn(team)) || !isOpen()) return;
      if (battle) { close(); await battle(); }
      else notify("保存布阵成功");
    } catch (e) { if (battle || isOpen()) notify((e as Error).message); }
    finally { if (isOpen()) pending = false; }
  };
  save.on(Node.EventType.TOUCH_END, submit);
  fight.on(Node.EventType.TOUCH_END, submit);

  return {
    root, close,
    open(formation, heroes, onFight, presentation) {
      ++revision;
      pending = changingTab = false;
      teams.clear();
      const kind = Number(formation.type) || 0;
      everyone = kind === GUILD_FORM ? heroes.filter(hero => isH5GuildHero(table, hero)) : heroes;
      startFight = onFight;
      options = presentation;
      equip.active = !options?.hideHallows;
      tipLabel.string = options?.tip ?? defaultTip;
      team = readTeam(formation, kind);
      fight.active = !!onFight;
      save.active = keyUp.active = !onFight;
      selectCamp(0);
      drawTabs();
      redraw();
      root.active = true;
      const isOpen = stillOpen(revision);
      void hallowsFn(false).then(choices => {
        if (isOpen()) { hallowsChoices = choices; updateHallows(); }
      }, () => {});
    },
    setHeroes(heroes) {
      if (!root.activeInHierarchy) return;
      everyone = team.kind === GUILD_FORM ? heroes.filter(hero => isH5GuildHero(table, hero)) : heroes;
      const roster = new Map(everyone.map(h => [h.partner_id, h]));
      teams.forEach(t => {
        const restrict = arenaTeam(t.kind);
        const wasFilled = t.slots.some(Boolean);
        t.slots = t.slots.map(h => {
          const latest = h && roster.get(h.partner_id);
          return latest && (!restrict || arenaHero(latest)) ? latest : null;
        });
        if (restrict && wasFilled && !t.slots.some(Boolean)) {
          everyone.filter(arenaHero).slice(0, SLOT_COUNT).forEach((hero, i) => { t.slots[i] = hero; });
        }
      });
      drawList(false);
      redraw();
    },
    onTab(f) { tabFn = f; },
    onSave(f) { saveFn = f; },
    onInspect(f) { inspect = f; },
    onHallows(f) { hallowsFn = f; },
  };
}

import { Color, Node, Sprite, type EventTouch } from "cc";
import { arenaHead } from "./arenawidgets";
import { atlasFrame, hasFile, spriteFrame } from "./cdn";
import { isDungeonHero } from "./dungeonrules";
import { COMMON, dungeonImage, dungeonLayout, dungeonScroll, dungeonTap, dungeonText, dungeonWindow, fitDungeonBackground } from "./dungeonwidgets";
import { atScrollTop, buttonText, h5Loot, labelIn, nodeAt, wrapped } from "./explorationui";
import { FORM_ATLAS } from "./formdialogs";
import { heroCellMaker, type PartnerTable } from "./herocell";
import { loadInventoryArt, place, sizeOf } from "./inventorydialog";
import { INK, uiImage, uiNode, WHITE } from "./moduleui";
import { practiseList, practiseLoot } from "./practisetowerpage";
import { CAMP_LAYOUT, CAMP_UI, campUnlocked, type CampArt, type CampHero, type CampLesson } from "./trainingcampdata";

interface LessonCard { lesson: CampLesson; done: ReadonlySet<number>; basic: boolean }

export async function buildCampBoard(parent: Node, art: CampArt, actions: {
  close(): void; rules(button: Node, event: EventTouch): void; open(lesson: CampLesson): void;
}) {
  const [{ root, byName }, items] = await Promise.all([dungeonWindow(parent, CAMP_LAYOUT + "window", true), loadInventoryArt()]);
  const at = nodeAt(byName), background = at("background"), body = at("main_container"), viewport = at("scroll_list");
  await dungeonImage(background, "bg/bigbg_95.webp");
  fitDungeonBackground(root, background);
  labelIn(body, "camp_title", 360, 939, 320, "训练营", 40, WHITE);
  const close = await uiImage(body, "camp_close", COMMON, "txt_cn_common_1107.png", 0, 0, 75, 66);
  place(close, 84, 85);
  dungeonTap(close, actions.close);
  dungeonTap(at("tips_button"), event => actions.rules(at("tips_button"), event));
  wrapped(dungeonText(at("desc_lab"), art.greeting, 165), 94);
  let tab = 1, done: ReadonlySet<number> = new Set(), basic = false;
  const tabs = [at("tab_btn_1"), at("tab_btn_2")];
  const list = await practiseList<LessonCard>(viewport, 210, async content => {
    const card = await dungeonLayout(content, CAMP_LAYOUT + "item");
    const get = nodeAt(card.byName), panel = get("main_container"), go = get("go_btn");
    const loot = await practiseLoot(get("award_list"), 2, .65, () => {}, true);
    const caption = labelIn(go, "camp_go_label", 80, 27, 148, "训练", 25, WHITE);
    const locked = labelIn(panel, "camp_lock_text", 450, 41, 338, "", 22, INK);
    place(get("title_bg"), 0, 177);
    wrapped(dungeonText(get("desc_lab"), "", 594), 47);
    dungeonText(get("tips_1"), "已完成", 110);
    let choice: CampLesson;
    dungeonTap(go, () => { if (choice) actions.open(choice); });
    return {
      root: card.root,
      draw({ lesson, done, basic }, index) {
        choice = lesson;
        const passed = done.has(lesson.id), unlocked = campUnlocked(lesson, done, basic);
        card.root.name = `camp_lesson_${lesson.id}`;
        atScrollTop(card.root, 0, 4 + index * 210);
        dungeonText(get("title_lab"), lesson.name, 281);
        dungeonText(get("desc_lab"), lesson.desc);
        get("status_img").active = passed;
        loot(h5Loot(items, lesson.reward), passed);
        go.active = unlocked;
        caption.string = passed ? "重练" : "训练";
        locked.node.active = !unlocked;
        const previous = art.lessons.find(row => lesson.unlock.includes(row.id) && !done.has(row.id));
        locked.string = lesson.type === 2 ? "通关全部初阶训练解锁" : `完成「${previous?.name ?? "前一课"}」解锁`;
      },
    };
  }, 4, 4);
  function paint(reset = false) {
    tabs.forEach((button, index) => {
      const selected = tab === index + 1;
      button.getChildByName("normal")!.active = !selected;
      button.getChildByName("select")!.active = selected;
      const title = button.getChildByName("title")!;
      dungeonText(title, index === 0 ? "初阶训练" : "进阶训练", 219).color = selected ? INK : WHITE;
    });
    list.fill(art.lessons.filter(lesson => lesson.type === tab).map(lesson => ({ lesson, done, basic })), reset ? 0 : undefined);
  }
  tabs.forEach((button, index) => dungeonTap(button, () => { tab = index + 1; paint(true); }));
  return { root, draw(cleared: ReadonlySet<number>, advanced: boolean, reset = false) {
    if (reset) tab = 1;
    done = cleared; basic = advanced; paint(reset);
  } };
}

const ELITE = "ui/elitematch_matching/elitematch_matching.json";
export async function buildCampLesson(parent: Node, art: CampArt, table: PartnerTable, actions: {
  close(): void; tips(): void; formation(): void; start(): void; notify(text: string): void;
}) {
  const { root, byName } = await dungeonWindow(parent, CAMP_LAYOUT + "main_window", true);
  const at = nodeAt(byName), background = at("background"), left = at("left_panel"), right = at("right_panel");
  await dungeonImage(background, "bg/bigbg_95.webp");
  fitDungeonBackground(root, background);
  const [me, foe, banned, available, ring] = await Promise.all([arenaHead(left, 60, 402, .83), arenaHead(right, 5, -65, .83),
    atlasFrame(CAMP_UI, "trainingcamp_6.png"), atlasFrame(CAMP_UI, "trainingcamp_7.png"), atlasFrame(COMMON, "common_90019.png")]);
  dungeonText(at("left_name"), "我方阵容", 155);
  dungeonText(at("right_name"), "训练对手", 151);
  dungeonText(at("txt_lab_1"), "当前无可选英雄", 396);
  buttonText(at("tips_btn"), "提示", 64);
  buttonText(at("go_btn"), "挑战");
  buttonText(at("form_change_btn"), "阵法", 80);
  at("halo_btn").active = false;
  dungeonTap(at("go_btn"), actions.start);
  dungeonTap(at("tips_btn"), actions.tips);
  dungeonTap(at("close_btn"), actions.close);
  dungeonTap(at("form_change_btn"), actions.formation);
  const rosterHost = at("lay_scrollview"), roster = dungeonScroll(rosterHost, "x");
  const leftGrid = Array.from({ length: 9 }, (_, index) => left.getChildByName(`item_bg_${index + 1}`)!);
  const rightGrid = Array.from({ length: 9 }, (_, index) => right.getChildByName(`item_bg_${index + 1}`)!);
  const makeHero = heroCellMaker(table, root.layer, undefined, true);
  const picks = new Map<number, CampHero>();
  let loan: Node[] = [], units: Node[] = [], opponent: Node[] = [];
  let lesson: CampLesson, form = 1, preferred = 0;
  const reservations = new Map<number, Node>();
  const eligible = (row: CampHero) => isDungeonHero(table, row);
  const fixed = (position: number) => lesson.required.some(row => row.pos === position);
  const slot = (node: Node, hero: CampHero) => {
    const cell = makeHero({ partner_id: hero.unit, bid: hero.bid, lev: hero.lev, star: hero.star, power: 0 }, { camp: hero.camp, headId: hero.bid });
    node.addChild(cell);
    const { width, height } = sizeOf(node);
    place(cell, width / 2, height / 2);
    cell.setScale(.7, .7, 1);
    return cell;
  };
  const clear = (rows: Node[]) => rows.forEach(row => { row.removeFromParent(); row.destroy(); });
  const positionAt = (grid: Node[], type: number, position: number) => grid[(art.positions[type]?.[position] ?? 0) - 1];
  const formFrame = (node: Node, atlas: string, name: string) => {
    const target = form;
    void atlasFrame(atlas, name).then(frame => {
      if (node.isValid && target === form) node.getComponent(Sprite)!.spriteFrame = frame;
    }).catch(() => {});
  };

  function paint() {
    clear(units);
    units = [];
    leftGrid.forEach(tile => {
      tile.getComponent(Sprite)!.spriteFrame = available;
      const focus = tile.getChildByName("camp_position_focus");
      if (focus) focus.active = false;
    });
    lesson.ban_pos.forEach(pos => {
      const tile = positionAt(leftGrid, form, pos);
      if (tile) tile.getComponent(Sprite)!.spriteFrame = banned;
    });
    const focused = preferred && positionAt(leftGrid, form, preferred);
    if (focused) {
      const focus = focused.getChildByName("camp_position_focus") ?? uiNode(focused, "camp_position_focus", 0, 0, 88, 88);
      const sprite = focus.getComponent(Sprite) ?? focus.addComponent(Sprite);
      sprite.sizeMode = Sprite.SizeMode.CUSTOM;
      sprite.spriteFrame = ring;
      focus.active = true;
    }
    picks.forEach((hero, pos) => {
      const tile = positionAt(leftGrid, form, pos);
      if (!tile) return;
      const cell = slot(tile, hero);
      cell.name = `camp_ally_${hero.unit}`;
      units.push(cell);
      dungeonTap(cell, () => choosePosition(pos));
    });
    const selected = new Set(Array.from(picks.values(), hero => hero.unit));
    reservations.forEach((mark, unit) => { mark.active = selected.has(unit); });
  }

  function choosePosition(pos: number) {
    if (!pos || pos > 5 || lesson.ban_pos.includes(pos) || fixed(pos)) return;
    if (picks.has(pos)) picks.delete(pos);
    preferred = pos;
    paint();
  }
  leftGrid.forEach((tile, i) => dungeonTap(tile, () => choosePosition(Number(Object.entries(art.positions[form]).find(([, cell]) => cell === i + 1)?.[0]))));

  function choose(hero: CampHero) {
    const picked = Array.from(picks.entries()).find(([, selected]) => selected.unit === hero.unit);
    if (picked) { choosePosition(picked[0]); return; }
    const next = [1, 2, 3, 4, 5].find(pos => !picks.has(pos) && !lesson.ban_pos.includes(pos));
    const pos = preferred || next;
    if (!pos || picks.size >= 5) { actions.notify("没有空闲的上阵位置"); return; }
    if (Array.from(picks.values()).some(row => row.bid === hero.bid)) { actions.notify("相同英雄不能重复上阵"); return; }
    picks.set(pos, hero);
    preferred = 0;
    paint();
  }

  function setForm(type: number) {
    form = type;
    preferred = 0;
    formFrame(left.getChildByName("form_bg")!.getChildByName("form_icon")!, ELITE, `elitematch_form_icon_${form}.png`);
    formFrame(at("form_change_btn").getChildByName("form_icon")!, FORM_ATLAS, `form_icon_${form}.png`);
    paint();
  }

  return {
    root, setForm, form: () => form,
    team: () => Array.from(picks.entries(), ([pos, hero]) => ({ pos, id: hero.unit })).sort((left, right) => left.pos - right.pos),
    draw(next: CampLesson, face: number, level: number, done: boolean) {
      lesson = next;
      clear(loan); clear(opponent);
      picks.clear(); reservations.clear();
      lesson.required.filter(eligible).forEach(hero => picks.set(hero.pos, hero));
      const pool = lesson.pool.filter(eligible);
      roster.resize(10 + pool.length * 114);
      roster.scrollTo(0);
      loan = pool.map((hero, index) => {
        const cell = makeHero({ partner_id: hero.unit, bid: hero.bid, lev: hero.lev, star: hero.star, power: 0 }, { camp: hero.camp, headId: hero.bid });
        cell.name = `camp_lent_${hero.unit}`;
        roster.content.addChild(cell);
        cell.setPosition(5 + 53.55 + index * 114, -sizeOf(rosterHost).height / 2);
        cell.setScale(.9, .9, 1);
        const highlight = uiNode(cell, "camp_selected", 0, 0, 119, 119).addComponent(Sprite);
        highlight.sizeMode = Sprite.SizeMode.CUSTOM;
        highlight.spriteFrame = ring;
        reservations.set(hero.unit, highlight.node);
        dungeonTap(cell, () => choose(hero));
        return cell;
      });
      const enemies = lesson.enemy.filter(eligible);
      opponent = enemies.flatMap(hero => {
        const tile = positionAt(rightGrid, lesson.enemyForm, hero.pos);
        return tile ? [slot(tile, hero)] : [];
      });
      const head = enemies[0];
      foe.node.active = !!head;
      if (head) foe.set(head.bid, head.lev);
      me.set(face, level);
      dungeonText(at("title_name"), lesson.name, 238);
      dungeonText(at("txt_lab"), lesson.tips, 553);
      at("finish_img").active = done;
      at("form_change_btn").active = lesson.flag === 1;
      at("txt_lab_1").active = !pool.length;
      setForm(lesson.formation || 1);
    },
  };
}

export async function buildCampTips(parent: Node) {
  const { root, byName } = await dungeonWindow(parent, CAMP_LAYOUT + "tips_view", true, () => { root.active = false; });
  const at = nodeAt(byName), host = at("scroll_view"), scroll = dungeonScroll(host);
  // the paper and the instructor are standalone pictures (no atlas), which buildLayout leaves to the module; the layout starts
  // both at scale 0.01 for the .csb open timeline, which H5 does not play, so they take its end state
  await Promise.all([dungeonImage(at("container"), "bg/bigbg_94.webp"), dungeonImage(at("Image_2"), "bg/bigbg_93.webp")]);
  at("container").setScale(1, 1, 1);
  at("Image_2").setScale(1, 1, 1);
  const { width } = sizeOf(host);
  dungeonTap(at("Image_1"), () => { root.active = false; });
  let version = 0;
  return { root, async draw(title: string, text: string, current: () => boolean) {
    const revision = ++version;
    const blocks = await Promise.all(text.split("&&").map(async value => {
      const img = /^img(\d+)$/.exec(value);
      const file = img && `bg/trainingcamp/trainingcamp_${img[1]}.webp`;
      const frame = file && hasFile(file) ? await spriteFrame(file) : undefined;
      return { img, frame, value: value.replace(/<[^>]+>/g, "") };
    }));
    if (!root.isValid || revision !== version || !current()) return;
    scroll.content.children.slice().forEach(node => { node.removeFromParent(); node.destroy(); });
    dungeonText(at("win_title"), title, 411);
    let top = 8;
    blocks.forEach(({ img, frame, value }, index) => {
      if (img) {
        const ratio = frame ? Math.min(1, (width - 20) / frame.originalSize.width) : 1;
        const height = frame ? frame.originalSize.height * ratio : 80;
        const image = uiNode(scroll.content, `camp_hint_img_${img[1]}`, width / 2, -top - height / 2,
          frame ? frame.originalSize.width * ratio : width - 20, height);
        if (frame) {
          const sprite = image.addComponent(Sprite);
          sprite.sizeMode = Sprite.SizeMode.CUSTOM;
          sprite.spriteFrame = frame;
        }
        top += height + 22;
        return;
      }
      const lines = value.split("\n").reduce((sum, line) => sum + Math.max(1, Math.ceil(line.length / 22)), 0);
      const height = lines * 27 + 4;
      const copy = labelIn(scroll.content, `camp_hint_${index}`, 0, 0, width - 20, value, 22, new Color(93, 58, 34));
      wrapped(copy, height);
      copy.node.setPosition(width / 2, -top - height / 2, 0);
      top += height + 20;
    });
    scroll.resize(top);
    scroll.scrollTo(0);
    root.active = true;
  } };
}

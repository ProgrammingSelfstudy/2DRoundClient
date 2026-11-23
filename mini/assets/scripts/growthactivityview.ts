import { Color, HorizontalTextAlignment, Label, Node, Sprite, type EventMouse, type SpriteFrame } from "cc";
import { atlasFrame, hasFile, loadJson, spriteFrame } from "./cdn";
import { H, W } from "./design";
import { GROWTH_ACTIVITY_TABLE, growthLevelReached, growthLevelStatus, growthPremiumReady, growthRewardAllowed, growthTasks,
  type GrowthEntry, type GrowthLevel, type GrowthPeriod, type GrowthReward, type GrowthRewardStatus,
  type GrowthState, type GrowthTables, type GrowthTask } from "./growthactivitydata";
import { buildGoodsCell, itemIcon, loadInventoryArt, loadInventoryLayout, place, sizeOf, touch, type InventoryArt } from "./inventorydialog";
import { plainText, uiLabel, uiNode, uiScroll } from "./moduleui";
import { blockInput, buildLayout, setRawSprite, type Built } from "./ui";

export type GrowthTab = "tasks" | "levels" | "daily" | "weekly";
export type GrowthDetail = "levels" | "charge" | "card";
export interface GrowthPaint {
  state: GrowthState;
  period?: GrowthPeriod;
  tab: GrowthTab;
  day: number;
  busy: boolean;
}

interface GrowthActions {
  close(): void;
  back(): void;
  tab(tab: GrowthTab): void;
  day(day: number): void;
  detail(detail: GrowthDetail): void;
  claimTask(id: number): void;
  claimLevel(level: number): void;
  claimPremium(): void;
  shortcut(task: GrowthTask): void;
  notice(text: string): void;
}

interface Surface {
  root: Node;
  paint(model: GrowthPaint, reset: boolean): void;
  clock(text: string): void;
}
interface Detail {
  root: Node;
  paint(model: GrowthPaint, detail: GrowthDetail, reset: boolean): void;
}

const SEVEN = "seven_goal/seven_goal_";
const ORDER = "neworderaction";
const PLANE_ATLAS = "ui/planesafkorderaction/planesafkorderaction.json";
const ORDER_ATLAS = "ui/neworderaction/neworderaction.json";
const NO_REWARDS: GrowthReward[] = [];
const NO_LEVELS: GrowthLevel[] = [];
const LEFT = HorizontalTextAlignment.LEFT;
const RIGHT = HorizontalTextAlignment.RIGHT;
type PutRow<Row> = (row: Row, busy: boolean) => void;

const get = (built: Built, name: string) => built.byName.get(name)!;
const child = (node: Node, name: string) => node.getChildByName(name)!;

function text(node: Node, value: string | number, width?: number, align?: HorizontalTextAlignment) {
  const label = node.getComponent(Label)!;
  label.string = plainText(value);
  if (width) {
    sizeOf(node).setContentSize(width, sizeOf(node).height);
    label.overflow = Label.Overflow.SHRINK;
    label.enableWrapText = false;
  }
  if (align !== undefined) label.horizontalAlign = align;
  return label;
}

function labelAt(parent: Node, name: string, left: number, bottom: number, width: number, height: number, font: number, color: Color) {
  const label = uiLabel(parent, name, "", 0, 0, width, height, font, color);
  place(label.node, left, bottom);
  label.enableWrapText = false;
  return label;
}

function gray(node: Node, value: boolean) {
  const sprite = node.getComponent(Sprite);
  if (sprite) sprite.grayscale = value;
}

function percent(node: Node, numerator: number, denominator: number) {
  const sprite = node.getComponent(Sprite);
  if (sprite) sprite.fillRange = denominator > 0 ? Math.min(1, numerator / denominator) : 0;
}

function optionalImage(path: string) {
  return hasFile(path) ? spriteFrame(path) : Promise.resolve(null);
}

function raw(node: Node, frame: SpriteFrame | null) {
  if (frame) setRawSprite(node, frame);
  else {
    const sprite = node.getComponent(Sprite);
    if (sprite) sprite.spriteFrame = null;
  }
}

function itemImage(node: Node, art: InventoryArt) {
  let current = -1;
  return (bid: number) => {
    if (current === bid) return;
    current = bid;
    raw(node, null);
    if (bid) void optionalImage(itemIcon(art.items, bid)).then(frame => {
      if (node.isValid && current === bid) raw(node, frame);
    }, () => {});
  };
}

async function shell(parent: Node, layout: string, close: () => void) {
  const built = await buildLayout(await loadInventoryLayout(layout), parent, { panelImages: true });
  built.root.name = layout.split("/").pop()!;
  built.root.active = false;
  built.root.setPosition(-W / 2, -H / 2);
  blockInput(built.root, W, H);
  touch((built.byName.get("btn_close") ?? built.byName.get("close_btn"))!, close);
  return built;
}

function rewardAllowed(art: InventoryArt, bid: number) {
  return growthRewardAllowed(art.items[bid]?.[4] ?? 0, art.art.items[bid]?.[3] ?? 0);
}

function rewardLine(view: Node, art: InventoryArt, scale: number, gap = 10, inset = 0) {
  const scroll = uiScroll(view, "x");
  const cells: { root: Node; show: (slot?: { base_id: number; quantity: number }) => void }[] = [];
  const building = new Set<number>();
  let rewards: readonly GrowthReward[] = NO_REWARDS;
  let dim = false;
  const side = art.cell.size![0] * scale, pitch = side + gap;
  const paintCell = (index: number) => {
    const cell = cells[index];
    if (!cell) return;
    const item = rewards[index];
    cell.root.active = !!item;
    if (!item) return;
    const [bid, quantity] = item;
    cell.show(rewardAllowed(art, bid) && hasFile(itemIcon(art.items, bid)) ? { base_id: bid, quantity } : undefined);
    cell.root.getComponentsInChildren(Sprite).forEach(sprite => { sprite.grayscale = dim; });
  };
  return (next: readonly GrowthReward[], locked = false) => {
    if (rewards === next && dim === locked) return;
    const changed = rewards !== next;
    rewards = next;
    dim = locked;
    if (changed) {
      scroll.resize(2 * inset + Math.max(0, rewards.length * pitch - gap));
      scroll.scrollTo(0);
    }
    cells.forEach((_cell, index) => paintCell(index));
    rewards.forEach((_item, index) => {
      if (cells[index] || building.has(index)) return;
      building.add(index);
      void buildGoodsCell(scroll.content, art, scale).then(cell => {
        if (!scroll.content.isValid) { cell.root.destroy(); return; }
        cells[index] = cell;
        cell.root.setPosition(inset + index * pitch, -(sizeOf(view).height + side) / 2);
        paintCell(index);
      }).catch(error => console.warn("growth rewards:", error)).finally(() => building.delete(index));
    });
  };
}

function singleReward(parent: Node, name: string, art: InventoryArt, left: number, bottom: number, scale = .8) {
  const side = art.cell.size![0] * scale;
  const slot = uiNode(parent, name, 0, 0, side, side);
  place(slot, left, bottom);
  const put = rewardLine(slot, art, scale, 0);
  let previous: readonly GrowthReward[] | undefined;
  return (rewards: readonly GrowthReward[]) => {
    if (rewards === previous) return;
    previous = rewards;
    put(rewards.slice(0, 1));
  };
}

async function rowList<Row>(viewport: Node, layout: string, bind: (row: Built, moved: () => number) => Promise<PutRow<Row>> | PutRow<Row>,
  { gap = 0, columns = 1, width, left }: { gap?: number; columns?: number; width?: number; left?: number } = {}) {
  const tree = await loadInventoryLayout(layout);
  const [cellWidth, cellHeight] = tree.size!;
  const view = sizeOf(viewport);
  const stride = cellHeight + gap, pitch = width ?? cellWidth;
  const inset = left ?? Math.max(0, (view.width - columns * pitch) / 2);
  const scroll = uiScroll(viewport);
  let rows: readonly Row[] = [], busy = false;
  const pool = await Promise.all(Array.from({ length: (Math.ceil(view.height / stride) + 1) * columns }, async () => {
    const row = await buildLayout(tree, scroll.content, { panelImages: true });
    row.root.active = false;
    return { root: row.root, put: await bind(row, scroll.moved) };
  }));
  const draw = () => {
    const start = Math.floor(scroll.offset() / stride) * columns;
    pool.forEach(({ root, put }, index) => {
      const rowIndex = start + index;
      const data = rows[rowIndex];
      root.active = !!data;
      if (!data) return;
      root.setPosition(inset + rowIndex % columns * pitch, -Math.floor(rowIndex / columns) * stride - cellHeight);
      put(data, busy);
    });
  };
  scroll.content.on(Node.EventType.TRANSFORM_CHANGED, draw);
  viewport.on(Node.EventType.MOUSE_WHEEL, (event: EventMouse) => scroll.scrollTo(scroll.offset() - event.getScrollY()));
  return (next: readonly Row[], locked: boolean, reset: boolean) => {
    rows = next;
    busy = locked;
    scroll.resize(Math.ceil(rows.length / columns) * stride);
    if (reset) scroll.scrollTo(0);
    draw();
  };
}

function claimControls(row: Built, names: [take: string, taken: string, go?: string], moved: () => number,
  claim: () => void, shortcut?: () => void) {
  const take = get(row, names[0]), taken = get(row, names[1]), go = names[2] && get(row, names[2]);
  let enabled = false;
  touch(take, () => { if (enabled && moved() < 14) claim(); });
  if (go && shortcut) touch(go, () => { if (moved() < 14) shortcut(); });
  return (status: GrowthRewardStatus, busy: boolean) => {
    enabled = status === 1 && !busy;
    take.active = status === 1 || (status === 0 && !go);
    gray(take, !enabled);
    taken.active = status === 2;
    if (go) go.active = status === 0;
  };
}

function taskCell(skin: GrowthEntry["skin"], row: Built, art: InventoryArt, moved: () => number, actions: GrowthActions): PutRow<GrowthTask> {
  const main = get(row, "main_container");
  const title = get(row, { legacy: "title_txt", diary: "title_name", secret: "name", order: "big_title" }[skin]);
  const progress = get(row, { legacy: "textGet", diary: "cur_gold", secret: "tesk_num", order: "small_title" }[skin]);
  const putItems = skin === "secret" ? singleReward(main, "task_rewards", art, 106, 131)
    : skin === "order" ? singleReward(main, "task_rewards", art, 59, 70)
    : rewardLine(get(row, skin === "legacy" ? "goods_con" : "good_cons"), art, .7);
  let task: GrowthTask;
  const control = claimControls(row,
    ["btn_get", { legacy: "has_bg", diary: "has_spr", secret: "finish_spr", order: "spr_get" }[skin], "btn_goto"],
    moved, () => actions.claimTask(task.id), () => actions.shortcut(task));
  return (value, busy) => {
    task = value;
    row.root.name = `growth_task_${task.id}`;
    const progressText = `${task.value}/${task.target}`;
    if (skin === "order") {
      const prefix = get(row, "big_title_head");
      text(prefix, task.category === 1 ? "【每日】" : task.category === 2 ? "【每周】" : "【周期】", 90);
      text(title, task.title || task.desc, 331, LEFT);
      text(progress, `${task.desc} (${progressText})`, 410, LEFT);
    } else {
      text(title, task.desc, skin === "secret" ? 192 : 420, skin === "secret" ? undefined : LEFT);
      text(progress, skin === "secret" ? `(${progressText})` : progressText, skin === "secret" ? 124 : 134);
    }
    putItems(task.rewards);
    control(task.status, busy);
  };
}

async function legacy(parent: Node, art: InventoryArt, tables: GrowthTables, theme: number, actions: GrowthActions): Promise<Surface> {
  const built = await shell(parent, "action/action_seven_goal_window", actions.close);
  const from = (name: string) => optionalImage(`ui/seven_goals/${theme}/${name}.webp`);
  const [background, unchecked, checked, finish, header] = await Promise.all([
    from("action_seven_goal_bg1"), from("seven_goals_1_1"), from("seven_goals_1_2"), from("seven_goals_1_3"), from("seven_goals_1_4"),
  ]);
  raw(get(built, "Image_bg"), background);
  raw(get(built, "finish_round"), finish);
  raw(get(built, "day_title"), header);
  get(built, "day_title").setScale(8, 1);
  text(get(built, "Text_1"), "已领取", 75);
  [1, 2, 3, 4].forEach(index => { get(built, `box_${index}`).active = false; });
  const names = ["成长目标", "等级奖励", "累计充值"];
  const tabs = names.map((name, index) => {
    const tab = get(built, `btnSelect_${index + 1}`);
    text(child(tab, "title"), name, 125);
    touch(tab, () => index === 0 ? actions.tab("tasks") : actions.detail(index === 1 ? "levels" : "charge"));
    child(tab, "select").active = index === 0;
    child(tab, "redpoint").active = false;
    return tab;
  });
  get(built, "btnSelect_4").active = false;
  const days = Array.from({ length: 7 }, (_, index) => {
    const day = index + 1, button = get(built, `reward_${day}`);
    const image = child(button, "rewardImage"), item = child(button, "rewardItem");
    const bid = tables.badges[theme]?.[index];
    if (bid && rewardAllowed(art, bid)) itemImage(item, art)(bid);
    item.setScale(.8, .8);
    touch(button, () => actions.day(day));
    return { button, image, item, day };
  });
  const draw = await rowList<GrowthTask>(get(built, "goods_walfare"), "action/action_seven_goal_item",
    (row, moved) => taskCell("legacy", row, art, moved, actions), { gap: 5 });
  return { root: built.root,
    clock: remaining => { text(get(built, "sevenGoalTime"), remaining, 140, LEFT); },
    paint(model, reset) {
      const { state, period, day, busy } = model;
      const tasks = growthTasks(state, period), goals = tasks.filter(task => !task.charge);
      const taken = goals.filter(task => task.status === 2).length;
      text(get(built, "successNum"), taken, 52);
      percent(get(built, "bar"), taken, goals.length);
      days.forEach(({ button, image, item, day: key }) => {
        raw(image, day === key ? checked : unchecked);
        gray(image, key > state.day);
        gray(item, key > state.day);
        child(button, "redpoint").active = goals.some(task => task.day === key && task.status === 1);
      });
      child(tabs[1], "redpoint").active = period?.levels.some(row => growthLevelStatus(state, row) === 1) ?? false;
      child(tabs[2], "redpoint").active = tasks.some(task => task.charge && task.status === 1);
      draw(goals.filter(task => !task.day || task.day === day), busy, reset);
    },
  };
}

async function sevenPanel(parent: Node, art: InventoryArt, tables: GrowthTables, secret: boolean, actions: GrowthActions): Promise<Surface> {
  const built = await shell(parent, SEVEN + (secret ? "secret_window" : "adventure_windown"), actions.close);
  const banner = (index: number) => optionalImage(`ui/seven_goals/banner/seven_goals_banner_${index}.webp`);
  const summary = get(built, secret ? "charge_image" : "total_layer");
  const take = child(summary, secret ? "btn_get" : "total_get"), taken = child(summary, secret ? "has_spr" : "total_has");
  const go = child(summary, secret ? "btn_goto" : "total_goto");
  const more = get(built, secret ? "btn_more_charge" : "total_more");
  const putCharge = rewardLine(child(summary, secret ? "good_cons" : "total_cons"), art, .7, 10);
  const expIcon = secret ? itemImage(get(built, "icon_sprite"), art) : undefined;
  const prev = secret ? undefined : rewardLine(get(built, "good_next"), art, .6, 30);
  const chargeTitle = secret ? labelAt(summary, "charge_goal", 122, 118, 197, 28, 22, get(built, "Text_19").getComponent(Label)!.color)
    : get(built, "total_name_charge").getComponent(Label)!;
  const levelLabel = secret ? undefined : labelAt(get(built, "Sprite_8"), "level", 52, 72, 68, 48, 38,
    get(built, "Text_6_0").getComponent(Label)!.color);
  const labelMore = get(built, "btn_more");
  touch(labelMore, () => actions.detail("levels"));
  touch(more, () => actions.detail("charge"));
  go.active = false;
  touch(get(built, "btn_tips"), () => actions.notice(secret ? tables.secretTip : tables.diaryTip));
  let charge: GrowthTask | undefined;
  touch(take, () => { if (charge?.status === 1) actions.claimTask(charge.id); });
  if (secret) {
    const [chargeArt, roleArt] = await Promise.all([banner(3), banner(4)]);
    raw(get(built, "charge_spr"), chargeArt);
    raw(get(built, "role_spr"), roleArt);
    text(get(built, "Text_19_0"), "今日进度", 110, LEFT);
  } else {
    raw(get(built, "title_banner"), await banner(1));
    text(child(labelMore, "Text_5"), "等级奖励", 105);
    text(child(more, "Text_4"), "查看更多", 118);
  }
  const skin = secret ? "secret" : "diary";
  const draw = await rowList<GrowthTask>(get(built, secret ? "tesk_panel" : "good_cons"), SEVEN + (secret ? "secret_item" : "adventure_item"),
    (row, moved) => taskCell(skin, row, art, moved, actions), secret ? { columns: 3, width: 210, left: -3, gap: 22 } : { gap: 5 });
  return { root: built.root,
    clock: remaining => { text(get(built, "time_text"), remaining, 165, LEFT); },
    paint({ state, period, busy }, reset) {
      const tasks = growthTasks(state, period);
      const next = period?.levels.find(row => !growthLevelReached(state, row));
      draw(tasks.filter(task => !task.charge), busy, reset);
      charge = tasks.find(task => task.charge && task.status !== 2) ?? tasks.find(task => task.charge);
      chargeTitle.string = charge ? `${charge.desc} (${charge.value}/${charge.target})` : "";
      text(chargeTitle.node, chargeTitle.string, 218, LEFT);
      take.active = charge?.status === 1;
      taken.active = charge?.status === 2;
      gray(take, busy);
      putCharge(charge?.rewards ?? NO_REWARDS);
      if (secret) {
        const today = tasks.filter(task => task.day === state.day);
        const completed = today.filter(task => task.status !== 0).length;
        percent(get(built, "bar"), completed, today.length);
        text(get(built, "bar_num"), `${completed}/${today.length}`, 125);
        text(get(built, "icon_num"), state.exp, 80, LEFT);
        expIcon?.(period?.expItem ?? 0);
        child(labelMore, "red_point").active = period?.levels.some(row => growthLevelStatus(state, row) === 1) ?? false;
      } else {
        levelLabel!.string = String(state.level);
        text(get(built, "bar_num"), next ? `${state.exp}/${next.exp}` : state.exp, 180);
        percent(get(built, "bar"), state.exp, next?.exp ?? state.exp);
        prev?.(next?.free ?? NO_REWARDS);
      }
    },
  };
}

type LevelRow = { level: GrowthLevel; status: GrowthRewardStatus; premium: boolean };

async function orderPanel(parent: Node, art: InventoryArt, actions: GrowthActions): Promise<Surface> {
  const built = await shell(parent, `${ORDER}/neworderaction_window`, actions.close);
  const viewport = get(built, "goods_item");
  const [taskLayout, background, titleArt, levelArt] = await Promise.all([
    loadInventoryLayout(`${ORDER}/task_panel`), optionalImage("bg/bigbg_99.webp"),
    atlasFrame(ORDER_ATLAS, "neworderaction_1.png").catch(() => null),
    atlasFrame(PLANE_ATLAS, "planesafkaction_11.png").catch(() => null),
  ]);
  raw(get(built, "background"), background);
  raw(get(built, "icon_img"), titleArt);
  const taskPane = await buildLayout(taskLayout, viewport, { panelImages: true });
  place(taskPane.root, 0, 0);
  const card = get(built, "btn_open_lock");
  touch(card, () => actions.detail("card"));
  touch(get(built, "btn_rule"), () => actions.notice("完成每日、每周和周期任务累积战令经验；达到等级可领取奖励。"));
  text(get(built, "medal_title"), "战令经验：", 128, RIGHT);
  text(get(built, "time_title"), "重置时间：", 128, RIGHT);
  text(get(built, "Text_33"), "完成任务提升战令等级，领取对应等级奖励", 545);
  get(built, "Text_4").active = get(built, "task_time_text").active = false;
  const tabs = (["levels", "daily", "weekly"] as const).map((key, index) => {
    const tab = get(built, `tab_${index + 1}`);
    text(child(tab, "name"), ["奖励", "每日任务", "每周/周期"][index], 155);
    touch(tab, () => actions.tab(key));
    return { key, tab };
  });
  const tasks = await rowList<GrowthTask>(get(taskPane, "task_item"), `${ORDER}/task_item`,
    (row, moved) => taskCell("order", row, art, moved, actions));
  const levels = await rowList<LevelRow>(viewport, `${ORDER}/neworderaction_reward_item`, (row, moved) => {
    const main = get(row, "main_container");
    const putFree = singleReward(main, "free_reward", art, 170, 69.5);
    const putPremium = rewardLine(get(row, "goods_item"), art, .8, 2, 10);
    const levelBadge = uiNode(main, "level_badge", 0, 0, 71, 37);
    place(levelBadge, 50, 38.8);
    if (levelArt) {
      const sprite = levelBadge.addComponent(Sprite);
      sprite.sizeMode = Sprite.SizeMode.CUSTOM;
      sprite.spriteFrame = levelArt;
    }
    const label = labelAt(levelBadge, "level", 35.5, 18.5, 66, 26, 20, Color.WHITE);
    const button = get(row, "btn_get");
    let level = 0;
    const control = claimControls(row, ["btn_get", "finish_img"], moved, () => actions.claimLevel(level));
    return (value, busy) => {
      level = value.level.level;
      row.root.name = `growth_level_${level}`;
      label.string = String(level);
      putFree(value.level.free);
      putPremium(value.level.premium, !value.premium);
      text(child(button, "name"), value.status === 0 ? `${level}级解锁` : "领取", 137);
      control(value.status, busy);
    };
  });
  return { root: built.root,
    clock: remaining => { text(get(built, "time_text"), remaining, 154); },
    paint({ state, period, tab, busy }, reset) {
      tabs.forEach(({ key, tab: button }) => { child(button, "select").active = key === tab; });
      text(get(built, "medal_num"), `${state.exp} · ${state.level}级`, 150);
      text(child(card, "name"), state.premium ? "进阶奖励" : "进阶赠礼", 192);
      gray(get(built, "icon_img"), !state.premium);
      taskPane.root.active = tab !== "levels";
      tasks(tab === "levels" ? [] : growthTasks(state, period).filter(row => tab === "daily" ? row.category === 1 : row.category > 1), busy, reset);
      levels(tab !== "levels" ? [] : (period?.levels ?? NO_LEVELS).map(level => ({ level, status: growthLevelStatus(state, level), premium: state.premium })), busy, reset);
    },
  };
}

interface DetailRow { id: number; title: string; progress: string; rewards: GrowthReward[]; status: GrowthRewardStatus; charge: boolean }

async function goalDetail(parent: Node, art: InventoryArt, actions: GrowthActions): Promise<Detail> {
  const built = await shell(parent, SEVEN + "adventure_lev_reward", actions.back);
  const draw = await rowList<DetailRow>(get(built, "good_cons"), SEVEN + "adventure_lev_reward_item", (row, moved) => {
    const put = rewardLine(get(row, "good_cons"), art, .73);
    let value: DetailRow;
    const control = claimControls(row, ["btn_get", "has_spr"], moved,
      () => value.charge ? actions.claimTask(value.id) : actions.claimLevel(value.id));
    return (next, busy) => {
      value = next;
      row.root.name = `growth_${value.charge ? "charge" : "level"}_${value.id}`;
      text(get(row, "title_name"), value.title, 400, LEFT);
      const progress = get(row, "num_txt");
      progress.active = true;
      text(progress, value.progress, 148, RIGHT);
      put(value.rewards);
      control(value.status, busy);
    };
  }, { gap: 5 });
  return { root: built.root,
    paint({ state, period, busy }, detail, reset) {
      const charge = detail === "charge";
      text(child(get(built, "main_container"), "Text_1"), charge ? "累计充值" : "等级奖励", 245);
      const rows = charge ? growthTasks(state, period).filter(row => row.charge).map(row => ({
        id: row.id, title: row.desc, progress: `${row.value}/${row.target}`, rewards: row.rewards, status: row.status, charge,
      })) : (period?.levels ?? NO_LEVELS).map(row => ({
        id: row.level, title: `等级 ${row.level}`, progress: `${state.exp}/${row.exp}`, rewards: row.free,
        status: growthLevelStatus(state, row), charge,
      }));
      draw(rows, busy, reset);
    },
  };
}

async function cardDetail(parent: Node, art: InventoryArt, actions: GrowthActions): Promise<Detail> {
  const built = await shell(parent, `${ORDER}/neworderaction_untie_reward_window`, actions.back);
  raw(get(built, "Sprite_1"), await optionalImage("ui/neworderaction/neworderaction_banner_1.webp"));
  const gifts = rewardLine(get(built, "goods_1"), art, .7, 3), premium = rewardLine(get(built, "goods_2"), art, .7, 3);
  const button = get(built, "btn_change");
  let ready = false;
  touch(button, () => { if (ready) actions.claimPremium(); });
  text(get(built, "Text_3"), "进阶赠礼", 240);
  text(get(built, "Text_3_0"), "进阶卡赠礼", 240);
  text(get(built, "Text_3_1"), "未领取的进阶等级奖励", 300);
  return { root: built.root,
    paint({ state, period, busy }) {
      const levels = period?.levels ?? NO_LEVELS;
      const earned = levels.filter(row => row.level <= state.level && !state.rewards.get(row.level)?.premium);
      ready = !busy && growthPremiumReady(state, levels);
      gifts(period?.card ?? NO_REWARDS);
      premium(earned.flatMap(row => row.premium));
      text(child(button, "Text_6"), !state.premium ? "尚未激活" : growthPremiumReady(state, levels) ? "领取进阶奖励" : "暂无可领取", 156);
      gray(button, !ready);
    },
  };
}

export async function buildGrowthActivityView(parent: Node, actions: GrowthActions) {
  const [tables, art] = await Promise.all([loadJson<GrowthTables>(GROWTH_ACTIVITY_TABLE), loadInventoryArt()]);
  const root = uiNode(parent, "growth_activity", 0, 0, W, H);
  root.active = false;
  const skins = new Map<string, Promise<Surface>>();
  const panels = new Map<string, Promise<Detail>>();
  let showing: Surface | undefined, overlay: Detail | undefined;
  function cached<T>(cache: Map<string, Promise<T>>, key: string, build: () => Promise<T>) {
    const existing = cache.get(key);
    if (existing) return existing;
    const result = build().catch(error => { cache.delete(key); throw error; });
    cache.set(key, result);
    return result;
  }
  const back = () => { if (overlay) overlay.root.active = false; overlay = undefined; };
  return { root, tables, back,
    surface(entry: GrowthEntry) {
      return cached(skins, entry.skin === "legacy" ? `legacy_${entry.theme}` : entry.skin, () => {
        if (entry.skin === "legacy") return legacy(root, art, tables, entry.theme!, actions);
        if (entry.skin === "order") return orderPanel(root, art, actions);
        return sevenPanel(root, art, tables, entry.skin === "secret", actions);
      });
    },
    detail(detail: GrowthDetail) {
      return detail === "card" ? cached(panels, "card", () => cardDetail(root, art, actions))
        : cached(panels, "goal", () => goalDetail(root, art, actions));
    },
    show(surface: Surface) {
      if (showing) showing.root.active = false;
      showing = surface;
      root.active = surface.root.active = true;
    },
    showDetail(detail: Detail) {
      back();
      overlay = detail;
      detail.root.setSiblingIndex(root.children.length - 1);
      detail.root.active = true;
    },
    hide() {
      back();
      if (showing) showing.root.active = false;
      showing = undefined;
      root.active = false;
    },
  };
}

import { Color, Graphics, Label, Node, Sprite, UIOpacity } from "cc";
import { STONE_DIFFICULTY, STONE_KINDS } from "./dungeondata";
import { EXPEDITION_FLOORS, EXPEDITION_MODES, EXPEDITION_POINTS, STONE_FREE, stoneAttempts, stoneGate } from "./dungeonrules";
import type { DungeonReward, readExpeditionState, readStoneState } from "./dungeonrules";
import { H, W } from "./design";
import { INK, uiButton, uiItem, uiLabel, uiNode, WHITE } from "./moduleui";
import { blockInput } from "./ui";

export type DungeonSection = "dungeons" | "stone" | "expedition";
export interface DungeonView {
  section: DungeonSection;
  busy: boolean;
  error: string;
  stone: ReturnType<typeof readStoneState> | undefined;
  kind: number;
  stage: number;
  role: { lev: number; power: number; vipLev: number };
  gold: number;
  expedition: ReturnType<typeof readExpeditionState> | undefined;
  floorRewards: DungeonReward[];
  availableHeroes: number;
  expeditionPower: number;
}

interface DungeonActions {
  back(): void;
  enter(section: DungeonSection): void;
  retry(): void;
  stoneKind(index: number): void;
  stoneStage(index: number): void;
  stoneRun(sweep: boolean): void;
  expeditionMode(mode: number): void;
  expeditionFight(): void;
  expeditionBox(id: number): void;
}

export type ItemNames = Record<string, [string, ...number[]]>;
const title = { dungeons: "历练", stone: "材料副本", expedition: "英雄远征" };
const BROWN = new Color(102, 57, 35);
const MUTED = new Color(126, 87, 60);
const READY = new Color(47, 115, 54);
const PAPER = new Color(251, 232, 196);
const PANEL = new Color(236, 207, 161);
const DISABLED = new Color(162, 140, 116);

export function describeLoot(rewards: readonly DungeonReward[], items: ItemNames): string {
  return rewards.map(([id, n]) => `${items[id]?.[0] ?? `道具 ${id}`} × ${n.toLocaleString("zh-CN")}`).join("  ·  ");
}

function panel(parent: Node, name: string, w: number, h: number, y: number) {
  const root = uiNode(parent, name, -W / 2, -H / 2, W, H);
  root.active = false;
  blockInput(root, W, H);
  const shade = root.getChildByName("block")!.addComponent(Graphics);
  shade.fillColor = new Color(25, 15, 10, 213);
  shade.rect(-W * 1.5, -H * 1.5, W * 3, H * 3);
  shade.fill();
  const body = uiNode(root, "panel", W / 2, H / 2 + y, w, h);
  box(body, w, h, BROWN, 20);
  const paper = uiNode(body, "paper", 0, -4, w - 12, h - 20);
  box(paper, w - 12, h - 20, PAPER, 15);
  return { root, body };
}

function box(node: Node, w: number, h: number, color: Color, radius: number) {
  const g = node.addComponent(Graphics);
  g.fillColor = color;
  g.roundRect(-w / 2, -h / 2, w, h, radius);
  g.fill();
}

function panelTitle(parent: Node, y: number, width: number, size: number) {
  const bar = uiNode(parent, "title_bar", 0, y, width, 64);
  box(bar, width, 64, BROWN, 9);
  const heading = uiLabel(bar, "title", "", 0, 0, width - 30, 50, size, WHITE);
  heading.isBold = true;
  return heading;
}

async function control(parent: Node, name: string, text: string, x: number, y: number,
  width: number, height: number, action: () => void) {
  let enabled = true;
  const node = await uiButton(parent, name, text, x, y, width, height, () => { if (enabled) action(); });
  const sprite = node.getComponent(Sprite)!;
  const label = node.getChildByName("label")!.getComponent(Label)!;
  const opacity = node.addComponent(UIOpacity);
  return {
    node,
    set(labelText: string, canTap = true, selected = false) {
      enabled = canTap;
      label.string = labelText;
      sprite.color = selected ? new Color(162, 200, 188) : canTap ? Color.WHITE : DISABLED;
      opacity.opacity = canTap || selected ? 255 : 230;
    },
  };
}

export async function buildDungeonPage(parent: Node, items: ItemNames, actions: DungeonActions) {
  const { root, body } = panel(parent, "daily_dungeons", 672, 974, 0);
  try {
    const heading = panelTitle(body, 450, 652, 36);
    const status = uiLabel(body, "load_status", "", 0, 20, 560, 96, 26, INK);
    const pages = {
      dungeons: uiNode(body, "dungeon_entries", 0, 0, 640, 800),
      stone: uiNode(body, "stone_dungeons", 0, 0, 640, 800),
      expedition: uiNode(body, "hero_expedition", 0, 0, 640, 800),
    };
    const [back, retry, , stone, expedition] = await Promise.all([
      control(body, "back", "返回", 0, -417, 176, 60, actions.back),
      control(body, "retry", "重试", 0, -72, 176, 60, actions.retry),
      buildDungeonEntries(pages.dungeons, actions.enter),
      buildStonePage(pages.stone, items, actions),
      buildExpeditionPage(pages.expedition, items, actions),
    ]);
    return {
      root,
      show(on: boolean) { root.active = on; },
      render(view: DungeonView) {
        heading.string = title[view.section];
        const waiting = view.section === "stone" && !view.stone || view.section === "expedition" && !view.expedition;
        status.node.active = waiting;
        status.string = view.error || "正在读取副本进度…";
        retry.node.active = waiting && !!view.error;
        back.set("返回", !view.busy);
        for (const [section, page] of Object.entries(pages)) page.active = section === view.section && !waiting;
        if (view.section === "stone" && view.stone) stone(view, view.stone);
        if (view.section === "expedition" && view.expedition) expedition(view, view.expedition);
      },
    };
  } catch (error) {
    root.destroy();
    throw error;
  }
}

async function buildDungeonEntries(parent: Node, enter: DungeonActions["enter"]) {
  const entries = [
    { section: "stone", y: 215, item: 10001, text: "培养材料 · 每类每日 2 次免费" },
    { section: "expedition", y: -15, item: 25, text: "15 关守卫 · 战斗间继承血量" },
  ] as const;
  await Promise.all(entries.map(async entry => {
    const tile = uiNode(parent, entry.section, 0, entry.y, 590, 194);
    box(tile, 590, 194, PANEL, 15);
    uiLabel(tile, "name", title[entry.section], -18, 47, 332, 48, 32).isBold = true;
    uiLabel(tile, "rules", entry.text, -18, -4, 332, 44, 23, MUTED);
    await Promise.all([
      uiItem(tile, entry.item, 1, -219, 15, .76).catch(() => null),
      control(tile, "enter", "进入", 204, -41, 132, 62, () => enter(entry.section)),
    ]);
  }));
}

async function buildStonePage(parent: Node, items: ItemNames, actions: DungeonActions) {
  const attempts = uiLabel(parent, "attempts", "", 0, 282, 580, 48, 27);
  const limit = uiLabel(parent, "limits", "", 0, 237, 590, 44, 21, MUTED);
  const detail = uiNode(parent, "stage_detail", 0, -102, 590, 166);
  box(detail, 590, 166, PANEL, 14);
  const stageTitle = uiLabel(detail, "selected_stage", "", 0, 52, 548, 36, 29);
  stageTitle.isBold = true;
  const gate = uiLabel(detail, "stage_gate", "", 0, 8, 548, 42, 23);
  const rewards = uiLabel(detail, "rewards", "", 0, -45, 548, 46, 22, BROWN);
  uiLabel(parent, "formation_hint", "挑战使用主线阵容", 0, -328, 550, 40, 22, MUTED);
  const [kinds, stages, fight, sweep] = await Promise.all([
    Promise.all(STONE_KINDS.map((kind, i) =>
      control(parent, `stone_kind_${kind.id}`, "", (i - 2) * 122, 353, 116, 61, () => actions.stoneKind(i)))),
    Promise.all(STONE_DIFFICULTY.map((name, i) =>
      control(parent, `stone_stage_${i + 1}`, name, (i % 3 - 1) * 198, 174 - Math.floor(i / 3) * 64, 184, 55,
        () => actions.stoneStage(i)))),
    control(parent, "challenge", "挑战", -143, -260, 250, 68, () => actions.stoneRun(false)),
    control(parent, "sweep", "扫荡", 143, -260, 250, 68, () => actions.stoneRun(true)),
  ]);
  return (view: DungeonView, state: NonNullable<DungeonView["stone"]>) => {
    const kind = STONE_KINDS[view.kind];
    const row = kind.stages[view.stage];
    const used = state.used.get(kind.id) ?? 0;
    const count = stoneAttempts(kind.id, used, view.role.vipLev);
    const unlocked = stoneGate(kind, row, view.role.lev, view.role.power, state.cleared);
    const cleared = state.cleared.has(row[0]);
    attempts.string = `免费 ${count.free}/${STONE_FREE}    今日剩余 ${count.remaining} 次`;
    limit.string = count.free > 0 ? "挑战与扫荡共用次数 · 游戏时间 05:00 重置"
      : count.remaining === 0 ? (count.nextVIP === undefined ? "今日次数已用完" : `下次购买需要 VIP ${count.nextVIP}`)
      : `下次消耗 ${count.cost} 钻石 · 持有 ${view.gold.toLocaleString("zh-CN")}`;
    kinds.forEach((c, i) => c.set(STONE_KINDS[i].name, !view.busy, i === view.kind));
    stages.forEach((c, i) => c.set(`${STONE_DIFFICULTY[i]}${state.cleared.has(kind.stages[i][0]) ? " · 已通关" : ""}`,
      !view.busy, i === view.stage));
    stageTitle.string = `${kind.name} · ${STONE_DIFFICULTY[view.stage]}`;
    gate.string = unlocked || (cleared ? "已通关，可扫荡" : "通关后解锁扫荡");
    gate.color = unlocked ? BROWN : READY;
    if (unlocked === "战力不足") gate.string = `需要战力 ${row[3].toLocaleString("zh-CN")}`;
    rewards.string = describeLoot(row[4], items);
    const canRun = !view.busy && !unlocked && count.remaining > 0 && view.gold >= count.cost;
    fight.set(view.busy ? "处理中…" : "挑战", canRun);
    sweep.set("扫荡", canRun && cleared);
  };
}

async function buildExpeditionPage(parent: Node, items: ItemNames, actions: DungeonActions) {
  const progress = uiLabel(parent, "progress", "", 0, 348, 580, 46, 28);
  const summary = uiLabel(parent, "summary", "", 0, 292, 592, 74, 22, MUTED);
  const choose = uiNode(parent, "difficulty_choice", 0, 0, 620, 510);
  const route = uiNode(parent, "expedition_route", 0, 0, 620, 520);
  const loot = uiLabel(route, "expedition_loot", "", 0, -120, 590, 74, 22, BROWN);
  const total = uiLabel(route, "expedition_total", "", 0, -188, 590, 58, 22, MUTED);
  const [modes, points, fight] = await Promise.all([
    Promise.all(EXPEDITION_MODES.map((mode, i) => {
      const y = 166 - i * 120;
      const status = uiLabel(choose, `mode_requirements_${mode.id}`, "", 91, y, 354, 58, 23, MUTED);
      return control(choose, `mode_${mode.id}`, mode.name, -196, y, 188, 66,
        () => actions.expeditionMode(mode.id)).then(button => ({ button, status }));
    })),
    Promise.all(EXPEDITION_POINTS.map(point => control(route, `point_${point.id}`, "",
      (point.id - point.group * 4 - 2.5) * 149, 215 - point.group * 62, 138, 54,
      () => point.floor ? actions.expeditionFight() : actions.expeditionBox(point.id)))),
    control(route, "form_team", "布阵挑战", 0, -290, 262, 69, actions.expeditionFight),
  ]);
  return (view: DungeonView, state: NonNullable<DungeonView["expedition"]>) => {
    choose.active = !state.mode;
    route.active = !!state.mode;
    if (!state.mode) {
      progress.string = "今日可开启 1 轮";
      summary.string = "游戏时间 00:00 重置 · 选定难度后当天无法更换";
      modes.forEach(({ button, status }, i) => {
        const mode = EXPEDITION_MODES[i];
        const missingClear = state.maxMode < mode.id - 1;
        const missingPower = mode.id > 1 && view.expeditionPower < mode.power;
        status.string = missingClear ? `通关${EXPEDITION_MODES[i - 1].name}后开启`
          : missingPower ? `最强 5 名英雄战力需达 ${mode.power.toLocaleString("zh-CN")}` : "可选择";
        button.set(mode.name, !view.busy && !missingClear && !missingPower);
      });
      return;
    }
    const mode = EXPEDITION_MODES.find(row => row.id === state.mode);
    const done = state.cleared === EXPEDITION_FLOORS;
    const canFight = !view.busy && !done && view.availableHeroes > 0;
    progress.string = `${mode?.name ?? ""} · 已通关 ${state.cleared}/${EXPEDITION_FLOORS}`;
    summary.string = `剩余 ${EXPEDITION_FLOORS - state.cleared} 关 · 可出战英雄 ${view.availableHeroes} · 00:00 重置`;
    EXPEDITION_POINTS.forEach((point, i) => {
      if (point.floor) {
        const now = point.id === state.guard;
        const name = `第 ${point.floor} 关`;
        points[i].set(point.id < state.guard ? `${name} 已过` : name, now && canFight, now);
      } else {
        const taken = state.taken.has(point.id);
        const ready = point.id < state.guard && !taken;
        points[i].set(taken ? "已领宝箱" : ready ? "领取宝箱" : "宝箱", ready && !view.busy);
      }
    });
    loot.string = view.floorRewards.length ? `本关奖励\n${describeLoot(view.floorRewards, items)}` : "";
    total.string = state.rewards.length ? `今日已获  ${describeLoot(state.rewards, items)}` : "今日尚未获得奖励";
    fight.set(done ? "今日已通关" : view.availableHeroes > 0 ? "布阵挑战" : "无可出战英雄", canFight);
  };
}

export async function buildDungeonNotice(parent: Node) {
  const { root, body } = panel(parent, "dungeon_notice", 600, 400, 0);
  const heading = panelTitle(body, 164, 580, 32);
  const details = uiLabel(body, "details", "", 0, 10, 520, 172, 26);
  let resolve: ((yes: boolean) => void) | undefined;
  function close(yes = false) {
    root.active = false;
    resolve?.(yes);
    resolve = undefined;
  }
  root.once(Node.EventType.NODE_DESTROYED, () => resolve?.(false));
  try {
    const [confirm, cancel] = await Promise.all([
      control(body, "confirm", "确定", 120, -126, 184, 60, () => close(true)),
      control(body, "cancel", "取消", -120, -126, 184, 60, () => close()),
    ]);
    return {
      root, close,
      open(titleText: string, detail: string, confirmation = false) {
        close();
        heading.string = titleText;
        details.string = detail;
        cancel.node.active = confirmation;
        confirm.node.setPosition(confirmation ? 120 : 0, -126, 0);
        root.active = true;
        return new Promise<boolean>(done => { resolve = done; });
      },
    };
  } catch (error) {
    root.destroy();
    throw error;
  }
}

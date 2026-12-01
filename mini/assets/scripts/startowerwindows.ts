import { BlockInputEvents, Color, HorizontalTextAlignment, Node, Sprite, UITransform, type EventMouse } from "cc";
import { atlasFrame, loadJson } from "./cdn";
import { STAGE_FLOORS, STAGE_STAMINA } from "./startowermap";
import { buildPlayerHead } from "./mainpage";
import { INK, GREEN, WHITE, uiButton, uiImage, uiItem, uiLabel, uiNode, uiScroll, uiWindow } from "./moduleui";
import type { Msg } from "./shared/proto/codec";
import { buildLayout, type LNode } from "./ui";
import { COMMON_ATLAS, TOWER_ATLAS, towerLayout, towerModel, towerText, type TowerAward, type TowerFloor, type TowerMilestone, type TowerState } from "./startowerpage";

export const towerRows = (rows: unknown) => (rows ?? []) as Msg[];
export const towerAwards = (rows: unknown): TowerAward[] => towerRows(rows).map(row => [Number(row.item_id), Number(row.num)]);
const left = HorizontalTextAlignment.LEFT;

function towerTime(seconds: unknown): string {
  const n = Math.max(0, Number(seconds) || 0);
  return [Math.floor(n / 3600), Math.floor(n / 60) % 60, n % 60].map(part => String(part).padStart(2, "0")).join(":");
}

async function rewardRow(parent: Node, first: TowerAward[], regular: TowerAward[], pitch: number, scale: number, sideBySide = false) {
  const all = [...first, ...regular];
  await Promise.all(all.map(async ([id, count], i) => {
    const item = await uiItem(parent, id, count, i * pitch - (sideBySide ? 0 : (all.length - 1) * pitch / 2), 0, scale);
    if (i < first.length) await uiImage(item, "first_clear", TOWER_ATLAS, "txt_cn_star_tower_5.png", 36, 47, 55, 28);
  }));
}

interface DetailActions { fight(): void; sweep(): void; replays(): void }

export async function buildTowerDetail(parent: Node, actions: DetailActions) {
  const w = await uiWindow(parent, towerLayout("main"));
  w.root.name = "star_tower_detail";
  const get = (name: string) => w.byName.get(name)!;
  const panel = get("main_panel"), top = get("top_panel"), award = get("award_panel");
  panel.addComponent(BlockInputEvents);
  const title = towerText(get("title"), "", 246, 29);
  towerText(award.getChildByName("label")!, "挑战奖励", 130, 24);
  const model = towerModel(top, 0, 235, 0.54);
  const quickest = uiLabel(top, "fastest", "", -165, 421, 263, 35, 23, INK);
  const lowest = uiLabel(top, "lowest_power", "", -165, 385, 263, 35, 23, INK);
  uiLabel(top, "recommended_power_label", "推荐战力：", -233, 57, 124, 36, 24, INK);
  const power = uiLabel(top, "recommended_power", "", -62, 57, 215, 36, 24, GREEN);
  quickest.horizontalAlign = lowest.horizontalAlign = power.horizontalAlign = left;
  const hint = uiLabel(panel, "sweep_hint", "挑战成功可进行扫荡", 198, -383, 235, 37, 22, INK);
  const fight = get("btn1"), sweep = get("btn2"), gem = get("dianmond");
  towerText(sweep, "扫荡 · 1体力", 185, 23);
  towerText(fight, "挑战 · 1体力", 185, 23);
  gem.active = false;
  towerText(get("video_btn").getChildByName("label")!, "通关录像", 100, 22);
  fight.on(Node.EventType.TOUCH_END, actions.fight);
  sweep.on(Node.EventType.TOUCH_END, actions.sweep);
  get("video_btn").on(Node.EventType.TOUCH_END, actions.replays);

  let shown: TowerFloor | undefined;
  let firstWin = false;
  let items: Node | undefined;
  return {
    ...w,
    async render(floor: TowerFloor, first: boolean, state: TowerState) {
      title.string = floor.name;
      power.string = String(floor.power);
      fight.setPosition(first ? 0 : -160, fight.position.y);
      sweep.active = !first;
      hint.node.active = first;
      hint.string = state.stamina < 1 ? "体力不足" : "通关后可扫荡";
      if (shown !== floor) void model(floor.model);
      if (shown === floor && firstWin === first) return;
      shown = floor;
      firstWin = first;
      items?.removeFromParent();
      items?.destroy();
      items = uiNode(award, "preview_items", -223.5, 70, 0, 0);
      await rewardRow(items, first ? floor.first : [], floor.award, 150, 0.9, true);
    },
    setReplay(rows?: Msg[]) {
      quickest.string = `最快通关：${rows?.find(row => Number(row.type) === 1)?.name ?? (rows ? "暂无" : "查询中…")}`;
      lowest.string = `最低战力：${rows?.find(row => Number(row.type) === 2)?.name ?? (rows ? "暂无" : "查询中…")}`;
    },
  };
}

function wheel(viewport: Node, content: Node, totalHeight: () => number) {
  const height = viewport.getComponent(UITransform)!.height;
  viewport.on(Node.EventType.MOUSE_WHEEL, (e: EventMouse) => {
    const top = height / 2;
    const y = Math.min(top + Math.max(0, totalHeight() - height), Math.max(top, content.position.y - e.getScrollY()));
    content.setPosition(content.position.x, y);
  });
}

export async function buildTowerMilestones(parent: Node, claim: (row: TowerMilestone) => void, go: () => void) {
  const w = await uiWindow(parent, "common/common_window");
  w.root.name = "star_tower_milestones";
  towerText(w.byName.get("win_title")!, "奖励总览", 300, 28);
  const [layout, rowLayout] = await Promise.all([loadJson<LNode>(towerLayout("award")), loadJson<LNode>(towerLayout("award_item"))]);
  const body = await buildLayout(layout, w.byName.get("container")!, { hide: ["title_icon"] });
  body.root.setPosition(-322, 45.5);
  const panel = body.byName.get("main_panel")!;
  await uiImage(panel, "tower_banner", "", "bg/bigbg_71.webp", 0, 298, 632, 130);
  const viewport = uiNode(panel, "reward_viewport", 0, -59.5, 620, 585);
  const scroll = uiScroll(viewport);
  const height = viewport.getComponent(UITransform)!.height, pitch = 173;
  let rows: { milestone: TowerMilestone; status: number }[] = [];
  const recycled = await Promise.all(Array.from({ length: 5 }, async () => {
    const { root, byName } = await buildLayout(rowLayout, scroll.content);
    const title = towerText(byName.get("text_floor")!, "", 336, 24);
    title.horizontalAlign = left;
    const take = byName.get("btn_get")!, goto = byName.get("btn_goto")!, taken = byName.get("sprite_get")!;
    let milestone: TowerMilestone | undefined;
    let rewards: Node | undefined;
    take.on(Node.EventType.TOUCH_END, () => { if (milestone && scroll.moved() < 14) claim(milestone); });
    goto.on(Node.EventType.TOUCH_END, () => { if (scroll.moved() < 14) go(); });
    return (index: number) => {
      const row = rows[index];
      root.active = !!row;
      if (!row) return;
      root.setPosition(0, -(index + 1) * pitch);
      take.active = row.status === 1;
      goto.active = row.status === 0;
      taken.active = row.status === 2;
      if (milestone === row.milestone) return;
      milestone = row.milestone;
      title.string = `通关第${milestone.tower}层`;
      rewards?.removeFromParent();
      rewards?.destroy();
      rewards = uiNode(byName.get("good_cons")!, "reward_item", 54, 59, 0, 0);
      void rewardRow(rewards, [], milestone.award, 103, 0.73, true).catch(() => {});
    };
  }));
  const draw = () => {
    const start = Math.max(0, Math.floor((scroll.content.position.y - height / 2) / pitch));
    recycled.forEach((set, i) => set(start + i));
  };
  scroll.content.on(Node.EventType.TRANSFORM_CHANGED, draw);
  wheel(viewport, scroll.content, () => rows.length * pitch);

  return {
    ...w,
    set(milestones: TowerMilestone[], state: Map<number, number>, reset = false) {
      // The service owns what can be claimed. Its list can be a subset of the original table.
      rows = milestones.filter(row => state.has(row.id)).map(milestone => ({ milestone, status: state.get(milestone.id)! }));
      const order = [1, 0, 2];
      rows.sort((a, b) => order.indexOf(a.status) - order.indexOf(b.status) || a.milestone.tower - b.milestone.tower);
      scroll.resize(rows.length * pitch);
      const end = height / 2 + Math.max(0, rows.length * pitch - height);
      scroll.content.setPosition(scroll.content.position.x, reset ? height / 2 : Math.min(end, scroll.content.position.y));
      draw();
    },
  };
}

export async function buildTowerPrompt(parent: Node) {
  const w = await uiWindow(parent, "common/common_alert", ["line", "close_btn"]);
  w.root.name = "star_tower_prompt";
  const get = (name: string) => w.byName.get(name)!;
  get("main_panel").addComponent(BlockInputEvents);
  const body = uiLabel(get("main_container"), "tower_message", "", 0, 0, 535, 218, 25, INK);
  const ok = get("ok_btn"), cancel = get("cancel_btn"), okX = ok.position.x;
  towerText(ok.getChildByName("label")!, "确定", 124, 27);
  towerText(cancel.getChildByName("label")!, "取消", 124, 27);
  let accept: (() => void) | undefined;
  const close = () => { accept = undefined; w.close(); };
  cancel.on(Node.EventType.TOUCH_END, close);
  get("background_panel").on(Node.EventType.TOUCH_END, close);
  ok.on(Node.EventType.TOUCH_END, () => { const action = accept; close(); action?.(); });
  return {
    ...w, close,
    open(title: string, message: string, action?: () => void) {
      towerText(get("title_label"), title, 272, 28);
      body.string = message;
      body.horizontalAlign = action ? HorizontalTextAlignment.CENTER : left;
      cancel.active = !!action;
      ok.setPosition(action ? okX : 0, ok.position.y);
      accept = action;
      w.show(true);
    },
  };
}

export async function buildTowerReward(parent: Node) {
  const w = await uiWindow(parent, towerLayout("get"));
  w.root.name = "star_tower_reward";
  const panel = w.byName.get("main_container")!;
  const hint = uiLabel(panel, "reward_source", "", 0, 115, 560, 45, 27, WHITE);
  const ok = w.byName.get("ok_btn")!;
  towerText(ok, "确定");
  ok.on(Node.EventType.TOUCH_END, w.close);
  let content: Node | undefined;
  return {
    ...w,
    async open(source: string, rewards: TowerAward[]) {
      hint.string = source;
      content?.removeFromParent();
      content?.destroy();
      content = uiNode(panel, "reward_items", 0, -45, 0, 0);
      await rewardRow(content, [], rewards, 143, 1.04);
      w.show(true);
    },
  };
}

export async function buildTowerRank(parent: Node) {
  const w = await uiWindow(parent, "layouts/rank/rank_window.json");
  w.root.name = "star_tower_rank";
  const get = (name: string) => w.byName.get(name)!;
  const panel = get("main_container"), list = get("rank_panel"), own = get("my_rank");
  panel.addComponent(BlockInputEvents);
  towerText(get("title_label"), "海底监狱排行", 270, 28);
  const shell = panel.getComponent(Sprite)!;
  shell.type = Sprite.Type.SLICED;
  shell.spriteFrame = await atlasFrame(COMMON_ATLAS, "common_1039.png", [39, 36, 16, 24]);
  await uiImage(panel, "rank_banner", "", "bg/rank/rank_2.webp", 0, 319);
  uiLabel(list, "rank_heading", "排名", -241, 475, 83, 49, 24, INK);
  uiLabel(list, "player_heading", "玩家", -30, 475, 293, 49, 24, INK);
  uiLabel(list, "floor_heading", "最高层数", 230, 475, 134, 49, 24, INK);
  get("rank_id").active = false;
  towerText(own.getChildByName("title")!, "我的排行", 103, 22);
  const me = uiLabel(own, "my_progress", "", 0, 53, 600, 66, 25, INK);
  const viewport = uiNode(list, "rank_viewport", 0, 220, 630, 420);
  const scroll = uiScroll(viewport);
  const rowSkin = await atlasFrame(COMMON_ATLAS, "common_1029.png", [11, 11, 2, 2]);
  let total = 0;
  wheel(viewport, scroll.content, () => total);
  return {
    ...w,
    open(reply: Msg) {
      scroll.clear();
      const rank = Number(reply.my_idx);
      me.string = `${rank > 0 ? `第${rank}名` : "未上榜"}　　${reply.name ?? ""}　　${reply.my_val1 ?? 0}层`;
      const ranks = towerRows(reply.rank_list);
      if (!ranks.length) uiLabel(scroll.content, "empty", "暂无排行记录", 315, -80, 585, 58, 25, INK);
      ranks.forEach((row, i) => {
        const card = uiNode(scroll.content, "rank_row", 315, -(i + 0.5) * 68, 614, 64);
        const skin = card.addComponent(Sprite);
        skin.sizeMode = Sprite.SizeMode.CUSTOM;
        skin.type = Sprite.Type.SLICED;
        skin.spriteFrame = rowSkin;
        uiLabel(card, "place", String(row.idx), -241, 0, 83, 42, 26, INK);
        uiLabel(card, "player", String(row.name), -30, 0, 293, 42, 26, INK);
        uiLabel(card, "level", `${row.val1}层`, 230, 0, 130, 42, 26, INK);
      });
      total = ranks.length * 68;
      scroll.resize(total);
      w.show(true);
    },
  };
}

export async function buildTowerReplays(parent: Node, play: (replay: number, server: string) => void) {
  const w = await uiWindow(parent, towerLayout("video"));
  w.root.name = "star_tower_replays";
  const get = (name: string) => w.byName.get(name)!;
  const container = get("main_container");
  container.addComponent(BlockInputEvents);
  const shell = container.getComponent(Sprite)!;
  shell.type = Sprite.Type.SLICED;
  shell.spriteFrame = await atlasFrame(COMMON_ATLAS, "common_1039.png", [39, 36, 16, 24]);
  const panel = get("info_con");
  towerText(get("title_label"), "录像", 226, 28);
  const buttons = [get("btn1"), get("btn2"), get("btn4")];
  get("btn3").active = false;
  get("bg3").active = false;
  towerText(get("qian_title_1"), "最快", 48, 21);
  towerText(get("qian_title_2"), "最低", 48, 21);
  const rowsUI = await Promise.all([115, -5, -118].map(async (y, i) => {
    const head = uiNode(panel, `record_head_${i}`, -220, y, 80, 80);
    head.setScale(0.78, 0.78, 1);
    const face = await buildPlayerHead(head);
    const name = uiLabel(panel, `record_name_${i}`, "", -25, y + 18, 240, 34, 24, INK);
    const field = uiLabel(panel, `record_detail_${i}`, "", -25, y - 20, 240, 34, 24, INK);
    name.horizontalAlign = field.horizontalAlign = left;
    return { head, face, name, field };
  }));
  let records: (Msg | undefined)[] = [];
  buttons.forEach((button, i) => {
    towerText(button, "查看");
    button.on(Node.EventType.TOUCH_END, () => {
      const row = records[i];
      if (row && Number(row.replay_id) > 0) play(Number(row.replay_id), String(row.sid ?? ""));
    });
  });
  return {
    ...w,
    open(reply: Msg, faceId: number) {
      const rows = towerRows(reply.tower_replay_data);
      records = [rows.find(row => Number(row.type) === 1), rows.find(row => Number(row.type) === 2),
        { replay_id: reply.m_replay_id, time: reply.my_time, face_id: faceId }];
      rowsUI.forEach(({ head, face, name, field }, i) => {
        const row = records[i];
        const exists = !!row && Number(row.replay_id) > 0;
        buttons[i].active = exists;
        head.active = i === 2 || exists;
        if (head.active) face(Number(row?.face_id ?? 0));
        name.string = i === 2 ? "我的通关录像" : String(row?.name ?? "暂无记录");
        field.string = exists ? (i === 1 ? `最低战力：${row!.power}` : `${i === 0 ? "通关时间" : "时间"}：${towerTime(row!.time)}`)
          : (i === 2 ? "暂无" : "");
      });
      w.show(true);
    },
  };
}

export async function buildTowerResult(parent: Node, onClose: () => void, nextFloor: () => void) {
  const w = await uiWindow(parent, "layouts/battle/battle_result_view.json");
  w.root.name = "star_tower_result";
  const panel = w.byName.get("container")!;
  const [items] = await Promise.all([
    loadJson<Record<string, [name: string]>>("tables/items.json"),
    uiImage(panel, "top_flourish", "", "bg/bigbg_97.webp", 0, 167),
    uiImage(panel, "lower_flourish", "", "bg/bigbg_98.webp", 0, 30),
  ]);
  const title = uiLabel(panel, "tower_win", "战斗胜利", 0, 306, 470, 90, 56, new Color(255, 213, 106));
  title.enableOutline = true;
  title.outlineColor = new Color(87, 40, 16);
  title.outlineWidth = 4;
  const floor = uiLabel(panel, "floor", "", 0, 199, 560, 49, 26, WHITE);
  const duration = uiLabel(panel, "clear_time", "", 0, 153, 430, 33, 23, WHITE);
  const harm = w.byName.get("harm_btn")!;
  let onStats: (() => void) | undefined;
  harm.on(Node.EventType.TOUCH_END, () => onStats?.());
  uiLabel(panel, "reward_label", "获得物品", 0, 112, 380, 48, 25, WHITE);
  const clock = uiLabel(w.root, "close_countdown", "", 360, 418, 560, 36, 23, WHITE);
  let timer: ReturnType<typeof setInterval> | undefined;
  let paused = false;
  let content: Node | undefined;
  const hide = () => { clearInterval(timer); onStats = undefined; w.close(); };
  const close = () => { hide(); onClose(); };
  w.byName.get("background")!.on(Node.EventType.TOUCH_END, close);
  const ok = await uiButton(w.root, "confirm", "确定", 190, 474, 162, 62, close);
  const next = await uiButton(w.root, "next_floor", "挑战下一层", 530, 474, 162, 62, () => { close(); nextFloor(); });
  next.getComponent(Sprite)!.spriteFrame = await atlasFrame(COMMON_ATLAS, "common_1018.png", [17, 17, 24, 17]);
  w.root.once(Node.EventType.NODE_DESTROYED, () => clearInterval(timer));
  return {
    ...w, close: hide, pause(on: boolean) { paused = on; },
    async open(result: Msg, canContinue: boolean, statistics?: () => void) {
      clearInterval(timer);
      paused = false;
      onStats = statistics;
      harm.active = !!onStats;
      const n = Number(result.tower);
      const stageWin = n > 0 && n % STAGE_FLOORS === 0 && towerRows(result.first_award).length > 0;
      title.string = stageWin ? "阶段通关" : "战斗胜利";
      floor.string = stageWin ? `第${n / STAGE_FLOORS}阶段 · 第${n}层　体力 +${STAGE_STAMINA}` : `海底监狱　${result.target_role_name ?? `第${n}层`}`;
      duration.string = Number(result.timer) > 0 ? `通关时间：${towerTime(result.timer)}` : "";
      ok.setPosition(canContinue ? 190 : 360, 474);
      next.active = canContinue;
      content?.removeFromParent();
      content?.destroy();
      content = uiNode(panel, "battle_rewards", 0, -18, 0, 0);
      const first = towerAwards(result.first_award), regular = towerAwards(result.award);
      await rewardRow(content, first, regular, 149, 0.98);
      const awards = [...first, ...regular];
      awards.forEach(([id], i) => uiLabel(content!, "item_name", items[id]?.[0] ?? "", (i - (awards.length - 1) / 2) * 149, -79, 147, 32, 20, WHITE));
      let seconds = 10;
      clock.string = `${seconds}秒后关闭`;
      w.show(true);
      timer = setInterval(() => { if (!paused) { if (--seconds > 0) clock.string = `${seconds}秒后关闭`; else close(); } }, 1000);
    },
  };
}

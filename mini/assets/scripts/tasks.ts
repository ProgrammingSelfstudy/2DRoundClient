// TaskMainWindow: daily quests, feats and advanced trials, using the original panels and server-owned progress.
import { Color, HorizontalTextAlignment, Label, Node, Sprite, UITransform } from "cc";
import { App, attempt } from "./app";
import { atlasFrame, loadJson } from "./cdn";
import { buildLayout, LNode } from "./ui";
import { GREEN, INK, plainText, uiButton, uiImage, uiItem, uiLabel, uiNode, uiPanel, uiScroll } from "./moduleui";
import { spineNode } from "./spine";
import type { Msg } from "./shared/proto/codec";

type Definition = { name: string; desc: string; lev: number; hide: number; type: number; cli_label: string; target_val: number; rewards: number[][] };
type Box = { activity: number; rewards: number[][]; model: string };
type Table = { quests: Record<string, Definition>; feats: Record<string, Definition>; trials: Record<string, Definition>; boxes: Box[]; expOpen: number };
type Task = Msg & { id: number; finish: number; finish_time?: number; progress?: Msg[] };
type TaskTab = 1 | 2 | 3;
const rows = (v: unknown) => Array.isArray(v) ? v as Msg[] : [];
const statusOrder = (finish: number) => finish === 1 ? 0 : finish === 0 ? 1 : 2;
const TARGETS: Record<string, string> = {
  evt_cli_loaded: "campaign", evt_recruit: "summon", evt_recruit_high: "summon", evt_partner: "summon",
  evt_friend_present: "friends", evt_friend: "friends", evt_dungeon_pass: "campaign", evt_levup: "campaign",
  evt_get_item: "campaign", evt_dungeon_enter: "campaign", evt_dungeon_auto: "campaign", evt_dungeon_fast_combat: "quick",
  evt_arena_fight: "arena", evt_arena_fight_result: "arena", evt_arena_score: "arena", evt_arena_rank: "arena",
  evt_star_tower_pass: "tower", evt_star_tower_floor_pass: "tower", evt_guild_dun_fight: "guild", evt_guild_donate: "guild",
  evt_guild_join: "guild", evt_gain_guild: "guild", evt_guild_war: "guild", evt_dungeon_stone_fight: "stone",
  evt_shipping: "voyage", evt_endless_fight: "endless", evt_endless_pass: "endless", evt_power: "heroes",
  evt_partner_enchant_eqm: "heroes", evt_partner_levelup: "heroes", evt_partner_eqm: "heroes", evt_partner_star: "heroes",
  evt_partner_star_up: "heroes", evt_partner_artifact: "heroes", evt_hallows_all_step: "hallows", evt_equipment_compound: "forge",
  evt_eqm_compound: "forge", evt_artifact_compose: "forge", evt_partner_decompose: "heroes", evt_expedition_fight: "expedition",
};

function trialDestination(id: number): string | undefined {
  if (id === 40000 || id === 40010) return "tower";
  if (id === 41000 || id === 41010) return "arena";
  if (id >= 42000 && id < 42100) return "champion";
  if (id >= 42100 && id < 42200) return "weekly-champion";
  if (id >= 42200 && id < 42300) return "peak";
  if (id >= 43000 && id < 43300 || id === 90080) return "arena";
  if (id >= 44000 && id < 44100) return "guild";
  if (id >= 46000 && id < 46100) return "endless";
  if (id >= 46800 && id < 46900) return "planesafk";
  if (id >= 51000 && id < 51200) return "ladder";
  if (id >= 52000 && id < 53600 || id === 53710) return "heroes";
  if (id === 48000 || id === 48010 || id === 90010 || id === 90020) return "artifacts";
  if (id === 49000) return "friends";
  if (id === 53610) return "champion";
  if (id === 53620) return "weekly-champion";
  if (id === 53630) return "peak-predictions";
  if (id >= 75000 && id <= 75020) return "talents";
  if (id >= 76000 && id <= 76220) return "territory";
  if (id === 77310) return "king";
  if (id >= 78000 && id <= 78020) return "legend";
  if (id === 90050 || id === 90090) return "guild-redbags";
  if (id === 90110) return "recharge";
}

function trialDescription(id: number, desc: string) {
  return id === 43210 || id === 43220 ? desc.replace("出血", "灼烧") : desc;
}

function text(node: Node | undefined, value: string, width?: number, size = 22) {
  if (!node) return;
  const l = node.getComponent(Label);
  if (!l) return;
  l.string = plainText(value); l.fontSize = size; l.lineHeight = size + 4;
  l.overflow = Label.Overflow.SHRINK; l.enableWrapText = true;
  if (width) node.getComponent(UITransform)!.setContentSize(width, node.getComponent(UITransform)!.height);
}

export function taskFeature(app: App, navigate: (target: string) => void) {
  let table: Table | undefined, tableWork: Promise<Table> | undefined;
  const definitions = () => tableWork ??= loadJson<Table>("tables/task_ui.json").then(t => (table = t)).catch(e => { tableWork = undefined; throw e; });
  const lists: Record<TaskTab, Map<number, Task>> = { 1: new Map(), 2: new Map(), 3: new Map() };
  let activity = Number(app.session.last.get(10302)?.activity ?? 0), claimedBoxes = new Set<number>();
  let refreshWork: Promise<void> | undefined, tab: TaskTab = 1, expType = 0;
  let pending: { tab: TaskTab; id: number } | "box" | undefined;
  const watchers = new Set<() => void>();
  const tabRed = (which: TaskTab) => (which !== 3 || app.store.role.lev >= (table?.expOpen ?? 55)) &&
    (Array.from(lists[which].values()).some(t => t.finish === 1 && (which !== 1 || (table?.quests[String(t.id)]?.lev ?? 0) <= app.store.role.lev)) || which === 1 && !!table?.boxes.some(b => activity >= b.activity && !claimedBoxes.has(b.activity)));
  const red = () => tabRed(1) || tabRed(2) || tabRed(3);
  const changed = () => { watchers.forEach(f => f()); const w = window.ready(); if (w?.root.active) attempt(app, w.draw); };
  const read = (which: TaskTab, m: Msg, replace = false) => {
    if (replace) lists[which].clear();
    for (const r of rows(m[which === 1 ? "quest_list" : "feat_list"])) lists[which].set(Number(r.id), r as Task);
    if (which === 3) for (const r of rows(m.finish_list)) lists[3].set(Number(r.id), { ...r, id: Number(r.id), finish: 2 });
    changed();
  };
  for (const [cmd, which, replace] of [[10400, 1, true], [10403, 1, false], [10409, 1, false], [16400, 2, true], [16401, 2, false], [25810, 3, true], [25811, 3, false]] as const) {
    app.session.on(cmd, m => read(which, m, replace));
    const last = app.session.last.get(cmd);
    if (last) {
      for (const r of rows(last[which === 1 ? "quest_list" : "feat_list"])) lists[which].set(Number(r.id), r as Task);
      if (which === 3) for (const r of rows(last.finish_list)) lists[3].set(Number(r.id), { ...r, id: Number(r.id), finish: 2 });
    }
  }
  app.session.on(20300, m => { claimedBoxes = new Set(rows(m.activity_box).map(x => Number(x.activity))); changed(); });
  app.session.on(10302, m => { if (m.activity !== undefined) { activity = Number(m.activity); changed(); } });
  for (const [cmd, which] of [[10406, 1], [16402, 2], [25812, 3]] as const) app.session.on(cmd, m => {
    if (Number(m[which === 1 ? "flag" : "code"]) !== 1) return;
    const row = lists[which].get(Number(m.id));
    if (row) lists[which].set(row.id, { ...row, finish: 2, finish_time: Number(m.finish_time ?? row.finish_time ?? 0) });
    changed();
  });
  app.session.on(20301, m => { if (Number(m.code) === 1) { claimedBoxes.add(Number(m.activity)); changed(); } });
  app.store.watch("role", changed);

  const rewardPreview = app.windows.define("popup", async parent => {
    const w = await uiPanel(parent, "活跃度奖励");
    const c = w.byName.get("container")!;
    const holder = uiNode(c, "rewards", 0, 180, 600, 200);
    const description = uiLabel(c, "description", "", 0, 40, 550, 100);
    const close = await uiButton(c, "ok", "确定", 0, -110, 180, 58, w.close);
    return { ...w, async fill(b: Box) {
      for (const n of holder.children.slice()) n.destroy();
      description.string = `活跃度达到${b.activity}可领取${claimedBoxes.has(b.activity) ? "（已领取）" : `（当前${activity}）`}`;
      for (let i = 0; i < b.rewards.length; i++) await uiItem(holder, b.rewards[i][0], b.rewards[i][1], (i - (b.rewards.length - 1) / 2) * 120, 0, 0.8);
      close.active = true;
    } };
  }, w => w.close());

  const window = app.windows.define("popup", async parent => {
    const [t, dailyLayout, taskLayout, featLayout, expLayout, expItemLayout] = await Promise.all([
      definitions(), loadJson<LNode>("layouts/task/task_panel.json"), loadJson<LNode>("layouts/task/task_item.json"),
      loadJson<LNode>("layouts/task/feat_item.json"), loadJson<LNode>("layouts/task/task_exp_panel.json"), loadJson<LNode>("layouts/task/task_exp_item.json"),
    ]);
    const w = await uiPanel(parent, "日常");
    const c = w.byName.get("container")!;
    const daily = await buildLayout(dailyLayout, c, { panelImages: true }); daily.root.setPosition(-320, -434, 0);
    const feat = await uiImage(c, "feats", "ui/common/common.json", "common_1034.png", 0, -34, 637, 782, [14, 16, 3, 1]);
    const dailyBackground = daily.byName.get("quest_container")!.getComponent(Sprite)!;
    dailyBackground.type = Sprite.Type.SLICED;
    dailyBackground.spriteFrame = await atlasFrame("ui/common/common.json", "common_1034.png", [14, 16, 3, 1]);
    const exp = await buildLayout(expLayout, c, { panelImages: true }); exp.root.setPosition(-320, -434, 0);
    const panes = [daily.root, feat, exp.root];
    const scrolls = [uiScroll(daily.byName.get("quest_container")!), uiScroll(feat), uiScroll(exp.byName.get("exp_container")!)];
    const tabs: Node[] = [], dots: Label[] = [];
    const tabNames = ["日常", "成就", "进阶历练"];
    for (let i = 0; i < 3; i++) {
      tabs.push(await uiButton(c, `task_tab_${i + 1}`, tabNames[i], -210 + i * 210, 409, 202, 58, () => attempt(app, async () => {
        if (pending) return;
        if (i === 2 && app.store.role.lev < t.expOpen) return app.toast(`${t.expOpen}级开启进阶历练`);
        tab = i + 1 as TaskTab; await draw();
      })));
      dots.push(uiLabel(tabs[i], "red", "●", 85, 20, 22, 22, 20, new Color(219, 48, 28, 255)));
    }
    const expTypes = [0, 1, 3, 2], expNames = ["总览", "竞技历练", "战斗历练", "特殊历练"];
    const expTabs: Node[] = [], expRings: Sprite[] = [];
    for (let i = 0; i < 4; i++) {
      const button = exp.byName.get(`tab_btn_${i + 1}`)!; expTabs.push(button);
      text(button.getChildByName("label")!, expNames[i], 132, 22);
      const ring = await uiImage(button.getChildByName("bar_node")!, "progress", "ui/taskexp/taskexp.json", "task_exp_08.png", 0, 0);
      ring.setScale(-1, 1, 1);
      const fill = ring.getComponent(Sprite)!;
      fill.type = Sprite.Type.FILLED; fill.fillType = Sprite.FillType.RADIAL; fill.fillStart = 0; fill.fillRange = 0;
      expRings.push(fill);
      button.on(Node.EventType.TOUCH_END, () => { expType = expTypes[i]; attempt(app, draw); });
    }
    const boxes: Array<{ node: Node; spine: Awaited<ReturnType<typeof spineNode>>; state: string }> = [];
    for (let i = 0; i < t.boxes.length; i++) {
      const b = t.boxes[i], node = daily.byName.get(`awards_${i + 1}`)!;
      text(node.getChildByName("target_value")!, String(b.activity), 70, 20);
      const spine = await spineNode(`spine/fx/${b.model}/action`, "action1", node.getChildByName("effect_container")!);
      spine.node.setPosition(0, -21, 0);
      boxes.push({ node, spine, state: "action1" });
      node.on(Node.EventType.TOUCH_END, () => attempt(app, async () => {
        if (pending) return;
        if (claimedBoxes.has(b.activity) || activity < b.activity) {
          const p = await rewardPreview.front(); await p.fill(b); p.show(true); return;
        }
        pending = "box";
        try {
          const reply = await app.session.request(20301, { activity: b.activity }, 20301);
          app.toast(String(reply.msg || (Number(reply.code) === 1 ? "领取成功" : "领取失败")));
          await refresh();
        } finally { pending = undefined; changed(); }
      }));
    }
    let rendering: Promise<void> | undefined, dirty = false;
    const draw = (): Promise<void> => {
      dirty = true;
      if (rendering) return rendering;
      rendering = (async () => {
        while (dirty && w.root.isValid) {
          dirty = false;
          panes.forEach((p, i) => { p.active = i + 1 === tab; });
          tabs.forEach((b, i) => { b.getComponent(Sprite)!.color = i + 1 === tab ? Color.WHITE : new Color(183, 169, 148, 255); dots[i].node.active = tabRed(i + 1 as TaskTab); });
          text(w.byName.get("win_title"), tabNames[tab - 1], 420, 28);
          const topValue = daily.byName.get("activity_container")!.getChildByName("value")!;
          text(topValue, `${activity}/${t.boxes[t.boxes.length - 1].activity}`, 100, 20);
          daily.byName.get("progress")!.getComponent(Sprite)!.fillRange = Math.min(1, activity / t.boxes[t.boxes.length - 1].activity);
          boxes.forEach((b, i) => {
            const next = claimedBoxes.has(t.boxes[i].activity) ? "action3" : activity >= t.boxes[i].activity ? "action2" : "action1";
            if (b.state !== next) { b.state = next; b.spine.setToSetupPose(); b.spine.setAnimation(0, next, true); }
          });
          expTabs.forEach((b, i) => {
            b.getChildByName("select_img")!.active = expType === expTypes[i];
            const all = Object.entries(t.trials).filter(([, d]) => expTypes[i] === 0 || d.type === expTypes[i]);
            const done = all.filter(([id]) => Number(lists[3].get(Number(id))?.finish ?? 0) === 2).length;
            expRings[i].fillRange = done / Math.max(1, all.length);
            text(b.getChildByName("per_label")!, `${Math.floor(100 * done / Math.max(1, all.length))}%`, 66, 19);
          });
          const selected = tab, scroll = scrolls[selected - 1]; scroll.clear();
          const defs = selected === 1 ? t.quests : selected === 2 ? t.feats : t.trials;
          const tasks = Array.from(lists[selected].values()).filter(task => {
            const d = defs[String(task.id)];
            return !!d && (selected !== 1 || d.lev <= app.store.role.lev) && (selected !== 2 || task.finish !== 2) &&
              (selected !== 3 || ((expType === 0 || d.type === expType) && (task.finish !== 0 || d.hide === 0)));
          }).sort((a, b) => statusOrder(a.finish) - statusOrder(b.finish) || a.id - b.id);
          const height = selected === 1 ? 125 : selected === 2 ? 152 : 140;
          const width = scroll.content.getComponent(UITransform)!.width;
          scroll.resize(tasks.length * height);
          if (!tasks.length) uiLabel(scroll.content, "empty", selected === 3 && app.store.role.lev < t.expOpen ? `${t.expOpen}级开启进阶历练` : "暂无任务", width / 2, -110, width - 30, 60);
          for (let i = 0; i < tasks.length; i++) {
            if (dirty || !w.root.isValid) break;
            const task = tasks[i], d = defs[String(task.id)];
            const cell = await buildLayout(selected === 1 ? taskLayout : selected === 2 ? featLayout : expItemLayout, scroll.content, { panelImages: true });
            if (selected === 3) cell.root.name = `trial_${task.id}`;
            cell.root.setPosition((width - (selected === 1 ? 616 : 610)) / 2, -i * height - (selected === 1 ? 121 : selected === 2 ? 148 : 135), 0);
            const by = cell.byName, p = rows(task.progress)[0];
            const value = Number(p?.value ?? 0), target = Number(p?.target_val ?? d.target_val ?? 0);
            const ready = task.finish === 1, completed = task.finish >= 2;
            const destination = selected === 3 ? (target > 0 ? trialDestination(task.id) : undefined) : TARGETS[d.cli_label];
            const submitting = pending && pending !== "box" && pending.tab === selected && pending.id === task.id;
            let button: Node;
            if (selected === 3) {
              const parent = by.get("main_container")!;
              const title = by.get("title")!;
              text(title, d.name, 146, 21);
              const titleLabel = title.getComponent(Label)!;
              titleLabel.horizontalAlign = HorizontalTextAlignment.LEFT;
              titleLabel.enableWrapText = false;
              const description = plainText(trialDescription(task.id, d.desc));
              const desc = uiLabel(parent, "description", description, -145, -16, 270, 64, 19);
              desc.horizontalAlign = HorizontalTextAlignment.LEFT;
              by.get("pic_has")!.active = completed;
              by.get("share_btn")!.active = completed;
              by.get("recrod_time_bg")!.active = completed;
              by.get("recrod_time")!.active = completed;
              if (completed && task.finish_time) {
                const date = new Date(task.finish_time * 1000);
                text(by.get("recrod_time"), `${date.getFullYear()}.${String(date.getMonth() + 1).padStart(2, "0")}.${String(date.getDate()).padStart(2, "0")}`, 150, 18);
              }
              by.get("share_btn")!.on(Node.EventType.TOUCH_END, () => attempt(app, async () => {
                if (scroll.moved()) return;
                await navigator.clipboard.writeText(`已完成进阶历练「${d.name}」：${description}`);
                app.toast("历练记录已复制");
              }));
              button = by.get("comfirm_btn")!;
              button.active = ready || !!destination && !completed;
              text(button.getChildByName("label")!, ready ? (submitting ? "领取中" : "领取") : "前往", 100, 22);
              if (!ready && !completed) {
                uiLabel(parent, "progress", target > 0 ? `${value}/${target}` : "本服暂未开放",
                  235, destination ? 38 : -3, 124, 40, 19, target > 0 ? GREEN : INK);
              }
              for (let j = 0; j < Math.min(2, d.rewards.length); j++) await uiItem(by.get(`item_node_${j + 1}`)!, d.rewards[j][0], d.rewards[j][1], 0, 0, 0.6);
            } else {
              const desc = by.get("task_desc")!;
              text(desc, d.desc, selected === 1 ? 270 : 435, selected === 1 ? 21 : 22);
              desc.getComponent(Label)!.horizontalAlign = HorizontalTextAlignment.LEFT;
              desc.getComponent(Label)!.color = INK;
              by.get("completed_img")!.active = completed;
              by.get("btn_container")!.active = !completed;
              text(by.get("value"), `${value}/${target}`, selected === 1 ? 195 : 120, 18);
              by.get("progress")!.getComponent(Sprite)!.fillRange = target > 0 ? Math.min(1, value / target) : 0;
              button = by.get("goto_btn")!;
              text(button.getChildByName("label")!, submitting ? "提交中" : ready ? "提交" : "前往", 100, 22);
              button.getComponent(Sprite)!.spriteFrame = await atlasFrame("ui/common/common.json", ready ? "common_1027.png" : "common_1098.png");
              const rewards = d.rewards;
              const holder = selected === 1 ? by.get("goods_con")! : by.get("container")!;
              for (let j = 0; j < rewards.length; j++) await uiItem(holder, rewards[j][0], rewards[j][1], selected === 1 ? 42 + j * 92 : 58 + j * 103.3, selected === 1 ? 50 : 54, 0.7);
            }
            button.on(Node.EventType.TOUCH_END, () => {
              if (scroll.moved() || pending || Number(lists[selected].get(task.id)?.finish) >= 2) return;
              if (!ready) {
                if (!destination) return app.toast(plainText(d.desc));
                w.close(); navigate(destination); return;
              }
              attempt(app, async () => {
                pending = { tab: selected, id: task.id };
                text(button.getChildByName("label")!, selected === 3 ? "领取中" : "提交中", 100, 22);
                try {
                  const cmd = selected === 1 ? 10406 : selected === 2 ? 16402 : 25812;
                  const reply = await app.session.request(cmd, { id: task.id }, cmd);
                  app.toast(String(reply.msg || (Number(reply[selected === 1 ? "flag" : "code"]) === 1 ? "领取成功" : "领取失败")));
                  await refresh();
                } finally { pending = undefined; changed(); }
              });
            });
          }
        }
      })().finally(() => { rendering = undefined; });
      return rendering;
    };
    return { ...w, draw };
  }, w => w.close());

  const refresh = (): Promise<void> => refreshWork ??= (async () => {
    await definitions();
    await Promise.all([10400, 16400, 20300, 25810].map(cmd => app.session.request(cmd, {}, cmd)));
    activity = Number(app.session.last.get(10302)?.activity ?? activity);
    changed();
  })().finally(() => { refreshWork = undefined; });
  return {
    async open(which: number = 1, isCurrent: () => boolean = () => true) {
      await refresh();
      if (!isCurrent()) return;
      tab = which === 2 ? 2 : which === 3 ? 3 : 1;
      if (tab === 3 && app.store.role.lev < table!.expOpen) { app.toast(`${table!.expOpen}级开启进阶历练`); tab = 1; }
      const w = await window.front();
      if (!isCurrent()) return;
      await w.draw();
      if (isCurrent()) w.show(true);
    },
    close() { window.hide(); rewardPreview.hide(); }, refresh, red,
    subscribe(f: () => void) { watchers.add(f); return () => { watchers.delete(f); }; },
  };
}

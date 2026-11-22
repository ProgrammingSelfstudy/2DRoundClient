// The original god-skill unlock page. Task completion, rewards and upgrades always come from 241xx.
import { Label, Node, Sprite, UITransform } from "cc";
import { App, attempt } from "./app";
import { loadJson, spriteFrame } from "./cdn";
import { GREEN, INK, WHITE, plainText, uiButton, uiImage, uiItem, uiLabel, uiNode, uiPanel, uiScroll, uiWindow } from "./moduleui";
import { spineNode } from "./spine";
import type { Msg } from "./shared/proto/codec";
import { entryLock } from "./polishnav";

interface Base { id: number; name: string; c_res_id: string; effect: string; item_id: number }
interface Task { id: number; hid: number; desc: string; items: [number, number][]; progress: { cli_label: string; target_val: number }[] }
interface TaskState { id: number; finish: number; value: number; target_val: number }
interface Owned { id: number; step: number; lucky: number; seal: number; refine: number; skill: { lev: number; skill_bid: number }[] }
interface Tables {
  base: Base[]; tasks: Record<string, Task>; rule: string; open: [string, number]; max_lev: number[]; skill_max_lev: number[];
  info: Record<string, { attr: [string, number][]; loss: [number, number][]; max_lucky: number }>;
  skill_up: Record<string, { lose: [number, number][]; skill_bid: number; lev_limit: number }>;
  skills: Record<string, { name: string; atk: number; desc: string; icon: string }>; refine_dps: number[][];
}
export interface HallowsState { model: string; id: number; finished: number; total: number; red: boolean; visible: boolean }
const targets: Record<string, string> = {
  evt_dungeon_pass: "campaign", evt_levup: "campaign", evt_partner: "heroes", evt_recruit: "recruit", evt_arena_fight: "arena",
  evt_shipping: "voyage", evt_dungeon_fast_combat: "quick", evt_mystery_buy: "mystery", evt_guild_dun_fight: "guild",
  evt_star_tower_floor_pass: "tower", evt_power: "heroes", evt_partner_star_up: "heroes",
};
const names: Record<string, string> = { hp_max: "生命", atk: "攻击", def: "防御", speed: "速度" };

export function hallowsFeature(app: App, navigate: (target: string) => void) {
  let config: Tables | undefined, loading: Promise<void> | undefined, refreshing: Promise<void> | undefined;
  let selected = 1, pending = false;
  const owned = new Map<number, Owned>(), tasks = new Map<number, TaskState>();
  const followers = new Set<(s: HallowsState) => void>();
  const load = () => loading ??= loadJson<Tables>("tables/hallows_ui.json").then(t => { config = t; }).catch(e => { loading = undefined; throw e; });
  // Creator's loose spread transform treats iterators as arrays; materialize Map views explicitly.
  const nextId = () => Array.from(owned.keys()).reduce((highest, id) => Math.max(highest, id), 0) + 1;
  const state = (): HallowsState => {
    const id = nextId(), rows = Array.from(tasks.values()).filter(t => config?.tasks[String(t.id)]?.hid === id);
    return { model: config?.base.find(b => b.id === id)?.c_res_id ?? "", id, finished: rows.filter(t => t.finish === 2).length,
      total: rows.length, red: rows.some(t => t.finish === 1), visible: !!config && id <= config.base.length && rows.length > 0 };
  };
  const notify = () => {
    const s = state(); followers.forEach(f => f(s));
    if (win.ready()?.root.active) attempt(app, () => win.ready()!.update());
  };
  const readOwned = (m: Msg, replace: boolean) => {
    if (replace) owned.clear();
    const list = replace ? (m.hallows as Msg[] | undefined) ?? [] : [m];
    for (const raw of list) {
      const id = Number(raw.id), previous = owned.get(id);
      owned.set(id, { id, step: Number(raw.step ?? previous?.step ?? 1), lucky: Number(raw.lucky ?? previous?.lucky ?? 0),
        seal: Number(raw.seal ?? previous?.seal ?? 0), refine: Number(raw.refine_lev ?? previous?.refine ?? 0),
        skill: raw.skill ? (raw.skill as Msg[]).map(s => ({ lev: Number(s.lev), skill_bid: Number(s.skill_bid) })) : previous?.skill ?? [] });
    }
    notify();
  };
  const readTasks = (m: Msg, replace: boolean) => {
    if (replace) tasks.clear();
    const list = (m.list as Msg[] | undefined) ?? [];
    for (const t of list) tasks.set(Number(t.id), { id: Number(t.id), finish: Number(t.finish), value: Number(t.value), target_val: Number(t.target_val) });
    notify();
  };
  const refresh = (): Promise<void> => {
    if (!refreshing) refreshing = load().then(async () => {
      await Promise.all([app.session.request(24100, {}, 24100), app.session.request(24120, {}, 24120)]);
      notify();
    }).finally(() => { refreshing = undefined; });
    return refreshing;
  };
  const run = async (cmd: number, body: Msg) => {
    if (pending) return;
    pending = true;
    try {
      const r = await app.session.request(cmd, body, cmd);
      if (r.msg) app.toast(String(r.msg));
      else if (cmd === 24101) app.toast(Number(r.result) === 1 ? "神技升级成功" : "祝福值已增加");
      await refresh();
    } finally { pending = false; notify(); }
  };
  const rule = app.windows.define("popup", async parent => {
    const w = await uiPanel(parent, "神技说明");
    const c = w.byName.get("container")!;
    const v = uiNode(c, "rule_view", 0, 0, 590, 800), s = uiScroll(v);
    uiLabel(s.content, "rule", config?.rule ?? "", 295, -610, 560, 1200, 23);
    s.resize(1240);
    return w;
  }, w => w.close());

  const win = app.windows.define("full", async parent => {
    await load();
    const w = await uiWindow(parent, "hallows/hallows_task_window", ["item", "artifact_btn", "touch_layout"]);
    const by = w.byName, main = by.get("main_panel")!, bg = by.get("background")!;
    const bgSprite = bg.getComponent(Sprite) ?? bg.addComponent(Sprite);
    bgSprite.sizeMode = Sprite.SizeMode.CUSTOM; bgSprite.spriteFrame = await spriteFrame("bg/bigbg_68.webp");
    bg.getComponent(UITransform)!.setContentSize(720, 1280);
    const taskPanel = by.get("task_panel")!, attrPanel = by.get("attr_panel")!;
    const list = uiScroll(by.get("list_view")!);
    for (const child of attrPanel.children) child.active = false;
    const attrContent = uiNode(attrPanel, "owned_details", -345, 0, 690, 300);
    const skill = by.get("skill_bg")!;
    const skillContent = uiNode(skill, "skill_content", 0, 0, 706, 141);
    const modelMount = uiNode(main, "hallows_model", -6, 215, 0, 0);
    modelMount.setSiblingIndex(0);
    let modelKey = "", queued = false, drawing: Promise<void> | undefined;
    by.get("hallows_name")!.getComponent(UITransform)!.setContentSize(360, 44);
    const name = by.get("hallows_name")!.getComponent(Label)!;
    const value = by.get("value")!.getComponent(Label)!;
    const progress = by.get("progress")!.getComponent(Sprite)!;
    const progressTitle = by.get("progress_container")!.getChildByName("title")?.getComponent(Label);
    if (progressTitle) progressTitle.string = "当前进度";
    const go = (target: string) => { w.close(); navigate(target); };
    by.get("explain_btn")!.on(Node.EventType.TOUCH_END, () => attempt(app, async () => (await rule.front()).show(true)));
    by.get("left_btn")!.on(Node.EventType.TOUCH_END, () => { selected = Math.max(1, selected - 1); attempt(app, update); });
    by.get("right_btn")!.on(Node.EventType.TOUCH_END, () => { selected = Math.min(config!.base.length, selected + 1); attempt(app, update); });
    const render = async () => {
      const cfg = config!, id = selected, def = cfg.base.find(b => b.id === id)!;
      const have = owned.get(id), lev = have?.skill?.[0]?.lev ?? 1;
      const up = cfg.skill_up[`${id}_${lev}`], detail = cfg.skills[String(up?.skill_bid)];
      name.string = `${def.name}${have ? `  ${have.step}级` : ""}`;
      by.get("left_btn")!.active = id > 1;
      by.get("right_btn")!.active = id < cfg.base.length;
      const mk = `${def.effect}_${have ? 2 : 1}`;
      if (mk !== modelKey) {
        for (const n of modelMount.children.slice()) n.destroy();
        const sk = await spineNode(`spine/fx/${def.effect}/action`, have ? "action2" : "action1", modelMount);
        sk.node.setPosition(0, 0, 0);
        modelKey = mk;
      }
      for (const n of skillContent.children.slice()) n.destroy();
      if (detail) {
        // Original Lua formats des with total skill damage and its refine contribution, then unescapes %%.
        const refine = have ? cfg.refine_dps[id - 1]?.[have.refine - 1] ?? 0 : 0;
        const values = [detail.atk + refine, refine];
        let arg = 0;
        const desc = detail.desc.replace(/%%|%d/g, token => token === "%%" ? "%" : String(values[arg++]));
        await uiImage(skillContent, "skill_icon", "", `icons/skill/${detail.icon}.webp`, -278, 0, 90, 90);
        uiLabel(skillContent, "skill_name", `${detail.name}  Lv.${lev}`, 40, 44, 510, 32, 24, WHITE);
        uiLabel(skillContent, "skill_desc", plainText(desc), 40, -13, 510, 78, 19, WHITE);
      }
      taskPanel.active = !have; attrPanel.active = !!have;
      by.get("progress_container")!.active = !have;
      list.clear();
      for (const n of attrContent.children.slice()) n.destroy();
      if (!have) {
        const rows = Object.values(cfg.tasks).filter(t => t.hid === id).sort((a, b) => a.id - b.id);
        const done = rows.filter(t => tasks.get(t.id)?.finish === 2).length;
        value.string = `${done}/${rows.length}`; progress.fillRange = rows.length ? done / rows.length : 0;
        for (let i = 0; i < rows.length; i++) {
          const t = rows[i], status = tasks.get(t.id), x = 170 + (i % 2) * 340, y = -70 - Math.floor(i / 2) * 144;
          const card = await uiImage(list.content, `task_${t.id}`, "ui/hallows/hallows.json", "hallows_1028.png", x, y, 337, 139);
          uiLabel(card, "desc", t.desc, 0, 44, 315, 38, 21);
          if (t.items[0]) await uiItem(card, t.items[0][0], t.items[0][1], -106, -18, .55);
          const unlocked = !!status;
          uiLabel(card, "progress", unlocked ? `${Math.min(status!.value, status!.target_val)}/${status!.target_val}` : "未开启", -26, -16, 78, 44, 20, status?.finish === 1 ? GREEN : INK);
          if (status?.finish === 2) uiLabel(card, "claimed", "已领取", 91, -16, 105, 46, 21, GREEN);
          else await uiButton(card, "action", status?.finish === 1 ? "领取" : "前往", 91, -16, 104, 52, () => {
            if (list.moved() || pending) return;
            if (status?.finish === 1) attempt(app, () => run(24122, { id: t.id }));
            else if (id > nextId()) app.toast("先解锁前一神技");
            else go(targets[t.progress[0]?.cli_label] ?? "campaign");
          });
        }
        list.resize(Math.ceil(rows.length / 2) * 144);
      } else {
        const info = cfg.info[`${have.id}_${have.step}`];
        const attrs = info?.attr.map(([key, v]) => `${names[key] ?? key} +${v}`).join("    ") ?? "";
        uiLabel(attrContent, "attributes", attrs, 345, 270, 650, 36, 23);
        const max = have.step >= cfg.max_lev[have.id - 1];
        uiLabel(attrContent, "lucky", max ? "神技已满级" : `祝福值 ${have.lucky}/${info?.max_lucky ?? 0}`, 345, 233, 650, 30, 21, GREEN);
        const costText = (rows: [number, number][]) => rows.map(([id, n]) => `${id === 1 ? "金币" : id === 72001 ? "炼神石" : id === 72002 ? "神技符石" : "道具"} ×${n}`).join("  ");
        uiLabel(attrContent, "level_cost", max ? "" : costText(info?.loss ?? []), 174, 182, 328, 48, 20);
        await uiButton(attrContent, "upgrade", max ? "已满级" : "升级神技", 174, 128, 198, 60, () => {
          if (!max) attempt(app, () => run(24101, { id: have.id, is_auto: 0 }));
        });
        const skillMax = lev >= cfg.skill_max_lev[have.id - 1];
        uiLabel(attrContent, "skill_cost", skillMax ? "技能已满级" : `${costText(up?.lose ?? [])}\n需神技 ${up?.lev_limit ?? 0}级`, 514, 182, 328, 52, 20);
        await uiButton(attrContent, "skill_upgrade", skillMax ? "已满级" : "升级技能", 514, 128, 198, 60, () => {
          if (!skillMax) attempt(app, () => run(24103, { hallows_id: have.id }));
        });
        uiLabel(attrContent, "equip_notice", "出战界面选择穿戴，激活神技技能和主属性", 345, 68, 660, 36, 20);
        await uiButton(attrContent, "go_battle", "去探险", 345, 16, 162, 55, () => go("campaign"));
      }
    };
    const update = (): Promise<void> => {
      queued = true;
      if (!drawing) drawing = (async () => { while (queued) { queued = false; await render(); } })().finally(() => { drawing = undefined; });
      return drawing;
    };
    return { ...w, update };
  }, w => w.close());
  const stops = [
    app.session.on(24100, m => readOwned(m, true)), app.session.on(24107, m => readOwned(m, false)),
    app.session.on(24108, m => { readOwned(m, false); app.toast(`已解锁${config?.base.find(b => b.id === Number(m.id))?.name ?? "神技"}`); }),
    app.session.on(24120, m => readTasks(m, true)), app.session.on(24121, m => readTasks(m, false)),
  ];
  for (const [cmd, read] of [[24100, readOwned], [24120, readTasks]] as const) {
    const m = app.session.last.get(cmd); if (m) read(m, true);
  }
  app.windows.layer("full").once(Node.EventType.NODE_DESTROYED, () => { stops.forEach(stop => stop()); followers.clear(); });
  return {
    async open(isCurrent: () => boolean = () => true) {
      await load();
      if (!isCurrent()) return;
      const gate = config!.open?.[1] ?? 0;
      const progress = () => ({ level: app.store.role.lev, maxStage: Number(app.store.drama?.max_dun_id ?? 0) });
      if (progress().maxStage < gate) {
        const stages = await loadJson<Record<string, [string]>>("tables/dungeons.json").catch(() => undefined);
        if (!isCurrent()) return;
        const locked = entryLock("hallows", progress(), { stage: gate, stageName: stages?.[gate]?.[0] ?? "指定主线关卡" });
        if (locked) { app.toast(locked); return; }
      }
      await refresh();
      if (!isCurrent()) return;
      const w = await win.get();
      if (!isCurrent()) return;
      selected = Math.min(nextId(), config!.base.length);
      await w.update();
      if (!isCurrent()) return;
      const parent = w.root.parent;
      if (parent) w.root.setSiblingIndex(parent.children.length - 1);
      w.show(true);
    },
    refresh, state,
    subscribe(fn: (s: HallowsState) => void) { followers.add(fn); fn(state()); return () => followers.delete(fn); },
  };
}

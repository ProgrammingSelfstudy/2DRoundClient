// World-level help, the original chapter map, and Stronger's four navigation tabs.
import { Color, HorizontalTextAlignment, Label, Mask, Node, Sprite, UITransform, VerticalTextAlignment } from "cc";
import { App, attempt } from "./app";
import { hasFile, loadJson } from "./cdn";
import { CampaignMapTable } from "./campaignhud";
import { INK, WHITE, plainText, uiButton, uiImage, uiLabel, uiNode, uiPanel, uiScroll, uiWindow } from "./moduleui";
import { blockInput } from "./ui";
import { H, W } from "./design";

type GuideRow = { id: number; name: string; desc: string; icon?: number; evt_type?: number; sort?: number; sub_list?: number[]; hero_list?: number[][] };
type GuideTable = Record<string, GuideRow[] | Record<string, GuideRow>>;

export function campaignExtras(app: App, navigate: (target: string) => void) {
  let data: Promise<CampaignMapTable> | undefined;
  const table = () => data ??= loadJson<CampaignMapTable>("tables/campaign_ui.json");
  const world = app.windows.define("popup", async parent => {
    const root = uiNode(parent, "world_level", 0, 140, W, H);
    blockInput(root, W, H);
    const background = root.getChildByName("block")!;
    background.on(Node.EventType.TOUCH_END, () => { root.active = false; });
    const box = await uiImage(root, "world_tip", "ui/common/common.json", "common_1056.png", 0, 0, 430, 290, [16, 16, 1, 1]);
    box.getComponent(Sprite)!.type = Sprite.Type.SLICED;
    const config = await table();
    await uiImage(box, "icon", "ui/common/common.json", "txt_cn_common_90022.png", -155, 100, 44, 44);
    uiLabel(box, "title", "世界等级", -40, 100, 210, 38, 26, WHITE);
    const desc = uiLabel(box, "description", config.world.worldlev_des?.desc ?? "", 0, 4, 360, 132, 23, WHITE);
    desc.horizontalAlign = HorizontalTextAlignment.LEFT;
    const level = uiLabel(box, "level", "", 0, -105, 370, 34, 24, WHITE);
    root.active = false;
    return { root, level };
  }, w => { w.root.active = false; });

  const map = app.windows.define("popup", async parent => {
    const w = await uiWindow(parent, "battledrama/battle_drama_map_windows", ["rank_btn"]);
    const host = w.byName.get("map_layout")!;
    const clip = uiNode(host, "chapter_clip", 0, -20, 690, 900);
    clip.addComponent(Mask).type = Mask.Type.GRAPHICS_RECT;
    const imageHost = uiNode(clip, "chapter", 0, 0, 690, 690);
    const title = w.byName.get("pos_label")!.getComponent(Label)!;
    title.fontSize = 23; title.node.getComponent(UITransform)!.setContentSize(340, 40);
    let chapter = 1, generation = 0;
    const info = uiLabel(host, "selected_stage", "", 0, -520, 490, 45, 24, WHITE);
    info.enableOutline = true; info.outlineWidth = 2;
    const config = await table();
    const paint = async () => {
      const mine = ++generation;
      for (const n of imageHost.children.slice()) n.destroy();
      const layer = uiNode(imageHost, `chapter_${mine}`, 0, 0, 690, 690);
      const ch = config.chapters.find(c => c.chapter_id === chapter);
      if (!ch) return;
      const current = Number(app.store.drama?.dun_id ?? 10010), max = Number(app.store.drama?.max_dun_id ?? 0);
      title.string = `当前关卡：${config.stages[String(current)]?.name ?? ""}`;
      const path = `bg/battle/${ch.map_id}/small_map.webp`;
      const map = hasFile(path) ? await uiImage(layer, "map", "", path, 0, 0, 690, 690).catch(() => null) : null;
      if (mine !== generation || !layer.isValid) { layer.destroy(); return; }
      info.string = ch.name;
      if (!map) {
        uiLabel(layer, "missing_map", "该章节暂无地图图片", 0, 0, 400, 70, 26, WHITE);
        return;
      }
      const points = Object.values(config.stages).filter(s => s.chapter === chapter);
      for (const st of points) {
        if (mine !== generation || !layer.isValid) { layer.destroy(); return; }
        const n = uiNode(layer, `stage_${st.id}`, (st.pos[0] / 1024 - .5) * 690, (st.pos[1] / 1024 - .5) * 690, 42, 44);
        if (st.id === current) await uiImage(n, "pin", "ui/battledrama/battledrama.json", "battledrama_1013.png", 0, 8, 26, 38);
        else {
          const label = uiLabel(n, "number", String(points.indexOf(st) + 1), 0, 0, 40, 32, 19, st.id <= max ? new Color(255, 227, 127, 255) : WHITE);
          label.enableOutline = true; label.outlineWidth = 2; label.outlineColor = new Color(40, 25, 15, 255);
        }
        n.on(Node.EventType.TOUCH_END, () => { info.string = `${st.name} · ${st.id <= max ? "已通关" : st.id === current ? "当前挑战" : "未解锁"}`; });
      }
    };
    await uiButton(host, "previous", "上一章", -190, -430, 150, 56, () => { chapter = Math.max(1, chapter - 1); attempt(app, paint); });
    await uiButton(host, "next", "下一章", 190, -430, 150, 56, () => { chapter = Math.min(config.chapters.length, chapter + 1); attempt(app, paint); });
    w.byName.get("btn_world")!.on(Node.EventType.TOUCH_END, () => { chapter = Number(app.store.drama?.chapter_id ?? 1); attempt(app, paint); });
    w.byName.get("btn_rule")!.on(Node.EventType.TOUCH_END, () => app.toast("点击关卡查看通关状态；左右按钮查看章节，点击世界地图返回当前章节。"));
    return { ...w, async open(current: () => boolean) { chapter = Number(app.store.drama?.chapter_id ?? 1) || 1; await paint(); if (current()) w.show(true); } };
  }, w => w.close());

  const stronger = app.windows.define("popup", async parent => {
    const w = await uiPanel(parent, "我要变强");
    const host = w.byName.get("container")!;
    const config = await loadJson<GuideTable>("tables/stronger_ui.json");
    const viewport = uiNode(host, "guides", 0, -35, 610, 770);
    const list = uiScroll(viewport);
    let generation = 0;
    const values = (name: string) => Object.values(config[name] ?? {}).sort((a, b) => (a.sort ?? a.id) - (b.sort ?? b.id));
    const target = (row: GuideRow): string => {
      if (/快速/.test(row.name)) return "quick";
      if (/远航/.test(row.name)) return "voyage";
      if (/任务|成就/.test(row.name)) return "tasks";
      if (/神技|神器/.test(row.name)) return "hallows";
      if (/英雄|装备|升星|等级|进阶/.test(row.name)) return "heroes";
      if (/挂机|推图|剧情/.test(row.name)) return "campaign";
      return row.name;
    };
    const paint = async (tab: number) => {
      const mine = ++generation; list.clear();
      const rows = tab === 1 ? values("data_stronger_two") : tab === 2 ? values("data_resource_two") : tab === 3 ? values("data_recommand") : values("data_problem");
      let y = 0;
      for (const r of rows) {
        if (mine !== generation) return;
        const description = plainText(r.desc);
        const bodyHeight = tab === 4 ? Math.max(90, Math.ceil(description.length / 24) * 29 + description.split("\n").length * 12) : tab === 3 ? 125 : 66;
        const h = bodyHeight + 70;
        const row = uiNode(list.content, `guide_${r.id}`, 305, -y - h / 2, 604, h - 8);
        const bg = await uiImage(row, "paper", "ui/common/common.json", "common_1034.png", 0, 0, 604, h - 8, [14, 16, 3, 1]);
        bg.getComponent(Sprite)!.type = Sprite.Type.SLICED;
        const title = uiLabel(row, "name", r.name, tab < 3 ? -64 : 0, h / 2 - 31, tab < 3 ? 400 : 560, 35, 25);
        title.horizontalAlign = HorizontalTextAlignment.LEFT;
        const label = uiLabel(row, "description", description, tab < 3 ? -65 : 0, -12, tab < 3 ? 400 : 560, bodyHeight, 22);
        label.horizontalAlign = HorizontalTextAlignment.LEFT; label.verticalAlign = VerticalTextAlignment.TOP;
        if (tab < 3) await uiButton(row, "go", "前往", 235, 0, 112, 54, () => { if (list.moved() > 12) return; w.close(); navigate(target(r)); });
        y += h;
      }
      list.resize(y);
    };
    for (const [i, title] of ["我要变强", "获取资源", "推荐阵容", "常见问题"].entries()) {
      await uiButton(host, `tab_${i}`, title, -231 + i * 154, 410, 149, 54, () => attempt(app, () => paint(i + 1)));
    }
    return { ...w, async open(current: () => boolean, tab: number) { await paint(tab); if (current()) w.show(true); } };
  }, w => w.close());

  return {
    async openWorld(current: () => boolean) { const [w, m] = await Promise.all([world.front(), app.session.request(10905, {}, 10905)]); w.level.string = `当前世界等级：${Number(m.world_lev ?? 0)}级`; if (current()) w.root.active = true; },
    async openMap(current: () => boolean) { await (await map.front()).open(current); },
    async openStronger(current: () => boolean, tab: number) { await (await stronger.front()).open(current, tab); },
  };
}

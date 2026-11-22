// BattleDramaRewardWindow / BattlDramaRewardItem, with the existing server's 13008/13009 reward ledger.
import { HorizontalTextAlignment, Label, Node, Sprite, UITransform } from "cc";
import { App, attempt } from "./app";
import { atlasFrame, loadJson } from "./cdn";
import { buildLayout, LNode } from "./ui";
import { INK, uiImage, uiItem, uiLabel, uiScroll, uiWindow } from "./moduleui";
import type { Msg } from "./shared/proto/codec";

type Reward = { limit: number; floor: number; items: number[][] };
type Table = { rewards: Record<string, Reward>; floors: Record<string, number> };
const list = (v: unknown) => Array.isArray(v) ? v as Msg[] : [];

export function milestoneFeature(app: App) {
  let table: Table | undefined, loading: Promise<Table> | undefined;
  let taken = new Set<number>(), loaded = false, pending = false, refreshWork: Promise<void> | undefined;
  const watchers = new Set<() => void>();
  const data = () => loading ??= loadJson<Table>("tables/milestone_ui.json").then(t => (table = t)).catch(e => { loading = undefined; throw e; });
  const max = () => Number(app.store.drama?.max_dun_id ?? 0);
  const red = () => loaded && !!table && Object.entries(table.rewards).some(([id, r]) => max() >= r.limit && !taken.has(Number(id)));
  const changed = () => { watchers.forEach(f => f()); const w = window.ready(); if (w?.root.active) attempt(app, w.draw); };
  app.session.on(13008, m => { taken = new Set(list(m.list).map(x => Number(x.id))); loaded = true; changed(); });
  app.session.on(13009, m => { if (Number(m.code) === 1) { taken.add(Number(m.id)); changed(); } });
  app.store.watch("drama", changed);

  const window = app.windows.define("popup", async parent => {
    const [t, layout] = await Promise.all([data(), loadJson<LNode>("layouts/battledrama/battle_drama_reward_item.json")]);
    const w = await uiWindow(parent, "battledrama/battle_drama_reward_window", ["no_vedio_image", "no_vedio_label", "title_label_1"]);
    const by = w.byName;
    by.get("win_title")!.getComponent(Label)!.string = "通关奖励";
    await uiImage(by.get("panel_bg")!, "banner", "", "bg/bigbg_61.webp", 0, 0);
    const view = by.get("list_panel")!, width = view.getComponent(UITransform)!.width;
    const scroll = uiScroll(view);
    let rendering: Promise<void> | undefined, dirty = false;
    const draw = (): Promise<void> => {
      dirty = true;
      if (rendering) return rendering;
      rendering = (async () => {
        while (dirty && w.root.isValid) {
          dirty = false;
          scroll.clear();
          const rank = ([id, r]: [string, Reward]) => taken.has(Number(id)) ? 2 : max() >= r.limit ? 0 : 1;
          const entries = Object.entries(t.rewards).sort((a, b) => rank(a) - rank(b) || Number(a[0]) - Number(b[0]));
          const currentFloor = t.floors[String(max())] ?? 0;
          for (let i = 0; i < entries.length; i++) {
            if (dirty || !w.root.isValid) break;
            const [id, r] = entries[i];
            const cell = await buildLayout(layout, scroll.content, { panelImages: true });
            cell.root.setPosition((width - 600) / 2, -i * 172 - 168, 0);
            const cb = cell.byName, title = cb.get("name_label")!.getComponent(Label)!;
            title.string = `通关${r.floor}关(${currentFloor}/${r.floor})`;
            title.fontSize = 22; title.lineHeight = 26; title.color = INK;
            title.horizontalAlign = HorizontalTextAlignment.LEFT;
            title.node.getComponent(UITransform)!.setContentSize(540, 30);
            const claimed = taken.has(Number(id)), eligible = max() >= r.limit;
            cb.get("img_received")!.active = claimed;
            const button = cb.get("comfirm_btn")!;
            button.active = !claimed;
            button.getChildByName("label")!.getComponent(Label)!.string = pending ? "领取中" : eligible ? "领取" : "前往";
            button.getComponent(Sprite)!.spriteFrame = await atlasFrame("ui/common/common.json", eligible ? "common_1017.png" : "common_1018.png");
            button.on(Node.EventType.TOUCH_END, () => {
              if (scroll.moved() || pending || taken.has(Number(id))) return;
              if (!eligible) return w.close();
              attempt(app, async () => {
                pending = true;
                button.getChildByName("label")!.getComponent(Label)!.string = "领取中";
                try {
                  const reply = await app.session.request(13009, { id: Number(id) }, 13009);
                  if (Number(reply.code) !== 1) app.toast(String(reply.msg || "领取失败"));
                  else app.toast(String(reply.msg || "领取成功"));
                  await refresh();
                } finally { pending = false; changed(); }
              });
            });
            const holder = cb.get("item_scrollview")!;
            for (let j = 0; j < r.items.length; j++) {
              const [item, count] = r.items[j];
              await uiItem(holder, item, count, 49.625 + j * 99.25, 45.5, 0.75);
            }
          }
          scroll.resize(entries.length * 172);
          if (!loaded) uiLabel(scroll.content, "loading", "奖励状态加载中…", width / 2, -35, width, 40);
        }
      })().finally(() => { rendering = undefined; });
      return rendering;
    };
    return { ...w, draw };
  }, w => w.close());

  const refresh = (): Promise<void> => refreshWork ??= Promise.all([data(), app.session.request(13008, {}, 13008)])
    .then(() => { changed(); }).finally(() => { refreshWork = undefined; });
  return {
    async open(isCurrent: () => boolean = () => true) {
      await refresh();
      if (!isCurrent()) return;
      const w = await window.front();
      if (!isCurrent()) return;
      await w.draw();
      if (isCurrent()) w.show(true);
    },
    close() { window.hide(); }, refresh, red,
    subscribe(f: () => void) { watchers.add(f); return () => { watchers.delete(f); }; },
  };
}

import { Color, Node, type EventTouch } from "cc";
import { attempt, type App } from "./app";
import { buildAltarFusion } from "./altarfusion";
import { buildAltarOffer, buildAltarPreview } from "./altaroffer";
import { ALTAR_TABLE, type AltarArt } from "./altarwidgets";
import { hasFile, loadJson } from "./cdn";
import { H, W } from "./design";
import { buildDungeonConfirm, buildDungeonRuleTip } from "./dungeonresults";
import type { DungeonReward } from "./dungeonrules";
import { COMMON, dungeonTap, dungeonText, dungeonWindow } from "./dungeonwidgets";
import type { Hero, PartnerTable } from "./herocell";
import { buildHeroGrowthDialog } from "./herogrowthdialog";
import { readGrowthRefund, type StarRequest } from "./herogrowthrules";
import { place } from "./inventorydialog";
import { uiImage, uiNode } from "./moduleui";
import type { Msg } from "./shared/proto/codec";
import { blockInput, solidSprite } from "./ui";

export function altarFeature(app: App, inspect: (bid: number, star: number) => Promise<void>, shown: (visible: boolean) => void) {
  const { session, store, windows } = app;
  let visit = 0, tab = 1, pending = false;
  let stock = { protectedIds: new Set<number>(), changing: 0 };
  const preview = windows.define("popup", p => buildAltarPreview(p, false), w => w.close());
  const offer = windows.define("popup", p => buildAltarPreview(p, true), w => w.close());
  const highStar = windows.define("popup", buildDungeonConfirm, w => w.close());
  const dialog = windows.define("popup", p => buildHeroGrowthDialog(p, text => app.toast(text)), w => w.close());
  const rules = windows.define("popup", buildDungeonRuleTip, w => { w.root.active = false; });
  const active = (id: number) => id === visit && !!page.ready()?.root.activeInHierarchy;
  const popupOff = () => { preview.hide(); offer.hide(); highStar.hide(); dialog.hide(); rules.hide(); };

  function close() {
    ++visit;
    page.hide();
    popupOff();
    shown(false);
  }
  function rule(text: string, button: Node, event: EventTouch) {
    const current = visit;
    attempt(app, async () => {
      const view = await rules.front();
      if (active(current)) view.open(text, button, event, 540);
    });
  }
  async function refresh() {
    const [formations, seer] = await Promise.all([
      session.request(11213, { type_list: [{ type: 0 }, { type: 1 }] }, 11213), session.request(23214, {}, 23214),
      store.refreshHeroes(), session.request(10500, {}, 10500),
    ]);
    const protectedIds = new Set(((formations.info ?? []) as Msg[]).flatMap(f => ((f.pos_info ?? []) as Msg[]).map(p => Number(p.id))));
    const changing = Number(seer.partner_id);
    if (changing) protectedIds.add(changing);
    return { protectedIds, changing };
  }
  async function reconcile(id: number) {
    await app.ensureConnected();
    const latest = await refresh();
    if (!active(id)) return;
    stock = latest;
    page.ready()!.refresh();
  }
  function fusion(request: StarRequest) {
    if (pending) return;
    pending = true;
    const current = visit;
    attempt(app, async () => {
      let refund: DungeonReward[] = [];
      const off = session.on(12742, msg => { refund = readGrowthRefund(msg); });
      try {
        await app.ensureConnected();
        if (!active(current)) return;
        const reply = await session.request(11005, request, 11005);
        if (active(current)) app.toast(String(reply.msg || (Number(reply.result) === 1 ? "融合成功" : "融合失败")));
        if (active(current) && Number(reply.result) === 1 && refund.length) {
          const view = await dialog.front();
          if (active(current)) view.showRefund(refund);
        }
      } finally {
        off();
        try { await reconcile(current); } finally { pending = false; }
      }
    });
  }
  function offering(heroes: Hero[], actionable: boolean) {
    if (pending) return;
    pending = true;
    const current = visit, list = heroes.map(h => ({ partner_id: h.partner_id }));
    const live = () => active(current) && tab === 2;
    attempt(app, async () => {
      let submitted = false;
      try {
        await app.ensureConnected();
        if (!live()) return;
        const reply = await session.request(11075, { list }, 11075);
        if (!live()) return;
        if (Number(reply.code) !== 1) { app.toast(String(reply.msg || "献祭预览失败")); return; }
        const gains = ((reply.list ?? []) as Msg[]).map((row): DungeonReward => [Number(row.id), Number(row.num)]);
        const window = await (actionable ? offer : preview).front();
        if (!live() || !await window.open(gains, live) || !live()) return;
        if (heroes.some(h => h.star >= 5)) {
          const confirm = await highStar.front();
          if (!live() || !await confirm.open("本次献祭含有5星或以上英雄，是否确认献祭？") || !live()) return;
        }
        page.ready()!.play();
        await new Promise<void>(resolve => setTimeout(resolve, 1200));
        if (!live()) return;
        submitted = true;
        const result = await session.request(11076, { list }, 11076);
        if (live()) app.toast(String(result.msg || (Number(result.code) === 1 ? "献祭成功" : "献祭失败")));
      } finally {
        try { if (submitted) await reconcile(current); } finally { pending = false; }
      }
    });
  }

  const page = windows.define("full", async parent => {
    const [built, art, partners] = await Promise.all([dungeonWindow(parent, "hero/hero_reset_window", false),
      loadJson<AltarArt>(ALTAR_TABLE), loadJson<PartnerTable>("tables/partners.json")]);
    const { root, byName } = built;
    const at = (name: string) => byName.get(name)!;
    const shade = uiNode(root, "altar_backdrop", W / 2, H / 2, W * 3, H * 3);
    shade.setSiblingIndex(0);
    solidSprite(shade, Color.BLACK);
    blockInput(shade, W * 3, H * 3);
    const container = at("reset_container");
    const common = { roster: () => store.heroes, protectedIds: () => stock.protectedIds, busy: () => pending,
      notice: (text: string) => app.toast(text) };
    const [fuse, sacrifice] = await Promise.all([
      buildAltarFusion(container, art, partners, { ...common, submit: fusion, changing: () => stock.changing,
        inspect: (bid, star) => attempt(app, () => inspect(bid, star)), rules: (b, e) => rule(art.fusionRule, b, e),
        count: id => store.items.reduce((sum, slot) => sum + (slot.base_id === id ? slot.quantity : 0), 0),
        picker(hero, picker) {
          const current = visit;
          attempt(app, async () => {
            const view = await dialog.front();
            if (active(current) && tab === 1) view.openPicker(hero, picker);
          });
        },
      }),
      buildAltarOffer(container, partners, { ...common, rules: (b, e) => rule(art.offerRule, b, e), preview: offering }),
    ]);
    const strip = at("tab_container");
    strip.setSiblingIndex(strip.parent!.children.length - 1);
    const tabs = [at("tab_btn_1"), at("tab_btn_2")];
    strip.setPosition(-(tabs[0].position.x + tabs[1].position.x) / 2, strip.position.y, 0);
    for (const child of strip.children) child.active = tabs.includes(child);
    tabs.forEach((button, i) => {
      dungeonText(button.getChildByName("title")!, i ? "献祭" : "融合");
      dungeonTap(button, () => { if (!pending && tab !== i + 1) select(i + 1); });
    });
    const back = await uiImage(at("main_container"), "altar_close", COMMON, "common_1028.png", 0, 0);
    place(back, 670, 1146);
    dungeonTap(back, close);
    function select(target: number, preferred?: number) {
      tab = target;
      tabs.forEach((button, i) => { button.getChildByName("select_bg")!.active = i + 1 === tab; });
      fuse.root.active = tab === 1;
      sacrifice.root.active = tab === 2;
      if (tab === 1) fuse.show(0, preferred); else sacrifice.show();
    }
    return { root, select, play: sacrifice.play, refresh: () => tab === 1 ? fuse.refresh() : sacrifice.refresh() };
  }, w => { w.root.active = false; });

  return { close, async open(preferred?: number) {
    if (!hasFile(ALTAR_TABLE)) { app.toast("祭坛资源暂未开放"); return; }
    const current = ++visit;
    await app.ensureConnected();
    if (current !== visit) return;
    const [window, latest] = await Promise.all([page.front(), refresh()]);
    if (current !== visit) return;
    stock = latest;
    window.select(1, preferred);
    window.root.active = true;
    shown(true);
  } };
}

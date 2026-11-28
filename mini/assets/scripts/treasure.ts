import { Node } from "cc";
import { attempt, type App } from "./app";
import { hasFile, loadJson } from "./cdn";
import { buildDungeonConfirm, buildDungeonRuleTip } from "./dungeonresults";
import type { DungeonReward } from "./dungeonrules";
import { itemName, loadInventoryArt } from "./inventorydialog";
import type { Msg } from "./shared/proto/codec";
import { canClaim, readWheel, rows, TREASURE_TABLE, type DrawMode, type TreasureArt, type Wheel, type WheelType } from "./treasuredata";
import { treasureShopFeature } from "./treasureshop";
import { buildTreasurePage, buildTreasureResult } from "./treasureview";

type Visit = { type: WheelType; wheels: Map<WheelType, Wheel>; art: TreasureArt; busy: boolean; result?: 0 | DrawMode };
export function treasureFeature(app: App, visible: (shown: boolean) => void) {
  const { session, store, windows } = app;
  const shop = treasureShopFeature(app);
  let serial = 0, visit: Visit | undefined, timer: ReturnType<typeof setInterval> | undefined;
  let offset = 0;
  const clock = (m?: Msg) => { if (Number(m?.time) > 0) offset = Number(m!.time) - Math.floor(Date.now() / 1000); };
  clock(session.last.get(1169));
  const now = () => Math.floor(Date.now() / 1000) + offset;
  const tickets = (id: number) => store.items.reduce((sum, slot) => sum + (slot.base_id === id ? slot.quantity : 0), 0);
  const confirm = windows.define("popup", buildDungeonConfirm, w => w.close());
  const tip = windows.define("popup", buildDungeonRuleTip, w => { w.root.active = false; });
  const result = windows.define("popup", async p => buildTreasureResult(p, await loadInventoryArt(), dismiss, () => {
    const mode = visit?.result;
    if (mode) { dismiss(); draw(mode, true); }
  }), w => { w.root.active = false; });
  const page = windows.define("full", async p => {
    const [art, inventory] = await Promise.all([loadJson<TreasureArt>(TREASURE_TABLE), loadInventoryArt()]);
    return buildTreasurePage(p, art, inventory, {
      close, tab, draw, refresh, claim, shop: () => action(() => shop.open()),
      rules(button, event) {
        const v = visit;
        if (!v || v.busy) return;
        attempt(app, async () => { const w = await tip.front(); if (visit === v) w.open(v.art.rules[v.type - 1], button, event, 520); });
      },
      odds() { if (visit && !visit.busy) page.ready()?.probabilities(visit.type, store.role.lev); },
    });
  }, w => w.hide());

  function dismiss() {
    result.hide();
    if (visit) visit.result = undefined;
  }
  function close() {
    serial++;
    if (timer !== undefined) clearInterval(timer);
    timer = undefined;
    visit = undefined;
    shop.close(); confirm.hide(); tip.hide(); result.hide(); page.hide();
    visible(false);
  }
  function paint() {
    const v = visit, w = v?.wheels.get(v.type);
    if (!v || !w) return;
    const option = v.art.draws.find(d => d.wheel === v.type && d.mode === 1)!;
    page.ready()?.paint(w, v.wheels, tickets(option.cost[0]), now());
  }
  function snapshot(v: Visit, msg: Msg) {
    for (const row of rows(msg.dial_data)) {
      const type = Number(row.type) as WheelType;
      v.wheels.set(type, readWheel(row));
    }
  }
  async function open() {
    if (!hasFile(TREASURE_TABLE)) { app.toast("幸运探宝暂未开放"); return; }
    close();
    const id = serial;
    await app.ensureConnected();
    if (id !== serial) return;
    const [art, screen, msg] = await Promise.all([loadJson<TreasureArt>(TREASURE_TABLE), page.front(), session.request(16637, {}, 16637)]);
    if (id !== serial) return;
    const v: Visit = { type: 1, art, wheels: new Map(), busy: false };
    snapshot(v, msg);
    if (!v.wheels.has(1) || !v.wheels.has(2)) { app.toast("探宝盘面读取失败"); return; }
    visit = v; screen.root.active = true; visible(true); paint();
    timer = setInterval(() => { const w = v.wheels.get(v.type); if (w) screen.tick(w.end, now()); }, 1000);
  }
  function tab(type: WheelType) {
    const v = visit;
    if (!v || v.busy || v.result !== undefined || v.type === type) return;
    const option = v.art.draws.find(d => d.wheel === type && d.mode === 1)!;
    if (store.role.lev < option.level) { app.toast("人物等级" + option.level + "级开启"); return; }
    v.type = type; paint();
  }
  function action(work: (v: Visit, w: Wheel) => Promise<void>) {
    const v = visit, w = v?.wheels.get(v.type);
    if (!v || !w || v.busy || v.result !== undefined) return;
    v.busy = true;
    attempt(app, async () => {
      try { await app.ensureConnected(); if (visit === v) await work(v, w); }
      finally { v.busy = false; }
    });
  }
  async function submit(v: Visit, old: Wheel, cmd: number, req: Msg) {
    const reply = await session.request(cmd, req, cmd);
    if (visit !== v) return;
    if (Number(reply.code) !== 1) { app.toast(String(reply.msg || "操作失败")); return; }
    // Original servers may push 16639 before the reply, the local gateway can push it afterwards.
    if (v.wheels.get(v.type) === old) {
      const msg = await session.request(16637, {}, 16637);
      if (visit !== v) return;
      snapshot(v, msg); paint();
    }
    return reply;
  }
  async function prizes(v: Visit, loot: DungeonReward[], mode?: DrawMode) {
    const popup = await result.front();
    if (visit !== v) return;
    v.result = mode ?? 0;
    const count = mode ? v.art.draws.find(d => d.wheel === v.type && d.mode === mode)!.count : 0;
    popup.show(loot, count);
  }
  function draw(mode: DrawMode, again = false) {
    action(async (v, w) => {
      const option = v.art.draws.find(d => d.wheel === v.type && d.mode === mode)!;
      if (store.role.vipLev < option.vip) { app.toast("VIP" + option.vip + "开启"); return; }
      if (tickets(option.cost[0]) < option.cost[1]) { app.toast("探宝券不足"); return; }
      const reply = await submit(v, w, again ? 16643 : 16638, { type: v.type, type2: mode });
      if (!reply) return;
      const target = Number(rows(reply.awards3)[0]?.pos);
      if (!again && target >= 1 && target <= 8) {
        const view = page.ready()!;
        for (let step = 0; step < 16 + target; step++) {
          if (visit !== v) return;
          view.highlight(1 + step % 8);
          await new Promise(resolve => setTimeout(resolve, step < 14 ? 33 : 74));
        }
      }
      if (visit !== v) return;
      const loot: DungeonReward[] = [...rows(reply.awards1), ...rows(reply.awards2)].map(item => [Number(item.bid), Number(item.num)]);
      await prizes(v, loot, mode);
    });
  }
  function refresh() {
    action(async (v, w) => {
      if (w.end > now()) {
        const cost = v.art.refresh[1];
        if (store.assets.gold < cost) { app.toast("钻石不足"); return; }
        const dialog = await confirm.front();
        if (visit !== v || !await dialog.open("消耗" + cost + "钻石刷新本次转盘？") || visit !== v) return;
      }
      if (await submit(v, w, 16642, { type: v.type })) page.ready()?.highlight(0);
    });
  }
  function claim(index: number) {
    action(async (v, w) => {
      const gift = v.art.gifts.filter(g => g.wheel === v.type)[index];
      if (!gift) return;
      if (!canClaim(w, gift)) {
        const art = await loadInventoryArt();
        if (visit === v) app.toast(w.claimed.includes(gift.id) ? "已经领取过了" : gift.lucky + "幸运值可领取" + itemName(art.items, gift.reward[0]) + " ×" + gift.reward[1]);
        return;
      }
      if (await submit(v, w, 16640, { type: v.type, id: gift.id })) await prizes(v, [gift.reward]);
    });
  }
  const off = [session.on(1169, clock), store.watch("bag", paint),
    session.on(16639, m => {
      if (!visit) return;
      const type = Number(m.type) as WheelType;
      visit.wheels.set(type, readWheel(m, visit.wheels.get(type))); paint();
    }),
    session.on(16641, m => {
      const w = visit?.wheels.get(Number(m.type) as WheelType);
      if (w) { w.log = rows(m.log_list); paint(); }
    }), session.onDisconnect(close)];
  windows.layer("full").once(Node.EventType.NODE_DESTROYED, () => { close(); off.forEach(fn => fn()); });
  return { open, close };
}

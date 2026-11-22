// OnlineGiftWindow: the original twelve online reward tiers; the server owns time and claims.
import { Label, Node, Sprite, UITransform } from "cc";
import { App, attempt } from "./app";
import { loadJson, spriteFrame } from "./cdn";
import { GREEN, INK, uiItem, uiLabel, uiScroll, uiWindow } from "./moduleui";
import type { Msg } from "./shared/proto/codec";

interface Tier { index: number; time: number; items: [number, number][] }
export interface OnlineGiftState { item: number; count: number; remaining: number; claimable: boolean; visible: boolean }
const clock = (v: number) => [Math.floor(v / 3600), Math.floor(v / 60) % 60, v % 60].map(n => String(n).padStart(2, "0")).join(":");

export function onlineGiftFeature(app: App) {
  let tiers: Tier[] = [], loading: Promise<void> | undefined, refreshing: Promise<void> | undefined;
  let elapsed = 0, sampled = 0, received = false, claiming = false;
  let claimed = new Set<number>();
  const followers = new Set<(s: OnlineGiftState) => void>();
  const load = () => loading ??= loadJson<Tier[]>("tables/online_gift.json").then(t => { tiers = t; }).catch(e => { loading = undefined; throw e; });
  const seconds = () => elapsed + (sampled ? Math.max(0, Math.floor((Date.now() - sampled) / 1000)) : 0);
  const state = (): OnlineGiftState => {
    const next = tiers.find(t => !claimed.has(t.time));
    const remaining = next ? Math.max(0, next.time - seconds()) : 0;
    return { item: next?.items[0]?.[0] ?? 0, count: next?.items[0]?.[1] ?? 0, remaining, claimable: received && !!next && remaining === 0, visible: received && !!next };
  };
  const notify = () => { const s = state(); followers.forEach(fn => fn(s)); win.ready()?.update(); };
  const read = (m: Msg) => {
    elapsed = Number(m.time ?? 0); sampled = Date.now(); received = true;
    claimed = new Set(((m.list ?? []) as Msg[]).map(r => Number(r.time)));
    notify();
  };
  const refresh = (): Promise<void> => {
    if (!refreshing) refreshing = load().then(() => app.session.request(10926, {}, 10926)).then(() => {}).finally(() => { refreshing = undefined; });
    return refreshing;
  };
  const claim = async (tier: Tier) => {
    if (claiming || claimed.has(tier.time)) return;
    if (seconds() < tier.time) return app.toast(`再在线 ${clock(tier.time - seconds())} 可领取`);
    claiming = true;
    try {
      const r = await app.session.request(10927, { time: tier.index }, 10927);
      app.toast(String(r.msg ?? ""));
      if (Number(r.code) === 1) claimed.add(tier.time);
      await refresh();
    } finally { claiming = false; notify(); }
  };
  const win = app.windows.define("popup", async parent => {
    await load();
    const w = await uiWindow(parent, "onlinegift/onlinegift_windows");
    const bg = w.byName.get("bg")!, sf = await spriteFrame("bg/action/txt_cn_online_gift.webp");
    const sprite = bg.getComponent(Sprite) ?? bg.addComponent(Sprite);
    sprite.spriteFrame = sf; sprite.sizeMode = Sprite.SizeMode.CUSTOM;
    bg.getComponent(UITransform)!.setContentSize(sf.originalSize.width, sf.originalSize.height);
    bg.setScale(1, 1, 1); // the CSB stores the 0.3 start of playEnterAnimatianByObj; the settled original is full-size
    const list = uiScroll(w.byName.get("goods_con")!);
    const labels: Label[] = [];
    for (let i = 0; i < tiers.length; i++) {
      const tier = tiers[i], x = 69 + (i % 4) * 139, y = -52 - Math.floor(i / 4) * 117;
      const icon = await uiItem(list.content, tier.items[0][0], tier.items[0][1], x, y, .78);
      labels.push(uiLabel(list.content, `state_${i}`, "", x, y - 51, 132, 24, 18));
      icon.on(Node.EventType.TOUCH_END, () => { if (!list.moved()) attempt(app, () => claim(tier)); });
    }
    list.resize(Math.ceil(tiers.length / 4) * 117);
    const time = w.byName.get("textTime")!.getComponent(Label)!;
    const update = () => {
      const next = tiers.find(t => !claimed.has(t.time));
      time.string = next ? clock(Math.max(0, next.time - seconds())) : "全部已领取";
      tiers.forEach((t, i) => {
        const got = claimed.has(t.time), can = seconds() >= t.time;
        labels[i].string = got ? "已领取" : can ? "可领取" : `${Math.floor(t.time / 60)}分${t.time % 60 ? `${t.time % 60}秒` : ""}`;
        labels[i].color = !got && can ? GREEN : INK;
      });
    };
    return { ...w, update };
  }, w => w.close());
  const stop = app.session.on(10926, read);
  const last = app.session.last.get(10926);
  if (last) read(last);
  let ticks = 0;
  const timer = setInterval(() => {
    if (!received || (!followers.size && !win.ready()?.root.active)) return;
    notify();
    if (++ticks % 60 === 0) attempt(app, refresh); // resample after reconnects and the server's daily reset
  }, 1000);
  app.windows.layer("popup").once(Node.EventType.NODE_DESTROYED, () => { clearInterval(timer); stop(); followers.clear(); });
  return {
    async open(isCurrent: () => boolean = () => true) {
      await refresh();
      if (!isCurrent()) return;
      const w = await win.get();
      if (!isCurrent()) return;
      w.update();
      const parent = w.root.parent;
      if (parent) w.root.setSiblingIndex(parent.children.length - 1);
      w.show(true);
    },
    refresh, state,
    subscribe(fn: (s: OnlineGiftState) => void) { followers.add(fn); fn(state()); return () => followers.delete(fn); },
  };
}

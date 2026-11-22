import { Node } from "cc";
import { attempt, type App } from "./app";
import type { HeroDetail, HeroInfo } from "./herodetail";
import { STAR_RECIPES } from "./herogrowthdata";
import { buildHeroGrowthDialog } from "./herogrowthdialog";
import { readGrowthRefund, type Cost, type GrowthAction } from "./herogrowthrules";
import type { Msg } from "./shared/proto/codec";

const ACTIONS = {
  level: { cmd: 11003, label: "升级", log: "heroLevel" },
  advance: { cmd: 11004, label: "进阶", log: "heroAdvance" },
  star: { cmd: 11005, label: "升星", log: "heroStar" },
  lock: { cmd: 11015, label: "锁定", log: "heroLock" },
} as const;

type Dialog = Awaited<ReturnType<typeof buildHeroGrowthDialog>>;

function sameState(a: HeroInfo, b: HeroInfo): boolean {
  return a.bid === b.bid && a.star === b.star && a.lev === b.lev && (a.break_lev ?? 0) === (b.break_lev ?? 0) &&
    !!a.locked === !!b.locked && !!a.resonating === !!b.resonating && !!a.temporary === !!b.temporary;
}

export function heroGrowth(app: App, openOwned: (detail: HeroDetail, hero: HeroInfo) => Promise<void>) {
  const { store, session } = app;
  const popup = app.windows.define("popup", async parent => {
    const w = await buildHeroGrowthDialog(parent);
    const offAssets = store.watch("assets", w.refresh);
    const offBag = store.watch("bag", w.refresh);
    w.root.once(Node.EventType.NODE_DESTROYED, () => { offAssets(); offBag(); });
    return w;
  }, w => w.close());

  let busy = false;
  const find = (h: HeroInfo) => store.heroes.find(x => x.partner_id === h.partner_id);
  const readBag = () => session.request(10500, {}, 10500);
  const available = (id: number) => {
    if (id === 1) return store.assets.coin;
    if (id === 3) return store.assets.gold;
    if (id === 22) return store.assets.heroExp;
    return store.items.filter(item => item.base_id === id).reduce((total, item) => total + item.quantity, 0);
  };
  const redraw = (d: HeroDetail, h: HeroInfo) => {
    const current = find(h);
    if (!d.isShowing(h)) return undefined;
    if (current) attempt(app, () => openOwned(d, current));
    else d.close();
    return current;
  };

  function submit(d: HeroDetail, h: HeroInfo, action: GrowthAction, request: () => Msg | null, dialog?: Dialog) {
    if (busy || !d.isShowing(h)) return;
    busy = true;
    dialog?.setPending(true);
    attempt(app, async () => {
      try {
        await app.ensureConnected();
        if (!d.isShowing(h) || (dialog && !dialog.isOpen())) return;
        const current = find(h), payload = request();
        if (!current || !sameState(h, current) || !payload) {
          dialog?.close();
          redraw(d, h);
          app.toast("英雄或材料已更新，请重新选择");
          return;
        }
        const { cmd, label, log } = ACTIONS[action];
        app.log.record(log, h.bid);
        let refund: Cost[] = [];
        const unlisten = action === "star" ? session.on(12742, msg => { refund = readGrowthRefund(msg); }) : undefined;
        let reply: Msg;
        try {
          reply = await session.request(cmd, payload, cmd);
        } catch {
          dialog?.close();
          try {
            await app.ensureConnected();
            await Promise.all([store.refreshHeroes(), readBag()]);
            redraw(d, h);
          } catch (err) {
            console.warn("hero growth refresh:", (err as Error).message);
          }
          app.toast(`${label}结果尚未确认，请核对英雄和背包`);
          return;
        } finally {
          unlisten?.();
        }
        if (Number(reply.result) !== 1) {
          app.toast(String(reply.msg || `${label}失败`));
          return;
        }
        dialog?.close();
        const updated = redraw(d, h);
        if (action === "star") {
          // 11005 pushes bag deltas. The full bag response also carries the equipment bag.
          try {
            await readBag();
          } catch {
            app.toast("升星成功，背包同步失败，请重新打开背包核对");
          }
          if (dialog && refund.length && updated && d.isShowing(updated)) {
            await popup.front();
            if (d.isShowing(updated)) dialog.showRefund(updated, refund);
            return;
          }
        }
        if (action !== "level") app.toast(String(reply.msg || `${label}成功`));
      } finally {
        busy = false;
        dialog?.setPending(false);
      }
    });
  }

  return (detail: HeroDetail) => {
    detail.onGrowth((action, h, advance) => {
      if (busy || !detail.isShowing(h)) return;
      if (action === "level" || action === "lock") {
        submit(detail, h, action, () => action === "level"
          ? { partner_id: h.partner_id }
          : { partner_id: h.partner_id, type: h.locked ? 0 : 1 });
        return;
      }
      const recipe = STAR_RECIPES[h.bid]?.[h.star + 1];
      if (action === "advance" && (!advance || h.star < advance.minStar)) {
        if (advance) app.toast(`英雄达到${advance.minStar}星后可进阶`);
        return;
      }
      if (action === "star" && !recipe) {
        app.toast("当前星级无法继续升星");
        return;
      }
      busy = true;
      attempt(app, async () => {
        try {
          await app.ensureConnected();
          if (!detail.isShowing(h)) return;
          const [dialog] = await Promise.all([popup.front(), readBag(), action === "star" && store.refreshHeroes()]);
          if (!detail.isShowing(h)) return;
          const current = find(h);
          if (!current || !sameState(h, current)) {
            redraw(detail, h);
            app.toast("英雄状态已更新");
            return;
          }
          if (action === "advance") {
            dialog.openAdvance(h, advance!, available, () => submit(detail, h, action, () =>
              advance!.cost.every(([id, cost]) => available(id) >= cost) ? { partner_id: h.partner_id } : null, dialog));
          } else {
            dialog.openStar(h, recipe, { heroes: () => store.heroes, available },
              payload => submit(detail, h, action, payload, dialog));
          }
        } finally {
          busy = false;
        }
      });
    });
  };
}

import { Node } from "cc";
import { App, attempt } from "./app";
import { loadJson } from "./cdn";
import { buildSummonPage } from "./summonpage";
import { buildSummonResult } from "./summonresult";
import { ADVANCED_SUMMON, POINT_SUMMON, DrawCount, DrawOffer, SummonPrices, drawOffer } from "./summonrules";
import type { Msg } from "./shared/proto/codec";

const rows = (v: Msg[string] | undefined): Msg[] => Array.isArray(v) ? v : [];

export function summonFeature(app: App, onVisibility: (shown: boolean) => void, lineup: () => void) {
  const { windows, session, store } = app;
  let config: { group: SummonPrices; scoreGoal: number };
  let free = 0, freeEnd = 0, rareRemaining = 0;
  let generation = 0, shown = false, busy = false;
  let resultGeneration = 0;
  let resultSize: DrawCount = 1;
  let timer: ReturnType<typeof setInterval> | undefined;
  let refreshing: Promise<void> | undefined;
  let nextRefresh = 0;

  const page = windows.define("full", parent => buildSummonPage(parent, {
    draw: times => attempt(app, () => choose(times)), close, lineup,
    drawWithPoints: () => attempt(app, () => submit(1, { kind: 3, itemId: 23, amount: config.scoreGoal }, generation, POINT_SUMMON)),
    popup: windows.layer("popup"),
  }), w => w.show(false));
  const result = windows.define("popup", parent => buildSummonResult(parent, times => choose(times).catch(err => app.toast((err as Error).message)), () => {
    ++resultGeneration;
    paint();
  }), w => w.close());

  function balance(id: number) {
    if (id === 3) return store.assets.gold;
    return store.items.reduce((sum, slot) => slot.base_id === id ? sum + slot.quantity : sum, 0);
  }
  function offer(times: DrawCount) {
    return drawOffer(config.group, times, free, balance);
  }
  function paint() {
    if (!shown || !config) return;
    const single = offer(1), ten = offer(10);
    page.ready()?.render({
      single, ten, tickets: balance(config.group.item_once[0][0]),
      points: Number(session.last.get(10302)?.recruit_hero ?? 0), pointTarget: config.scoreGoal,
      freeEnd, rareRemaining, busy,
    });
    const repeat = resultSize === 1 ? single : ten;
    const w = result.ready();
    if (w?.root.active) {
      const ticket = (resultSize === 1 ? config.group.item_once : config.group.item_five)[0];
      const [id, need] = repeat.kind === 5 ? [repeat.itemId, repeat.amount] : ticket;
      if (repeat.kind === 1) w.setCost("本次免费");
      else w.setCost(`${balance(id)}/${need}`, id);
      w.setBusy(busy);
    }
  }
  function refresh() {
    if (!refreshing) {
      refreshing = session.request(23200, {}, 23200).then(m => {
        const group = rows(m.recruit_list).find(g => Number(g.group_id) === ADVANCED_SUMMON);
        const single = group && rows(group.draw_list).find(d => Number(d.times) === 1);
        if (!single) throw new Error("未能读取高级召唤次数");
        const kv = rows(single.kv_list);
        free = Number(kv.find(k => Number(k.key) === 4)?.val ?? 0);
        freeEnd = Number(kv.find(k => Number(k.key) === 5)?.val ?? 0);
        rareRemaining = Number(m.must_five_num ?? 0);
        paint();
      }).finally(() => { refreshing = undefined; });
    }
    return refreshing;
  }
  const stops = [
    store.watch("bag", paint), store.watch("assets", paint),
    session.on(23202, m => {
      if (Number(m.group_id) !== ADVANCED_SUMMON) return;
      free = Number(m.free_times); freeEnd = Number(m.free_cd_end);
      paint();
    }),
  ];
  windows.layer("full").once(Node.EventType.NODE_DESTROYED, () => {
    close();
    for (const stop of stops) stop();
  });
  function close() {
    ++generation;
    clearInterval(timer);
    result.hide(); page.hide();
    if (shown) { shown = false; onVisibility(false); }
  }
  async function open() {
    if (shown) return;
    const mine = ++generation;
    await app.ensureConnected();
    if (mine !== generation) return;
    const [w, table] = await Promise.all([
      page.front(), loadJson<typeof config>("tables/summon_ui.json"), refresh(), store.refreshHeroes(),
    ]);
    if (mine !== generation) return;
    config = table; shown = true;
    onVisibility(true); w.show(true); paint();
    clearInterval(timer);
    timer = setInterval(() => {
      const now = Date.now();
      if (freeEnd > 0 && freeEnd * 1000 <= now && now >= nextRefresh) {
        nextRefresh = now + 15000;
        attempt(app, refresh);
      }
    }, 1000);
  }
  async function choose(times: DrawCount) {
    if (!shown || busy) return;
    const cost = offer(times), mine = generation;
    if (cost.kind === 3) {
      const gain = (times === 1 ? config.group.exchange_once_gain : config.group.exchange_five_gain)[0];
      page.ready()!.confirm(`是否花费${cost.amount}钻石购买${gain[1]}英雄经验，获赠${times}次高级召唤？`, () => {
        attempt(app, () => submit(times, cost, mine));
      });
    } else await submit(times, cost, mine);
  }
  async function submit(times: DrawCount, cost: DrawOffer, mine: number, group = ADVANCED_SUMMON) {
    const resultAtStart = resultGeneration;
    const current = () => shown && mine === generation && resultGeneration === resultAtStart;
    if (!current() || busy) return;
    const skipAnimation = page.ready()!.skipAnimation();
    const beforeBids = new Set(store.heroes.map(h => h.bid));
    const matches = (cmd: number, m: Msg) => {
      if (cmd === 23201) return Number(m.group_id) === group && Number(m.times) === times && Number(m.flag) === 0;
      // These notices are also used by other features. A recharge notice, for
      // example, is not a response to a summon request.
      if (cmd === 12741) return /^(?:英雄背包.*召唤|召唤所需资源不足|该召唤奖励暂不可用)/.test(String(m.msg ?? ""));
      return (cost.kind === 4 || cost.kind === 5) && Number(m.bid) === cost.itemId && Number(m.num) < Number(m.need_num);
    };
    let received = false;
    busy = true; paint();
    try {
      await app.ensureConnected();
      if (!current()) return;
      const { cmd, msg: reply } = await session.requestAny(23201, { group_id: group, times, recruit_type: cost.kind },
        [23201, 12741, 12745], matches);
      if (cmd !== 23201) {
        if (!current()) return;
        const w = page.ready()!;
        if (cmd === 12741) w.reject(String(reply.msg));
        else w.rejectItem(Number(reply.bid), Number(reply.need_num), Number(reply.num));
        return;
      }
      if (rows(reply.partner_bids).length + rows(reply.partner_chips).length !== times) throw new Error("召唤回包与本次请求不符");
      received = true;
      if (group === ADVANCED_SUMMON) rareRemaining = Number(reply.must_five_num ?? 0);
      try {
        // The server pushes newly granted instances, currency and tickets before it answers this roster request.
        await store.refreshHeroes();
      } catch (err) {
        if (current()) app.toast(`召唤已完成，请在英雄背包核对结果。 ${(err as Error).message}`);
      }
      if (!current()) return;
      const w = await result.front();
      if (!current()) return;
      resultSize = times;
      // Opening the window sets it active before its first asynchronous entrance effect.
      const opening = w.open(reply, skipAnimation, current, beforeBids);
      paint();
      await opening;
    } catch (err) {
      // A lost acknowledgement may already have spent the currency. Only query state on recovery.
      await Promise.allSettled([refresh(), store.refreshHeroes(), session.request(10500, {}, 10500)]);
      if (current()) {
        const message = (err as Error).message;
        app.toast(message === "not connected" ? "连接已断开，请重新进入游戏" : received ? message : "召唤结果尚未确认，请查看英雄背包后再试");
      }
    } finally {
      busy = false; paint();
    }
  }
  return { open, close };
}

import { Node } from "cc";
import type { App } from "./app";
import type { FormationFeature } from "./formation";
import { guildBattle, GUILD_FORM } from "./guildbattle";
import { bossActions, guildIdentity, int, manager, numberText, rows, str, type GuildBoss, type GuildRules, type GuildSkills } from "./guildmodel";
import { amountText, buildGuildPage, type GuildAction, type GuildPageData, type GuildSection } from "./guildpage";
import { buildGuildDialog, type GuildChoice } from "./guildwidgets";
import type { Msg } from "./shared/proto/codec";
import { H5_GUILD_VIEW } from "./shared/proto/h5guild";

export function guildFeature(app: App, formation: FormationFeature) {
  const { session, windows, store } = app;
  let identity = guildIdentity(session.last.get(10301));
  let section: GuildSection = identity.guildId ? "members" : "browse";
  let rules: GuildRules | undefined;
  let data: GuildPageData = {};
  let keyword = "", browsePage = 1, selectedCareer = 3;
  let shown = false, loading = false, busy = false, fighting = false;
  let generation = 0, reading = 0;
  let refreshTimer: ReturnType<typeof setTimeout> | undefined;
  let bossReset: ReturnType<typeof setTimeout> | undefined;
  const playBoss = guildBattle(app);

  const page = windows.define("page", async parent => buildGuildPage(parent, {
    show,
    refresh: () => { if (!loading && !busy) void refresh(); },
    search: (name, target) => { keyword = name; browsePage = target; show("browse"); },
    career: id => { selectedCareer = id; show("skills"); },
    act: action => { void mutate(action); },
    dialog,
    fight: boss => { void prepareFight(boss); },
    itemCount,
  }), w => { w.root.active = false; });
  const popup = windows.define("popup", async parent => buildGuildDialog(parent), w => w.close());

  function player() {
    return {
      level: store.role.lev, vip: store.role.vipLev, power: store.role.power,
      coin: store.assets.coin, gold: store.assets.gold, contribution: int(session.last.get(10302)?.guild),
    };
  }
  function itemCount(id: number) {
    return store.items.filter(item => item.base_id === id).reduce((total, item) => total + item.quantity, 0);
  }
  const current = (at: number) => shown && generation === at;
  const request = (cmd: number, body: Msg = {}) => session.request(cmd, body, cmd);

  async function readView<T>(view: number, career = 0): Promise<T> {
    const reply = await request(H5_GUILD_VIEW, { view, career });
    if (int(reply.code) !== 1) throw new Error(str(reply.msg) || "无法读取公会数据");
    return JSON.parse(str(reply.data)) as T;
  }

  async function readPage(target: GuildSection, guildId: number): Promise<GuildPageData> {
    switch (target) {
      case "browse":
        return { list: await request(13501, { page: browsePage, flag: keyword ? 2 : 1, name: keyword, num: 6 }) };
      case "create":
        return {};
      case "members": {
        const [info, roster] = await Promise.all([request(13518), request(13519)]);
        if (int(info.gid) !== guildId) throw new Error("公会已变更，请刷新");
        return { info, people: rows(roster.members) };
      }
      case "applications":
        return { people: rows((await request(13507, { page: 1, num: 50 })).guids) };
      case "settings":
        return { info: await request(13518) };
      case "donate":
        return { donation: await request(13523) };
      case "skills": {
        const skills = await readView<GuildSkills>(1, selectedCareer);
        if (skills.guildId !== guildId) throw new Error("公会已变更，请刷新");
        return { skills };
      }
      case "boss":
      case "rank": {
        const boss = await readView<GuildBoss>(2);
        if (boss.guildId !== guildId) throw new Error("公会已变更，请刷新");
        const ranking = target === "rank" ? await request(21319, { boss_id: boss.bossId, start_num: 1, end_num: 50 }) : undefined;
        return { boss, ranking };
      }
    }
  }

  function render(message = "") {
    page.ready()?.render(section, identity, player(), rules, data, keyword, loading, message);
  }
  function scheduleBossReset() {
    clearTimeout(bossReset);
    const wait = int(data.boss?.state.ref_time) * 1000 - Date.now();
    if (data.boss && wait > 0) bossReset = setTimeout(scheduleRefresh, wait + 1000);
  }
  async function refresh(clear = true, message = "") {
    if (!shown) return;
    const read = ++reading, at = generation, tab = section, guildId = identity.guildId;
    const valid = () => current(at) && read === reading;
    loading = true;
    if (clear) {
      data = {};
      render();
    }
    try {
      await app.ensureConnected();
      if (!valid()) return;
      const [config, next] = await Promise.all([rules ?? readView<GuildRules>(0), readPage(tab, guildId)]);
      if (!valid()) return;
      rules = config;
      data = next;
      loading = false;
      render(message);
      scheduleBossReset();
    } catch {
      if (!valid()) return;
      loading = false;
      render("公会数据读取失败，请点「刷新」重试");
    }
  }
  function scheduleRefresh() {
    clearTimeout(refreshTimer);
    if (!shown || busy || fighting) return;
    refreshTimer = setTimeout(() => {
      if (shown && !busy && !loading) void refresh(false);
    }, 150);
  }
  function show(next: GuildSection) {
    if (!shown || busy || fighting) return;
    popup.hide();
    generation++;
    section = next;
    void refresh();
  }
  async function open() {
    if (shown) return;
    const at = ++generation;
    const window = await page.front();
    if (at !== generation) return;
    shown = true;
    window.root.active = true;
    section = identity.guildId ? "members" : "browse";
    await refresh();
  }
  function close() {
    generation++;
    shown = false;
    clearTimeout(refreshTimer);
    clearTimeout(bossReset);
    page.hide();
    popup.hide();
  }

  function dialog(title: string, body: string, options?: GuildChoice[]) {
    const at = generation;
    void popup.front().then(window => {
      if (current(at) && !busy) window.open(title, body, options);
    });
  }
  async function result(reply: Msg, swept: boolean) {
    const awards = rows(reply.award_list).map(row => [int(row.bid), int(row.num)] as [number, number]);
    const note = `${str(reply.target_role_name)}\n造成伤害 ${numberText(int(reply.all_dps))}\n${amountText(awards)}`;
    const at = generation;
    const window = await popup.front();
    if (current(at)) window.open(swept ? "扫荡结算" : "挑战结算", note);
  }

  async function mutate(action: GuildAction) {
    if (!shown || loading || busy) return;
    const at = generation;
    busy = true;
    page.ready()?.message("正在提交…");
    let pending = false;
    try {
      await app.ensureConnected();
      if (!current(at)) return;
      if (action.verify) {
        if (action.cmd === 21305) await request(10500);
        const fresh = await readView<GuildBoss>(2);
        if (!current(at)) return;
        if (fresh.guildId !== identity.guildId || !action.verify(fresh)) {
          await refresh(false, "公会 Boss 状态已变化，请重新确认");
          return;
        }
      }
      if (action.cmd === 23705 && data.skills) {
        const quoted = data.skills;
        const fresh = await readView<GuildSkills>(1, quoted.career);
        if (!current(at)) return;
        if (fresh.level !== quoted.level || fresh.resetGold !== quoted.resetGold) {
          await refresh(false, "重置消耗已更新，请重新确认");
          return;
        }
      }
      pending = true;
      const reply = await request(action.cmd, action.body);
      pending = false;
      if (!current(at)) return;
      const message = str(reply.msg);
      if (int(reply.code) !== 1) {
        page.ready()?.message(message || "操作失败，请刷新状态");
        return;
      }
      if (action.cmd === 21317) await result(reply, true);
      if (current(at)) await refresh(false, message || "操作成功");
    } catch {
      if (current(at)) await refresh(false, pending ? "操作结果待确认，请核对最新公会状态" : "连接未恢复，请刷新后重试");
    } finally {
      busy = false;
    }
  }

  async function prepareFight(boss: GuildBoss) {
    if (!shown || busy || loading) return;
    const at = generation;
    const isOpen = () => current(at) && section === "boss";
    try {
      await app.ensureConnected();
      if (isOpen()) await formation.open(() => challenge(boss, at), { kind: GUILD_FORM, isOpen });
    } catch (error) {
      if (isOpen()) page.ready()?.message((error as Error).message);
    }
  }
  async function challenge(quote: GuildBoss, at: number) {
    if (!current(at) || busy || loading) return;
    busy = fighting = true;
    try {
      await app.ensureConnected();
      if (!current(at)) return;
      const boss = await readView<GuildBoss>(2);
      if (!current(at)) return;
      if (boss.guildId !== quote.guildId || boss.bossId !== quote.bossId || !bossActions(boss, player()).canFight) {
        await refresh(false, "公会 Boss 状态已变化，请重新选择挑战");
        return;
      }
      page.ready()?.message("正在进入战斗…");
      const reply = await playBoss(boss.bossId);
      if (current(at)) {
        await result(reply, false);
        await refresh(false);
      }
    } catch (error) {
      if (current(at)) await refresh(false, (error as Error).message);
    } finally {
      busy = fighting = false;
    }
  }

  const stops = [
    session.on(10301, msg => {
      const next = guildIdentity(msg);
      const changed = next.guildId !== identity.guildId;
      const permissionsChanged = next.post !== identity.post;
      identity = next;
      if (!shown || (!changed && !permissionsChanged)) return;
      popup.hide();
      generation++;
      if (changed) section = next.guildId ? "members" : "browse";
      else if (!manager(next.post) && (section === "applications" || section === "settings")) section = "members";
      void refresh();
    }),
    session.on(13542, () => { if (section === "members") scheduleRefresh(); }),
    session.on(13573, () => { if (section === "applications") scheduleRefresh(); }),
    session.on(13575, () => { if (section === "donate") scheduleRefresh(); }),
    session.on(21300, () => { if (section === "boss" || section === "rank") scheduleRefresh(); }),
  ];
  windows.layer("page").once(Node.EventType.NODE_DESTROYED, () => {
    close();
    for (const stop of stops) stop();
  });
  return { open, close, fighting: () => fighting };
}

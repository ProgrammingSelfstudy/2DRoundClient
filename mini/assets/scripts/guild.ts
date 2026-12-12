import { Node } from "cc";
import type { App } from "./app";
import { loadJson } from "./cdn";
import type { FormationFeature } from "./formation";
import { guildBattle } from "./guildbattle";
import { buildGuildBoss, buildGuildBossRank, buildGuildBossResult } from "./guildbossview";
import { bossActions, GUILD_FORM, guildIdentity, H5_GUILD_VIEW, int, manager, rows, str,
  type GuildAction, type GuildArt, type GuildBoss, type GuildRules, type GuildSection, type GuildSkills } from "./guildmodel";
import { buildGuildApplications, buildGuildDonate, buildGuildEntry, buildGuildHome, buildGuildMembers, buildGuildNotice,
  type GuildContext, type GuildEntry, type GuildPageApi } from "./guildpage";
import { buildGuildSkills } from "./guildskillview";
import { guildConfirm, guildHost, type GuildDialog } from "./guildwidgets";
import type { Msg } from "./shared/proto/codec";

export function guildFeature(app: App, formation: FormationFeature, redbags: () => void) {
  const { session, windows, store } = app;
  let identity = guildIdentity(session.last.get(10301));
  let section: GuildSection = identity.guildId ? "home" : "browse";
  let rules: GuildRules | undefined, art: GuildArt | undefined;
  let homeInfo: Msg | undefined, mountedInfo: Msg | undefined;
  let keyword = "", offset = 0, onlyOpen = false, selectedCareer = 3;
  let list: Msg | undefined, skills: GuildSkills | undefined;
  let shown = false, loading = false, busy = false, fighting = false, choosing = false;
  let generation = 0, reading = 0;
  let refreshTimer: ReturnType<typeof setTimeout> | undefined, bossReset: ReturnType<typeof setTimeout> | undefined;

  const page = windows.define("page", async parent => guildHost(parent, "guild_page"), w => w.close());
  const detail = windows.define("popup", async parent => guildHost(parent, "guild_detail"), w => w.close());
  const dialogs = windows.define("popup", async parent => guildHost(parent, "guild_dialog"), w => w.close());
  const playBoss = guildBattle(app);

  const player = () => ({
    level: store.role.lev, vip: store.role.vipLev, power: store.role.power,
    coin: store.assets.coin, gold: store.assets.gold, contribution: int(session.last.get(10302)?.guild),
  });
  const itemCount = (id: number) => store.items.reduce((total, item) => total + (item.base_id === id ? item.quantity : 0), 0);
  const request = (cmd: number, body: Msg = {}) => session.request(cmd, body, cmd);
  const current = (at: number) => shown && generation === at;
  const notify = (message: string) => { if (shown) app.toast(message); };
  const context = (): GuildContext => ({ identity, player: player(), art: art!, rules: rules! });

  async function readView<T>(view: number, career = 0): Promise<T> {
    const reply = await request(H5_GUILD_VIEW, { view, career });
    if (int(reply.code) !== 1) throw new Error(str(reply.msg) || "无法读取公会数据");
    return JSON.parse(str(reply.data)) as T;
  }

  async function openDialog(draw: GuildDialog) {
    const at = generation;
    const modal = await dialogs.front();
    if (!current(at)) return;
    await modal.draw(parent => draw(parent, modal.close), () => current(at));
  }

  const api: GuildPageApi = {
    redbags,
    open: next => { void switchTo(next); },
    act: action => { void mutate(action); },
    dialog(draw) {
      if (loading || busy || fighting) return;
      void openDialog(draw).catch(error => notify((error as Error).message));
    },
    confirm(title, message, action, ok) {
      api.dialog((parent, close) => guildConfirm(parent, close, title, message, action && (() => api.act(action)), ok));
    },
    notify,
  };

  function readList(pageNumber: number, search: string) {
    return request(13501, { page: pageNumber, flag: search ? 2 : 1, name: search, num: 20 });
  }

  async function drawEntry(host: Awaited<ReturnType<typeof page.get>>, target: GuildEntry, valid: () => boolean) {
    await host.draw(parent => buildGuildEntry(parent, target, context(), api, {
      list, keyword, onlyOpen, offset,
      search(name) {
        if (loading || busy) return;
        keyword = name; offset = 0;
        void refresh();
      },
      filter() {
        if (loading || busy) return;
        onlyOpen = !onlyOpen; offset = 0;
        if (onlyOpen && !rows(list?.guilds).some(g => int(g.members_num) < int(g.members_max)) &&
          int(list?.page) < int(list?.page_total)) void loadMore(0);
        else void drawEntry(host, target, valid).catch(error => notify((error as Error).message));
      },
      more: scrollOffset => { void loadMore(scrollOffset); },
    }), valid);
  }

  async function loadMore(scrollOffset: number) {
    if (loading || busy || !shown || (section !== "browse" && section !== "search") || !list) return;
    const at = generation, target = section, previous = list;
    if (int(previous.page) >= int(previous.page_total)) return;
    loading = true;
    try {
      await app.ensureConnected();
      const next = await readList(int(previous.page) + 1, target === "search" ? keyword : "");
      if (!current(at)) return;
      const merged = new Map(rows(previous.guilds).map(row => [int(row.gid), row]));
      for (const row of rows(next.guilds)) merged.set(int(row.gid), row);
      list = { ...next, guilds: Array.from(merged.values()) };
      offset = scrollOffset;
      await drawEntry(await page.get(), target, () => current(at));
    } catch (error) {
      if (current(at)) notify((error as Error).message);
    } finally {
      if (current(at)) loading = false;
    }
  }

  async function refresh() {
    if (!shown) return;
    const at = generation, turn = ++reading, target = section, guildId = identity.guildId;
    const valid = () => current(at) && turn === reading;
    loading = true;
    try {
      await app.ensureConnected();
      if (!valid()) return;
      rules ??= await readView<GuildRules>(0);
      art ??= await loadJson<GuildArt>("tables/guild_ui.json");
      if (!valid()) return;
      const host = await page.get();
      if (!guildId) {
        if (target !== "browse" && target !== "create" && target !== "search") return;
        list = target === "browse" || (target === "search" && keyword) ? await readList(1, target === "search" ? keyword : "") : undefined;
        if (valid()) await drawEntry(host, target, valid);
        return;
      }
      if (!homeInfo || target === "home" || target === "members" || target === "donate") {
        const info = await request(13518);
        if (!valid()) return;
        if (int(info.gid) !== guildId) throw new Error("公会已变更，请刷新");
        homeInfo = info;
      }
      if (!host.root.active || mountedInfo !== homeInfo) {
        const info = homeInfo;
        await host.draw(parent => buildGuildHome(parent, context(), api, info), valid);
        if (!valid()) return;
        mountedInfo = info;
      }
      if (target === "home") return;
      const view = await detail.get();
      if (!valid()) return;
      if (!view.root.active) {
        const dialog = dialogs.ready()?.root;
        if (!dialog?.active) view.root.setSiblingIndex(view.root.parent!.children.length - 1);
        else if (view.root.getSiblingIndex() > dialog.getSiblingIndex()) view.root.setSiblingIndex(dialog.getSiblingIndex());
      }
      switch (target) {
        case "members": {
          const [roster, requests] = await Promise.all([request(13519), manager(identity.post) ? request(13573) : undefined]);
          if (valid()) await view.draw(parent => buildGuildMembers(parent, context(), api, homeInfo!, rows(roster.members), !!int(requests?.code)), valid);
          break;
        }
        case "applications": {
          const reply = await request(13507, { page: 1, num: 50 });
          if (valid()) await view.draw(parent => buildGuildApplications(parent, api, rows(reply.guids)), valid);
          break;
        }
        case "notice": {
          const reply = await request(13577);
          if (valid()) await view.draw(parent => buildGuildNotice(parent, api, rows(reply.guild_log_info_list)), valid);
          break;
        }
        case "donate": {
          const state = await request(13523);
          if (valid()) await view.draw(parent => buildGuildDonate(parent, context(), api, homeInfo!, state), valid);
          break;
        }
        case "skills": {
          const quote = await readView<GuildSkills>(1, selectedCareer);
          if (!valid()) return;
          if (quote.guildId !== guildId) throw new Error("公会已变更，请刷新");
          skills = quote;
          await view.draw(parent => buildGuildSkills(parent, context(), api, quote, id => {
            if (id === selectedCareer || busy) return;
            selectedCareer = id; void refresh();
          }, itemCount), valid);
          break;
        }
        case "boss":
        case "rank": {
          const boss = await readView<GuildBoss>(2);
          if (!valid()) return;
          if (boss.guildId !== guildId) throw new Error("公会已变更，请刷新");
          const rank = await request(21319, { boss_id: boss.bossId, start_num: 1, end_num: target === "boss" ? 3 : 50 });
          if (!valid()) return;
          await view.draw(parent => target === "boss" ? buildGuildBoss(parent, context(), api, boss, rank, prepareFight, itemCount)
            : buildGuildBossRank(parent, api, rank, store.role), valid);
          const remaining = int(boss.state.ref_time) * 1000 - Date.now();
          if (valid() && remaining > 0) {
            clearTimeout(bossReset);
            bossReset = setTimeout(scheduleRefresh, remaining + 1000);
          }
          break;
        }
      }
    } catch (error) {
      if (valid()) notify((error as Error).message || "公会数据读取失败，请重新打开页面");
    } finally {
      if (valid()) loading = false;
    }
  }

  async function switchTo(next: GuildSection) {
    if (!shown || busy || fighting) return;
    if (next === "applications" && !manager(identity.post)) return;
    if (next !== section) {
      generation++;
      section = next;
      keyword = ""; offset = 0;
      dialogs.hide(); detail.hide();
      clearTimeout(bossReset);
    }
    await refresh();
  }

  async function open() {
    if (shown) return;
    identity = guildIdentity(session.last.get(10301));
    section = identity.guildId ? "home" : "browse";
    const at = ++generation;
    shown = true;
    try {
      await page.front();
      if (current(at)) await refresh();
    } catch (error) {
      if (current(at)) close();
      throw error;
    }
  }

  function close() {
    generation++;
    shown = loading = false;
    keyword = ""; offset = 0; list = undefined; homeInfo = mountedInfo = undefined;
    clearTimeout(refreshTimer); clearTimeout(bossReset);
    page.hide(); detail.hide(); dialogs.hide();
  }

  function scheduleRefresh() {
    clearTimeout(refreshTimer);
    if (!shown || busy || choosing) return;
    refreshTimer = setTimeout(() => {
      if (shown && !busy && !loading && !choosing) void refresh();
    }, 120);
  }

  async function settlement(reply: Msg, swept: boolean) {
    await openDialog((parent, close) => buildGuildBossResult(parent, close, api, art!, reply, swept, store.heroes));
  }

  async function mutate(action: GuildAction) {
    if (!shown || loading || busy || fighting) return;
    const at = generation;
    busy = true;
    let pending = false;
    try {
      await app.ensureConnected();
      if (!current(at)) return;
      if (action.verify) {
        if (action.cmd === 21305) await request(10500);
        const fresh = await readView<GuildBoss>(2);
        if (!current(at)) return;
        if (fresh.guildId !== identity.guildId || !action.verify(fresh)) {
          notify("公会 Boss 状态已变化，请重新确认");
          await refresh();
          return;
        }
      }
      if (action.cmd === 23705 && skills) {
        const quoted = skills, fresh = await readView<GuildSkills>(1, quoted.career);
        if (!current(at)) return;
        if (fresh.guildId !== identity.guildId || fresh.level !== quoted.level || fresh.resetGold !== quoted.resetGold) {
          notify("重置消耗已更新，请重新确认");
          await refresh();
          return;
        }
      }
      pending = true;
      const reply = await request(action.cmd, action.body);
      pending = false;
      if (!current(at)) {
        // The successful create can already have been followed by the new membership push.
        if (action.cmd === 13500 && identity.guildId && int(reply.code) === 1 && reply.msg) notify(str(reply.msg));
        return;
      }
      if (int(reply.code) !== 1) { notify(str(reply.msg) || "操作失败"); return; }
      if (action.cmd === 21317) await settlement(reply, true);
      else if (reply.msg) notify(str(reply.msg));
      if (current(at)) await refresh();
    } catch (error) {
      if (!current(at)) return;
      notify(pending ? "操作结果待确认，正在读取最新公会状态" : (error as Error).message);
      await refresh();
    } finally { busy = false; }
  }

  async function prepareFight(boss: GuildBoss) {
    if (!shown || busy || loading || choosing) return;
    const at = generation;
    const isOpen = () => current(at) && section === "boss";
    choosing = true;
    try {
      await app.ensureConnected();
      if (isOpen()) await formation.open(() => challenge(boss, at), { kind: GUILD_FORM, isOpen });
    } catch (error) {
      if (isOpen()) notify((error as Error).message);
    } finally { choosing = false; }
  }

  async function challenge(quote: GuildBoss, at: number) {
    if (!current(at) || busy) return;
    busy = fighting = true;
    try {
      await app.ensureConnected();
      if (!current(at)) return;
      const boss = await readView<GuildBoss>(2);
      if (!current(at)) return;
      if (boss.guildId !== quote.guildId || boss.bossId !== quote.bossId ||
        int(boss.state.ref_time) !== int(quote.state.ref_time) || !bossActions(boss, player()).canFight) {
        notify("公会 Boss 状态已变化，请重新选择挑战");
        await refresh();
        return;
      }
      // The battle layer is below the bottom bar and popups. Hide the boss window during playback.
      detail.hide();
      const reply = await playBoss(boss.bossId, art!, () => current(at));
      if (!current(at)) return;
      await settlement(reply, false);
      if (current(at)) await refresh();
    } catch (error) {
      if (!current(at)) return;
      notify((error as Error).message);
      await refresh();
    } finally { busy = fighting = false; }
  }

  const stops = [
    session.on(10301, msg => {
      const next = guildIdentity(msg), changed = next.guildId !== identity.guildId;
      const permissions = next.post !== identity.post;
      identity = next;
      if (!shown) return;
      if (!changed && !permissions) {
        if (section !== "create" && section !== "search") scheduleRefresh();
        return;
      }
      generation++;
      if (changed) { page.hide(); homeInfo = mountedInfo = undefined; }
      dialogs.hide(); detail.hide();
      section = next.guildId ? "home" : "browse";
      void refresh();
    }),
    session.on(13542, () => { if (section === "members" || section === "home") scheduleRefresh(); }),
    session.on(13573, () => {
      // 13573 is also requested when entering member management. Its reply supplies the badge.
      if (section === "applications") scheduleRefresh();
    }),
    session.on(13575, () => { if (section === "donate" || section === "home") scheduleRefresh(); }),
    session.on(13578, () => { if (section === "notice") scheduleRefresh(); }),
    session.on(21300, () => { if (section === "boss" || section === "rank") scheduleRefresh(); }),
  ];
  windows.layer("page").once(Node.EventType.NODE_DESTROYED, () => {
    close();
    for (const stop of stops) stop();
  });
  return { open, close, fighting: () => fighting };
}

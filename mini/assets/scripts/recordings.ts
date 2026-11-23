import { Node } from "cc";
import { attempt, type App } from "./app";
import type { ArenaCombat } from "./arenacombat";
import { recordingsApi, type ArenaPlusArt, type Recording } from "./arenaplusdata";
import { arenaPlusVisit, plusConfirm } from "./arenapluswidgets";
import { buildPersonalRecordings, buildRecordings, type RecordingsActions } from "./recordingsview";

export function recordingsFeature(app: App, combat: ArenaCombat, art: () => Promise<ArenaPlusArt>) {
  const { windows } = app;
  const api = recordingsApi(app.session), visit = arenaPlusVisit(app);
  let generation = 0, opened = false, tab = 98, entries: Recording[] = [], likes = 0, more = false, start = 1;
  let personal: 1 | 99 | undefined, privateRows: Recording[] = [], sharing: Recording | undefined;

  const run = (action: (current: () => boolean) => Promise<void>) => {
    if (opened) attempt(app, () => visit.run(generation, action));
  };
  const actions: RecordingsActions = {
    close,
    select(type) {
      if (type === tab && entries.length) return;
      run(async current => {
        tab = type;
        await refresh(current);
      });
    },
    personal(type) {
      run(async current => {
        const view = await privatePage.front();
        if (!current()) return;
        personal = type;
        privateRows = [];
        view.set(type, [], "正在读取录像…");
        view.show(true);
        try {
          const data = await api.privatePage(type);
          if (current() && personal === type) { privateRows = data; view.set(type, data); }
        } catch (error) {
          if (current() && personal === type) view.set(type, [], "读取失败，请重新打开");
          throw error;
        }
      });
    },
    more() {
      if (!more) return;
      run(async current => {
        const next = await api.publicPage(tab, start);
        if (!current()) return;
        start += next.entries.length;
        more = next.more;
        const seen = new Set(entries.map(row => row.id));
        entries = entries.concat(next.entries.filter(row => !seen.has(row.id)));
        paint(true);
      });
    },
    like: row => run(async current => {
      const message = await api.like(row);
      if (!current()) return;
      likes++;
      update(row.id, old => ({ ...old, liked: true, likes: old.likes + 1 }));
      app.toast(message || "点赞成功");
    }),
    collect: row => run(async current => {
      const message = await api.collect(row);
      if (!current()) return;
      update(row.id, old => ({ ...old, collected: !row.collected }));
      app.toast(message);
    }),
    share: row => run(async current => {
      const view = await shareBox.front();
      if (!current()) return;
      sharing = row;
      view.set("将这场战斗公开到录像馆？");
      view.show(true);
    }),
    replay: row => run(async current => {
      const config = await art();
      if (await combat.replay(row.id, row.a.server, type => config.maps[type] ?? 0, current, row.combat) && current()) {
        update(row.id, old => ({ ...old, plays: old.plays + 1 }));
      }
    }),
  };

  const page = windows.define("popup", parent => buildRecordings(parent, actions), view => view.show(false));
  const privatePage = windows.define("popup", parent => buildPersonalRecordings(parent, { ...actions, close: () => privatePage.hide() }), view => {
    personal = undefined;
    view.show(false);
  });
  const shareBox = windows.define("popup", parent => plusConfirm(parent, () => shareBox.hide(), () => {
    const row = sharing;
    shareBox.hide();
    if (!row) return;
    run(async current => {
      const message = await api.share(row);
      if (!current()) return;
      update(row.id, old => ({ ...old, shares: old.shares + 1 }));
      app.toast(message || "分享成功");
    });
  }), view => { sharing = undefined; view.show(false); });

  function paint(keepPosition: boolean) {
    page.ready()?.set(tab, entries, likes, more, "", keepPosition);
    if (personal) privatePage.ready()?.set(personal, privateRows, "", keepPosition);
  }
  function update(id: number, change: (row: Recording) => Recording) {
    entries = entries.map(row => row.id === id ? change(row) : row);
    privateRows = privateRows.map(row => row.id === id ? change(row) : row);
    if (personal === 99) privateRows = privateRows.filter(row => row.collected);
    paint(true);
  }
  async function refresh(current: () => boolean) {
    const view = page.ready()!;
    entries = [];
    more = false;
    view.set(tab, [], likes, false, "正在读取录像…");
    try {
      const data = await api.publicPage(tab, 1);
      if (!current()) return;
      entries = data.entries;
      start = entries.length + 1;
      more = data.more;
      paint(false);
    } catch (error) {
      if (current()) view.set(tab, [], likes, false, "读取失败，点击页签重试");
      throw error;
    }
  }
  function close() {
    generation = visit.advance();
    opened = false;
    page.hide(); privatePage.hide(); shareBox.hide();
  }
  windows.layer("popup").once(Node.EventType.NODE_DESTROYED, close);

  return { close, async open() {
    close();
    const id = generation;
    const view = await page.front();
    await visit.idle();
    if (!visit.current(id) || !view.root.isValid) return;
    opened = true;
    tab = 98;
    likes = 0;
    view.set(tab, [], likes, false, "正在读取录像…");
    view.show(true);
    await visit.run(id, async current => {
      await refresh(current);
      if (!current()) return;
      const count = await api.todayLikes();
      if (current()) { likes = count; paint(true); }
    });
  } };
}

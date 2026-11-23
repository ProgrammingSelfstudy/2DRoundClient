import { Node } from "cc";
import { attempt, type App } from "./app";
import { hasFile } from "./cdn";
import { dungeonRows } from "./dungeonrules";
import { PROFILE_DATA, profileData, type DecorTab, type SpaceTab } from "./playerprofiledata";
import { buildBackdropLooks, buildFrameLooks, buildModelLooks, buildTitleLooks, type LookTab } from "./playerprofilelook";
import { profileSettings } from "./playerprofilesettings";
import { profileSections } from "./playerprofilespace";
import { buildAvatarPicker, buildPlayerProfile, buildProfileRename } from "./playerprofileview";
import type { Msg } from "./shared/proto/codec";

const SHOWCASE = 22; // PartnerConst.Fun_Form.PersonalSpace

export function playerProfileFeature(app: App) {
  const { session, store, windows } = app;
  let visit = 0, writing = false, decoration = 0;
  let spaceTab: SpaceTab = 1, decorTab: DecorTab = 1;
  let look: { root: Node; finish(id: number): void } | undefined;
  let display = new Map<number, number>();
  const reads = new Map<number, Promise<Msg>>();
  const tap = (action: () => Promise<unknown>) => attempt(app, action);
  const profile = windows.define("popup", async parent => buildPlayerProfile(parent, {
    close,
    rename: () => tap(openRename),
    avatar: () => tap(() => openDecor(1)),
    decorate: tab => tap(() => openDecor(tab)),
    select: tab => tap(() => selectTab(tab)),
    settings: () => tap(settings.open),
    unavailable: () => app.toast("暂未开放"),
  }, await profileData()), w => { w.root.active = false; });
  const avatar = windows.define("popup", parent => buildAvatarPicker(parent, closeDecor, id => tap(() => setAvatar(id)), app.toast,
    tab => { if (tab !== decorTab) tap(() => openDecor(tab)); }, hasFile(PROFILE_DATA)), view => { view.root.active = false; });
  const rename = [false, true].map(chooseSex => windows.define("popup", parent => buildProfileRename(parent,
    closeRename, (name, sex) => tap(() => setName(name, sex)), app.toast, chooseSex), w => { w.root.active = false; }));

  const alive = (at: number) => at === visit && !!profile.ready()?.root.activeInHierarchy;
  const settings = profileSettings(app, () => alive(visit));
  const sections = profileSections(app);
  const stopRole = store.watch("role", () => { if (alive(visit)) profile.ready()!.render(store.role); });
  const stopHeroes = store.watch("heroes", paintLineup);
  windows.layer("popup").once(Node.EventType.NODE_DESTROYED, () => { stopRole(); stopHeroes(); sections.close(); });

  function paintLineup() {
    if (!alive(visit)) return;
    const heroes = new Map(store.heroes.map(hero => [hero.partner_id, hero]));
    profile.ready()!.lineup(Array.from({ length: 6 }, (_, i) => heroes.get(display.get(i + 1) ?? 0)));
  }

  async function open() {
    if (alive(visit)) return;
    const at = ++visit;
    const w = await profile.front();
    if (at !== visit || !w.root.isValid) return;
    display.clear();
    spaceTab = 1;
    w.select(1);
    w.render(store.role);
    w.root.active = true;
    paintLineup();
    await app.ensureConnected();
    if (!alive(at)) return;
    const [{ msg }] = await Promise.all([
      session.requestAny(11211, { type: SHOWCASE }, [11211], (_, reply) => Number(reply.type) === SHOWCASE),
      store.refreshHeroes(),
      w.data && read(23300),
    ]);
    if (!alive(at)) return;
    display = new Map(dungeonRows(msg.pos_info).map(row => [Number(row.pos), Number(row.id)]));
    paintLineup();
  }

  function read(cmd: number) {
    let work = reads.get(cmd);
    if (!work) {
      work = session.request(cmd, {}, cmd).finally(() => { reads.delete(cmd); });
      reads.set(cmd, work);
    }
    return work;
  }

  async function selectTab(tab: SpaceTab) {
    const at = visit, view = profile.ready();
    if (!alive(at) || !view || tab === spaceTab) return;
    if (tab !== 1) {
      const limit = view.limits[tab - 1];
      if (!limit || !view.data) { app.toast("暂未开放"); return; }
      if (store.role.lev < limit.val) { app.toast(limit.desc); return; }
      await app.ensureConnected();
      if (!alive(at)) return;
    }
    spaceTab = tab;
    view.select(tab);
    if (tab === 1) { sections.close(); return; }
    try { await sections.open(view.content, tab, view.data!); }
    catch (err) {
      if (alive(at) && spaceTab === tab) { spaceTab = 1; view.select(1); }
      throw err;
    }
  }

  function clearLook() {
    if (look) { look.root.active = false; look.root.destroy(); look = undefined; }
  }

  function closeDecor() {
    decoration++;
    clearLook();
    avatar.hide();
  }

  async function openDecor(tab: DecorTab) {
    const at = visit, data = profile.ready()?.data;
    if (!alive(at) || writing || (tab !== 1 && !data)) return;
    const turn = ++decoration;
    const valid = () => alive(at) && turn === decoration;
    await app.ensureConnected();
    if (!valid()) return;
    const view = await avatar.front();
    if (!valid()) return;
    const wasOpen = view.root.active;
    decorTab = tab;
    clearLook();
    try {
      if (tab === 1) {
        const reply = await read(10325);
        if (!valid()) return;
        const face = store.role.faceId;
        const ids = Array.from(new Set(dungeonRows(reply.face_list).map(row => Number(row.face_id))))
          .filter(id => hasFile(`icons/head/${id > 10000000 ? Math.floor(id / 10000) : id}.webp`));
        ids.sort((left, right) => Number(right === face) - Number(left === face) || left - right);
        await view.draw(ids, face);
      } else {
        view.select(tab);
        if (wasOpen) view.root.active = true;
        const panel = await drawLook(view.content, tab, data!);
        if (!valid()) { panel.root.destroy(); return; }
        look = panel;
        panel.root.active = true;
      }
      if (valid()) { view.select(tab); view.root.active = true; }
    } catch (err) {
      if (!valid()) return;
      closeDecor();
      throw err;
    }
  }

  async function drawLook(content: Node, tab: LookTab, data: NonNullable<Awaited<ReturnType<typeof profileData>>>) {
    const select = (id: number, activate = false) => tap(() => setLook(tab, id, activate));
    if (tab === 2) {
      const [panel, reply] = await Promise.all([buildFrameLooks(content, data, select), read(21500)]);
      await panel.draw(dungeonRows(reply.avatar_frame), store.role.avatarFrameId);
      return panel;
    }
    if (tab === 3) {
      const [panel, reply] = await Promise.all([buildModelLooks(content, data, select), read(10345)]);
      await panel.draw(dungeonRows(reply.list), Number(reply.use_id));
      return panel;
    }
    if (tab === 4) {
      const [panel, reply] = await Promise.all([buildTitleLooks(content, data, select), read(23300)]);
      await panel.draw(dungeonRows(reply.honor), Number(reply.base_id), store.items);
      return panel;
    }
    const [panel, reply] = await Promise.all([buildBackdropLooks(content, data, select), read(10328)]);
    await panel.draw(dungeonRows(reply.backdrop_list), store.role.backdropId);
    return panel;
  }

  async function setLook(tab: LookTab, id: number, activate: boolean) {
    const at = visit, turn = decoration, panel = look;
    const valid = () => alive(at) && turn === decoration && decorTab === tab && !!panel?.root.activeInHierarchy;
    if (!valid() || writing) return;
    writing = true;
    const [cmd, field] = tab === 2 ? [21501, "base_id"] : tab === 3 ? [10346, "id"]
      : tab === 4 ? [activate ? 23303 : 23301, "base_id"] : [10329, "backdrop_id"];
    let refresh = false;
    try {
      await app.ensureConnected();
      if (!valid()) return;
      const answer = await session.request(cmd, { [field]: id }, cmd);
      if (!valid()) return;
      if ((cmd === 10329 || cmd === 10346) && Number(answer.code) !== 1) {
        app.toast(String(answer.msg || "设置失败"));
        return;
      }
      if (activate) refresh = true;
      else if (Number(answer[field]) === id) panel!.finish(id);
    } finally { writing = false; }
    if (refresh && valid()) await openDecor(tab);
  }

  async function setAvatar(id: number) {
    const at = visit, w = avatar.ready();
    if (!alive(at) || !w?.root.activeInHierarchy || decorTab !== 1 || writing) return;
    writing = true;
    try {
      await app.ensureConnected();
      if (!alive(at) || !w.root.activeInHierarchy) return;
      const reply = await session.request(10327, { face_id: id }, 10327);
      if (!alive(at) || !w.root.activeInHierarchy) return;
      if (Number(reply.code) === 1) {
        w.finish(Number(reply.face_id));
        app.toast("设置头像成功");
      } else app.toast(String(reply.msg || "无法更换头像"));
    } finally { writing = false; }
  }

  async function openRename() {
    const at = visit;
    if (!alive(at) || writing) return;
    const dialog = rename[Number(store.role.sex === 2)];
    const w = await dialog.front();
    if (alive(at) && !w.root.active) w.show(store.role);
  }

  async function setName(name: string, sex: number) {
    const at = visit;
    const dialog = rename.find(entry => entry.ready()?.root.activeInHierarchy);
    if (!alive(at) || !dialog || writing) return;
    writing = true;
    try {
      await app.ensureConnected();
      if (!alive(at) || !dialog.ready()?.root.activeInHierarchy) return;
      const reply = await session.request(10343, { name, sex }, 10343);
      if (!alive(at) || !dialog.ready()?.root.activeInHierarchy) return;
      const ok = Number(reply.code) === 1;
      if (ok) closeRename();
      app.toast(String(reply.msg || (ok ? "改名成功" : "改名失败")));
    } finally { writing = false; }
  }

  function closeRename() { rename.forEach(dialog => dialog.hide()); }

  function close() {
    visit++;
    closeRename();
    closeDecor();
    sections.close();
    settings.close();
    profile.hide();
  }

  return { open, close };
}

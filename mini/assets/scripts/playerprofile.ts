import { Node } from "cc";
import { attempt, type App } from "./app";
import { hasFile } from "./cdn";
import { dungeonRows } from "./dungeonrules";
import { buildAvatarPicker, buildPlayerProfile, buildProfileRename } from "./playerprofileview";

const SHOWCASE = 22; // PartnerConst.Fun_Form.PersonalSpace

export function playerProfileFeature(app: App) {
  const { session, store, windows } = app;
  let visit = 0, loadingFaces = false, writing = false;
  let display = new Map<number, number>();
  const tap = (action: () => Promise<unknown>) => attempt(app, action);
  const profile = windows.define("popup", parent => buildPlayerProfile(parent, {
    close,
    rename: () => tap(openRename),
    avatar: () => tap(openAvatars),
    unavailable: () => app.toast("暂未开放"),
  }), w => { w.root.active = false; });
  const avatar = windows.define("popup", parent => buildAvatarPicker(parent, () => avatar.hide(), id => tap(() => setAvatar(id)), app.toast),
    w => { w.root.active = false; });
  const rename = [false, true].map(chooseSex => windows.define("popup", parent => buildProfileRename(parent,
    closeRename, (name, sex) => tap(() => setName(name, sex)), app.toast, chooseSex), w => { w.root.active = false; }));

  const alive = (at: number) => at === visit && !!profile.ready()?.root.activeInHierarchy;
  const stopRole = store.watch("role", () => { if (alive(visit)) profile.ready()!.render(store.role); });
  const stopHeroes = store.watch("heroes", paintLineup);
  windows.layer("popup").once(Node.EventType.NODE_DESTROYED, () => { stopRole(); stopHeroes(); });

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
    w.render(store.role);
    w.root.active = true;
    paintLineup();
    await app.ensureConnected();
    if (!alive(at)) return;
    const [{ msg }] = await Promise.all([
      session.requestAny(11211, { type: SHOWCASE }, [11211], (_, reply) => Number(reply.type) === SHOWCASE),
      store.refreshHeroes(),
    ]);
    if (!alive(at)) return;
    display = new Map(dungeonRows(msg.pos_info).map(row => [Number(row.pos), Number(row.id)]));
    paintLineup();
  }

  async function openAvatars() {
    const at = visit;
    if (!alive(at) || loadingFaces || writing) return;
    loadingFaces = true;
    try {
      await app.ensureConnected();
      if (!alive(at)) return;
      const [w, reply] = await Promise.all([avatar.front(), session.request(10325, {}, 10325)]);
      if (!alive(at)) return;
      const face = store.role.faceId;
      const ids = Array.from(new Set(dungeonRows(reply.face_list).map(row => Number(row.face_id))))
        .filter(id => hasFile(`icons/head/${id > 10000000 ? Math.floor(id / 10000) : id}.webp`));
      ids.sort((a, b) => Number(b === face) - Number(a === face) || a - b);
      await w.draw(ids, face);
      if (alive(at)) w.root.active = true;
    } finally { loadingFaces = false; }
  }

  async function setAvatar(id: number) {
    const at = visit, w = avatar.ready();
    if (!alive(at) || !w?.root.activeInHierarchy || writing) return;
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
    avatar.hide();
    profile.hide();
  }

  return { open, close };
}

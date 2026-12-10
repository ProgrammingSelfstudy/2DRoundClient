import { attempt, type App } from "./app";
import type { ArenaCombat } from "./arenacombat";
import { ARENA_COMBAT, ARENA_DEFENSE } from "./arenadata";
import type { FormationFeature } from "./formation";
import { buildPeakTournament, type PeakData, type PeakMatch, type PeakReward } from "./peaktournamentview";
import { shopNumber } from "./shoppage";

const PEAK_VIEW = 60724, PEAK_ACTION = 60725;
const JOIN = 1, CHALLENGE = 2, CLAIM = 3;

export function peakTournamentFeature(app: App, formation: FormationFeature, combat: ArenaCombat, openTrials: () => void, openPredictions: () => void) {
  let view: PeakData | undefined;
  let revision = 0, loading = false, acting = false, failed = false;
  const isOpen = () => !!window.ready()?.root.activeInHierarchy;
  const current = (visit: number) => visit === revision && isOpen();
  const window = app.windows.define("popup", parent => buildPeakTournament(parent, {
    close,
    refresh: () => attempt(app, refresh),
    defense() {
      const visit = revision;
      attempt(app, () => formation.open(undefined, { kind: ARENA_DEFENSE, onlyTab: "竞技场防守", isOpen: () => current(visit) }));
    },
    join: season => attempt(app, () => execute(JOIN, season)),
    challenge: (season, opponent) => attempt(app, () => execute(CHALLENGE, season, opponent)),
    replay: match => attempt(app, () => replay(match, revision)),
    claim: season => attempt(app, () => execute(CLAIM, season)),
    predictions: openPredictions,
    trials: openTrials,
  }), w => w.show(false));

  function paint() {
    const status = acting ? "正在处理…" : loading ? "正在读取巅峰赛…" : failed ? "读取失败，请刷新" : "";
    window.ready()?.paint(view, !!view && !loading && !acting && !failed, status);
  }

  function replay(match: PeakMatch, visit: number) {
    return combat.replay(match.replay, String(app.session.last.get(10301)?.srv_id ?? ""), undefined,
      () => current(visit), ARENA_COMBAT, false);
  }

  async function refresh() {
    if (!isOpen() || loading || acting) return;
    const visit = revision;
    loading = true;
    failed = false;
    paint();
    try {
      await app.ensureConnected();
      if (!current(visit)) return;
      const reply = await app.session.request(PEAK_VIEW, {}, PEAK_VIEW);
      if (!current(visit)) return;
      if (Number(reply.code) !== 1) throw new Error(String(reply.msg || "巅峰赛读取失败"));
      view = JSON.parse(String(reply.data)) as PeakData;
    } catch (error) {
      if (!current(visit)) return;
      failed = true;
      throw error;
    } finally {
      if (current(visit)) { loading = false; paint(); }
    }
  }

  async function execute(action: number, season: number, opponent = 0) {
    const w = window.ready();
    if (!w || !isOpen() || loading || acting || failed) return;
    const visit = revision, player = view?.role;
    acting = true;
    paint();
    try {
      await app.ensureConnected();
      if (!current(visit)) return;
      const reply = await app.session.request(PEAK_ACTION, { action, season, opponent }, PEAK_ACTION);
      if (!current(visit)) return;
      if (Number(reply.code) !== 1) {
        app.toast(String(reply.msg || "巅峰赛操作失败"));
      } else if (action === CHALLENGE) {
        const match = JSON.parse(String(reply.data)) as PeakMatch;
        void app.session.request(25810, {}, 25810).catch(() => {});
        if (match.replay > 0) await replay(match, visit);
        if (!current(visit)) return;
        app.toast(match.winner === player ? "巅峰赛获胜" : "巅峰赛落败");
        w.showRecords();
      } else if (action === CLAIM) {
        const result = JSON.parse(String(reply.data)) as PeakReward;
        app.toast("已领取 " + shopNumber(result.gold) + " 贝里");
      } else app.toast("参赛阵容已保存");
    } finally {
      acting = false;
      if (isOpen()) await refresh();
    }
  }

  async function open() {
    const visit = ++revision;
    const w = await window.front();
    if (visit !== revision) return;
    view = undefined;
    loading = false;
    failed = false;
    w.show(true);
    paint();
    await refresh();
  }

  function close() {
    revision++;
    loading = false;
    window.hide();
  }

  return { open, close };
}

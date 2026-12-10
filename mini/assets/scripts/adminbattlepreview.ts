import { teamPreview, type TeamReplay } from "./teampreview";
import { Node } from "cc";
import { buildBattleScene } from "./battlescene";
import { buildSkillDamagePanel, playSkillReport, type SkillReport } from "./skillreport";
import { skillTrainer, type TrainingOptions, type TrainingSkill } from "./skilltrainer";

export async function runAdminBattle(parent: Node) {
  const params = new URLSearchParams(location.hash.slice(1));
  const channel = params.get("channel"), origin = params.get("admin");
  const host: Window | null = window.parent !== window ? window.parent : window.opener;
  if (!channel || !origin || !/^https?:$/.test(new URL(origin).protocol) || !host) throw new Error("请从游戏后台打开测试预览");
  const send = (type: string, data = {}) => host.postMessage({ type, channel, ...data }, origin);
  const scene = await buildBattleScene(parent, "heroPreview").catch(error => { send("skill-preview:error", { reason: String(error) }); throw error; });
  let trainer: ReturnType<typeof skillTrainer> | undefined, seq = 0;
  let team: ReturnType<typeof teamPreview> | undefined;
  const panel = buildSkillDamagePanel(parent, open => trainer?.show(!open));
  const requests = new Map<number, {finish(r: SkillReport): void; fail(message: string): void}>();
  const request = (bid: number, training: TrainingOptions) => new Promise<SkillReport>((resolve, reject) => {
    const id = ++seq;
    const timer = setTimeout(() => { requests.delete(id); reject(new Error("试算超时，请重试")); }, 20000);
    requests.set(id, { finish(r) { clearTimeout(timer); resolve(r); }, fail(reason) { clearTimeout(timer); reject(new Error(reason)); } });
    send("skill-preview:request", { id, bid, training });
  });
  const listen = async (e: MessageEvent) => {
    if (e.source !== host || e.origin !== origin || e.data?.channel !== channel) return;
    const m = e.data;
    if (m.type === "skill-preview:report") {
      const pending = requests.get(m.id);
      if (pending) { requests.delete(m.id); if (m.error) pending.fail(m.error); else pending.finish(m.replay); }
      return;
    }
    if (m.type !== "skill-preview:play" || trainer) return;
    const initial = m.replay as SkillReport;
    const skills = (m.skills ?? [{ id: initial.sid, name: initial.name }]) as TrainingSkill[];
    trainer = skillTrainer(parent, skills, initial.sid, {
      openTeam() {
        const actor = (initial.opening.objects as {object_type:number;object_bid:number;star:number}[]).find(o=>Number(o.object_type)===2);
        panel.hide();trainer?.show(false);
        team=teamPreview(scene,{hero:actor?.object_bid,star:actor?.star},()=>{team=undefined;trainer?.show(true);void trainer?.cast(initial.sid)},async(q,snapshot)=>
          await request(initial.sid,{team:q,snapshot,targetCount:0,attribute:"atk",bonus:0,passives:skills.filter(s=>s.passive).map(s=>s.id),health:{},casterMaxHp:0}) as TeamReplay);
      },
      openReport: panel.open,
      estimate(id, options) {
        if (!options.interactive && id === initial.sid && !options.targetCount && !options.bonus && !options.passives.length && options.attribute === "atk" && !Object.keys(options.health).length) return Promise.resolve(initial);
        return request(id, options);
      },
      async cast(_id, report, onHits) {
        if (!report) return;
        panel.hide();
        const final = await playSkillReport(scene, report, undefined, onHits);
        scene.caption(report.name); panel.show(report.statistics);
        if (final) send("skill-preview:done", { ...final, sid: report.sid, targets: report.targets, statistics: report.statistics });
        return final?.hp;
      },
      async reset(r) {
        panel.hide();
        if (r) { await scene.start(r.opening, r.map, {names:{[r.sid]:r.name},buffs:r.buffs,trainingPreview:true}); scene.show(true); scene.caption(r.name); }
      }
    }, true);
    await trainer.cast(initial.sid);
  };
  window.addEventListener("message", listen);
  parent.once(Node.EventType.NODE_DESTROYED, () => {
    window.removeEventListener("message", listen); team?.destroy();trainer?.destroy();
    for (const p of requests.values()) p.fail("预览已关闭");
    requests.clear();
  });
  send("skill-preview:ready");
}

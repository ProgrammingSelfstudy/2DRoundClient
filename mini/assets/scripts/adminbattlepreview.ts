import { Node } from "cc";
import { buildBattleScene } from "./battlescene";
import type { BuffTable } from "./battlebuffs";
import type { Msg } from "./shared/proto/codec";

interface Replay { opening: Msg; round: Msg; actions: Msg; map: number; name: string; description: string; sid: number; buffs: BuffTable }

// The authenticated admin sends only the draft battle report. This tab uses its own
// game release and accepts a single replay from the opener that created the channel.
export async function runAdminBattle(parent: Node) {
  const params = new URLSearchParams(location.hash.slice(1));
  const channel = params.get("channel"), origin = params.get("admin");
  if (!channel || !origin || !/^https?:$/.test(new URL(origin).protocol) || !window.opener) throw new Error("请从游戏后台打开测试预览");
  const opener: Window = window.opener;
  const send = (type: string, data = {}) => opener.postMessage({ type, channel, ...data }, origin);
  try {
    const scene = await buildBattleScene(parent, "campaign");
    const receive = async (event: MessageEvent) => {
      if (event.origin !== origin || event.source !== opener || event.data?.channel !== channel || event.data?.type !== "skill-preview:play") return;
      window.removeEventListener("message", receive);
      try {
        const r = event.data.replay as Replay;
        await scene.start(r.opening, r.map, { names: { [String(r.sid)]: r.name }, buffs: r.buffs });
        scene.show(true);
        scene.caption(r.name);
        const before = scene.health();
        const start = (r.round.skill_plays ?? []) as Msg[];
        const openingBuffs = (r.round.round_buff ?? []) as Msg[];
        const closingBuffs = (r.actions.round_buff ?? []) as Msg[];
        if (start.length) await scene.playRoundStart(start);
        if (openingBuffs.length) await scene.playRoundBuffs(openingBuffs);
        await scene.play((r.actions.skill_plays ?? []) as Msg[]);
        if (closingBuffs.length) await scene.playRoundBuffs(closingBuffs);
        const after = scene.health();
        send("skill-preview:done", { damaged: Object.keys(after).map(Number).filter(pos => after[pos] < before[pos]), hp: after });
      } catch (e) { scene.caption("预览未完成"); send("skill-preview:error", { reason: String(e) }); }
    };
    window.addEventListener("message", receive);
    send("skill-preview:ready");
  } catch (e) { send("skill-preview:error", { reason: String(e) }); throw e; }
}

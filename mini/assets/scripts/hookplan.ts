// 20061 describes the local idle battle. It never settles a boss fight or awards items.
import type { Msg } from "./shared/proto/codec";
import type { Fx } from "./skillplan";

const rows = (value: unknown): Msg[] => Array.isArray(value) ? value as Msg[] : [];

export function hookOpening(data: Msg, wave = 0): Msg {
  const partners = rows(data.partner_list);
  const enemies = rows(rows(data.wave_list)[wave]?.unit_list);
  const objects = [partners, enemies].flatMap((team, side) => team.filter(o => Number(o.pos) >= 1 && Number(o.pos) <= 9).map(o => ({
    ...o, pos: Number(o.pos) + side * 9, group: side + 1, object_type: side === 0 ? 2 : 3,
    object_bid: Number(o.bid), hp: Math.max(1, Number(o.hp) || 1), hp_max: Math.max(1, Number(o.hp) || 1),
  })));
  return { objects };
}

// Use the packet's skills and damage ranges. Resume after the last ally that acted,
// so faster heroes don't clear every short wave before the slower heroes get a turn.
export function hookRound(objects: Msg[], random: () => number = Math.random, afterAlly?: number): Msg[] {
  const plays: Msg[] = [];
  const actors = objects.slice().sort((a, b) => Number(b.speed) - Number(a.speed));
  const targetsByPosition = objects.slice().sort((a, b) => Number(a.pos) - Number(b.pos));
  const allies = actors.filter(o => o.group === 1);
  const start = allies.findIndex(o => o.pos === afterAlly) + 1;
  const turns = [...allies.slice(start), ...allies.slice(0, start)];
  let nextAlly = 0;
  for (const slot of actors) {
    const actor = slot.group === 1 ? turns[nextAlly++] : slot;
    if (Number(actor.hp) <= 0) continue;
    const targets = targetsByPosition.filter(o => o.group !== actor.group && Number(o.hp) > 0);
    if (!targets.length) break;
    const target = targets.find(o => Number(o.pos) % 3 === Number(actor.pos) % 3) ?? targets[0];
    const skill = rows(actor.skill_list)[0];
    if (!skill) continue;
    const effects = rows(skill.effect_list).map(e => {
      const low = Math.max(0, Number(e.min_hurt) || 0), high = Math.max(low, Number(e.max_hurt) || low);
      const damage = Math.floor(low + Math.min(0.999999, Math.max(0, random())) * (high - low + 1));
      const hp = Math.max(0, Number(target.hp) - damage);
      target.hp = hp;
      return { target: target.pos, effect_bid: e.eid, hp_changed: -damage, hp, is_hit: 1, is_dead: hp === 0 ? 1 : 0, is_crit: 0 };
    });
    if (effects.length) plays.push({ actor: actor.pos, skill_bid: skill.sid, order: plays.length + 1, effect_play: effects });
  }
  return plays;
}

// The gateway can send a regular normal attack in 20061. Use its original idle-only
// variant where the tables define one, preserving the packet's target and damage.
export function hookCast(fx: Pick<Fx, "n" | "e" | "t">, play: Msg): Msg {
  const skill = Number(play.skill_bid);
  const effects = rows(play.effect_play);
  if (effects.length !== 1 || !fx.n?.includes(skill)) return play;
  const effect = Math.floor(skill / 100) * 1000 + skill % 100;
  if (Number(effects[0].effect_bid) !== effect) return play;
  const idleSkill = Math.floor(skill / 1000) * 1000 + 901;
  const idleEffect = Math.floor(idleSkill / 100) * 1000 + 1;
  if (skill === idleSkill || !fx.n.includes(idleSkill) || !fx.t[fx.e[idleEffect]]?.[0]) return play;
  return { ...play, skill_bid: idleSkill, effect_play: [{ ...effects[0], effect_bid: idleEffect }] };
}

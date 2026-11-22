import { test } from "node:test";
import assert from "node:assert/strict";
import { hookCast, hookOpening, hookRound } from "../../mini/assets/scripts/hookplan.ts";

const packet = () => ({
  partner_list: [{ pos: 1, bid: 70501, star: 5, hp: 100, speed: 150,
    skill_list: [{ sid: 541101, effect_list: [{ eid: 5411001, min_hurt: 15, max_hurt: 20 }] }] }],
  wave_list: [{ unit_list: [{ pos: 1, bid: 101011, hp: 10, speed: 20,
    skill_list: [{ sid: 200901, effect_list: [{ eid: 2009001, min_hurt: 1, max_hurt: 2 }] }] }] }],
});

test("idle battle maps both sides without changing the packet or conflating their positions", () => {
  const data = packet(), before = structuredClone(data);
  const opening = hookOpening(data);
  assert.deepEqual(opening.objects.map(o => [o.pos, o.group, o.object_type, o.object_bid]), [[1, 1, 2, 70501], [10, 2, 3, 101011]]);
  const plays = hookRound(opening.objects, () => 0);
  assert.equal(plays.length, 1); // defeated enemy cannot attack later in the round
  assert.equal(plays[0].effect_play[0].target, 10);
  assert.equal(plays[0].effect_play[0].hp, 0);
  assert.equal(plays[0].effect_play[0].hp_changed, -15);
  assert.deepEqual(data, before);
  assert.equal(hookOpening(data).objects[1].hp, 10); // next wave starts fresh
});

test("empty formations, missing skills and missing waves never fabricate actors or casts", () => {
  assert.deepEqual(hookOpening({}).objects, []);
  const data = packet();
  data.partner_list = [];
  assert.equal(hookRound(hookOpening(data).objects).length, 0);
  const original = packet();
  original.partner_list[0].skill_list = [];
  assert.equal(hookRound(hookOpening(original).objects)[0].actor, 10);
  assert.equal(hookOpening(original, 8).objects.length, 1);
});

test("all five allies act across repeated waves even when each wave dies in one hit", () => {
  const data = packet();
  data.partner_list = [1, 2, 3, 4, 5].map((pos, i) => ({
    ...data.partner_list[0], pos, speed: 150 - i,
  }));
  const acted: number[] = [];
  for (let i = 0; i < 6; i++) {
    const objects = hookOpening(data).objects;
    const plays = hookRound(objects, () => 0, acted.at(-1));
    assert.equal(plays.length, 1);
    acted.push(plays[0].actor);
  }
  assert.deepEqual(acted, [1, 2, 3, 4, 5, 1]);
});

test("idle attacks prefer a live target in the actor's lane", () => {
  const data = packet();
  const enemy = data.wave_list[0].unit_list[0];
  data.wave_list[0].unit_list = [{ ...enemy, pos: 2 }, enemy];
  const plays = hookRound(hookOpening(data).objects, () => 0);
  assert.equal(plays[0].effect_play[0].target, 10);
  assert.equal(plays[1].actor, 11);
});

test("idle attacks target the nearer slot when two enemies share a lane", () => {
  const data = packet();
  const enemy = data.wave_list[0].unit_list[0];
  data.wave_list[0].unit_list = [{ ...enemy, pos: 4 }, enemy];
  const plays = hookRound(hookOpening(data).objects, () => 0);
  assert.equal(plays[0].effect_play[0].target, 10);
});

test("idle attacks use configured variants and preserve the given target and damage", () => {
  const fx = {
    n: [151001, 151901, 510001],
    e: { 1519001: 0 },
    t: [["action5", "action5", 0, "hurt", 1] as [string, string, number, string, number]],
  };
  const effect = { target: 18, effect_bid: 1510001, hp_changed: -40, hp: 0 };
  const play = { actor: 6, skill_bid: 151001, effect_play: [effect] };
  assert.deepEqual(hookCast(fx, play), {
    ...play, skill_bid: 151901, effect_play: [{ ...effect, effect_bid: 1519001 }],
  });
  assert.equal(play.effect_play[0].effect_bid, 1510001);
  const fallback = { ...play, skill_bid: 510001, effect_play: [{ ...effect, effect_bid: 5100001 }] };
  assert.equal(hookCast(fx, fallback), fallback);
  const explicit = { ...play, effect_play: [{ ...effect, effect_bid: 1519001 }] };
  assert.equal(hookCast(fx, explicit), explicit);
});

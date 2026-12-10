import { test } from "node:test";
import assert from "node:assert/strict";
import { cocosFixture, findActive } from "./fixtures/cocos.mjs";
import { hookCast, hookOpening, hookRound } from "../../mini/assets/scripts/hookplan.ts";

const layoutOptions = { engineDir: process.env.COCOS_JS_DIR, typescriptPath: process.env.COCOS_TYPESCRIPT,
  releaseDir: process.env.DUNGEON_RELEASE };

test("idle fighters mirror their numbered slots within the visible battlefield across resizes", {
  skip: !layoutOptions.releaseDir && "requires the Cocos bundle and campaign release",
}, async context => {
  const { cc, canvas, load, settle } = await cocosFixture(layoutOptions);
  const scene = await load("battlescene").buildBattleScene(canvas, "hook", undefined, true);
  context.after(async () => { scene.root.destroy(); await settle(); });
  const slots = [9, 7, 6, 4, 5];
  const heroes = slots.map(pos => ({ pos, bid: 20510, star: 5 }));
  const enemies = slots.map(pos => ({ pos, bid: 101061 }));
  await scene.start(hookOpening({ partner_list: heroes, wave_list: [{ unit_list: enemies.slice().reverse() }] }), 10008);
  scene.show(true);
  const foot = (slot: number) => findActive(scene.root, `fighter_${slot}`).worldPosition;
  const close = (a: number, b: number) => assert.ok(Math.abs(a - b) < 0.001, `${a} differs from ${b}`);
  const leftCells = [[9, 27], [7, 15], [19, 27], [17, 15], [18, 21]];
  for (const [width, height] of [[720, 1280], [390, 844], [768, 1024], [844, 390], [720, 1280]]) {
    cc.view.getVisibleSize = () => new cc.Size(width, height);
    cc.view.emit("design-resolution-changed");
    const scale = Math.min(width / 720, height / 1280);
    for (const [i, slot] of slots.entries()) {
      const ally = foot(slot), enemy = foot(slot + 9);
      close(ally.x + enemy.x, 2 * canvas.worldPosition.x);
      close(ally.y, enemy.y);
      const [x, y] = leftCells[i];
      const column = 8 + (x - 8) * 1.2;
      const front = 206 * scale + (height - 1280 * scale) * .15;
      close(ally.x, canvas.worldPosition.x + (column / 80 - .5) * 720 * scale);
      close(ally.y, canvas.worldPosition.y - height / 2 + front + (y - 15) * 32 * scale);
    }
  }
  const expected = foot(18).clone();
  await scene.start(hookOpening({ partner_list: heroes.slice(0, 1), wave_list: [{ unit_list: enemies.slice(0, 1) }] }), 10008);
  close(foot(18).x, expected.x);
  close(foot(18).y, expected.y);
});

test("ten campaign fighters share the clearing with room between ranks and above navigation after resize", {
  skip: !layoutOptions.releaseDir && "requires the Cocos bundle and campaign release",
}, async context => {
  const { cc, canvas, load, settle } = await cocosFixture(layoutOptions);
  const scene = await load("battlescene").buildBattleScene(canvas, "battle", undefined, true);
  context.after(async () => { scene.root.destroy(); await settle(); });
  const slots = [9, 6, 5, 7, 4];
  const party = slots.map(pos => ({ pos, bid: 20510, star: 5 }));
  const enemies = slots.map(pos => ({ pos, bid: 101011 }));
  await scene.start(hookOpening({ partner_list: party, wave_list: [{ unit_list: enemies }] }), 10008);
  scene.show(true);
  const ground = scene.root.getChildByPath("battle_scenery/ground");
  const sprite = ground.getComponent(cc.Sprite);
  const cdn = load("cdn");
  const original = await cdn.spriteFrame("bg/battle/10008/map_bg.webp");
  assert.equal(original.rect.height, 1111);
  assert.equal(sprite.spriteFrame.texture, original.texture);
  assert.equal(sprite.spriteFrame.rect.height, 620);
  assert.equal(sprite.type, cc.Sprite.Type.SLICED);
  assert.equal(ground.getComponent(cc.UITransform).height, 1111);
  const fighter = (pos: number) => findActive(scene.root, "fighter_" + pos).worldPosition;
  for (const [width, height] of [[720, 1280], [390, 844], [720, 1560], [768, 1024], [844, 390], [720, 1280]]) {
    cc.view.getVisibleSize = () => new cc.Size(width, height);
    cc.view.emit("design-resolution-changed");
    const scale = Math.min(width / 720, height / 1280);
    const frontClearance = fighter(7).y - (canvas.worldPosition.y - height / 2);
    assert.ok(frontClearance >= 180 * scale && frontClearance < height * .22);
    assert.ok(fighter(9).y - fighter(5).y >= 185 * scale);
    assert.ok(fighter(5).y - fighter(7).y >= 185 * scale);
    for (const [outer, inner] of [[9, 6], [7, 4]]) {
      assert.ok(Math.abs(fighter(outer).y - fighter(inner).y) < .01);
      assert.ok(fighter(inner).x - fighter(outer).x >= 100 * scale);
    }
    for (const pos of slots) {
      assert.ok(Math.abs(fighter(pos).y - fighter(pos + 9).y) < .01);
      assert.ok(Math.abs(fighter(pos).x + fighter(pos + 9).x - 2 * canvas.worldPosition.x) < .01);
    }
  }
});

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

import { test } from "node:test";
import assert from "node:assert/strict";
import { Feed, runFight } from "../../mini/assets/scripts/battleflow.ts";
import type { BattleScene } from "../../mini/assets/scripts/battlescene.ts";
import type { Msg } from "../../mini/assets/scripts/shared/proto/codec.ts";
import { hookOpening } from "../../mini/assets/scripts/hookplan.ts";
import { cocosFixture, findActive } from "./fixtures/cocos.mjs";

test("shared battle playback consumes status ticks and removals before acknowledging the round", async () => {
  const events: string[] = [];
  const listeners = new Map<number, (m: Msg) => void>();
  const result = { result: 1 };
  const feed = Feed.forFight({
    on(cmd, fn) { listeners.set(cmd, fn); return () => listeners.delete(cmd); },
    onDisconnect: () => () => {},
    send(cmd) {
      events.push(String(cmd));
      if (cmd === 20001) listeners.get(20002)!({ skill_plays: [{ order: 1 }], round_buff: [{ action_type: 3 }] });
      if (cmd === 20019) listeners.get(20004)!({ skill_plays: [{ order: 2 }], round_buff: [{ action_type: 2 }] });
      if (cmd === 20005) listeners.get(13016)!(result);
    },
  }, 13016);
  const scene = {
    async start() {}, show() {}, round() {},
    async playRoundStart(plays: Msg[]) { events.push("start " + plays[0].order); },
    async playRoundBuffs(entries: Msg[]) { events.push("buff " + entries[0].action_type); },
    async play(plays: Msg[]) { events.push("skill " + plays[0].order); },
  } as BattleScene;
  try {
    assert.equal(await runFight(feed, scene, { combat_type: 3 }, 10008), result);
    assert.deepEqual(events, ["20001", "start 1", "buff 3", "20019", "skill 2", "buff 2", "20005"]);
  } finally { feed.close(); }
});

const releaseDir = process.env.BATTLE_BUFF_RELEASE || process.env.DUNGEON_RELEASE;
test("embedded battles and replay windows share combatant positions and HP bars through a resize", {
  skip: !releaseDir && "requires a local battle release and Creator",
}, async context => {
  const { cc, canvas, load, setVisibleHeight, settle } = await cocosFixture({ releaseDir, engineDir: process.env.COCOS_JS_DIR,
    typescriptPath: process.env.COCOS_TYPESCRIPT });
  const live = await load("battlescene").buildBattleScene(canvas) as BattleScene;
  const windows = new (load("windows").Windows)(canvas);
  const replay = await load("battlewindow").defineBattleWindow(windows, { originalOnly: true }).front() as BattleScene;
  context.after(async () => { live.root.destroy(); windows.destroy(); await settle(); });
  const opening = hookOpening({ partner_list: [{ pos: 9, bid: 70501, star: 5, hp: 200 }],
    wave_list: [{ unit_list: [{ pos: 9, bid: 101011, hp: 200 }] }] });
  await live.start({ ...opening, combat_type: 3 }, 10008);
  await replay.start({ ...opening, combat_type: 7 }, 10009);
  for (const scene of [live, replay]) scene.show(true);

  const layout = (scene: BattleScene) => {
    const field = scene.root.getChildByName("formation")!;
    return [field.position.x, field.position.y, field.scale.x, ...[9, 18].map(pos => {
      const fighter = findActive(scene.root, `fighter_${pos}`)!;
      return [fighter.position.x, fighter.position.y];
    })];
  };
  assert.deepEqual(layout(live), layout(replay));
  const initial = layout(live);
  setVisibleHeight(1420);
  assert.notDeepEqual(layout(live), initial);
  assert.deepEqual(layout(live), layout(replay));

  for (const scene of [live, replay]) {
    const enemy = findActive(scene.root, "fighter_18")!;
    const fill = enemy.getChildByPath("bar/hp_fill")!.getComponent(cc.UITransform);
    assert.equal(fill.width, 59);
    await scene.playRoundStart([{ effect_play: [{ target: 18, hp: 70, hp_changed: 0, is_hit: 1 }] }]);
    assert.equal(scene.health()[18], 70);
    assert.ok(Math.abs(fill.width - 59 * 70 / 200) < .001);
  }
});

test("poison follows the target's HP bar, groups matching icons and disappears on expiry or cleanse", {
  skip: !releaseDir && "requires a local battle release and Creator",
}, async context => {
  const { cc, canvas, load, settle } = await cocosFixture({ releaseDir, engineDir: process.env.COCOS_JS_DIR,
    typescriptPath: process.env.COCOS_TYPESCRIPT });
  const skeleton = cc.sp.Skeleton.prototype;
  const findAnimation = skeleton.findAnimation;
  skeleton.findAnimation = function(name: string) {
    return this.node.name.startsWith("fx_") ? { name } : findAnimation.call(this, name);
  };
  skeleton.setCompleteListener = function(listener: () => void) { this.complete = listener; };
  const scene = await load("battlescene").buildBattleScene(canvas, "battle", undefined, true);
  context.after(async () => { scene.root.destroy(); await settle(); });
  const opening = hookOpening({ partner_list: [{ pos: 9, bid: 70501, star: 10, hp: 200, lev: 550, camp_type: 7 }],
    wave_list: [{ unit_list: [{ pos: 9, bid: 101011, hp: 200, lev: 20, camp_type: 1 }] }] });
  await scene.start(opening, 10008);
  scene.show(true);
  const bar = findActive(scene.root, "fighter_18").getChildByName("bar");
  const allyBar = findActive(scene.root, "fighter_9").getChildByName("bar");
  const cdn = load("cdn");
  const frame = (node: any, name: string) => node.getChildByName(name).getComponent(cc.Sprite).spriteFrame;
  assert.equal(allyBar.getChildByName("fighter_level").getComponent(cc.Label).string, "550");
  assert.equal(bar.getChildByName("fighter_level").getComponent(cc.Label).string, "20");
  for (const [head, camp] of [[allyBar, "common_900072.png"], [bar, "common_90067.png"]]) {
    const expected = await cdn.atlasFrame("ui/common/common.json", camp);
    assert.deepEqual(frame(head, "camp_badge").rect, expected.rect);
    assert.deepEqual(frame(head, "hp_fill").rect, (await cdn.atlasFrame("ui/battle/battle.json", "battle_hp.png")).rect);
    assert.equal(head.getChildByName("hp_track").getComponent(cc.UITransform).width, 61);
    assert.equal(head.getChildByName("hp_fill").getComponent(cc.UITransform).width, 59);
  }
  await scene.playRoundStart([{ effect_play: [{ target: 18, effect_bid: 554901, hp: 100, hp_changed: -100, is_hit: 1 }] }]);
  assert.equal(bar.getChildByName("hp_fill").getComponent(cc.UITransform).width, 29.5);
  assert.equal(allyBar.getChildByName("hp_fill").getComponent(cc.UITransform).width, 59);
  const status = (id: number, action: number, remaining: number, bid = 21502) => ({
    target: 18, id, buff_bid: bid, action_type: action, remain_round: remaining,
  });
  const hit = (entries: Msg[]) => scene.playRoundStart([{ effect_play: [{ target: 18, hp: 200, hp_changed: 0,
    is_hit: 1, buff_list: entries }] }]);
  const poison = () => bar.getChildByName("buff_3209");
  await hit([status(17, 1, 2)]);
  await settle();
  if (!cdn.hasFile("ui/bufficon/3209.webp")) {
    const fallback = bar.getChildByName("status").getComponent(cc.Label);
    assert.equal(fallback.string, "中毒");
    await scene.playRoundBuffs([status(17, 2, 0)]);
    assert.equal(fallback.string, "");
    return;
  }
  const original = poison();
  assert.ok(original);
  assert.equal(original.getComponent(cc.Sprite).spriteFrame, await cdn.spriteFrame("ui/bufficon/3209.webp"));
  assert.deepEqual([original.position.x, original.position.y], [-20, -14]);
  const upper = bar.parent.getChildByName("top_effect_root");
  const poisonFx = upper.getChildByName("fx_E50127");
  assert.ok(poisonFx);
  assert.equal(poisonFx.position.y, 50);
  const aura = allyBar.parent.getChildByPath("encircle_effect/fx_E25106");
  assert.ok(aura);
  assert.equal(allyBar.getChildByName("buff_3209"), null);
  const corner = () => poison().getChildByName("count").getComponent(cc.Label).string;
  await hit([status(17, 1, 2), status(18, 5, 1, 21503)]);
  assert.equal(poison(), original);
  assert.equal(corner(), "1"); // non-stacking variants of the same poison group
  await scene.playRoundBuffs([status(17, 3, 1), status(18, 6, 0, 21503)]);
  assert.equal(poison(), original);
  assert.deepEqual(upper.children.filter((n: any) => n.name === "fx_E50127"), [poisonFx]);
  await scene.playRoundBuffs([status(17, 3, 0), status(20, 4, 1), status(21, 7, 1), status(22, 3, 1)]);
  assert.equal(poison(), null);
  assert.equal(upper.getChildByName("fx_E50127"), null);
  await hit([status(31, 1, 2, 10801)]);
  await settle();
  assert.ok(upper.getChildByName("fx_E50140"));
  assert.equal(bar.getChildByPath("buff_3102/count").getComponent(cc.Label).string, "1");
  await scene.playRoundBuffs([status(31, 2, 0, 10801)]);
  assert.equal(upper.getChildByName("fx_E50140"), null);
  assert.equal(allyBar.parent.getChildByPath("encircle_effect/fx_E25106"), aura);
  await scene.playRoundStart([{ actor: 9, skill_bid: 750102, effect_play: [{ actor: 9, target: 9, hp: 200, hp_changed: 0,
    is_hit: 1, buff_list: [{ ...status(51, 1, 2, 37022), target: 9 }] }] }]);
  await settle();
  assert.equal(allyBar.parent.getChildByPath("passive_skill_name/text").getComponent(cc.Label).string, "高级免伤");
  assert.equal(allyBar.parent.getChildByPath("buff_name/text").getComponent(cc.Label).string, "免伤提升");
  assert.ok(allyBar.parent.getChildByPath("top_effect_root/fx_E50140"));
  await scene.playRoundBuffs([{ ...status(51, 3, 1, 37022), target: 9 }, { ...status(51, 2, 0, 37022), target: 9 }]);
  assert.equal(allyBar.getChildByName("buff_3102"), null);
  assert.equal(allyBar.parent.getChildByPath("top_effect_root/fx_E50140"), null);
  assert.equal(allyBar.parent.getChildByPath("encircle_effect/fx_E25106"), aura);
  await hit([status(52, 1, 2), status(52, 2, 0)]);
  await settle();
  assert.equal(upper.getChildByName("fx_E50127"), null);
  const flash = load("battlebuffs").BattleBuffBar;
  const instant = new flash(allyBar, { 11601: ["持续回复", 1, 3111, 1, 116, 10890, 1, 10890] });
  const triggers: Array<[number, boolean, boolean]> = [];
  const once = (entity: number, loop: boolean, skin: boolean) => { triggers.push([entity, loop, skin]); return () => {}; };
  instant.update(status(53, 1, 0, 11601), once);
  instant.update(status(53, 3, 0, 11601), once);
  assert.deepEqual(triggers, [[10890, false, true], [10890, false, false]]);
  assert.equal(allyBar.getChildByName("buff_3111"), null);
  await hit([status(23, 1, 2), status(24, 1, 2, 10104), status(25, 1, 2, 10104)]);
  assert.equal(bar.getChildByPath("buff_3101/count").getComponent(cc.Label).string, "2");
  assert.ok(bar.getChildByName("buff_3101").position.x < poison().position.x);
  await hit([status(23, 2, 0)]);
  await settle();
  assert.equal(poison(), null);
  (opening.objects as Msg[])[0].star = 5;
  await scene.start(opening, 10008);
  assert.equal(findActive(scene.root, "buff_3101"), undefined);
  assert.equal(findActive(scene.root, "fx_E25106"), undefined);
});

function fightTransport() {
  const frames = new Map<number, Set<(msg: Msg) => void>>();
  const disconnect = new Set<(err: Error) => void>();
  const sent: number[] = [];
  return {
    frames, sent,
    emit(cmd: number, msg: Msg) { frames.get(cmd)?.forEach(listener => listener(msg)); },
    end() { for (const listener of [...disconnect]) listener(new Error("disconnected")); },
    on(cmd: number, listener: (msg: Msg) => void) {
      const listeners = frames.get(cmd) ?? new Set<(msg: Msg) => void>();
      frames.set(cmd, listeners);
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    onDisconnect(listener: (err: Error) => void) { disconnect.add(listener); return () => { disconnect.delete(listener); }; },
    send(cmd: number) { sent.push(cmd); },
  };
}

test("background rounds and progress complete before a waiting foreground can consume battle frames", async () => {
  const session = fightTransport();
  assert.equal(Feed.fightBusy(session), false);
  const ordinary = Feed.forFight(session, 20006);
  const cleanup = new Feed(session, [20006]);
  assert.equal(Feed.tryBackgroundFight(session, 13016), undefined);
  ordinary.close();
  ordinary.close();
  assert.equal(Feed.tryBackgroundFight(session, 13016), undefined);
  cleanup.close();
  const auto = Feed.tryBackgroundFight(session, 13016, 13001)!;
  const waiting = Feed.foregroundFight(session, 20006);
  assert.equal(session.frames.get(20027)?.size, 1);
  const result = runFight(auto, null, {}, 0);
  for (const msg of [{ action_count: 1 }, { action_count: 2 }]) {
    session.emit(20002, msg);
    session.emit(20004, { skill_plays: [{}] });
  }
  session.emit(13016, { result: 1 });
  assert.equal((await result).result, 1);
  assert.deepEqual(session.sent, [20001, 20019, 20005, 20019, 20005]);
  session.emit(13001, { dun_id: 10020 });
  assert.equal((await auto.take([13001])).msg.dun_id, 10020);
  auto.close();
  assert.equal(Feed.fightBusy(session), true);
  assert.equal(Feed.tryBackgroundFight(session, 13016), undefined);
  const foreground = await waiting;
  session.emit(20027, { combat_type: 6 });
  assert.equal((await foreground.take([20027])).msg.combat_type, 6);
  assert.equal(Feed.tryBackgroundFight(session, 13016), undefined);
  foreground.close();
  const next = Feed.tryBackgroundFight(session, 13016);
  assert.ok(next);
  next.close();
});

test("disconnect rejects foreground waits and releases subscriptions separately for each session", async () => {
  const first = fightTransport(), other = fightTransport();
  const running = Feed.tryBackgroundFight(first, 13016)!;
  const pending = Feed.foregroundFight(first, 20006);
  const independent = Feed.tryBackgroundFight(other, 13016)!;
  assert.ok(independent);
  first.end();
  await assert.rejects(pending, /disconnected/);
  assert.equal(running.closed, true);
  assert.equal(first.frames.get(20027)?.size, 0);
  assert.equal(independent.closed, false);
  independent.close();
});

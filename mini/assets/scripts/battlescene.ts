// The battle scene, from the server's 20027 (who stands where) and 20004 (the attacks of a round): the stage's two background layers and
// every fighter's Spine animations at its grid cell. The grid is the original's (SkillAct.Pos2GridLeft / Pos2GridRight; a cell is 1/80
// of the design width and height, the role layer sits 300 above the bottom). How a skill is played (its animation, the run to the target and back, the
// screen shake, hurt or not) is worked out by skillplan.ts from tables/skill_fx.json; this file carries it out. Skill effects and the elf come later.
import { Color, Director, Graphics, HorizontalTextAlignment, Label, Node, Rect, Size, Sprite, SpriteFrame, Tween, UIOpacity, UITransform, Vec3, VerticalTextAlignment, director, sp, tween, view } from "cc";
import { atlasFrame, hasFile, loadJson, spriteFrame } from "./cdn";
import { openingSkills, type BattlePresentation } from "./publishedskills";
import { playPiercingPreview, preloadPiercingPreview, usesPiercingPreview, type PiercingTarget } from "./piercingpreview";
import { piercingScene } from "./piercingstrike";
import { BattleBuffBar, type BuffTable } from "./battlebuffs";
import { battleHpBar, loadBattleHpArt } from "./battlehp";
import { playSpine, preloadSpines, setModel, spineData, spineNode } from "./spine";
import { W, H, ROLE_LAYER_Y, FAR_Y, GROUND_Y, CAMPAIGN_RANK_GAP, campaignCellY, campaignTerrain, hookFieldSize } from "./design";
import { GUILD_BOSS_COMBAT } from "./guildmodel";
import { hookCast } from "./hookplan";
import type { HeroSkills, SkillInfo } from "./skillcatalog";
import { attackOf, backTarget, battleCell, battleZOrder, blackOf, effectInfo, guessAction, hitEvent, hitShare, movePlan, moveTarget, playsActor, shakeSteps, withAuthoredAction } from "./skillplan";
import type { Cell, Fx, MovePlan } from "./skillplan";
import { BattleStatusEffects, FxList, effectResources, entitiesOf, flyEntity, playEntity } from "./skillfx";
import type { Flight, FxRes, FxSpot } from "./skillfx";
import { applyMove, hitShiftOf, loadTune, speedOf } from "./skilltune";
import type { Tune } from "./skilltune";
import type { Msg } from "./shared/proto/codec";

interface Models { p: { [bidStar: string]: string }; u: { [unit: string]: [string, number] } }
interface Auras { p: Record<string, string>; u: Record<string, string>; s: Record<string, string>; fx: Record<string, number>; passives?: Record<string, string> }

const OBJECT_PARTNER = 2, OBJECT_UNIT = 3; // BattleObjectType; the elf (5) and the hallows come later

const wait = (ms: number) => new Promise<void>(r => setTimeout(r, ms));
const BAR_W = 80, BAR_H = 8;
const ACTION_FILES = ["action", "action1", "action2", "action3", "action4", "action5", "action6", "action7", "action8", "action9"];
const alternateActions: Record<string, Record<string, string>> = {
  H30001: { action2: "action1" }, // The pirate's cannon has only one firing animation.
  H31092: { action3: "action2" }, // Both high-star Chopper models put his heal in action2.
  H32092: { action3: "action2" },
};

interface Hooks { landed?: (k: number, seconds: number) => void; landTimes?: (seconds: number[]) => void; hit?: (k: number) => void; move?: () => void; back?: () => void; shake?: () => void; ready?: () => void; attack?: () => void }

export interface BattleScene {
  root: Node;
  start(opening: Msg, mapId: number, publication?: BattlePresentation): Promise<void>;
  health(): Record<number, number>;
  prepare(skillPlays: Msg[]): Promise<void>; // prewarm just the selected skill, before its clock starts
  playRoundStart(skillPlays: Msg[]): Promise<void>;
  playRoundBuffs(entries: Msg[]): Promise<void>;
  play(skillPlays: Msg[], onHit?: (skill: number, position: number) => void): Promise<void>; // one round's attacks (20004)
  stop(): void;
  round(n: number, max: number): void; // "第 n/max 回合" at the top, from the action count of 20002
  caption(text: string): void; // any line at the same place, for the skill demo
  isPlaceholder(pos: number): boolean; // whether the fighter at a position stands as a disc (its model did not load), for the skill demo
  banner(text: string, win: boolean): void; // the result, over the field
  show(on: boolean): void;
  onTap(f: () => void): void;
  lastCast: CastInfo | null; // the skill played last, for the ?skilltune= page
}

// what the tuning page needs to know of the skill just played: whose animation, the original's run before any correction, the effect entities
export interface CastInfo { landed: number[]; hits: number[]; model: string; anim: string; animeRes: string; base: MovePlan; entities: number[]; skill: number; projectiles?: { entity: number; launched: number; arrived?: number }[] }

// A fighter's position node holds the body (flipped for the second group; one Spine per action file, only the playing one shown), a
// hit-point bar and the floating numbers, which must not be flipped with the body.
interface BattleVitals {
  hp: number; hpMax: number; bar?: Graphics; updateHp?: (fraction: number) => void; buffs: BattleBuffBar;
}
interface Fighter {
  name: string;
  group: number; type: number; bid: number; model: string; root: Node; body: Node; above: Node; below: Node; vitals: BattleVitals | null;
  dead: boolean; deathMark?: Node;
  skin: number;
  ph: boolean; // ph: stands as a placeholder (no model, or none the release carries)
  home: Cell; side: number; row: number; // its grid cell, +1 for the first group and -1 for the second, its row 1..3 (the original's obj_type and col)
  zOrder: number; // the original renderer depth of its home cell
  seq: number; // counts the animations started on it, so a finished one only returns to standing when no newer one has begun
  files: Map<string, Promise<sp.Skeleton | null>>;
}

export async function buildBattleScene(canvas: Node, mode: "battle" | "preview" | "heroPreview" | "hook" | "campaign" = "battle", unitModels?: Models["u"],
  originalOnly = false): Promise<BattleScene> {
  const preview = mode === "preview" || mode === "heroPreview";
  const hook = mode === "hook";
  const campaign = mode === "campaign";
  const campaignField = campaign || preview;
  const [, models, fx, fxRes, buffTable, skillNames, hpArt, auras, catalog] = await Promise.all([
    loadTune(() => loadJson<Tune>("tables/skill_tune.json")),
    loadJson<Models>("tables/battle_models.json"),
    loadJson<Fx>("tables/skill_fx.json"),
    loadJson<FxRes>("tables/skill_fx_res.json").catch(() => null), // a release without the effect table plays no skill effects
    loadJson<BuffTable>("tables/buffs.json"),
    loadJson<SkillInfo>("tables/hero_skill_info.json").catch(() => null),
    campaign || (mode === "heroPreview" && hasFile("ui/battle/battle.json")) ? loadBattleHpArt() : undefined,
    !preview && hasFile("tables/battle_auras.json") ? loadJson<Auras>("tables/battle_auras.json") : undefined,
    hasFile("tables/hero_skills.json") ? loadJson<HeroSkills>("tables/hero_skills.json").catch(() => undefined) : undefined,
  ]);
  const root = new Node("battle_scene");
  root.layer = canvas.layer;
  const rt = root.addComponent(UITransform);
  rt.setContentSize(W, H);
  rt.setAnchorPoint(0, 0); // the whole screen takes the tap, its origin is the bottom-left corner
  root.setPosition(-W / 2, -H / 2, 0);
  root.active = false;
  canvas.addChild(root);
  const layer = (name: string, x: number, y: number, parent = root) => {
    const n = new Node(name);
    n.layer = root.layer;
    n.addComponent(UITransform).setAnchorPoint(0, 0);
    n.setPosition(x, y, 0);
    parent.addChild(n);
    return n;
  };
  // the ground picture is transparent in its lowest 114 rows (the original's battle UI covers them); a floor in its colour keeps the city scene from showing there
  if (!originalOnly) {
    const floor = layer("floor", 0, 0).addComponent(Graphics);
    floor.fillColor = new Color(118, 124, 58, 255);
    floor.rect(0, 0, W, 170);
    floor.fill();
  }
  const scenery = campaignField ? layer("campaign_scenery", 0, 0) : root;
  const single = layer("single_background", 0, 0);
  const far = layer("far", 0, FAR_Y, scenery), ground = layer("ground", 0, GROUND_Y, scenery), blackLayer = layer("black", 0, 0);
  const field = hook || campaignField ? layer("formation", 0, 0) : root;
  if (hook || campaignField) {
    // Fit the portrait battlefield inside the visible screen. Both teams and their
    // effects share this transform, including when the screen resizes during a move.
    const fit = () => {
      const { width, height } = view.getVisibleSize();
      const terrain = campaignField ? campaignTerrain(width, height) : undefined;
      const { scale, ground } = terrain ?? hookFieldSize(width, height);
      field.setScale(scale, scale, 1);
      field.setPosition((W - W * scale) / 2, (H - height) / 2 + ground, 0);
      if (terrain) {
        scenery.setScale(terrain.cover, terrain.cover, 1);
        scenery.setPosition(W * (1 - terrain.cover) / 2, (H - height) / 2 + terrain.base, 0);
      }
    };
    fit();
    view.on("design-resolution-changed", fit);
    root.once(Node.EventType.NODE_DESTROYED, () => view.off("design-resolution-changed", fit));
  }
  const baseline = hook || campaignField ? 0 : ROLE_LAYER_Y;
  const fxBelow = layer("fx_below", 0, baseline, field), roles = layer("roles", 0, baseline, field), fxAbove = layer("fx_above", 0, baseline, field);
  // the effect layers sit as high as the role layer (battle_scene_view.lua: effect_layer_1 and _2 at map_init_y), so a scene effect's place is
  // counted from the fighters' ground line, not from the bottom of the screen
  // the darkening of a big skill (BattleSceneNewView.setBlack: a black layer over the map, under the fighters, fading in over 0.2 s)
  const blackG = originalOnly ? undefined : blackLayer.addComponent(Graphics);
  const blackOpacity = blackLayer.addComponent(UIOpacity);
  blackLayer.active = false;
  const top = layer("top", 0, 0); // the result banner, above the fighters
  const roundNode = layer("round", 0, 0); // the round counter, kept apart from the banner so a new fight can clear one without the other
  const guildDamage = layer("guild_damage", W / 2, H / 2 + 290);
  guildDamage.active = false;
  let guildDamageValue: Label | undefined;
  let tapped = () => {};
  let lastCast: CastInfo | null = null;
  root.on(Node.EventType.TOUCH_END, () => tapped());
  let token = 0;
  let cinematic: AbortController | undefined;
  const fighters = new Map<number, Fighter>();
  const statusEffects = new BattleStatusEffects();
  const layers = { above: fxAbove, below: fxBelow, rankGap: campaignField ? CAMPAIGN_RANK_GAP : undefined };
  const spot = (f: Fighter): FxSpot => ({ root: f.root, above: f.above, below: f.below, side: f.side,
    height: 120 * f.body.scale.y, row: f.row, timeScale: preview ? 1.2 : 1 });
  root.once(Node.EventType.NODE_DESTROYED, () => { token++; cinematic?.abort(); statusEffects.clear(); });
  const visualPlay = (play: Msg) => {
    const actor = fighters.get(Number(play.actor));
    const p = hook && actor?.group === 1 ? hookCast(fx, play) : play;
    const sid = String(p.skill_bid);
    const row = catalog?.a?.[sid] ?? catalog?.k[sid];
    return actor?.type === OBJECT_PARTNER && row && skillNames?.k[sid]?.[3] === 0 ? withAuthoredAction(fx, p, row[1]) : p;
  };
  const flights = new Set<Flight>();
  const cancelFlights = () => { for (const flight of flights) flight.cancel(); flights.clear(); };
  const sortRoles = () => {
    Array.from(fighters.values()).sort((a, b) => a.zOrder - b.zOrder || a.root.getSiblingIndex() - b.root.getSiblingIndex())
      .forEach((f, i) => f.root.setSiblingIndex(i));
  };
  const resetPreviewZOrder = (f: Fighter, pos: number) => {
    const zOrder = battleZOrder(pos);
    if (f.zOrder === zOrder) return;
    f.zOrder = zOrder;
    // Cocos2d-x sorts ties by arrival, and changing the local Z updates arrival order.
    f.root.setSiblingIndex(roles.children.length - 1);
    sortRoles();
  };

  let legacyForest: SpriteFrame | undefined;
  root.once(Node.EventType.NODE_DESTROYED, () => legacyForest?.destroy());
  const picture = async (parent: Node, logical: string, extendForest = false) => {
    const mine = token;
    const s = parent.getComponent(Sprite) ?? parent.addComponent(Sprite); // a leftover Sprite of the last fight is reused: removeComponent only takes effect later
    s.spriteFrame = null;
    s.type = Sprite.Type.SIMPLE;
    s.sizeMode = Sprite.SizeMode.RAW;
    try {
      const frame = await spriteFrame(logical);
      if (mine !== token) return;
      if (extendForest) {
        // Older releases have the village below row 640 of the 960×1111 map.
        // Keep the ridge at its native height and stretch just the unoccupied dirt to the near edge.
        if (!legacyForest) {
          legacyForest = frame.clone();
          legacyForest.rect = new Rect(0, 0, 960, 620);
          legacyForest.originalSize = new Size(960, 620);
          legacyForest.insetTop = 350;
        }
        s.sizeMode = Sprite.SizeMode.CUSTOM;
        s.type = Sprite.Type.SLICED;
        s.spriteFrame = legacyForest;
        parent.getComponent(UITransform)!.setContentSize(frame.originalSize);
      } else {
        s.spriteFrame = frame;
      }
    } catch (e) { console.warn(`battle scene: ${(e as Error).message}`); }
  };

  const text = (parent: Node, str: string, size: number, color: Color, x: number, y: number) => {
    const n = new Node("text");
    n.layer = root.layer;
    n.addComponent(UITransform).setContentSize(360, size + 12);
    const l = n.addComponent(Label);
    l.string = str;
    l.fontSize = size;
    l.lineHeight = size + 6;
    l.horizontalAlign = HorizontalTextAlignment.CENTER;
    l.verticalAlign = VerticalTextAlignment.CENTER;
    l.color = color;
    l.enableOutline = true;
    l.outlineColor = new Color(0, 0, 0, 255);
    l.outlineWidth = 3;
    n.setPosition(x, y, 0);
    parent.addChild(n);
    return n;
  };

  const drawBar = (f: Fighter, vitals: BattleVitals) => {
    const fraction = Math.max(0, Math.min(1, vitals.hp / vitals.hpMax));
    if (vitals.updateHp) { vitals.updateHp(fraction); return; }
    const g = vitals.bar;
    if (!g) return;
    g.clear();
    g.fillColor = new Color(30, 20, 10, 200);
    g.rect(-BAR_W / 2 - 1, -1, BAR_W + 2, BAR_H + 2);
    g.fill();
    g.fillColor = f.group === 1 ? new Color(90, 220, 90, 255) : new Color(230, 70, 60, 255);
    g.rect(-BAR_W / 2, 0, BAR_W * fraction, BAR_H);
    g.fill();
  };

  // the Spine of one action file of a fighter, loaded the first time it is needed; null when the model has no usable file for it (the
  // original ships no picture for some, whose animation then lives in another file: H30012's action2 is inside its action1)
  const file = (f: Fighter, name: string): Promise<sp.Skeleton | null> => {
    if (f.ph) return Promise.resolve(null); // a placeholder has no Spine
    let p = f.files.get(name);
    if (!p) {
      const mine = token;
      p = (async () => {
        const n = new Node(name);
        try {
          n.layer = root.layer;
          n.addComponent(UITransform);
          const s = n.addComponent(sp.Skeleton);
          const data = await spineData(`spine/hero/${f.model}/${name}`);
          if (mine !== token || !f.body.isValid) { n.destroy(); return null; }
          setModel(s, data);
          if (preview) s.timeScale = 1.2; // Original battle_act_data.base_speed_scale / 100 (the X1 setting).
          n.active = false;
          f.body.addChild(n);
          return s;
        } catch (e) {
          n.destroy();
          console.warn(`battle scene: ${f.model}/${name}: ${(e as Error).message}`);
          return null;
        }
      })();
      f.files.set(name, p);
    }
    return p;
  };

  // find the skeleton that has animation `name`: its own file, else action1's, else any other action file of the model (the original ships some
  // animations inside another file: H30021's action3 is in action2.json); the files the release lacks are not tried
  const skeletonFor = async (f: Fighter, name: string, animeRes?: string): Promise<{ s: sp.Skeleton; anim: string } | null> => {
    const mine = token;
    const own = f.ph ? [] : Array.from(new Set([animeRes || name, name, "action1", ...ACTION_FILES])).filter(n => hasFile(`spine/hero/${f.model}/${n}.json`));
    for (const fileName of own) {
      if (mine !== token || !f.body.isValid) return null;
      const s = await file(f, fileName);
      if (mine !== token || !f.body.isValid) return null;
      if (s?.findAnimation(name)) return { s, anim: name };
    }
    const alternate = alternateActions[f.model]?.[name];
    if (alternate && hasFile(`spine/hero/${f.model}/${alternate}.json`)) {
      const s = await file(f, alternate);
      if (mine !== token || !f.body.isValid) return null;
      if (s?.findAnimation(alternate)) return { s, anim: alternate };
    }
    if (preview && name === "stand2" && hasFile(`spine/hero/${f.model}/show.json`)) {
      const pose = await file(f, "show");
      if (mine !== token || !f.body.isValid) return null;
      if (pose?.findAnimation("show")) return { s: pose, anim: "show" };
    }
    if (preview) return null;
    const s = await file(f, "action1");
    return s ? { s, anim: "action1" } : null;
  };

  const castAttack = async (actor: Fighter, skill: number, effects: Msg[]) => {
    const bids = effects.map(effect => Number(effect.effect_bid));
    if (!preview) return attackOf(fx, skill, bids);
    const animated = bids.filter(bid => playsActor(fx, bid));
    if (animated.length) return attackOf(fx, skill, animated);
    // Some legacy direct hits have no action in their effect row. Use an existing
    // action of that hero so the target does not take damage while the hero stands still.
    if (actor.type !== OBJECT_PARTNER || skillNames?.k[skill]?.[3] !== 0) return null;
    const directHit = effects.some(e => {
      const target = fighters.get(Number(e.target));
      return target && target.group !== actor.group && !Number(e.hp_cost) && (Number(e.hp_changed) < 0 || Number(e.is_hit) === 0);
    });
    if (!directHit) return null;
    const preferred = actor.bid === 50514 && Math.floor(skill / 100) === 5393 ? "action3" : guessAction(skill);
    for (const anim of new Set([preferred, "action1"])) {
      if (await skeletonFor(actor, anim, anim)) return { anim, animeRes: anim };
    }
    return null;
  };

  const showOnly = async (f: Fighter, s: sp.Skeleton) => {
    for (const p of Array.from(f.files.values())) { const o = await p; if (o && o !== s) o.node.active = false; }
    s.node.active = true;
  };

  // looping (standing) or once; a once-animation resolves when it ends and the fighter goes back to standing. `on.hit(k)` fires at each of the
  // animation's "hit" events, k counting from 1 (the original lands the damage there, setAnimationWithEvent); an animation with none, or one that
  // never plays, fires `on.hit(1)` when it ends. `on.move`, `on.back` and `on.shake` are its "move", "back" and "shake_point" events
  const perform = async (f: Fighter, name: string, loop: boolean, on?: Hooks, animeRes?: string, reverse = false, restorePose = true): Promise<void> => {
    const generation = token;
    let ticks = 0;
    let startedAt = 0; // when the animation began, for the seconds the tuning page shows next to the original hit time
    const tick = () => { ticks++; on?.landed?.(ticks, (performance.now() - startedAt) / 1000); on?.hit?.(ticks); };
    const land = () => { if (ticks === 0) tick(); };
    const mine = ++f.seq;
    const found = await skeletonFor(f, name, animeRes);
    if (generation !== token) return;
    if (!found && preview && !overrides.trainingPreview && !loop && animeRes !== undefined) throw new Error("缺少该技能动作素材");
    if (!found && (!preview || overrides.trainingPreview) && f.ph && !loop && !f.dead) { // a placeholder lunges at the other side instead of an action; the lunge is its hit
      const x = f.body.position.x, d = f.group === 1 ? 40 : -40;
      await new Promise<void>(r => tween(f.body).to(0.15, { position: new Vec3(x + d, 0, 0) }).call(land).to(0.15, { position: new Vec3(x, 0, 0) }).call(() => r()).start());
      return;
    }
    if (!found || f.dead) { land(); return; }
    await showOnly(f, found.s);
    if (generation !== token) return;
    found.s.timeScale = (preview ? 1.2 : 1) * speedOf(f.model, found.anim); // 1.2: the original's battle_act_data.base_speed_scale / 100; the factor is a hand correction
    f.body.setScale(Math.abs(f.body.scale.x) * f.side * (reverse ? -1 : 1), f.body.scale.y, 1);
    if (loop) { playSpine(found.s, found.anim, true); return; }
    // the damage lands on the animation's hit event, or on its attack event when it has no hit (the area skills); it may run past 2 s (a
    // finishing move), so the wait for its end is its own length and a little more
    const json = found.s.skeletonData?.skeletonJson as { animations?: { [a: string]: { events?: { name: string; time?: number }[] } } } | undefined;
    const landOn = hitEvent((json?.animations?.[found.anim]?.events ?? []).map(e => e.name));
    // where the damage lands, in seconds of the animation; a hand correction (skilltune.ts) moves it, then it is timed here instead of by the event
    const landAt = (json?.animations?.[found.anim]?.events ?? []).filter(e => e.name.toLowerCase() === landOn).map(e => e.time ?? 0);
    on?.landTimes?.(landAt);
    const shift = hitShiftOf(f.model, found.anim);
    const timers: ReturnType<typeof setTimeout>[] = [];
    await new Promise<void>(resolve => {
      const timer = setTimeout(resolve, (found.s.findAnimation(found.anim)?.duration ?? 2) / found.s.timeScale * 1000 + 500); // never wait for an animation forever
      if (shift !== 0) for (const t of landAt) timers.push(setTimeout(() => { if (generation === token) tick(); }, Math.max(0, t + shift) / found.s.timeScale * 1000));
      found.s.setEventListener((_entry, event) => {
        if (generation !== token || typeof event === "number") return;
        const n = event.data.name.toLowerCase();
        if (n === "attack") on?.attack?.(); // the original's attackPoint, whether or not the damage lands on this event too
        if (n === landOn) { if (shift === 0) tick(); }
        else if (n === "ready") on?.ready?.();
        else if (n === "move") on?.move?.();
        else if (n === "back") on?.back?.();
        else if (n === "shake_point") on?.shake?.();
      });
      found.s.setCompleteListener(() => { clearTimeout(timer); resolve(); });
      startedAt = performance.now();
      playSpine(found.s, found.anim);
    });
    if (generation !== token) return;
    if (timers.length && ticks < timers.length) await wait(Math.max(0, ...landAt.map(t => t + shift)) / found.s.timeScale * 1000 - (found.s.findAnimation(found.anim)?.duration ?? 0) / found.s.timeScale * 1000 + 30); // a landing shifted past the animation's end still comes
    land();
    if (restorePose && !f.dead && f.seq === mine) await perform(f, "stand2", true); // a hurt that ends late must not cut off the attack that began after it
  };

  // a fighter whose model the release does not carry stands as a disc with its name, so the fight can still be followed
  const placeholder = (f: Fighter, name: string) => {
    if (originalOnly) return;
    const headPath = `icons/head/${f.bid}.webp`;
    if (preview && f.type === OBJECT_PARTNER && hasFile(headPath)) {
      const head = new Node("preview_portrait");
      head.layer = root.layer;
      head.addComponent(UITransform).setContentSize(104, 104);
      head.setPosition(0, 60, 0);
      const picture = head.addComponent(Sprite);
      picture.sizeMode = Sprite.SizeMode.CUSTOM;
      f.body.addChild(head);
      void spriteFrame(headPath).then(frame => { if (head.isValid) picture.spriteFrame = frame; }, () => {});
      f.ph = true;
      return;
    }
    const g = new Node("placeholder");
    g.layer = root.layer;
    g.addComponent(UITransform);
    const gr = g.addComponent(Graphics);
    gr.fillColor = f.group === 1 ? new Color(70, 140, 220, 255) : new Color(200, 70, 60, 255);
    gr.circle(0, 60, 55);
    gr.fill();
    gr.strokeColor = new Color(255, 255, 255, 255);
    gr.lineWidth = 3;
    gr.circle(0, 60, 55);
    gr.stroke();
    f.body.addChild(g);
    f.ph = true;
    text(f.root, name, 24, new Color(255, 255, 255, 255), 0, 60); // on the position node, which is not flipped
  };

  const float = (f: Fighter, str: string, color: Color, big: boolean) => {
    const n = text(f.root, str, big ? 38 : 30, color, 0, 150);
    tween(n).to(0.7, { position: n.position.clone().add3f(0, 70, 0) }).call(() => n.destroy()).start();
  };

  async function showGuildDamage() {
    if (!guildDamageValue) {
      // BattleSceneNewView.addGuildBossUI uses a right-anchored caption and a number five pixels to its right.
      const frame = await atlasFrame("ui/battle/battle.json", "txt_cn_battle_total_hurt.png");
      const caption = new Node("damage_caption");
      caption.layer = root.layer;
      caption.addComponent(UITransform).setAnchorPoint(1, 1);
      const sprite = caption.addComponent(Sprite);
      sprite.sizeMode = Sprite.SizeMode.RAW;
      sprite.spriteFrame = frame;
      guildDamage.addChild(caption);
      const node = text(guildDamage, "0", 28, Color.WHITE, 5, 0);
      node.getComponent(UITransform)!.setAnchorPoint(0, 1);
      guildDamageValue = node.getComponent(Label)!;
      guildDamageValue.horizontalAlign = HorizontalTextAlignment.LEFT;
      guildDamageValue.outlineColor = new Color(64, 31, 14);
      guildDamageValue.outlineWidth = 2;
    }
    guildDamageValue.string = "0";
    guildDamage.active = true;
  }

  // SpineRenderer.playPassiveSkillName and BattleModel.showbuffName give the two
  // captions separate entrances; both originate on the fighter, below the HP bar.
  const statusCaption = (f: Fighter, name: string, polarity: number, passive = false) => {
    if (!hpArt) {
      float(f, name, polarity === 2 ? new Color(255, 110, 100) : new Color(120, 255, 140), false);
      return;
    }
    const plate = new Node(passive ? "passive_skill_name" : "buff_name");
    plate.layer = f.root.layer;
    plate.addComponent(UITransform);
    plate.addComponent(Sprite).spriteFrame = hpArt.passivePlate;
    const opacity = plate.addComponent(UIOpacity);
    const color = passive ? new Color(255, 227, 128) : polarity === 1 ? new Color(210, 255, 166) : new Color(208, 223, 231);
    const outline = passive ? new Color(172, 80, 35) : polarity === 1 ? new Color(70, 87, 38) : new Color(49, 62, 79);
    const label = text(plate, name, 20, color, 0, 0).getComponent(Label)!;
    label.outlineColor = outline;
    label.outlineWidth = 1;
    const y = spot(f).height / 2;
    const delay = passive ? 0 : .3 * (1 + f.root.children.filter(n => n.name === "buff_name").length);
    const travel = passive ? 1.1 : .6;
    plate.setPosition(0, y);
    plate.setScale(.6, .6, 1);
    opacity.opacity = 0;
    f.root.addChild(plate);
    tween(opacity).delay(delay).set({ opacity: 100 }).to(.4, { opacity: 255 }).to(travel, { opacity: 100 }).to(.15, { opacity: 0 }).start();
    tween(plate).delay(delay).to(.4, { position: new Vec3(0, y + 50), scale: new Vec3(1.2, 1.2, 1) })
      .to(travel, { position: new Vec3(0, y + 125), scale: new Vec3(.9, .9, 1) })
      .delay(.15).call(() => plate.destroy()).start();
  };

  const applyBuff = (entry: Msg, caster?: Fighter) => {
    const f = fighters.get(Number(entry.target));
    if (!f?.vitals || f.dead) return;
    const added = f.vitals.buffs.update(entry, fxRes ? (entity, loop, useSkin) => {
      const skin = fxRes.r[entity]?.[4] === 3 ? caster?.skin : f.skin;
      const override = skin && useSkin ? auras?.fx[skin + "_" + entry.buff_bid] : 0;
      return statusEffects.status(fxRes, entity, override ?? 0, loop, spot(caster ?? f), spot(f), layers);
    } : undefined);
    if (!added || Number(entry.action_type) !== 1) return;
    const [name, polarity] = buffTable[Number(entry.buff_bid)];
    statusCaption(f, name, polarity);
  };

  const cellPos = (c: Cell) => new Vec3(c[0] * W / 80, campaignField ? campaignCellY(c[1]) : c[1] * H / 80, 0);

  // the fighter runs to a cell: the original's moveTo / moveBack, an exponential ease out that starts after a delay
  const motions = new Map<Fighter, Set<{ done: Promise<void>; cancel(): void }>>();
  const recoil = new Map<Fighter, { done: Promise<void>; cancel(): void }>();
  const cancelMotion = (f: Fighter) => {
    for (const motion of motions.get(f) ?? []) motion.cancel();
  };
  const runTo = (f: Fighter, c: Cell, delay: number, time: number, replace = true): Promise<void> => {
    if (replace) cancelMotion(f);
    const active = motions.get(f) ?? new Set();
    motions.set(f, active);
    let finish!: () => void;
    const done = new Promise<void>(resolve => { finish = resolve; });
    const movement = tween(f.root).delay(delay).to(time, { position: cellPos(c) }, { easing: "expoOut" });
    const finishMotion = () => {
      active.delete(entry);
      if (!active.size && motions.get(f) === active) motions.delete(f);
      finish();
    };
    const entry = { done, cancel() { movement.stop(); finishMotion(); } };
    active.add(entry);
    movement.call(finishMotion).start();
    return done;
  };
  const resetPreviewRound = () => {
    for (const f of fighters.values()) {
      cancelMotion(f);
      recoil.get(f)?.cancel();
      f.root.setPosition(cellPos(f.home));
      f.body.setScale(Math.abs(f.body.scale.x) * f.side, f.body.scale.y, 1);
      const opacity = f.body.getComponent(UIOpacity);
      if (opacity) { Tween.stopAllByTarget(opacity); opacity.opacity = 255; }
    }
  };

  // BattleModel.playBattleRoleHurt schedules SkillAct.hurt on the next frame.
  // Move the renderer root so attached hit effects travel with the target.
  const previewHurt = (f: Fighter): Promise<void> => {
    const current = recoil.get(f);
    if (current) return current.done;
    const base = f.root.position.clone();
    let finishMotion!: () => void;
    let finishAnimation!: (animation?: Promise<void>) => void;
    const motionDone = new Promise<void>(resolve => { finishMotion = resolve; });
    const animationDone = new Promise<void>(resolve => { finishAnimation = resolve; });
    const done = Promise.all([motionDone, animationDone]).then(() => {});
    const movement = tween(f.root)
      .to(0.02, { position: base.clone().add3f(-18 * f.side, 0, 0) })
      .delay(0.2)
      .to(0.05, { position: base });
    const start = () => {
      finishAnimation(perform(f, "hurt", false));
      movement.start();
    };
    recoil.set(f, { done, cancel() {
      director.off(Director.EVENT_BEFORE_UPDATE, start);
      movement.stop();
      f.root.setPosition(base);
      recoil.delete(f);
      finishAnimation();
      finishMotion();
    } });
    movement.call(() => { recoil.delete(f); finishMotion(); });
    director.once(Director.EVENT_BEFORE_UPDATE, start);
    return done;
  };

  // the skill-name banner (BattleSceneNewView.showSkillName): a 470 by 190 board at the middle of the field, 550 up from the role layer, with the
  // banner's Spine (effect 276, E31321: action2 for the first group, action1 for the second), the hero's head sliding in from the left and the skill's
  // name from the right (0.08 s, fading in over 0.1 s). The skill starts 0.3 s after it appears, and it goes 0.5 s after that (battle_act_data.lua
  // skill_bg_* and skill_name_delay_time*, in 1/100 s)
  const board = new Node("skill_name");
  board.layer = root.layer;
  board.addComponent(UITransform).setContentSize(470, 190);
  board.setPosition(W / 2, 550, 0);
  board.active = false;
  fxAbove.addChild(board);
  const headNode = new Node("head");
  headNode.layer = root.layer;
  headNode.addComponent(UITransform);
  const headSprite = headNode.addComponent(Sprite);
  headSprite.sizeMode = Sprite.SizeMode.RAW;
  headNode.setScale(0.4, 0.4, 1);
  const headOpacity = headNode.addComponent(UIOpacity);
  const nameNode = text(board, "", 30, new Color(255, 255, 255, 255), 0, 0);
  const nameOpacity = nameNode.addComponent(UIOpacity);
  const lastBanner = new Map<Fighter, number>(); // the skill the banner last showed for a fighter (temp_skill_bid): the same skill again shows none
  const bannerSpine = new Map<number, Promise<sp.Skeleton | null>>();
  let bannerTimer: ReturnType<typeof setTimeout> | undefined;
  let overrides: BattlePresentation = { names: {}, buffs: {} };
  const showSkillName = async (f: Fighter, skillBid: number): Promise<void> => {
    const mine = token;
    const name = overrides.names[String(skillBid)] ?? fx.nm?.[String(skillBid)] ?? skillNames?.k[String(skillBid)]?.[0];
    if (f.type !== OBJECT_PARTNER || !name || (fx.n ?? []).indexOf(skillBid) >= 0 || !hasFile(`icons/head/${f.bid}.webp`)) return;
    if (lastBanner.get(f) === skillBid) return;
    lastBanner.set(f, skillBid);
    try {
      const frame = await spriteFrame(`icons/head/${f.bid}.webp`);
      if (mine !== token) return;
      headSprite.spriteFrame = frame;
    } catch { return; }
    (nameNode.getComponent(Label) as Label).string = name;
    // the board's own pieces sit in container coordinates (origin at its bottom left): head 114 -> 173, name 425 -> 267 (heights 102)
    const at = (x: number, y: number) => new Vec3(x - 235, y - 95, 0);
    if (!headNode.parent) board.addChild(headNode);
    Tween.stopAllByTarget(headNode);
    Tween.stopAllByTarget(nameNode);
    Tween.stopAllByTarget(headOpacity);
    Tween.stopAllByTarget(nameOpacity);
    headNode.setPosition(at(114, 102));
    nameNode.setPosition(at(425, 102));
    headOpacity.opacity = 0;
    nameOpacity.opacity = 0;
    board.active = true;
    tween(headNode).to(0.08, { position: at(173, 102) }).start();
    tween(nameNode).to(0.08, { position: at(267, 102) }).start();
    tween(headOpacity).to(0.1, { opacity: 255 }).start();
    tween(nameOpacity).to(0.1, { opacity: 255 }).start();
    // the board's Spine, loaded the first time and replayed after that
    let sk = bannerSpine.get(f.group);
    if (!sk) {
      const holder = new Node("banner_spine");
      holder.layer = root.layer;
      holder.addComponent(UITransform);
      holder.setPosition(at(235, 100));
      board.addChild(holder);
      holder.setSiblingIndex(0);
      sk = spineNode("spine/fx/E31321/action", f.group === 1 ? "action2" : "action1", holder).then(s => s, () => null);
      bannerSpine.set(f.group, sk);
    }
    const s = await sk;
    if (mine !== token) return;
    if (s?.isValid) { s.node.active = true; playSpine(s, f.group === 1 ? "action2" : "action1"); }
    await wait(300);
    if (mine !== token) return;
    clearTimeout(bannerTimer);
    bannerTimer = setTimeout(() => { board.active = false; }, 500);
  };

  let hidden: Fighter[] = []; // the fighters a black screen keeps out of sight until it ends
  const blackOn = (alpha: number, others: Fighter[]) => {
    if (!blackG) return;
    blackG.clear();
    blackG.fillColor = new Color(0, 0, 0, alpha);
    if (preview) blackG.rect(-W / 2, -H / 2, W * 2, H * 2);
    else blackG.rect(-100, -100, W + 200, H + 200);
    blackG.fill();
    blackLayer.active = true;
    Tween.stopAllByTarget(blackOpacity);
    blackOpacity.opacity = 0;
    tween(blackOpacity).to(0.2, { opacity: 255 }).start();
    hidden = others;
    for (const o of others) o.root.getComponent(UIOpacity)?.destroy(), o.root.addComponent(UIOpacity).opacity = 0;
  };
  // cancleBlackScreen: the field and the fighters are as they were
  const blackOff = () => {
    Tween.stopAllByTarget(blackOpacity);
    blackLayer.active = false;
    for (const o of hidden) o.root.getComponent(UIOpacity)?.destroy();
    hidden = [];
  };

  // after its attack a fighter is back in its own cell, however the animation's events went
  const settle = async (f: Fighter) => {
    if (!f.dead && Vec3.distance(f.root.position, cellPos(f.home)) > 1) await runTo(f, f.home, 0, 0.1);
  };

  // the screen shake of a shake id: the field's layers step through the offsets of shakeSteps; one shake at a time, as the original has it
  let shaking = false;
  const shake = async (shakeId: number) => {
    const steps = shakeSteps(fx, shakeId);
    if (shaking || !steps.length) return;
    shaking = true;
    const mine = token, layers = [far, ground, blackLayer, fxBelow, roles, fxAbove], base = layers.map(n => n.position.clone());
    for (const st of steps) {
      if (mine !== token) break;
      layers.forEach((n, i) => n.setPosition(base[i].x + st.x, base[i].y + st.y, 0));
      await wait(st.wait * 1000);
    }
    layers.forEach((n, i) => n.setPosition(base[i]));
    shaking = false;
  };

  // a dodged hit: no damage, the fighter steps out of the way and back (SkillAct.miss)
  const dodge = (f: Fighter) => {
    float(f, "闪避", new Color(255, 255, 255, 255), false);
    const x = f.body.position.x, d = f.group === 1 ? -30 : 30;
    tween(f.body).to(0.12, { position: new Vec3(x + d, 0, 0) }).to(0.12, { position: new Vec3(x, 0, 0) }).start();
  };

  const markDefeated = (f: Fighter, pos: number) => {
    f.root.active = false;
    if (!overrides.trainingPreview || f.deathMark) return;
    const p = cellPos(f.home);
    f.deathMark = text(roles, pos + "号位 · 阵亡", 20, new Color(232, 199, 171), p.x, p.y + 28);
    f.deathMark.name = "defeated_" + pos;
  };

  // hit k of n of an effect: the effect's damage is split into n hits (the effect row's split_hurt), each showing hitShare of it; the target is shown
  // hurt at the first, and its hit points, death, statuses and the rest wait for the last, as in BattleModel.playMagic
  const hit = async (e: Msg, k = 1, n = 1, caster = fighters.get(Number(e.actor)), showHpLoss = false) => {
    const last = k === n;
    const f = fighters.get(Number(e.target));
    if (last) (e.buff_list as Msg[] | undefined)?.forEach(entry => applyBuff(entry, caster));
    const vitals = f?.vitals;
    if (!f || !vitals) return;
    if (Number(e.is_hit) === 0) { if (k === 1) dodge(f); return; }
    const noHurt = effectInfo(fx, Number(e.effect_bid))?.noHurt ?? false; // the effect row says whether the target is shown hurt
    const change = Number(e.hp_changed);
    const part = (amount: number) => Math.trunc(amount * k / n) - Math.trunc(amount * (k - 1) / n);
    const share = overrides.trainingPreview ? part(change) : hitShare(change, n);
    const previousHp = vitals.hp;
    vitals.hp = last ? Math.max(0, Number(e.hp)) : Math.max(1, vitals.hp + share); // after the last hit it is the server's, so rounding in the parts leaves no drift
    if (last && f.group === 2 && guildDamage.active && guildDamageValue) {
      guildDamageValue.string = String(Math.max(0, vitals.hpMax - vitals.hp));
    }
    drawBar(f, vitals);
    // Live reports encode the swap as absolute HP with zero hit damage. Older
    // healing versions of Life Surgery carry their heal amount in hp_changed.
    const skill = Number(e.skill_bid_of_effect);
    if (last && change === 0 && previousHp !== vitals.hp && skill >= 545401 && skill <= 545404) {
      float(f, "换血 " + vitals.hp.toLocaleString("zh-CN"), new Color(126, 230, 240), false);
      return;
    }
    if (change < 0) {
      const damage = overrides.trainingPreview ? part(-change + Number(e.overkill ?? 0)) : -share;
      if (damage && overrides.trainingPreview) {
        const anchor = showHpLoss ? (f.root.getChildByName("bar") ?? f.root) : f.root;
        const pt = top.getComponent(UITransform)!.convertToNodeSpaceAR(anchor.worldPosition);
        const caption = showHpLoss ? "−" + Math.max(0, previousHp - vitals.hp).toLocaleString("zh-CN") : "命中  −" + damage.toLocaleString("zh-CN");
        const label = text(top, caption, 26, e.is_crit ? new Color(255,206,94) : Color.WHITE, pt.x, pt.y + (showHpLoss ? 62 : 112));
        label.name = "hit_position_" + e.target;
        tween(label).to(.82, {position: label.position.clone().add3f(0,showHpLoss ? 28 : 55,0)}).call(()=>label.destroy()).start();
      } else if (damage) float(f, String(damage), e.is_crit ? new Color(255, 200, 40, 255) : new Color(255, 255, 255, 255), Boolean(e.is_crit));
      if (last && (Number(e.is_dead) === 1 || vitals.hp === 0)) {
        f.dead = true;
        vitals.buffs.clear();
        await perform(f, "hurt", false);
        if (f.dead && overrides.trainingPreview && f.root.isValid) {
          const fade = f.root.getComponent(UIOpacity) ?? f.root.addComponent(UIOpacity);
          tween(fade).to(.24, { opacity: 0 }).start();
          await wait(250);
        }
        if (f.dead && f.root.isValid) markDefeated(f, Number(e.target));
      } else if (k === 1 && !noHurt && !Number(e.hp_cost) && f !== caster) void perform(f, "hurt", false);
    } else if (change > 0) {
      if (last && f.dead && vitals.hp > 0) {
        f.dead = false;
        if (f.deathMark) { f.deathMark.destroy(); f.deathMark = undefined; }
        const fade = f.root.getComponent(UIOpacity);
        if (fade) { Tween.stopAllByTarget(fade); fade.opacity = 255; }
        f.root.active = true;
        void perform(f, "stand2", true);
      }
      if (share) float(f, `+${share}`, new Color(90, 255, 120, 255), false);
    }
  };

  const clearPreview = () => {
    cancelFlights();
    resetPreviewRound();
    motions.clear();
    for (const layer of [roles, fxBelow, fxAbove, top, roundNode]) {
      for (const child of layer.children.slice()) {
        if (child === board) continue;
        child.removeFromParent();
        child.destroy();
      }
    }
    fighters.clear();
    lastBanner.clear();
    clearTimeout(bannerTimer);
    board.active = false;
    blackOff();
  };
  let previewCastToken = 0;

  return {
    root,
    show(on) { root.active = on; },
    stop() {
      token++;
      cinematic?.abort();
      statusEffects.clear();
      cancelFlights();
      root.active = false;
      if (preview) clearPreview();
      else for (const f of fighters.values()) cancelMotion(f);
    },
    onTap(f) { tapped = f; },
    get lastCast() { return lastCast; },
    round(n, max) {
      roundNode.removeAllChildren();
      if (n > 0) text(roundNode, `第${n}/${max}回合`, 30, new Color(255, 240, 200, 255), W / 2, H - 150);
    },
    isPlaceholder(pos) { return fighters.get(pos)?.ph ?? false; },
    caption(str) {
      roundNode.removeAllChildren();
      text(roundNode, str, 26, new Color(255, 240, 200, 255), W / 2, H - 150);
    },
    banner(str, win) {
      top.removeAllChildren();
      text(top, str, 64, win ? new Color(255, 220, 90, 255) : new Color(200, 200, 220, 255), W / 2, H / 2 + 100);
      text(top, "点一下返回", 28, new Color(255, 255, 255, 255), W / 2, H / 2 + 30);
    },
    health() {
      const hp: Record<number, number> = {};
      for (const [pos, f] of fighters) if (f.vitals) hp[pos] = f.vitals.hp;
      return hp;
    },
    async start(opening, mapId, publication) {
      const mine = ++token;
      cinematic?.abort();
      const current = publication ?? openingSkills(opening);
      if (mine !== token) return;
      overrides = current;
      Object.assign(buffTable, current.buffs);
      statusEffects.clear();
      cancelFlights();
      if (preview) clearPreview();
      else {
        for (const f of fighters.values()) cancelMotion(f);
        for (const n of roles.children.slice()) { n.removeFromParent(); n.destroy(); }
        top.removeAllChildren();
        roundNode.removeAllChildren();
        fighters.clear();
        blackOff();
        board.active = false;
        lastBanner.clear();
      }
      const backdrop = `bg/battle/${mapId}/b_bg.webp`;
      single.active = hasFile(backdrop);
      far.active = ground.active = !single.active;
      if (single.active) {
        const scale = Math.max(1, view.getVisibleSize().height / H);
        single.setPosition(W * (1 - scale) / 2, H * (1 - scale) / 2);
        single.setScale(scale, scale, 1);
        await picture(single, backdrop);
      } else {
        const fieldArt = `bg/battle/${mapId}/campaign_ground.webp`;
        const authored = campaignField && hasFile(fieldArt);
        const terrain = authored ? fieldArt : `bg/battle/${mapId}/map_bg.webp`;
        await Promise.all([picture(far, `bg/battle/${mapId}/m_bg.webp`), picture(ground, terrain, campaignField && mapId === 10008 && !authored)]);
      }
      if (mine !== token) return;
      guildDamage.active = false;
      if (mode === "battle" && Number(opening.combat_type) === GUILD_BOSS_COMBAT) await showGuildDamage();
      if (mine !== token) return;
      const poses: Promise<void>[] = [];
      const objects = opening.objects as Msg[];
      const tower = Number(opening.combat_type) === 7;
      for (const o of objects) {
        const pos = Number(o.pos);
        const type = Number(o.object_type), group = Number(o.group), bid = Number(o.object_bid);
        if (type === 5 && (tower || !(o.skills as Msg[] | undefined)?.length) &&
            !(o.sprites as Msg[] | undefined)?.some(sprite => Number(sprite.item_bid) > 0)) continue;
        const slot = battleCell(pos);
        if (!slot) continue;
        const outerColumn = group === 1 ? 8 : 72;
        const home: Cell = campaignField ? [outerColumn + (slot[0] - outerColumn) * 1.2, slot[1]] : slot;
        const gy = home[1];
        const unit = type === OBJECT_UNIT ? unitModels?.[bid] ?? models.u[bid] : undefined;
        const model = type === OBJECT_PARTNER ? models.p[`${bid}_${o.star}`] : unit?.[0];
        const unitSize = (unit?.[1] ?? 1000) / 1000;
        const size = unitSize * (mode !== "battle" ? (fx.ms?.[model ?? ""] ?? 1000) / 1000 : 1);
        const fr = new Node(`fighter_${o.pos}`);
        fr.layer = root.layer;
        fr.addComponent(UITransform);
        fr.setPosition(cellPos(home));
        const attachment = (name: string) => {
          const n = new Node(name);
          n.layer = root.layer;
          n.addComponent(UITransform);
          fr.addChild(n);
          return n;
        };
        const below = attachment("bottom_effect_root");
        const body = new Node("body");
        body.layer = root.layer;
        body.addComponent(UITransform);
        body.setScale(group === 1 ? size : -size, size, 1); // the second group faces the first
        fr.addChild(body);
        const skin = Number((o.extra_data as Msg[] | undefined)?.find(e => Number(e.extra_key) === 5)?.extra_value) || 0;
        const innate = type === OBJECT_PARTNER ? auras?.p[bid + "_" + o.star] : type === OBJECT_UNIT ? auras?.u[bid] : undefined;
        if (innate) {
          const aura = (skin && auras?.s[skin]) || innate;
          statusEffects.attach(attachment("encircle_effect"), aura, "action", 0, 0, Math.max(1, size), group === 1 ? 1 : -1, true);
        }
        const above = attachment("top_effect_root");
        let vitals: BattleVitals | null = null;
        if (!preview || (mode === "heroPreview" && Number(o.hp_max) > 0)) {
          const barNode = new Node("bar");
          barNode.layer = root.layer;
          barNode.addComponent(UITransform);
          barNode.setPosition(0, 130, 0);
          fr.addChild(barNode);
          if (current.trainingPreview) text(barNode, pos + "号位", 19, Color.WHITE, 0, 33);
          vitals = { hp: Number(o.hp), hpMax: Math.max(1, Number(o.hp_max)),
            bar: hpArt || originalOnly ? undefined : barNode.addComponent(Graphics),
            updateHp: hpArt ? battleHpBar(barNode, o, hpArt) : undefined,
            buffs: new BattleBuffBar(barNode, buffTable) };
          // SpineRenderer.setupUI only creates enemy HP UI in the normal (idle) battle.
          // Keep local vitals for hits/deaths; hiding the UI must not skip combat state updates.
          if ((hook && group === 1) || (campaign && type !== OBJECT_PARTNER && type !== OBJECT_UNIT)) barNode.active = false;
        }
        const f: Fighter = { group, type, bid, name: String(o.object_name || bid), skin, model: model ?? "", ph: false, seq: 0, zOrder: battleZOrder(pos), home, side: group === 1 ? 1 : -1, row: Math.max(1, Math.min(3, Math.round((gy - 9) / 6))), root: fr, body, above, below, vitals, dead: false, files: new Map() };
        if (vitals) drawBar(f, vitals);
        fighters.set(pos, f);
        roles.addChild(fr);
        if (current.trainingPreview && vitals && vitals.hp === 0) { f.dead = true; markDefeated(f, pos); continue; }
        if (!model) placeholder(f, String(o.object_name || bid));
        else if (hook || campaignField) {
          poses.push((async () => {
            const found = await skeletonFor(f, "stand2");
            if (mine !== token) return;
            if (!found) placeholder(f, String(o.object_name || bid));
            else {
              if (campaignField && vitals) {
                const bounds = found.s.node.getComponent(UITransform)!;
                const barY = Math.max(130, (1 - bounds.anchorY) * bounds.height * size + 10);
                fr.getChildByName("bar")!.setPosition(0, barY, 0);
              }
              if (preview) {
                found.s.node.active = true;
                playSpine(found.s, found.anim, true);
              } else await perform(f, "stand2", true);
            }
          })());
        }
        else {
          // a model the release does not carry (its stand file will not load) is replaced by the placeholder
          void skeletonFor(f, "stand2").then(found => { if (!found && mine === token && !f.dead) placeholder(f, String(o.object_name || bid)); });
          void perform(f, "stand2", true);
        }
      }
      sortRoles();
      await Promise.all(poses);
    },
    async prepare(plays) {
      const mine = token;
      const bases = new Set<string>();
      for (const play of plays) {
        if (mine !== token) return;
        const p = visualPlay(play);
        const actor = fighters.get(Number(p.actor));
        if (!actor) continue;
        const effects = (p.effect_play ?? []) as Msg[];
        const bids = effects.map(e => Number(e.effect_bid));
        const film = preview && overrides.trainingPreview && usesPiercingPreview(actor.bid, Number(p.skill_bid));
        if (film) {
          await preloadPiercingPreview();
        } else {
          const attack = await castAttack(actor, Number(p.skill_bid), effects);
          if (attack) {
            const found = await skeletonFor(actor, attack.anim, attack.animeRes);
            if (mine !== token) return;
            if (!found && !hook) throw new Error("缺少该技能动作素材");
          }
        }
        for (const target of new Set(effects.map(e => fighters.get(Number(e.target))))) {
          if (mine !== token) return;
          if (target && target !== actor) await skeletonFor(target, "hurt");
        }
        if (!film && fxRes) for (const base of effectResources(fxRes, bids, actor.side)) bases.add(base);
      }
      try {
        await preloadSpines(Array.from(bases), () => mine === token);
      } catch (e) {
        if (!hook) throw e;
        if (mine === token) console.warn("挂机技能特效预加载失败:", e);
      }
    },
    async playRoundStart(plays) {
      for (const play of plays) {
        const actor = fighters.get(Number(play.actor));
        const name = auras?.passives?.[String(play.skill_bid)];
        if (actor && name && hpArt) statusCaption(actor, name, 1, true);
        await Promise.all(((play.effect_play ?? []) as Msg[]).map(effect => hit(effect, 1, 1, actor)));
      }
    },
    async playRoundBuffs(entries) {
      for (const entry of entries) {
        applyBuff(entry);
        const f = fighters.get(Number(entry.target)), change = Number(entry.change_value);
        if (!f?.vitals || Number(entry.change_type) !== 1 || !change) continue;
        const hp = Math.max(0, Math.min(f.vitals.hpMax, f.vitals.hp + change));
        await hit({ target: entry.target, is_hit: 1, hp, hp_changed: change, is_dead: entry.is_dead });
      }
    },
    // the attacks of a round in their order: the attacker plays its action, runs to the first enemy it hits on the animation's move event and back on
    // its back event, the screen shakes on shake_point, and the hits land on its hit events, one part of an effect's split damage at each (parts the
    // animation has no event for land together when it ends, so the total always lands)
    async play(plays, onHit) {
      const mine = token;
      const reactions: Promise<void>[] = [];
      if (preview) {
        resetPreviewRound();
        lastBanner.clear(); // Each tap starts a new cast, with one banner for all its phases.
      }
      try {
      for (const play of [...plays].sort((a, b) => Number(a.order) - Number(b.order))) {
        if (mine !== token) return;
        const p = visualPlay(play);
        const actorPos = Number(p.actor);
        const actor = fighters.get(actorPos);
        if (!actor) continue;
        const effects = (p.effect_play ?? []) as Msg[];
        if (actor.dead) {
          // A training report can contain a revival or another passive sourced
          // from a fighter who just died. Apply its packets in report order.
          if (overrides.trainingPreview) {
            const cast = ++previewCastToken;
            const isCurrent = () => mine === token && cast === previewCastToken;
            const shown = new Map<Fighter, Set<number>>();
            for (const effect of effects) {
              if (effect.hp != null) await hit(effect, 1, 1, actor);
              if (mine !== token) return;
              const target = fighters.get(Number(effect.target));
              if (!fxRes || !target || target.dead || Number(effect.hp_changed) <= 0 || !Number(effect.is_hit)) continue;
              for (const id of entitiesOf(fxRes, [Number(effect.effect_bid)], FxList.hit)) {
                const seen = shown.get(target) ?? new Set<number>();
                if (seen.has(id)) continue;
                seen.add(id);
                shown.set(target, seen);
                playEntity(fxRes, id, FxList.hit, spot(actor), spot(target), layers, isCurrent);
              }
            }
            if (shown.size) await wait(320);
          }
          continue;
        }
        if (preview) {
          for (const layer of [fxAbove, fxBelow, ...Array.from(fighters.values()).flatMap(f => [f.above, f.below])]) {
            for (const effect of layer.children.filter(child => child.name.startsWith("fx_"))) {
              effect.removeFromParent();
              effect.destroy();
            }
          }
        }
        const cast = ++previewCastToken;
        const action = await castAttack(actor, Number(p.skill_bid), effects);
        if (mine !== token) return;
        const attack = action ?? attackOf(fx, Number(p.skill_bid), []);
        const victim = effects.map(e => fighters.get(Number(e.target))).find(t => t && t.group !== actor.group);
        await showSkillName(actor, Number(p.skill_bid));
        if (mine !== token) return;
        const basePlan: MovePlan = movePlan(fx, actor.model, attack.animeRes, attack.anim, Number(p.skill_bid));
        const plan: MovePlan = applyMove(basePlan, actor.model, attack.anim);
        lastCast = { landed: [], hits: [], model: actor.model, anim: attack.anim, animeRes: attack.animeRes, base: basePlan, skill: Number(p.skill_bid), entities: [] };
        if (preview && overrides.trainingPreview && usesPiercingPreview(actor.bid, Number(p.skill_bid))) {
          if (mine !== token || cast !== previewCastToken) return;
          const playback = new AbortController();
          cinematic?.abort();
          cinematic = playback;
          const info = lastCast;
          const rows = new Map<number, PiercingTarget>();
          // Each hit has its own HP receipt. The movie has one landing for the whole formation.
          for (const effect of effects) {
            const pos = Number(effect.target), target = fighters.get(pos);
            if (!target?.vitals?.hp || target.group === actor.group || rows.has(pos)) continue;
            if (!Number(effect.is_hit) || Number(effect.hp_cost) || (Number(effect.actor) || actorPos) !== actorPos) continue;
            if ((Number(effect.skill_bid_of_effect) || info.skill) !== info.skill) continue;
            const before = target.vitals.hp;
            rows.set(pos, { pos, name: target.name, hero: target.type === OBJECT_PARTNER, before, after: before, loss: 0 });
          }
          const opponents = Array.from(fighters.entries()).filter(([pos, f]) =>
            pos >= 1 && pos <= 18 && f.group !== actor.group && !f.dead && f.vitals?.hp > 0 && (f.type === OBJECT_PARTNER || f.type === OBJECT_UNIT));
          const hitSlots = opponents.filter(([pos]) => rows.has(pos));
          const positions = (hitSlots.length ? hitSlots : opponents).map(([, f]) => f.root.position);
          const xs = positions.map(p => p.x), ys = positions.map(p => p.y);
          // Freeze the center of the struck slots before the report applies knockouts.
          const aim = positions.length
            ? new Vec3((Math.min(...xs) + Math.max(...xs)) / 2, (Math.min(...ys) + Math.max(...ys)) / 2)
            : cellPos(battleCell(actor.side === 1 ? 14 : 5)!);
          const fieldShot = piercingScene(root, roles, aim, actor.side, playback.signal);
          try {
            await playPiercingPreview(playback.signal, fieldShot.draw, seconds => {
              info.hits.push(seconds);
              info.landed.push(seconds);
              // Apply the original report once, including shields, healing and passive packets at the cue.
              for (const effect of effects) {
                if (effect.hp == null) continue;
                const pos = Number(effect.target), row = rows.get(pos);
                const vitals = fighters.get(pos)?.vitals;
                const before = vitals?.hp ?? 0;
                reactions.push(hit(effect, 1, 1, actor, true));
                if (row && vitals) {
                  row.after = vitals.hp;
                  row.loss += Math.max(0, before - row.after);
                }
              }
              for (const pos of rows.keys()) onHit?.(info.skill, pos);
              return Array.from(rows.values()).sort((a, b) => a.pos - b.pos);
            });
          } finally {
            fieldShot.close();
            if (cinematic === playback) cinematic = undefined;
          }
          continue;
        }
        const movementTargets = effects.map(e => fighters.get(Number(e.target))).filter((f): f is Fighter => !!f);
        const movementTarget = movementTargets.find(f => f.side !== actor.side) ?? movementTargets[movementTargets.length - 1] ?? actor;
        const firstPosition = Math.min(...effects.map(e => Number(e.target)));
        const targetSlot = firstPosition > 9 ? firstPosition - 9 : firstPosition;
        if (preview) {
          // BattleModel.initOrder restores the caster and the normalized target slot.
          resetPreviewZOrder(actor, actorPos);
          const firstTarget = fighters.get(firstPosition);
          if (firstTarget) resetPreviewZOrder(firstTarget, firstPosition);
        }
        const targetRow = Number.isFinite(targetSlot) ? (targetSlot - 1) % 3 + 1 : actor.row;
        const shakeId = effects.map(e => effectInfo(fx, Number(e.effect_bid))?.shakeId ?? 0).find(id => id !== 0) ?? 0;
        const healthEffects = preview ? effects.filter(e => e.hp != null) : effects;
        const parts = healthEffects.map(e => ({ e, n: effectInfo(fx, Number(e.effect_bid))?.splitHurt ?? 1, done: 0 }));
        const pending: Promise<void>[] = [];
        // the skill's effect models: the lists of its effect rows play at the animation's ready, attack (with the scene's area effects) and first hit
        const bids = effects.map(e => Number(e.effect_bid));
        if (fxRes && lastCast) lastCast.entities = Array.from(new Set([0, 1, 2, 3, 4, 5].reduce<number[]>((all, list) => all.concat(entitiesOf(fxRes, bids, list)), [])));
        const targets = effects.map(e => fighters.get(Number(e.target))).filter((t): t is Fighter => !!t && t.group !== actor.group);
        const isCurrent = () => mine === token && cast === previewCastToken;
        const playFx = (list: number, onTargets: boolean, onlyTarget?: Fighter) => {
          if (!fxRes || mine !== token) return;
          if (preview && onTargets) {
            const seen = new Map<Fighter, Set<number>>();
            for (const effect of effects) {
              const target = fighters.get(Number(effect.target));
              if (!target || (onlyTarget && target !== onlyTarget)) continue;
              const ids = seen.get(target) ?? new Set<number>();
              seen.set(target, ids);
              for (const id of entitiesOf(fxRes, [Number(effect.effect_bid)], list)) {
                if (ids.has(id)) continue;
                ids.add(id);
                playEntity(fxRes, id, list, spot(actor), spot(target), layers, isCurrent);
              }
            }
            return;
          }
          for (const id of entitiesOf(fxRes, bids, list)) {
            if (onTargets) for (const t of new Set(targets)) { if (!onlyTarget || t === onlyTarget) playEntity(fxRes, id, list, spot(actor), spot(t), layers, isCurrent); }
            else playEntity(fxRes, id, list, spot(actor), victim ? spot(victim) : undefined, layers, isCurrent);
          }
        };
        // the skill's black screen: from its delay until the attacker is done
        const black = blackOf(fx, bids);
        const pierce = overrides.trainingPreview && Math.floor(Number(p.skill_bid) / 10) === 54530;
        let revealed = false;
        let blackTimer: ReturnType<typeof setTimeout> | undefined;
        if (black) {
          const others = black.hideOthers && !pierce ? Array.from(fighters.values()).filter(o => o !== actor && !o.dead && targets.indexOf(o) < 0) : [];
          blackTimer = setTimeout(() => { if (mine === token) blackOn(black.alpha, others); }, black.delay * 1000);
        }
        const hitFx = new Set<Fighter>();
        let readyFx = false, attackFx = false;
        const ready = () => {
          if (preview && readyFx) return;
          readyFx = true;
          playFx(FxList.ready, false);
        };
        const release = () => {
          if (preview && attackFx) return;
          attackFx = true;
          playFx(FxList.attack, false);
          playFx(FxList.area, false);
        };
        const land = (onlyTarget?: Fighter) => {
          if (mine !== token) return;
          if (pierce && !revealed) {
            revealed = true;
            for (const layer of [actor.above, actor.below]) {
              for (const effect of layer.children) {
                if (!/^fx_e_hzgl_skill2_hit[123]$/i.test(effect.name)) continue;
                const opacity = effect.getComponent(UIOpacity) ?? effect.addComponent(UIOpacity);
                tween(opacity).to(.16, { opacity: 102 }).start();
              }
            }
            for (const t of new Set(targets)) if (!t.dead) t.root.setSiblingIndex(roles.children.length - 1);
          }
          if (preview) {
            const reacting = new Set<Fighter>();
            for (const effect of effects) {
              const target = fighters.get(Number(effect.target));
              const info = effectInfo(fx, Number(effect.effect_bid));
              if (target && !target.vitals && (!onlyTarget || target === onlyTarget) && !target.ph && target.group !== actor.group && info && !info.noHurt) reacting.add(target);
            }
            for (const target of reacting) reactions.push(previewHurt(target));
          }
          const hitTargets = onlyTarget ? [onlyTarget] : Array.from(new Set(effects.map(e => fighters.get(Number(e.target))).filter((f): f is Fighter => !!f)));
          for (const target of hitTargets) if (!hitFx.has(target)) {
            hitFx.add(target);
            if (preview) {
              ready();
              release();
            }
            playFx(FxList.hit, true, target);
          }
          // Multiple damage packets and a subsequent heal can refer to the same fighter.
          // Consume them in report order so an earlier absolute HP never overwrites a later hit.
          const applied = new Set<number>();
          for (const part of parts) {
            const pos = Number(part.e.target);
            if (part.done >= part.n || (onlyTarget && fighters.get(pos) !== onlyTarget)) continue;
            if (overrides.trainingPreview && applied.has(pos)) continue;
            applied.add(pos);
            if (onHit && part.done === 0 && Number(part.e.is_hit) && !Number(part.e.hp_cost)) {
              onHit(Number(part.e.skill_bid_of_effect) || Number(p.skill_bid), pos);
            }
            pending.push(hit(part.e, ++part.done, part.n, actor));
          }
        };
        const flyBids = fxRes ? bids.filter(id => fx.fly?.[String(id)] && fxRes.l[String(id)]?.[FxList.trace]?.length) : [];
        const projectile = flyBids.length > 0;
        const castInfo = lastCast;
        if (projectile) castInfo.projectiles = [];
        const launch = () => {
          if (!fxRes || !isCurrent() || castInfo.projectiles!.length) return;
          const targets = Array.from(new Set(effects.filter(e => flyBids.includes(Number(e.effect_bid))).map(e => fighters.get(Number(e.target))).filter((f): f is Fighter => !!f && f !== actor)));
          const ids = entitiesOf(fxRes, flyBids, FxList.trace);
          const id = ids[ids.length - 1]; // BattleModel.flyItem retains the final trace entity.
          if (id === undefined) return;
          for (const target of targets) {
            const event = { entity: id, launched: performance.now(), arrived: undefined as number | undefined };
            castInfo.projectiles!.push(event);
            const flight = flyEntity(fxRes, id, fx.fly![String(flyBids[0])], spot(actor), spot(target), fxAbove, targets.length > 1, () => {
              event.arrived = performance.now();
              land(target);
            }, isCurrent);
            flights.add(flight);
            pending.push(flight.done.then(() => { flights.delete(flight); }));
          }
        };
        const hooks: Hooks = {
          hit: projectile ? undefined : () => land(), ready, attack: () => { if (projectile) launch(); release(); }, landTimes: times => { if (!projectile) castInfo.hits = times; }, landed: (k, seconds) => { if (!projectile) castInfo.landed[k - 1] = seconds; },
          move: () => {
            if (actor.ph) return;
            if (!preview) actor.root.setSiblingIndex(roles.children.length);
            void runTo(actor, moveTarget(plan, actor.side, actor.home, movementTarget.home, targetRow, W / 80), plan.delay, plan.time);
          },
          back: () => {
            if (!actor.ph) void runTo(actor, backTarget(plan, actor.side, actor.home, movementTarget.home), plan.backDelay, plan.backTime);
          },
          shake: () => {
            if (!shakeId) return;
            const shaking = shake(shakeId);
            if (preview) pending.push(shaking);
          },
        };
        const scripted = preview ? bids.map(id => fx.script?.[String(id)]).find(Boolean) : undefined;
        const restorePose = !preview || !bids.some(id => fx.ps?.[String(id)] === 0);
        try {
          let attackFinished: Promise<void> | undefined;
          if (scripted) {
            for (const group of scripted) {
              await Promise.all(group.map(async action => {
                const args = action.args;
                const delay = Number(args[0] ?? 0) / 30;
                await wait(delay * 1000);
                if (mine !== token) return;
                if (action.op === "attack") {
                  await perform(actor, attack.anim, false, hooks, attack.animeRes, Number(args[3]) === 1, restorePose);
                } else if (action.op === "fadeOut" || action.op === "fadeIn") {
                  const opacity = actor.body.getComponent(UIOpacity) ?? actor.body.addComponent(UIOpacity);
                  Tween.stopAllByTarget(opacity);
                  tween(opacity).to(Number(args[1]) * 2 / 60, { opacity: action.op === "fadeOut" ? 0 : 255 }).start();
                } else {
                  const scriptedPlan: MovePlan = { ...plan, area: false, col: Number(args[10]) === 1,
                    reverse: Number(args[9]) === 1, x: Number(args[2]), y: Number(args[3]) || 0, backX: Number(args[2]) };
                  const dest = action.op === "moveBack"
                    ? backTarget(scriptedPlan, actor.side, actor.home, movementTarget.home)
                    : moveTarget(scriptedPlan, actor.side, actor.home, movementTarget.home, targetRow, W / 80);
                  await runTo(actor, dest, 0, Number(args[1]) / 60, false);
                }
              }));
              if (mine !== token) return;
            }
          } else if (action) {
            await perform(actor, attack.anim, false, hooks, attack.animeRes, false, restorePose);
            if (preview && mine === token) attackFinished = wait(100); // SkillAct's delayed actFinish.
          } else {
            ready(); release(); land();
          }
          await Promise.all([attackFinished, ...Array.from(motions.get(actor) ?? [], m => m.done)]);
        } finally {
          clearTimeout(blackTimer);
          if (mine === token && black) blackOff();
        }
        if (mine !== token) { clearTimeout(blackTimer); return; }
        if (projectile) await Promise.all(pending); // Arrival owns damage, even when the actor's animation ends first.
        if (mine !== token) return;
        while (parts.some(part => part.done < part.n)) land();
        await Promise.all(pending);
        if (mine !== token) { clearTimeout(blackTimer); return; }
        if (black) { clearTimeout(blackTimer); blackOff(); }
        if (revealed) sortRoles();
        if (!preview) {
          await settle(actor);
          if (mine !== token) return;
          sortRoles();
          if (hook) await wait(200); // The idle showcase spaces out its attacks.
        }
      }
      await Promise.all(reactions);
      } finally {
        if (preview && mine === token) {
          resetPreviewRound();
          await Promise.all(Array.from(fighters.values()).filter(f => !f.dead).map(f => perform(f, "stand2", true)));
        }
      }
    },
  };
}

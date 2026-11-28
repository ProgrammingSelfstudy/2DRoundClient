import { Color, Label, Node, Sprite, SpriteFrame, Tween, UITransform, tween } from "cc";
import { atlasFrame } from "./cdn";
import { HERO_CAMP_FRAMES } from "./herocell";
import { uiLabel, uiNode } from "./moduleui";
import type { Msg } from "./shared/proto/codec";

export async function loadBattleHpArt() {
  const battle = "ui/battle/battle.json";
  const camps = ["common_90071", ...Object.values(HERO_CAMP_FRAMES)];
  const [track, fill, injury, plaque, passivePlate, badges] = await Promise.all([
    atlasFrame(battle, "battle_hp_bg.png", [3, 4, 1, 1]),
    atlasFrame(battle, "battle_hp.png", [2, 3, 1, 1]),
    atlasFrame(battle, "battle_injury_hp.png"),
    atlasFrame(battle, "battle_lev_bg.png"),
    atlasFrame(battle, "battle_buff_name_bg.png"),
    Promise.all(camps.map(async name => [name, await atlasFrame("ui/common/common.json", name + ".png")] as const)),
  ]);
  return { track, fill, injury, plaque, passivePlate, badges: new Map(badges) };
}

// SpineRenderer.setupUI / updateNormalHpUI. The level plaque and the badge are upright on both sides.
export function battleHpBar(bar: Node, object: Msg, art: Awaited<ReturnType<typeof loadBattleHpArt>>) {
  const picture = (name: string, frame: SpriteFrame, x: number, y: number, w: number, h: number, type = Sprite.Type.SIMPLE) => {
    const node = uiNode(bar, name, x, y, w, h);
    const sprite = node.addComponent(Sprite);
    sprite.sizeMode = Sprite.SizeMode.CUSTOM;
    sprite.type = type;
    sprite.spriteFrame = frame;
    return sprite;
  };
  picture("hp_track", art.track, 0, 1, 61, 8, Sprite.Type.SLICED);
  picture("level_plaque", art.plaque, -18, 8, 57, 22);
  const emblem = art.badges.get(HERO_CAMP_FRAMES[Number(object.camp_type)] ?? "common_90071")!;
  picture("camp_badge", emblem, -41.5, 9, emblem.originalSize.width * .45, emblem.originalSize.height * .45);
  const crystal = (object.extra_data as Msg[] | undefined)?.some(e => Number(e.extra_key) === 11 && Number(e.extra_value) > 0);
  const level = uiLabel(bar, "fighter_level", String(object.lev ?? ""), -25.5, 12, 44, 18, 14, crystal ? new Color(75, 255, 232) : Color.WHITE);
  level.node.getComponent(UITransform)!.setAnchorPoint(0, .5);
  level.horizontalAlign = Label.HorizontalAlign.LEFT;
  level.overflow = Label.Overflow.NONE;
  level.enableOutline = true;
  level.outlineColor = Color.BLACK;
  level.outlineWidth = 1;

  const injury = picture("hp_injury", art.injury, -.5, 1, 59, 6, Sprite.Type.FILLED);
  injury.fillType = Sprite.FillType.HORIZONTAL;
  injury.fillStart = 0;
  const fill = picture("hp_fill", art.fill, -30, 1, 59, 6, Sprite.Type.SLICED);
  const box = fill.node.getComponent(UITransform)!;
  box.setAnchorPoint(0, .5);
  bar.once(Node.EventType.NODE_DESTROYED, () => Tween.stopAllByTarget(injury));
  let previous = -1;
  return (value: number) => {
    const fraction = Math.max(0, Math.min(1, value));
    if (fraction === previous) return;
    fill.node.active = fraction > 0;
    box.width = 59 * fraction;
    Tween.stopAllByTarget(injury);
    if (previous < 0 || fraction >= injury.fillRange) injury.fillRange = fraction;
    else tween(injury).to(injury.fillRange - fraction >= .6 ? .3 : .7, { fillRange: fraction }).start();
    previous = fraction;
  };
}

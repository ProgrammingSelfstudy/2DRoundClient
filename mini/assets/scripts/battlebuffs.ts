import { Color, Label, Node, Sprite } from "cc";
import { hasFile, spriteFrame } from "./cdn";
import { uiLabel, uiNode } from "./moduleui";
import type { Msg } from "./shared/proto/codec";

// Older releases provide only the name and polarity.
export type BuffTable = Record<string, [name: string, polarity: number, icon?: number, joinType?: number, group?: number,
  onAdd?: number, releaseAfterPlay?: number, onTick?: number]>;
type PlayEffect = (entity: number, loop: boolean, skinOverride: boolean) => () => void;

export class BattleBuffBar {
  private active = new Map<number, number>(); // battle instance ID -> configured buff ID
  private release = new Map<number, () => void>();
  private slots = new Map<number, Label>(); // icon ID -> stack label on its sprite
  private fallback: Label;
  private missing = new Set<number>();

  constructor(private bar: Node, private table: BuffTable) {
    this.fallback = uiLabel(bar, "status", "", 0, 0, 220, 24, 18, new Color(255, 235, 150, 255));
    this.fallback.enableOutline = true;
    this.fallback.outlineColor = Color.BLACK;
    this.fallback.outlineWidth = 2;
    this.fallback.node.active = false;
  }

  // Return true only for a newly applied instance, so refreshing it does not replay the name.
  update(entry: Msg, play?: PlayEffect): boolean {
    const id = Number(entry.id), bid = Number(entry.buff_bid), action = Number(entry.action_type);
    const config = this.table[bid];
    if (!config) return false;
    if (action === 3 && config[7]) play?.(config[7], false, false);
    const expired = action === 3 && Number(entry.remain_round) === 0;
    if (action === 2 || action === 6 || expired) {
      this.release.get(id)?.();
      this.release.delete(id);
      if (this.active.delete(id)) this.draw();
      return false;
    }
    if (action !== 1 && action !== 5) return false;
    if (this.active.get(id) === bid) return false;
    if (Number(entry.remain_round) === 0) {
      if (config[5] && config[6]) play?.(config[5], false, true);
      return false;
    }
    this.release.get(id)?.();
    this.release.delete(id);
    if (config[5] && play) this.release.set(id, play(config[5], !config[6], true));
    this.active.set(id, bid);
    this.draw();
    return true;
  }

  clear() {
    for (const stop of this.release.values()) stop();
    this.release.clear();
    this.active.clear();
    this.draw();
  }

  private draw() {
    const icons = new Map<number, {count: number; groups: Set<number>}>();
    const names = new Set<string>();
    for (const bid of this.active.values()) {
      const [name, , icon, joinType, group] = this.table[bid];
      if (icon === 0) continue; // the original hides this status in the HP display
      if (!icon || this.missing.has(icon) || !hasFile(`ui/bufficon/${icon}.webp`)) {
        names.add(name);
        continue;
      }
      const item = icons.get(icon) ?? { count: 0, groups: new Set<number>() };
      if (joinType !== 3 || !item.groups.has(group!)) item.count++;
      item.groups.add(group!);
      icons.set(icon, item);
    }
    const visible = Array.from(icons.keys()).sort((a, b) => a - b).slice(0, 4);
    for (const [icon, count] of this.slots) {
      if (visible.includes(icon)) continue;
      const node = count.node.parent!;
      node.removeFromParent();
      node.destroy();
      this.slots.delete(icon);
    }
    // SpineRenderer.updataBuffList uses three columns and a fourth wrapped icon.
    const size = 20;
    for (const [index, icon] of visible.entries()) {
      let count = this.slots.get(icon);
      if (!count) {
        const node = uiNode(this.bar, "buff_" + icon, 0, 0, size, size);
        const sprite = node.addComponent(Sprite);
        sprite.sizeMode = Sprite.SizeMode.CUSTOM;
        count = uiLabel(node, "count", "", 8, -7, 22, 16, 12, Color.WHITE);
        count.enableOutline = true;
        count.outlineColor = Color.BLACK;
        count.outlineWidth = 2;
        this.slots.set(icon, count);
        void spriteFrame(`ui/bufficon/${icon}.webp`).then(frame => {
          if (node.isValid && node.parent === this.bar && this.bar.isValid) sprite.spriteFrame = frame;
        }).catch(() => {
          if (!node.isValid || node.parent !== this.bar || !this.bar.isValid) return;
          this.missing.add(icon);
          this.draw();
        });
      }
      count.node.parent!.setPosition(-20 + index % 3 * 22, -14 - Math.floor(index / 3) * 22, 0);
      count.string = String(icons.get(icon)!.count);
    }
    this.fallback.node.active = names.size > 0;
    this.fallback.string = Array.from(names).join(" ");
    this.fallback.node.setPosition(0, 32, 0);
  }
}

import { Color, Label, Node, Sprite, UITransform, instantiate, sp } from "cc";
import type { App } from "./app";
import { arenaImage, arenaLine, arenaTap, arenaText, clearChildren } from "./arenawidgets";
import { atlasFrame, hasFile, loadJson, spriteFrame } from "./cdn";
import { dungeonScroll, dungeonWindow } from "./dungeonwidgets";
import { heroCellMaker, type PartnerTable } from "./herocell";
import { place, sizeOf } from "./inventorydialog";
import { INK } from "./moduleui";
import type { OpponentHero } from "./arenaplusdata";
import type { GameplaySession } from "./shared/session";
import { playSpine, setModel, spineData } from "./spine";

export const child = (parent: Node, name: string) => parent.getChildByName(name)!;
export const title = (button: Node, value: string) => arenaText(child(button, "label"), value, sizeOf(button).width - 12);
export const rankLabel = (rank: number) => rank ? String(rank) : "未上榜";
export function chinaDate(seconds: number, withTime = false) {
  if (seconds <= 0) return "";
  const date = new Date((seconds + 8 * 3600) * 1000).toISOString();
  return withTime ? `${date.slice(0, 10)} ${date.slice(11, 16)}` : date.slice(0, 10);
}

export async function plusImage(node: Node, logical: string) {
  if (hasFile(logical)) await arenaImage(node, logical).catch(() => {});
}

export async function plusFrame(node: Node, atlas: string, name: string) {
  const frame = hasFile(atlas) ? await atlasFrame(atlas, name).catch(() => undefined) : undefined;
  if (!node.isValid) return;
  if (frame) setFrame(node, frame);
  else if (node.getComponent(Sprite)) node.getComponent(Sprite)!.spriteFrame = null;
}

function setFrame(node: Node, frame: Sprite["spriteFrame"]) {
  const sprite = node.getComponent(Sprite) ?? node.addComponent(Sprite);
  sprite.sizeMode = Sprite.SizeMode.CUSTOM;
  sprite.spriteFrame = frame;
}

export function plusFace(node: Node, id: number) {
  if (id > 10000000) id = Math.floor(id / 10000);
  const art = `icons/head/${id}.webp`;
  if (!hasFile(art)) return;
  void spriteFrame(art).then(frame => { if (node.isValid) setFrame(node, frame); }, () => {});
}

export async function plusModal(parent: Node, layout: string, close: () => void, hide?: string[]) {
  const window = await dungeonWindow(parent, layout, true, close, hide);
  const node = (name: string) => window.byName.get(name)!;
  const closeButton = node("close_btn");
  if (closeButton) arenaTap(closeButton, close);
  return { ...window, node, show(on: boolean) { window.root.active = on; } };
}

export async function plusConfirm(parent: Node, close: () => void, confirm: () => void) {
  const window = await plusModal(parent, "common/common_alert", close);
  const message = arenaLine(window.node("main_container"), "notice", "", 290, 90, 540, 26, INK);
  message.enableWrapText = true;
  message.overflow = Label.Overflow.CLAMP;
  sizeOf(message.node).setContentSize(540, 160);
  title(window.node("ok_btn"), "确定");
  title(window.node("cancel_btn"), "取消");
  arenaTap(window.node("ok_btn"), confirm);
  arenaTap(window.node("cancel_btn"), close);
  return { ...window, set(value: string) { message.string = value; } };
}

export function plusList(viewport: Node, template: Node, gap: number, top = 0) {
  const scroll = dungeonScroll(viewport);
  const box = sizeOf(template);
  template.active = false;
  return {
    draw<T>(entries: T[], render: (row: Node, value: T, index: number) => void, keepPosition = false) {
      const offset = keepPosition ? scroll.offset() : 0;
      clearChildren(scroll.content);
      const left = Math.max(0, (sizeOf(viewport).width - box.width) / 2);
      entries.forEach((entry, index) => {
        const row = instantiate(template);
        row.setPosition(left + box.width * box.anchorX, -top - index * (box.height + gap) - box.height * (1 - box.anchorY), 0);
        scroll.content.addChild(row);
        row.active = true;
        render(row, entry, index);
      });
      scroll.resize(top + entries.length * (box.height + gap));
      scroll.scrollTo(offset);
    },
  };
}

export async function plusHeroes(layer: number) {
  const table = await loadJson<PartnerTable>("tables/partners.json");
  const make = heroCellMaker(table, layer, undefined, true);
  return (holder: Node, hero: OpponentHero, x: number, y: number, scale: number) => {
    if (!table.base[hero.bid] || table.removed?.includes(hero.bid)) return;
    const card = make({ bid: hero.bid, lev: hero.level, star: hero.star, partner_id: hero.pos, power: 0 });
    card.setScale(scale, scale, 1);
    holder.addChild(card);
    place(card, x, y);
  };
}

export function plusPlayerPortrait(holder: Node, id: number, width: number) {
  const node = new Node("role_portrait");
  node.layer = holder.layer;
  holder.addChild(node);
  const frame = sizeOf(holder);
  node.setPosition(frame.width * (.5 - frame.anchorX), frame.height * (.5 - frame.anchorY));
  const transform = node.addComponent(UITransform);
  transform.setContentSize(width, width);
  plusFace(node, id);
}

export function plusModelSlot(parent: Node, x: number, y: number, scale: number) {
  const slot = new Node("original_model_slot");
  slot.layer = parent.layer;
  slot.addComponent(UITransform);
  parent.addChild(slot);
  place(slot, x, y);
  slot.setScale(scale, scale, 1);
  let showing = "", serial = 0;
  return (model?: string, animation = "show", loop = true) => {
    const key = model ? `${model}/${animation}` : "";
    if (key === showing) return;
    showing = key;
    const at = ++serial;
    clearChildren(slot);
    if (!model || !hasFile(`${model}.json`) || !hasFile(`${model}.atlas`)) return;
    void spineData(model).then(data => {
      if (!slot.isValid || !parent.isValid || at !== serial) return;
      const actor = new Node("original_model");
      actor.layer = parent.layer;
      actor.addComponent(UITransform);
      const spine = actor.addComponent(sp.Skeleton);
      setModel(spine, data);
      slot.addChild(actor);
      if (spine.findAnimation(animation)) playSpine(spine, animation, loop);
    }).catch(() => {});
  };
}

export const lookModel = (table: Record<number, string>, id: number) => table[id] ? `spine/hero/${table[id]}/show` : undefined;

export function sessionClock(session: GameplaySession, root: Node) {
  let offset = 0;
  const sync = (frame?: { time?: unknown }) => {
    const time = Number(frame?.time);
    if (time > 0) offset = time - Math.floor(Date.now() / 1000);
  };
  sync(session.last.get(1169));
  root.once(Node.EventType.NODE_DESTROYED, session.on(1169, sync));
  return () => Date.now() / 1000 + offset;
}

export function arenaPlusVisit(app: App) {
  let generation = 0, running: Promise<void> | undefined;
  const current = (id: number) => id === generation;
  return {
    advance: () => ++generation, current, busy: () => !!running,
    idle: () => running?.catch(() => {}),
    async run(id: number, action: (current: () => boolean) => Promise<void>) {
      if (!current(id) || running) return;
      const guard = () => current(id);
      const work = (async () => {
        await app.ensureConnected();
        if (guard()) await action(guard);
      })();
      running = work;
      try { await work; }
      catch (error) { if (guard()) throw error; }
      finally { running = undefined; }
    },
  };
}

export const RECORDING_RED = new Color(168, 46, 26), RECORDING_BLUE = new Color(39, 134, 188);

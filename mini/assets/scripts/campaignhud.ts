// BttleTopDramaView's dynamic entry layer, above the idle battle and below the shared main HUD.
import { Color, Label, Mask, Node, Sprite, UITransform, view } from "cc";
import { hasFile, loadJson, spriteFrame } from "./cdn";
import { uiImage, uiItem, uiLabel, uiNode, WHITE } from "./moduleui";
import { spineNode } from "./spine";
import { W } from "./design";
import { buildLayout, LNode } from "./ui";
import { campaignAttention, WORLD_LEVEL, type CampaignEntry } from "./polishnav";
import { redDot } from "./polishui";

export interface CampaignMapTable { chapters: { chapter_id: number; map_id: number; name: string }[]; stages: Record<string, { name: string; chapter: number; pos: number[]; id: number }>; world: Record<string, { val: number; desc: string }> }
export interface CampaignHudState {
  stage: number; level: number; tasksRed: boolean; rewardRed: boolean;
  voyage: { energy: number; max: number; red: boolean };
  online: { item: number; count: number; remaining: number; claimable: boolean; visible: boolean };
  hallows: { id: number; model: string; finished: number; total: number; red: boolean; visible: boolean };
}

export async function buildCampaignHud(parent: Node) {
  const root = uiNode(parent, "campaign_hud", 0, 0, W, 1280);
  root.active = false;
  let tap = (_entry: CampaignEntry) => {};
  const click = (node: Node, name: CampaignEntry) => node.on(Node.EventType.TOUCH_END, () => tap(name));
  const caption = (n: Node, name: string, text: string, x: number, y: number, width = 120) => {
    const l = uiLabel(n, name, text, x, y, width, 30, 20, WHITE);
    l.enableOutline = true; l.outlineColor = new Color(45, 27, 14, 255); l.outlineWidth = 2;
    return l;
  };
  const circle = async (name: CampaignEntry, frame: string, title: string, x: number) => {
    const n = uiNode(root, name, x, 0, 82, 94);
    await uiImage(n, "base", "ui/battledrama/battledrama.json", "battledrama_1020.png", 0, 0);
    await uiImage(n, "icon", "ui/battledrama/battledrama.json", frame, 0, 0);
    caption(n, "title", title, 0, -36);
    click(n, name);
    return { node: n, red: redDot(n, 24, 24) };
  };
  const tasks = await circle("tasks", "battledrama_1016.png", "日常任务", W / 2 - 200);
  const reward = await circle("milestones", "battledrama_1018.png", "通关奖励", W / 2 - 294);
  const world = await uiImage(root, "world", "ui/common/common.json", "txt_cn_common_90022.png", W / 2 - 388, 0, 44, 44);
  click(world, "world");

  const map = uiNode(root, "map", W / 2 - 73, 0, 139, 164);
  const clip = uiNode(map, "map_clip", 0, 0, 130, 130);
  clip.addComponent(Mask).type = Mask.Type.GRAPHICS_ELLIPSE;
  const picture = uiNode(clip, "map_image", 0, 0, 512, 512);
  const mapSprite = picture.addComponent(Sprite); mapSprite.sizeMode = Sprite.SizeMode.CUSTOM;
  const mapFallback = caption(clip, "missing_map", "章节地图", 0, 0, 114);
  const pin = await uiImage(picture, "flag", "ui/battledrama/battledrama.json", "battledrama_1013.png", 0, 0);
  await uiImage(map, "ring", "ui/battledrama/battledrama.json", "battledrama_1001.png", 0, 0);
  const stageName = caption(map, "stage", "", 0, -84, 168);
  click(map, "map");
  const mapTable = await loadJson<CampaignMapTable>("tables/campaign_ui.json");

  const voyage = uiNode(root, "voyage", W / 2 - 73, 0, 90, 104);
  // These are the exact images in battle_drama_qingbao_node; the ring follows energy/energy_max.
  const built = await buildLayout(await loadJson<LNode>("layouts/battledrama/battle_drama_qingbao_node.json"), voyage);
  built.root.setPosition(-40, -40, 0);
  const energy = built.byName.get("value")?.getComponent(Label) ?? caption(voyage, "energy", "", 0, -49);
  const voyageTitle = built.byName.get("label")?.getComponent(Label); if (voyageTitle) voyageTitle.string = "远航";
  const progressHost = built.byName.get("progress_container");
  const ring = await uiImage(progressHost ?? voyage, "energy_ring", "ui/battledrama/battledrama.json", "battledrama_1021.png", progressHost ? 0 : 0, 0, 80, 80);
  const fill = ring.getComponent(Sprite)!; fill.type = Sprite.Type.FILLED; fill.fillType = Sprite.FillType.RADIAL; fill.fillStart = 0; fill.fillRange = 0;
  const voyageRed = built.byName.get("tips") ?? redDot(voyage, 24, 24);
  click(voyage, "voyage");

  const gift = uiNode(root, "online", -W / 2 + 81, 0, 86, 115);
  await uiImage(gift, "flag", "ui/battledrama/battledrama.json", "battledrama_1014.png", 0, 0);
  const giftItem = uiNode(gift, "reward", 0, 10, 64, 64);
  const giftTime = caption(gift, "time", "", 0, -54, 130);
  giftTime.color = new Color(77, 255, 38, 255);
  const giftRed = redDot(gift, 28, 28);
  click(gift, "online");

  const hallows = uiNode(root, "hallows", -W / 2 + 80, 300, 150, 180);
  const modelHost = uiNode(hallows, "model", 0, 20, 130, 130);
  const modelFallback = caption(hallows, "missing_model", "神技", 0, 4);
  await uiImage(hallows, "progress_bg", "ui/battledrama/battledrama.json", "battledrama_1036.png", 0, -54, 130, 22);
  const progressImage = await uiImage(hallows, "progress", "ui/battledrama/battledrama.json", "battledrama_1037.png", 0, -57, 125, 15);
  const bar = progressImage.getComponent(Sprite)!; bar.type = Sprite.Type.FILLED; bar.fillType = Sprite.FillType.HORIZONTAL; bar.fillStart = 0;
  await uiImage(hallows, "frame", "ui/battledrama/battledrama.json", "battledrama_1035.png", 0, -54);
  const hallowsCount = caption(hallows, "count", "", 0, -54);
  const hallowsRed = redDot(hallows, 62, -31);
  click(hallows, "hallows");
  let lastModel = "", lastGift = "", generation = 0, modelGeneration = 0, mapGeneration = 0;

  const fit = () => {
    const top = view.getVisibleSize().height / 2 - 72;
    for (const n of [tasks.node, reward.node, world]) n.setPosition(n.position.x, top - 40, 0);
    map.setPosition(map.position.x, top - 41, 0);
    voyage.setPosition(voyage.position.x, top - 188, 0);
    gift.setPosition(gift.position.x, top - 93, 0);
  };
  fit(); view.on("design-resolution-changed", fit);
  root.on(Node.EventType.NODE_DESTROYED, () => view.off("design-resolution-changed", fit));
  let mapKey = "";
  const setMap = async (id: number) => {
    const mine = ++mapGeneration;
    picture.active = false;
    mapFallback.node.active = true;
    const st = mapTable.stages[String(id)];
    stageName.string = st?.name ?? "";
    if (!st) return;
    const ch = mapTable.chapters.find(x => x.chapter_id === st.chapter);
    const path = `bg/battle/${ch?.map_id}/small_map.webp`;
    if (!hasFile(path)) return;
    const sf = await spriteFrame(path).catch(() => null);
    if (!sf || !root.isValid || mine !== mapGeneration) return;
    mapSprite.spriteFrame = sf;
    const w = sf.originalSize.width, h = sf.originalSize.height;
    picture.getComponent(UITransform)!.setContentSize(w, h);
    const px = st.pos[0] / 1024 * w, py = st.pos[1] / 1024 * h;
    pin.setPosition(px - w / 2, py - h / 2, 0);
    picture.setPosition(Math.max(65 - w / 2, Math.min(w / 2 - 65, w / 2 - px)), Math.max(65 - h / 2, Math.min(h / 2 - 65, h / 2 - py)), 0);
    mapFallback.node.active = false;
    picture.active = true;
  };
  return {
    root,
    show(on: boolean) { root.active = on; },
    onEntry(fn: (entry: CampaignEntry) => void) { tap = fn; },
    async set(state: CampaignHudState) {
      if (!root.isValid) return;
      const updates: Promise<unknown>[] = [];
      const attention = campaignAttention(state);
      tasks.red.active = !!attention.tasks; reward.red.active = !!attention.milestones;
      world.active = state.level >= WORLD_LEVEL;
      energy.string = String(state.voyage.energy);
      fill.fillRange = Math.min(1, state.voyage.energy / Math.max(1, state.voyage.max));
      voyageRed.active = !!attention.voyage;
      gift.active = state.online.visible;
      giftRed.active = !!attention.online;
      const seconds = Math.max(0, Math.ceil(state.online.remaining));
      giftTime.string = state.online.claimable ? "可领取" : `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
      const key = `${state.online.item}:${state.online.count}`;
      if (key !== lastGift && state.online.item) {
        lastGift = key;
        const mine = ++generation;
        updates.push((async () => {
          const n = await uiItem(giftItem, state.online.item, state.online.count, 0, 0, .55);
          if (!root.isValid || mine !== generation) { n.destroy(); return; }
          for (const old of giftItem.children.slice()) if (old !== n) old.destroy();
        })().catch(e => { if (mine === generation) lastGift = ""; throw e; }));
      }
      hallows.active = state.hallows.visible;
      hallowsCount.string = `${state.hallows.finished}/${state.hallows.total}`;
      bar.fillRange = state.hallows.finished / Math.max(1, state.hallows.total);
      hallowsRed.active = !!attention.hallows;
      if (state.hallows.model !== lastModel) {
        lastModel = state.hallows.model;
        for (const old of modelHost.children.slice()) old.destroy();
        modelFallback.node.active = true;
        const name = lastModel, mine = ++modelGeneration;
        if (name) updates.push(spineNode(`spine/hero/${name}/action`, "action2", modelHost).then(sk => {
          if (!root.isValid || mine !== modelGeneration) { sk.node.destroy(); return; }
          sk.node.setScale(.4, .4, 1);
          modelFallback.node.active = false;
        }, e => console.warn("hallows model:", e)));
      }
      if (mapKey !== String(state.stage)) {
        const key = mapKey = String(state.stage);
        updates.push(setMap(state.stage).catch(e => { if (mapKey === key) mapKey = ""; throw e; }));
      }
      await Promise.all(updates);
    },
  };
}

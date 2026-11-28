// The same campaign field stays in place as the automatic encounters advance.
import { Color, Node, Sprite, view } from "cc";
import { buildBattleScene } from "./battlescene";
import { buildCampaignHud } from "./campaignhud";
import { loadJson, spriteFrame } from "./cdn";
import { W, H, FIRST_STAGE, chapterMap } from "./design";
import { buildHookCollect } from "./hookcollect";
import { hookOpening } from "./hookplan";
import { uiButton, uiLabel, uiNode, WHITE } from "./moduleui";
import type { Msg } from "./shared/proto/codec";

type StageTable = Record<number, [string, number, number[][], number[][], number, number, number[][]]>;
type ItemTable = Record<number, [string, number, number, number]>;
export type DramaPage = Awaited<ReturnType<typeof buildDramaPage>>;

export async function buildDramaPage(parent: Node) {
  const [stages, items] = await Promise.all([
    loadJson<StageTable>("tables/dungeons.json"), loadJson<ItemTable>("tables/items.json"),
  ]);
  const stageNumbers = new Map(Object.keys(stages).map(Number).sort((a, b) => a - b).map((id, i) => [id, i + 1]));
  const root = uiNode(parent, "campaign_page", 0, 0, W, H);
  root.active = false;
  const scene = await buildBattleScene(root, "campaign");
  await scene.start({ objects: [] }, chapterMap(1));
  scene.show(true);
  const hud = await buildCampaignHud(root);
  const title = uiLabel(root, "stage_title", "", 0, 0, 126, 47, 33, new Color(255, 224, 155));
  title.isBold = true;
  title.enableOutline = true; title.outlineWidth = 3; title.outlineColor = new Color(54, 31, 15);
  const loot = uiLabel(root, "recent_loot", "", 0, 0, W - 36, 34, 20, new Color(255, 229, 155));
  loot.enableOutline = true; loot.outlineColor = new Color(46, 27, 15); loot.outlineWidth = 2;
  let retry = () => {}, visibility = (_on: boolean) => {};
  const retryButton = await uiButton(root, "campaign_retry", "重试", 95, 0, 82, 44, () => retry());
  retryButton.active = false;
  const hook = await buildHookCollect(root);
  function fit() {
    const top = view.getVisibleSize().height / 2;
    title.node.setPosition(0, top - 86, 0);
    retryButton.setPosition(96, top - 86, 0);
    loot.node.setPosition(0, -top + 150, 0);
    hook.fit(top);
  }
  fit(); view.on("design-resolution-changed", fit);
  let lootTimer: ReturnType<typeof setTimeout> | undefined;
  root.once(Node.EventType.NODE_DESTROYED, () => { clearTimeout(lootTimer); view.off("design-resolution-changed", fit); });

  let stage = 0, playing = 0, level = 1, drama: Msg | undefined;
  function displayStage() {
    const id = playing || Number(drama?.dun_id);
    title.string = stageNumbers.has(id) ? stageNumbers.get(id) + "关" : "";
  }
  function gate() {
    if (!drama || !stages[Number(drama.dun_id)]) return "关卡加载中";
    if (Number(drama.status) === 3) return "已到达终点";
    const need = stages[Number(drama.dun_id)][4];
    if (level < need) return need + "级开启";
    if (Number(drama.status) !== 2 || Number(drama.cool_time) > 0) return "等待关卡开放";
    return "";
  }
  function setRates(id: number) {
    if (stage === id) return;
    stage = id;
    for (const old of hook.rates.children.slice()) { old.removeFromParent(); old.destroy(); }
    for (const [i, [bid, count]] of (stages[id]?.[3] ?? []).entries()) {
      const x = (i % 2) * 144 - 112, y = 16 - Math.floor(i / 2) * 32;
      const row = items[bid];
      if (row) {
        const icon = uiNode(hook.rates, "icon", x, y, 24, 24).addComponent(Sprite);
        icon.sizeMode = Sprite.SizeMode.CUSTOM;
        spriteFrame("icons/item/" + row[1] + ".webp").then(sf => { if (icon.isValid) icon.spriteFrame = sf; }, () => {});
      }
      uiLabel(hook.rates, "rate", count + "/m", x + 55, y, 81, 28, 19, WHITE);
    }
  }
  return {
    root, scene, hud, gate,
    show(on: boolean) {
      if (root.active === on) return;
      root.active = on;
      hud.show(on);
      if (!on) { hook.close(); loot.string = ""; retryButton.active = false; }
      visibility(on);
    },
    onShow(f: typeof visibility) { visibility = f; },
    onRetry(f: typeof retry) { retry = f; },
    onQuick: hook.onQuick, onStronger: hook.onStronger, onCollect: hook.onCollect, onNotice: hook.onNotice, setIncome: hook.setIncome,
    maxDunId() { return Number(drama?.max_dun_id) || FIRST_STAGE; },
    setDrama(value: Msg | undefined, roleLevel: number) {
      drama = value; level = roleLevel;
      setRates(Number(value?.dun_id) || FIRST_STAGE);
      displayStage();
    },
    async setHook(packet: Msg) {
      if (playing || !root.active || Number(packet.dun_bid) !== Number(drama?.dun_id)) return;
      await scene.start(hookOpening(packet), chapterMap(Number(drama?.chapter_id)));
      if (root.active && !playing) scene.show(true);
    },
    beginStage(id: number) { playing = id; retryButton.active = false; displayStage(); },
    finish(canRetry: boolean) { playing = 0; retryButton.active = canRetry && root.active; displayStage(); },
    showLoot(result: Msg) {
      clearTimeout(lootTimer);
      const rewards = (result.item_rewards ?? []) as Msg[];
      loot.string = rewards.map(r => (items[Number(r.bid)]?.[0] || "物品") + " +" + Number(r.num)).join("  ·  ");
      lootTimer = setTimeout(() => { if (loot.isValid) loot.string = ""; }, 2400);
    },
  };
}

// The campaign keeps the same battlefield on screen from one server encounter to the next.
import { Color, Graphics, HorizontalTextAlignment, Label, Node, Sprite, UITransform, view } from "cc";
import { buildBattleScene } from "./battlescene";
import { buildCampaignHud } from "./campaignhud";
import { loadJson, spriteFrame } from "./cdn";
import { W, H, FIRST_STAGE, campaignTerrain, chapterMap } from "./design";
import { buildHookCollect } from "./hookcollect";
import { hookOpening } from "./hookplan";
import { uiButton, uiLabel, uiNode, WHITE } from "./moduleui";
import { battleCell } from "./skillplan";
import { buildLayout, type LNode } from "./ui";
import type { Msg } from "./shared/proto/codec";

type StageTable = Record<number, [string, number, number[][], number[][], number, number, number[][]]>;
type ItemTable = Record<number, [string, number, number, number]>;
export type DramaPage = Awaited<ReturnType<typeof buildDramaPage>>;

export async function buildDramaPage(parent: Node) {
  const [layout, stages, items] = await Promise.all([
    loadJson<LNode>("layouts/battle/battle_button_list.json"),
    loadJson<StageTable>("tables/dungeons.json"), loadJson<ItemTable>("tables/items.json"),
  ]);
  const stageNumbers = new Map(Object.keys(stages).map(Number).sort((a, b) => a - b).map((id, i) => [id, i + 1]));
  const root = uiNode(parent, "campaign_page", 0, 0, W, H);
  root.active = false;
  const scene = await buildBattleScene(root, "campaign");
  await scene.start({ objects: [] }, chapterMap(1));
  scene.show(true);

  const retained = new Set(["guidesign_battle_quick_btn", "encounter_btn", "reward_layout"]);
  const utilities = await buildLayout({ ...layout, children: layout.children.filter(n => retained.has(n.name)) }, root);
  const quick = utilities.byName.get("guidesign_battle_quick_btn")!;
  quick.getChildByName("tips")!.active = false;
  const hud = await buildCampaignHud(root);
  const rates = utilities.byName.get("reward_layout")!;
  const upgrade = utilities.byName.get("encounter_btn")!;
  const offset = upgrade.position.clone().subtract(rates.position);
  const rateSize = rates.getComponent(UITransform)!;
  rates.setParent(hud.incomeAnchor);
  rates.setPosition(-rateSize.width / 2, -rateSize.height, 0);
  upgrade.setParent(rates);
  upgrade.setPosition(offset);
  upgrade.active = true;
  const collect = await buildHookCollect(utilities.root, upgrade);
  const rateRows: Node[] = [];
  let rateStage = 0;
  function setRates(stage: number) {
    if (stage === rateStage) return;
    rateStage = stage;
    for (const n of rateRows.splice(0)) { n.removeFromParent(); n.destroy(); }
    for (const [i, [id, count]] of (stages[stage]?.[3] ?? []).entries()) {
      const y = 19 + i * 40, row = items[id];
      if (row) {
        const icon = uiNode(rates, "icon", 27, y, 0, 0);
        icon.setScale(.28, .28, 1);
        const s = icon.addComponent(Sprite);
        s.sizeMode = Sprite.SizeMode.RAW;
        spriteFrame("icons/item/" + row[1] + ".webp").then(sf => { if (s.isValid) s.spriteFrame = sf; }, () => {});
        rateRows.push(icon);
      }
      const value = uiLabel(rates, "rate", count + "/m", 85, y, 82, 30, 20, WHITE);
      value.horizontalAlign = HorizontalTextAlignment.LEFT;
      value.enableOutline = true;
      value.outlineWidth = 2;
      value.outlineColor = new Color(30, 24, 17);
      rateRows.push(value.node);
    }
  }

  const rail = uiNode(root, "campaign_controls", 0, 0, W, 90);
  const plate = rail.addComponent(Graphics);
  plate.fillColor = new Color(38, 25, 18, 243);
  plate.rect(-W / 2, -45, W, 90); plate.fill();
  plate.fillColor = new Color(167, 125, 61);
  plate.rect(-W / 2, 43, W, 2); plate.fill();
  const title = uiLabel(rail, "stage_title", "", -191, 15, 282, 39, 32, new Color(255, 226, 160));
  title.horizontalAlign = HorizontalTextAlignment.LEFT;
  title.isBold = true;
  const detail = uiLabel(rail, "stage_detail", "", -181, -20, 302, 29, 21, WHITE);
  detail.horizontalAlign = HorizontalTextAlignment.LEFT;
  const loot = uiLabel(rail, "recent_loot", "", 0, 70, W - 42, 34, 21, new Color(255, 229, 155));
  loot.enableOutline = true; loot.outlineColor = new Color(46, 27, 15); loot.outlineWidth = 3;
  let lootTimer: ReturnType<typeof setTimeout> | undefined;
  root.once(Node.EventType.NODE_DESTROYED, () => clearTimeout(lootTimer));
  let action = () => {}, edit = () => {}, quickTap = () => {}, upgradeTap = () => {}, visibility = (_on: boolean) => {};
  const form = await uiButton(rail, "campaign_formation", "布阵", 68, 0, 94, 56, () => edit());
  const bossButton = await uiButton(rail, "guildsign_battle_boss_btn", "自动闯关", 240, 0, 188, 62, () => action());
  const buttonText = bossButton.getChildByName("label")!.getComponent(Label)!;
  quick.on(Node.EventType.TOUCH_END, () => quickTap());
  upgrade.on(Node.EventType.TOUCH_END, () => upgradeTap());

  const frontRow = battleCell(1)![1] * H / 80;
  function fit() {
    const { width, height } = view.getVisibleSize();
    const { ground, scale } = campaignTerrain(width, height);
    rail.setPosition(0, -height / 2 + 168, 0);
    utilities.root.setPosition(-W / 2, -height / 2 - 33, 0);
    quick.setPosition(12, 263, 0);
    collect.fitBelowFormation(ground + frontRow * scale + 33);
  }
  fit();
  view.on("design-resolution-changed", fit);
  root.once(Node.EventType.NODE_DESTROYED, () => view.off("design-resolution-changed", fit));

  let drama: Msg | undefined, level = 1, stage = FIRST_STAGE, round = 0, opponent = "", note = "", lineup = "";
  let running = false, continuing = true, retry = false;
  function gate() {
    if (!drama || !stages[Number(drama.dun_id)]) return "关卡加载中";
    if (Number(drama.status) === 3) return "已到达终点";
    const need = stages[Number(drama.dun_id)][4];
    if (level < need) return need + " 级开启";
    if (Number(drama.status) !== 2 || Number(drama.cool_time) > 0) return "等待关卡开放";
    return "";
  }
  function paint() {
    if (!running) stage = Number(drama?.dun_id) || FIRST_STAGE;
    const number = stageNumbers.get(stage);
    title.string = number ? "第 " + number + " 关" : stages[stage]?.[0] || "伟大航路";
    detail.string = running ? [opponent, round ? "第 " + round + " 回合" : "准备交战"].filter(Boolean).join("  ·  ")
      : note || gate() || lineup;
    buttonText.string = running ? (continuing ? "本关后暂停" : "恢复连战") : retry ? "重试本关" : "自动闯关";
    form.active = !running;
  }
  function showUtilities(on: boolean) {
    hud.show(on);
    utilities.root.active = on;
    collect.show(on);
  }
  collect.show(false);
  return {
    root, scene, hud, bossButton, gate,
    show(on: boolean) {
      if (root.active === on) return;
      root.active = on;
      showUtilities(on && !running);
      visibility(on);
    },
    onShow(f: typeof visibility) { visibility = f; },
    onBoss(f: () => void) { action = f; },
    onFormation(f: () => void) { edit = f; },
    onQuick(f: () => void) { quickTap = f; },
    onStronger(f: () => void) { upgradeTap = f; },
    onCollect: collect.onCollect, onNotice: collect.onNotice, setIncome: collect.setIncome,
    maxDunId() { return Number(drama?.max_dun_id) || FIRST_STAGE; },
    setDrama(value: Msg | undefined, roleLevel: number) {
      if (value?.dun_id !== drama?.dun_id) {
        lineup = "";
        if (!running) { note = ""; opponent = ""; retry = false; }
      }
      drama = value; level = roleLevel;
      setRates(Number(value?.dun_id) || FIRST_STAGE);
      paint();
    },
    async setHook(packet: Msg) {
      if (running || !root.active || Number(packet.dun_bid) !== Number(drama?.dun_id)) return;
      const opening = hookOpening(packet), actors = opening.objects as Msg[];
      const allies = actors.filter(actor => actor.group === 1).length;
      lineup = "我方 " + allies + " 人　·　敌方 " + (actors.length - allies) + " 人";
      paint();
      await scene.start(opening, chapterMap(Number(drama?.chapter_id)));
    },
    beginStage(id: number, name: string) {
      running = true; stage = id; opponent = name; round = 0; note = "";
      showUtilities(false);
      paint();
    },
    setRound(n: number) { round = n; paint(); },
    showLoot(result: Msg) {
      clearTimeout(lootTimer);
      const rewards = (result.item_rewards ?? []) as Msg[];
      loot.string = rewards.map(r => (items[Number(r.bid)]?.[0] || "物品") + " +" + Number(r.num)).join("  ·  ");
      lootTimer = setTimeout(() => { if (loot.isValid) loot.string = ""; }, 2400);
    },
    continueAfter(on: boolean) { continuing = on; paint(); },
    finish(message: string, canRetry: boolean) {
      running = false; opponent = ""; note = message; retry = canRetry;
      showUtilities(root.active);
      paint();
    },
  };
}

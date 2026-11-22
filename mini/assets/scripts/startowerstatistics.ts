import { BlockInputEvents, HorizontalTextAlignment, Mask, Node, Sprite, UITransform, instantiate } from "cc";
import { atlasFrame, hasFile, loadJson } from "./cdn";
import { heroCellMaker, type PartnerTable } from "./herocell";
import { INK, uiLabel, uiNode, uiWindow } from "./moduleui";
import type { Msg } from "./shared/proto/codec";
import { COMMON_ATLAS, towerText, type TowerConfig } from "./startowerpage";
import { towerRows } from "./startowerwindows";
import { dragScroll } from "./widgets";

const METRICS = ["dps", "be_hurt", "cure"] as const;

export async function buildTowerStatistics(parent: Node, heads: TowerConfig["unitHeads"], onClose: () => void) {
  const [w, partners, shell, inner, tileSkin] = await Promise.all([
    uiWindow(parent, "battle/battle_result_showinfo", ["item", "share_panel", "share_btn"]),
    loadJson<PartnerTable>("tables/partners.json"),
    atlasFrame(COMMON_ATLAS, "common_1036.png", [22, 22, 1, 4]),
    atlasFrame(COMMON_ATLAS, "common_1037.png", [22, 22, 33, 30]),
    atlasFrame(COMMON_ATLAS, "common_1084.png", [9, 9, 8, 10]),
  ]);
  w.root.name = "star_tower_statistics";
  const get = (name: string) => w.byName.get(name)!;
  const panel = get("main_panel"), card = get("item");
  for (const [node, frame] of [[panel, shell], [panel.getChildByName("Image_2")!, inner], [card, tileSkin]] as const) {
    const sprite = node.getComponent(Sprite)!;
    sprite.type = Sprite.Type.SLICED;
    sprite.spriteFrame = frame;
  }
  panel.addComponent(BlockInputEvents);
  towerText(get("win_title"), "数据统计", 265, 29);
  const labels = ["伤害", "承受伤害", "治疗"];
  labels.forEach((text, i) => {
    const label = towerText(panel.getChildByName(`desc_${i + 1}`)!, text, 125, 24);
    label.horizontalAlign = HorizontalTextAlignment.LEFT;
    label.color = INK;
    label.enableOutline = false;
  });

  const leftName = towerText(get("top_name"), "", 545, 24);
  const rightName = towerText(get("bottom_name"), "", 545, 24);
  leftName.horizontalAlign = rightName.horizontalAlign = HorizontalTextAlignment.LEFT;
  const success = get("success_img"), fail = get("fail_img");
  const makeHero = heroCellMaker(partners, parent.layer, undefined, true);

  function teamRow(viewport: Node) {
    const { width, height } = viewport.getComponent(UITransform)!;
    const pitch = card.getComponent(UITransform)!.width;
    const mask = uiNode(viewport, "report_clip", 0, -height / 2, width, height);
    mask.addComponent(Mask).type = Mask.Type.GRAPHICS_RECT;
    const content = uiNode(mask, "report_team", -width / 2, 0, 0, 0);
    const scroll = dragScroll(viewport, content, "x");
    return (rows: Msg[], maxima: number[]) => {
      for (const child of content.children.slice()) { child.removeFromParent(); child.destroy(); }
      content.setPosition(-width / 2, 0);
      scroll.range(width / 2 - Math.max(width, rows.length * pitch), -width / 2);
      const mvp = rows.reduce<Msg | null>((best, row) => Number(row.dps) > Number(best?.dps ?? 0) ? row : best, null);
      rows.forEach((row, i) => {
        const tile = instantiate(card);
        tile.name = `report_fighter_${i + 1}`;
        content.addChild(tile);
        tile.setPosition((i + 0.5) * pitch, 0);
        tile.active = true;

        const bid = Number(row.bid), enemy = Number(row.star) === 0;
        const [head, star] = enemy ? (heads?.[bid] ?? [0, 0]) : [0, Number(row.star)];
        const heroID = enemy && head ? head : bid;
        const headId = head && hasFile(`icons/head/${head}.webp`) ? head : undefined;
        const hero = makeHero({ partner_id: Number(row.id), bid: heroID, lev: Number(row.lev),
          star: star || partners.base[heroID]?.[2] || 0, power: 0 }, { headId, camp: Number(row.camp_type) });
        tile.addChild(hero);
        hero.setScale(0.8, 0.8, 1);
        hero.setPosition(0, 59);
        if (row === mvp) {
          const badge = tile.getChildByName("mvp")!;
          badge.active = true;
          badge.setSiblingIndex(tile.children.length - 1);
        }
        METRICS.forEach((key, index) => {
          const value = Number(row[key] ?? 0);
          const label = towerText(tile.getChildByName(`desc_${index + 1}`)!, String(value), pitch - 20, 19);
          label.horizontalAlign = HorizontalTextAlignment.LEFT;
          label.color = INK;
          label.enableOutline = false;
          tile.getChildByName(`progress_${index + 1}`)!.getComponent(Sprite)!.fillRange = maxima[index] > 0 ? value / maxima[index] : 0;
        });
      });
      if (!rows.length) uiLabel(content, "empty", "暂无战斗数据", width / 2, 0, width, 56, 25);
    };
  }

  const showLeft = teamRow(get("top_list_view")), showRight = teamRow(get("bottom_list_view"));
  const report = get("report_btn");
  let watch: (() => void) | undefined;
  report.on(Node.EventType.TOUCH_END, () => watch?.());
  const close = () => { watch = undefined; w.close(); onClose(); };
  get("close_btn").on(Node.EventType.TOUCH_END, close);
  get("background").on(Node.EventType.TOUCH_END, close);

  return {
    root: w.root, close,
    open(result: Msg, actor: string, replay?: () => void) {
      const groups = towerRows(result.hurt_statistics);
      const left = towerRows(groups.find(g => Number(g.type) === 1)?.partner_hurts);
      const right = towerRows(groups.find(g => Number(g.type) === 2)?.partner_hurts);
      const all = [...left, ...right];
      const maxima = METRICS.map(key => Math.max(0, ...all.map(row => Number(row[key] ?? 0))));
      leftName.string = actor;
      rightName.string = String(result.target_role_name ?? "");
      const won = Number(result.result) === 1;
      success.setPosition(success.position.x, won ? 267 : -75);
      fail.setPosition(fail.position.x, won ? -75 : 267);
      showLeft(left, maxima);
      showRight(right, maxima);
      watch = replay;
      report.active = !!watch;
      w.show(true);
    },
  };
}

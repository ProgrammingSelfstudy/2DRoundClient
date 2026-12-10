import { EditBox, HorizontalTextAlignment, Node, Sprite, UITransform } from "cc";
import { canvasButton, canvasChoice, canvasColors, canvasEdit, canvasPanel, canvasScroll, canvasText } from "./canvasui";
import { hasFile, loadJson, spriteFrame } from "./cdn";
import { H, W } from "./design";
import type { PartnerTable } from "./herocell";
import { uiNode } from "./moduleui";
import { setRawSprite, solidSprite } from "./ui";

const modes = [
  { value: "skillpreview", label: "技能训练" },
  { value: "skillbtn", label: "动作预览" },
  { value: "skilltune", label: "技能调参" },
  { value: "skilldemo", label: "连续演示" },
];
const featured = new Set(["70501", "70502"]);

export async function buildHeroPicker(parent: Node) {
  const root = uiNode(parent, "hero_picker", 0, 0, W, H);
  solidSprite(root, canvasColors.paper);
  const header = canvasPanel(root, "header", 676, 220, 0, H / 2 - 128);
  canvasText(header, "heading", "英雄预览列表", -60, 69, 514, 56, 35);
  canvasButton(header, "back", "返回游戏", 247, 69, 150, 53, () => location.assign("/"));
  const search = canvasEdit(header, "search", "搜索名字或编号", 0, 5, 628, 54);
  const mode = canvasChoice(header, root, "mode", "预览模式", -164, -61, 300, 54, () => {});
  mode.setChoices(modes);
  canvasButton(header, "teams", "组队试战", 164, -61, 300, 54, () => location.assign("/?skillpreview=team"));
  const count = canvasText(root, "count", "正在加载英雄…", 0, 362, 630, 38, 24, canvasColors.muted);
  const scroll = canvasScroll(root, "heroes", 0, -93, 646, 872);
  const previous = canvasButton(root, "previous", "上一页", -217, -575, 193, 62, () => { page--; renderPage(); });
  const pageLabel = canvasText(root, "page", "", 0, -575, 174, 58, 25, canvasColors.ink, HorizontalTextAlignment.CENTER);
  const next = canvasButton(root, "next", "下一页", 217, -575, 193, 62, () => { page++; renderPage(); });
  const retry = canvasButton(root, "retry", "重新加载英雄", 0, 259, 297, 62, () => { void load(); });
  retry.node.active = false;

  let heroes: { id: string; name: string; star: number; icon: string }[] = [];
  let page = 0;
  const perPage = 14;
  function renderPage() {
    const term = search.string.trim().toLowerCase();
    const found = heroes.filter(hero => !term || hero.name.toLowerCase().includes(term) || hero.id.includes(term));
    const pages = Math.max(1, Math.ceil(found.length / perPage));
    page = Math.min(Math.max(page, 0), pages - 1);
    count.string = found.length ? found.length + " / " + heroes.length + " 名英雄" : "没有符合条件的英雄";
    previous.button.interactable = page > 0;
    next.button.interactable = page + 1 < pages;
    pageLabel.string = (page + 1) + " / " + pages;
    scroll.clear();
    const displayed = found.slice(page * perPage, (page + 1) * perPage);
    displayed.forEach((hero, index) => {
      const x = 160 + (index % 2) * 324;
      const y = -(Math.floor(index / 2) * 114 + 54);
      const card = canvasButton(scroll.content, "hero_" + hero.id, "", x, y, 302, 103, () => {
        if (scroll.moved() < 12) location.assign("/?" + mode.value + "=" + hero.id + "_" + hero.star);
      });
      canvasText(card.node, "name", hero.name, 35, 20, 198, 46, 27);
      canvasText(card.node, "identity", hero.id + " · " + hero.star + " 星", 35, -25, 198, 40, 22, canvasColors.muted);
      if (hero.icon) void spriteFrame(hero.icon).then(frame => {
        if (!card.node.isValid) return;
        const icon = uiNode(card.node, "portrait", -101, 0, 74, 74);
        setRawSprite(icon, frame).sizeMode = Sprite.SizeMode.CUSTOM;
        icon.getComponent(UITransform)!.setContentSize(74, 74);
      }).catch(() => {});
    });
    scroll.resize(Math.ceil(displayed.length / 2) * 114);
  }
  async function load() {
    retry.node.active = false;
    count.string = "正在加载英雄…";
    try {
      const table = await loadJson<PartnerTable>("tables/partners.json");
      if (!root.isValid) return;
      const removed = new Set(table.removed ?? []);
      heroes = Object.entries(table.base).filter(([id, row]) => !removed.has(Number(id)) && (row[1] !== 7 || featured.has(id)))
        .map(([id, row]) => {
          const main = "icons/head/" + (table.head[id + "_" + row[2]] ?? id) + ".webp";
          const alternate = "icons/head/" + id + ".webp";
          return { id, name: row[0], star: row[2], icon: hasFile(main) ? main : hasFile(alternate) ? alternate : "" };
        })
        .sort((a, b) => Number(featured.has(b.id)) - Number(featured.has(a.id)) || Number(a.id) - Number(b.id));
      renderPage();
    } catch (error) {
      if (!root.isValid) return;
      count.string = "加载失败 · " + (error instanceof Error ? error.message : String(error));
      retry.node.active = true;
    }
  }
  search.node.on(EditBox.EventType.TEXT_CHANGED, () => { page = 0; renderPage(); });
  previous.button.interactable = next.button.interactable = false;
  await load();
}

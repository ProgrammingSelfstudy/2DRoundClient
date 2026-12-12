import { BlockInputEvents, Color, Graphics, HorizontalTextAlignment, instantiate, Label, Mask, Node, RichText, ScrollView, Sprite, UITransform, view } from "cc";
import { hasFile, loadJson, spriteFrame } from "./cdn";
import { W, H } from "./design";
import type { SkillInfo } from "./skillcatalog";
import { buildLayout, LNode } from "./ui";

const GOLD = new Color(254, 238, 186);
const CREAM = new Color(255, 238, 221);
const TEXT_WIDTH = 370;
const INSET = 22;

function richText(markup: string): string {
  return markup.replace(/<div fontcolor=#?([0-9a-f]{6})>/gi, "<color=#$1>").replace(/<\/div>/gi, "</color>");
}

export async function buildHeroSkillTip(parent: Node) {
  const tree = await loadJson<LNode>("layouts/tips/skill_tips.json");
  const { root, byName } = await buildLayout(tree, parent);
  root.name = "skill_tips";
  root.setPosition(-W / 2, -H / 2, 0);
  root.active = false;

  const dim = byName.get("background")!;
  const shade = dim.addComponent(Graphics);
  dim.addComponent(BlockInputEvents);
  const close = () => { root.active = false; };
  dim.on(Node.EventType.TOUCH_END, close);

  const box = byName.get("container")!;
  box.addComponent(BlockInputEvents);
  const boxUI = box.getComponent(UITransform)!;
  const header = byName.get("base_panel")!.getComponent(UITransform)!;
  const width = boxUI.width;
  const bodyTop = header.height + 6;
  // SkillTips places a SkillItem at (76, 68) in the header. Reuse the same frame and icon from the CSB.
  const icon = byName.get("skill_icon")!.getComponent(Sprite)!;
  for (const node of [byName.get("Sprite_3")!, icon.node]) node.setPosition(76 - header.width / 2, 68 - header.height, 0);
  icon.sizeMode = Sprite.SizeMode.RAW;
  let iconKey = "";

  function headerLabel(name: string, size: number, color: Color) {
    const node = byName.get(name)!;
    const label = node.getComponent(Label)!;
    label.fontSize = size;
    label.lineHeight = size + 4;
    label.color = color;
    label.horizontalAlign = HorizontalTextAlignment.LEFT;
    label.enableWrapText = false;
    label.overflow = Label.Overflow.SHRINK;
    label.enableOutline = name === "name";
    label.outlineColor = new Color(0, 0, 0);
    label.outlineWidth = 1;
    node.getComponent(UITransform)!.setContentSize(header.width / 2 - node.position.x - 12, size + 8);
    return label;
  }
  const nameLabel = headerLabel("name", 24, GOLD);
  const typeLabel = headerLabel("skill_type", 22, CREAM);

  function topNode(name: string, owner: Node) {
    const node = new Node(name);
    node.layer = owner.layer;
    const ui = node.addComponent(UITransform);
    ui.setAnchorPoint(0.5, 1);
    owner.addChild(node);
    return ui;
  }
  const viewport = topNode("body_view", box);
  viewport.node.setPosition(0, -bodyTop, 0);
  viewport.node.addComponent(Mask).type = Mask.Type.GRAPHICS_RECT;
  const content = topNode("content", viewport.node);
  const scroll = viewport.node.addComponent(ScrollView);
  scroll.horizontal = false;
  scroll.elastic = false;
  scroll.content = content.node;

  function paragraph(name: string, size: number, color: Color) {
    const ui = topNode(name, content.node);
    ui.setAnchorPoint(0, 1);
    const text = ui.node.addComponent(RichText);
    text.handleTouchEvent = false;
    text.fontColor = color;
    text.fontSize = size;
    text.lineHeight = size + 4;
    text.maxWidth = TEXT_WIDTH;
    return text;
  }
  const description = paragraph("description", 22, GOLD);
  const cooldown = paragraph("cooldown", 22, CREAM);
  const buffs = paragraph("buffs", 20, CREAM);
  const nextSkill = paragraph("next_skill", 22, CREAM);
  const buffLine = byName.get("line")!;
  buffLine.setParent(content.node);
  const nextLine = instantiate(buffLine);
  nextLine.name = "next_line";
  nextLine.setScale(7.6, 1, 1);
  content.node.addChild(nextLine);

  function place(text: RichText, value: string, top: number): number {
    text.node.active = !!value;
    if (!value) return 0;
    text.node.setPosition(INSET - width / 2, -top, 0);
    text.string = richText(value);
    return text.node.getComponent(UITransform)!.height;
  }
  let textHeight = 0;
  function fit() {
    if (!root.activeInHierarchy) return;
    const visible = view.getVisibleSize();
    dim.setPosition(W / 2, H / 2, 0);
    dim.getComponent(UITransform)!.setContentSize(visible.width, visible.height);
    shade.clear();
    shade.fillColor = new Color(0, 0, 0, 102);
    shade.rect(-visible.width / 2, -visible.height / 2, visible.width, visible.height);
    shade.fill();

    // The CSB fixes the panel's top. Only the body scrolls when it would reach past the viewport.
    const panelTop = root.position.y + box.parent!.position.y + box.position.y;
    const available = panelTop + visible.height / 2 - INSET;
    const bodyHeight = Math.min(textHeight, Math.max(1, available - bodyTop - 17));
    boxUI.setContentSize(width, bodyTop + bodyHeight + 17);
    viewport.setContentSize(width, bodyHeight);
    content.setContentSize(width, textHeight);
    scroll.stopAutoScroll();
    scroll.vertical = textHeight > bodyHeight;
    content.node.setPosition(0, 0, 0);
  }
  view.on("design-resolution-changed", fit);
  root.on(Node.EventType.NODE_DESTROYED, () => view.off("design-resolution-changed", fit));

  return {
    root, close,
    open(id: number, info: SkillInfo, locked: boolean) {
      const [name, plain, picture, passive, openNote] = info.k[id];
      const tip = info.t?.[id];
      root.active = true; // RichText measures its wrapped rows while active.
      nameLabel.string = `${name}  Lv.${tip?.level ?? (id % 100 || 1)}`;
      typeLabel.string = passive ? "类型：被动技能" : "类型：主动技能";
      iconKey = picture;
      icon.spriteFrame = null;
      const path = `icons/skill/${picture}.webp`;
      if (picture && hasFile(path)) spriteFrame(path).then(sf => {
        if (icon.isValid && iconKey === picture) icon.spriteFrame = sf;
      }, () => {});

      const body = tip?.description ?? plain;
      const timing: string[] = [];
      if (tip) {
        // Asura's passive description gives its transformation cooldown; the generic cd field differs.
        const hasAsuraCooldown = passive && Math.floor(id / 10) === 54140 && /该技能冷却\s*\d+\s*回合/.test(body.replace(/<[^>]+>/g, ""));
        if (!hasAsuraCooldown) timing.push(tip.cd ? `冷却<color=#14ff32>${tip.cd}</color>回合` : "无冷却时间");
        if (tip.first) timing.push(`第<color=#14ff32>${tip.first}</color>回合释放`);
      }
      const status = tip?.buffs.map(([title, text]) => `【${title}】\n<color=#a1978b>${text}</color>`).join("\n") ?? "";
      const note = tip ? (tip.unlock && (locked ? tip.unlock : tip.next)) : openNote;

      const descHeight = place(description, body, 0);
      const timingTop = descHeight + (descHeight && timing.length ? 18 : 0);
      let end = timingTop + place(cooldown, timing.join("，"), timingTop);
      buffLine.active = !!status;
      buffLine.setPosition(0, -end - 6, 0);
      if (status) end += 14 + place(buffs, status, end + 14);
      else buffs.node.active = false;
      nextLine.active = !!note;
      if (note) {
        const lineTop = end + (status ? 6 : 20);
        nextLine.setPosition(0, -lineTop, 0);
        end = lineTop + 8 + place(nextSkill, note, lineTop + 8);
      } else nextSkill.node.active = false;
      textHeight = end;
      fit();
    },
  };
}

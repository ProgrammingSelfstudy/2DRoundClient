import { Color, Node, Sprite } from "cc";
import { hasFile } from "./cdn";
import { itemIcon, place, sizeOf } from "./inventorydialog";
import { GREEN, uiItem } from "./moduleui";
import { socialScroll } from "./socialstyle";
import { spineNode } from "./spine";
import { careers, type GuildSkills, type SkillStep } from "./guildmodel";
import { moneyText, numberText } from "./money";
import type { GuildContext, GuildPageApi } from "./guildpage";
import { button, captionAt, fitGuildBackdrop, guildWindow, image, listItems, part, SKILL, text } from "./guildwidgets";

const ATTR_INK = new Color(111, 79, 63);
const TITLE_INK = new Color(211, 186, 128);
const formatBonus = (step: SkillStep, count = 1) => {
  const value = step.increment * count;
  return "+" + (step.attribute === "speed" ? numberText(value) : value / 10 + "%");
};

async function resetPanel(parent: Node, close: () => void, ctx: GuildContext, api: GuildPageApi, skill: GuildSkills) {
  const pane = await guildWindow(parent, "hero/hero_reset_offer_panel", close);
  const panel = part(pane, "container");
  text(part(pane, "win_title"), "技能重置", 250, 38);
  const label = captionAt(panel, "reset_desc",
    "消耗 " + numberText(skill.resetGold) + " 钻石重置本职业技能。重置将清空已激活的技能，并返还以下材料。",
    50, 454, 572, 106, 24, ATTR_INK, 0);
  label.enableWrapText = true;
  const scroll = socialScroll(part(pane, "list_view"));
  await Promise.all(skill.resetRefund.map(([id, count], index) =>
    uiItem(scroll.content, id, count, 16 + 59.5 + index % 4 * 151, -6 - 59.5 - Math.floor(index / 4) * 129, 1)));
  scroll.resize(Math.ceil(skill.resetRefund.length / 4) * 129 + 6);
  button(part(pane, "cancel_btn"), "取消", close);
  button(part(pane, "confirm_btn"), "确定重置", () => {
    if (ctx.player.gold < skill.resetGold) return api.notify("钻石不足");
    close(); api.act({ cmd: 23705, body: { career: skill.career } });
  });
}

export async function buildGuildSkills(parent: Node, ctx: GuildContext, api: GuildPageApi, data: GuildSkills,
  changeCareer: (career: number) => void, itemCount: (id: number) => number) {
  const scene = await guildWindow(parent, "guildskill/guildskill_main_window", () => api.open("home"),
    ["change_btn", "pvp_explain_btn", "power_click", "middle_bg", "middle_icon"], true);
  const bg = part(scene, "background"), top = part(scene, "top_panel"), bottom = part(scene, "bottom_panel");
  await image(bg, "ui/guildskill/guild_skill_bg.webp");
  const topY = top.position.y, bottomY = bottom.position.y;
  fitGuildBackdrop(scene.root, bg, (_, extraY) => {
    top.setPosition(top.position.x, topY + extraY, 0);
    bottom.setPosition(bottom.position.x, bottomY - extraY, 0);
  });
  const items = await listItems();
  const tabs = part(scene, "tab_container");
  const career = careers.find(([id]) => id === data.career)?.[1] ?? "";
  careers.forEach(([id, name], index) => {
    const tab = tabs.getChildByName("tab_btn_" + (index + 1))!;
    tab.getChildByName("select_bg")!.active = id === data.career;
    tab.getChildByName("tips")!.active = false;
    text(tab.getChildByName("title")!, name + "职业", 127, 38).color = Color.WHITE;
    button(tab, undefined, () => changeCareer(id));
  });
  captionAt(top, "career_desc", career + "职业 · 第" + data.group + "/" + data.groups + "重天",
    360, -36.5, 400, 36, 24, TITLE_INK);
  button(part(scene, "explain_btn"), undefined, () =>
    api.confirm("公会技能", "按顺序点亮职业技能，提升对应职业英雄的属性。"));

  const effect = "spine/fx/E27951/action";
  const pose = ({ 3: "action11", 4: "action22", 5: "action33", 2: "action44" })[data.career];
  if (pose && hasFile(effect + ".json")) await spineNode(effect, pose, part(scene, "lev_upgrade_model"));
  const selection = part(scene, "selected"), attr = part(scene, "single_item_attr_container");
  place(attr, 345.77, 0);
  const next = data.skills.findIndex(step => !step.active);
  let selected = Math.max(0, next);
  const costs = [part(scene, "cost_bg_1"), part(scene, "cost_bg_2")];
  const upgrade = part(scene, "handle_btn"), reset = part(scene, "reset_btn");
  const costPanel = part(scene, "cost_container");
  place(upgrade, 315, 32);
  place(costs[0], 138, 97);
  place(costs[1], 491, 97);
  const overview = part(scene, "scroll_view");
  sizeOf(part(scene, "box_bg")).setContentSize(678, 122);
  part(scene, "Image_6").active = false;
  const total = socialScroll(overview);
  total.resize(110);

  async function showSelection() {
    const step = data.skills[selected];
    selection.active = attr.active = !!step;
    if (!step) return;
    const icon = part(scene, "item_" + (selected + 1));
    selection.setPosition(icon.position);
    text(part(scene, "attr_title"), step.name, 114, 28);
    text(part(scene, "attr_value"), formatBonus(step), 110);
    const cost = step.active ? [] : step.cost;
    const affordable = cost.every(([id, count]) => balance(id) >= count);
    const caption = step.active ? "已点亮" : selected !== next ? "按顺序点亮" : data.guildLevel < step.level ? "公会等级不足"
      : affordable ? "点亮" : "消耗不足";
    text(upgrade.getChildByName("label")!, caption, 149, 32);
    upgrade.active = next >= 0;
    await Promise.all(costs.map(async (box, i) => {
      const entry = cost[i];
      box.active = !!entry;
      if (!entry) return;
      const [id, count] = entry;
      const owned = balance(id), costLabel = box.getChildByName("cost_txt")!;
      text(costLabel, `${moneyText(owned)}/${moneyText(count)}`, sizeOf(costLabel).width).color =
        owned >= count ? new Color(255, 246, 228) : new Color(255, 139, 139);
      await image(box.getChildByName("cost_icon")!, itemIcon(items, id));
    }));
  }
  const balance = (id: number) => id === 1 ? ctx.player.coin : id === 3 ? ctx.player.gold : id === 10 ? ctx.player.contribution : itemCount(id);
  await Promise.all(data.skills.map(async (step, i) => {
    const icon = part(scene, "item_" + (i + 1));
    await image(icon, "guildskill_" + data.career + "_" + (i + 1), SKILL);
    icon.getComponent(Sprite)!.grayscale = !step.active && i !== next;
    text(part(scene, "item_lev_" + (i + 1)), data.group - 1 + Number(step.active));
    button(icon, undefined, () => { selected = i; void showSelection().catch(e => api.notify((e as Error).message)); });
    captionAt(total.content, "attr_" + step.attribute, step.name + " " + formatBonus(step, data.group - 1 + Number(step.active)),
      9 + i % 3 * 204, -29 - Math.floor(i / 3) * 52, 194, 35, 22, ATTR_INK, 0);
  }));
  const full = next < 0;
  if (full) captionAt(costPanel, "max_lev", "职业技能已全部点亮", 315, 73, 500, 32, 24, GREEN);
  await showSelection();
  button(upgrade, undefined, () => {
    const step = data.skills[selected];
    if (!step || step.active || selected !== next) return api.notify("请按顺序点亮技能");
    if (step.level > data.guildLevel) return api.notify("公会等级不足");
    if (!step.cost.every(([id, count]) => balance(id) >= count)) return api.notify("消耗不足");
    api.act({ cmd: 23701, body: { skill_id: step.id } });
  });
  button(reset, undefined, () => {
    if (data.level <= 0) return api.notify("没有已点亮的技能");
    api.dialog((stage, close) => resetPanel(stage, close, ctx, api, data));
  });
}

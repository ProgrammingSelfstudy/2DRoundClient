import { Color, Label, Node, Sprite } from "cc";
import { atlasFrame, spriteFrame } from "./cdn";
import { dungeonPartners } from "./dungeondata";
import { isDungeonHero } from "./dungeonrules";
import { dungeonImage, dungeonLayout, dungeonScroll, dungeonTap, dungeonText, dungeonWindow } from "./dungeonwidgets";
import { CELL, heroCellMaker, type Hero } from "./herocell";
import { caption, COMMON, picture, place, sizeOf } from "./inventorydialog";
import { buildPlayerHead } from "./mainpage";
import { FACE, ROLE_INFO, SPACE, type DecorTab, type ProfileData, type SpaceTab } from "./playerprofiledata";
import { dimControl, profileImage, profileTap } from "./playerprofilewidgets";
import { art, at, socialButton, socialInput, textAt } from "./socialstyle";
import type { Role } from "./store";

function readOnly(node: Node, notice: () => void) {
  dimControl(node);
  profileTap(node, notice);
}

interface ProfileActions {
  close(): void;
  rename(): void;
  avatar(): void;
  select(tab: SpaceTab): void;
  decorate(tab: DecorTab): void;
  settings(): void;
  unavailable(): void;
}

export async function buildPlayerProfile(parent: Node, actions: ProfileActions, data?: ProfileData) {
  const { root, byName } = await dungeonWindow(parent, ROLE_INFO + "role_personal_space_panel", true, actions.close,
    ["red_point_3", "red_point_4"]);
  profileTap(byName.get("close_btn")!, actions.close);
  const limits = [undefined, data?.limits.honor, data?.limits.growth, data?.limits.board];
  const tabs = ([1, 2, 3, 4] as const).map(tab => {
    const button = byName.get(`tab_btn_${tab}`)!;
    profileTap(button, () => actions.select(tab));
    return button;
  });

  const content = byName.get("container")!;
  const [info, table, matte, rim, emptySlot, plus] = await Promise.all([
    dungeonLayout(content, ROLE_INFO + "role_personal_space_tab_info_panel",
      ["tips_panel", "combobox_panel", "look_btn", "province_btn", "city_btn"]),
    dungeonPartners(), atlasFrame(SPACE, "role_personal_space_35.png"), atlasFrame(SPACE, "role_personal_space_34.png"),
    atlasFrame(COMMON, "common_1005.png"), atlasFrame(COMMON, "common_90026.png"),
    dungeonImage(byName.get("panel_bg")!, "bg/rolepersonalspace/role_personal_space_bg.webp"),
  ]);
  // Keep the original bottom-left origin of the info panel inside its centred container.
  place(info.root, 0, 0);
  const node = (name: string) => info.byName.get(name)!;
  const header = node("main_panel").getChildByName("title_img")!;
  const defaultBackdrop = "ui/rolepersonalspace/rolepersonalspace_head/100000.webp";
  await dungeonImage(header, defaultBackdrop);
  const setBackdrop = profileImage(header, header.getComponent(Sprite)!.spriteFrame!);
  const setTitle = profileImage(node("honor_img"));
  const head = node("role_head_node");
  head.setPosition(0, head.position.y, 0); // setPositionX(338) in the 676 px main container
  const setFace = await buildPlayerHead(head, false, { matte, rim });
  profileTap(head.getChildByName("player_head")!, actions.avatar);
  profileTap(node("chang_name"), actions.avatar);
  profileTap(node("change_name_btn"), actions.rename);
  if (data) profileTap(node("title_btn"), () => actions.decorate(5));
  else readOnly(node("title_btn"), actions.unavailable);

  const shortcuts = [() => actions.decorate(3), () => actions.decorate(4), undefined, actions.settings];
  await Promise.all(["冒险形象", "称号", "家园", "系统设置"].map(async (title, i) => {
    const button = node(`set_btn_${i + 1}`);
    button.getComponent(Sprite)!.spriteFrame = await atlasFrame(SPACE, `role_personal_space_${18 + i}.png`);
    dungeonText(button.getChildByName("label")!, title, 122);
    const open = shortcuts[i];
    if (data && open) profileTap(button, open);
    else readOnly(button, actions.unavailable);
  }));
  dungeonText(node("attr_key4"), "战力:", 60);
  dungeonText(node("province_key"), "ID:", 60);
  dungeonText(node("city_key"), "VIP:", 60);

  const heroNode = node("hero_node");
  sizeOf(heroNode).setContentSize(600, 108);
  place(heroNode, 45, 155);
  const heroesView = at(heroNode, "profile_showcase", -25, -25, 620, 108, 0, 0);
  const scroll = dungeonScroll(heroesView, "x");
  const cell = heroCellMaker(table, parent.layer, undefined, true);
  return {
    root, content, data, limits,
    select(tab: SpaceTab) {
      tabs.forEach((button, index) => { button.getChildByName("select_img")!.active = index + 1 === tab; });
      info.root.active = tab === 1;
    },
    render(role: Role) {
      dungeonText(node("role_name"), role.name, 128);
      dungeonText(node("attr_value1"), role.lev, 120);
      dungeonText(node("attr_value2"), role.guildName || "未加入公会", 125);
      dungeonText(node("attr_value3"), role.fans, 125);
      dungeonText(node("attr_value4"), role.power, 125);
      dungeonText(node("province_value"), role.rid, 125);
      dungeonText(node("city_value"), role.vipLev, 125);
      setFace(role.faceId, role.avatarFrameId === 1000 ? undefined : data?.frames[role.avatarFrameId]);
      setBackdrop(data?.backdrops[role.backdropId] ?? defaultBackdrop);
      setTitle(data?.titles[role.titleId]?.art);
      tabs.forEach((button, index) => dimControl(button, index !== 0 && (!limits[index] || role.lev < limits[index]!.val)));
    },
    lineup(heroes: (Hero | undefined)[]) {
      scroll.clear();
      const pitch = 116; // RolePersonalSpaceTabInfoPanel.updateMySelfHeroInfo
      heroes.forEach((hero, index) => {
        const x = (index + .5) * pitch;
        let portrait: Node;
        if (hero && isDungeonHero(table, hero)) {
          portrait = cell(hero);
          scroll.content.addChild(portrait);
          portrait.setPosition(x, -54, 0);
        } else {
          portrait = at(scroll.content, `showcase_slot_${index + 1}`, x, -54, CELL, CELL);
          const frame = picture(portrait, "slot_frame", CELL / 2, CELL / 2, CELL, CELL);
          frame.spriteFrame = emptySlot;
          frame.color = new Color(255, 255, 255, 128);
          picture(portrait, "slot_plus", CELL / 2, CELL / 2).spriteFrame = plus;
        }
        portrait.setScale(.9, .9, 1);
        dungeonTap(portrait, () => { if (scroll.moved() < 16) actions.unavailable(); });
      });
      scroll.resize(heroes.length * pitch);
    },
  };
}

export async function buildAvatarPicker(parent: Node, close: () => void, change: (id: number) => void, notice: (text: string) => void,
  choose: (tab: DecorTab) => void, enhanced: boolean) {
  const { root, byName } = await dungeonWindow(parent, ROLE_INFO + "role_decorate_window", true, close);
  profileTap(byName.get("close_btn")!, close);
  dungeonText(byName.get("title_label")!, "更换装饰", 165);
  const activeTab = await atlasFrame(COMMON, "common_2021.png");
  const tabs = ["头像", "头像框", "冒险形象", "称号", "空间背景"].map((title, i) => {
    const tab = byName.get(`tab_btn_${i + 1}`)!;
    dungeonText(tab.getChildByName("title")!, title, 112);
    if (i > 0 && !enhanced) readOnly(tab, () => notice("暂未开放"));
    else profileTap(tab, () => choose((i + 1) as DecorTab));
    const sprite = tab.getComponent(Sprite)!;
    return { sprite, normal: sprite.spriteFrame, label: tab.getChildByName("title")!.getComponent(Label)! };
  });

  // RoleHeadPanel builds this section from the common and face plists in Lua.
  const content = byName.get("scrollCon")!;
  const panel = at(content, "avatar_panel", sizeOf(content).width / 2, sizeOf(content).height / 2, 627, 627);
  const main = at(panel, "avatar_panel_main", 313.5, 325, 627, 627);
  await art(main, "avatar_panel_bg", COMMON, "common_90024", 313.5, 333.5, 627, 627, [15, 15, 15, 15]);
  const photo = await art(main, "custom_head", FACE, "face_04", 313.5, 580);
  textAt(photo, "label", "自定义头像", sizeOf(photo).width / 2, 0, 125, 26, 22, Color.WHITE, .5, 1);
  readOnly(photo, () => notice("自定义头像暂未开放"));
  await art(main, "divider", COMMON, "common_1016", 313.5, 485, 590, 3, [3, 0, 3, 0]);
  const list = at(main, "avatar_choices", 6, 26, 615, 447, 0, 0);
  const scroll = dungeonScroll(list);
  const [selectedFrame, usedFrame] = await Promise.all([
    atlasFrame(COMMON, "common_1060.png"), atlasFrame(FACE, "txt_cn_face_use.png"),
  ]);
  const choices = new Map<number, { select: Node; used: Node }>();
  let current = 0, selected = 0;
  const use = await socialButton(main, "use_avatar", "更 换", "common_1017", 313.5, -20, 161, 62, 26);
  const useSprite = use.getComponent(Sprite)!;
  function mark() {
    choices.forEach(({ select, used }, id) => { select.active = selected === id; used.active = current === id; });
    useSprite.grayscale = !selected || selected === current;
  }
  dungeonTap(use, () => { if (selected && selected !== current) change(selected); });
  return {
    root, content,
    select(tab: DecorTab) {
      panel.active = tab === 1;
      tabs.forEach(({ sprite, normal, label }, index) => {
        const active = index + 1 === tab;
        sprite.spriteFrame = active ? activeTab : normal;
        label.color = active ? Color.WHITE : new Color(215, 226, 227);
      });
    },
    async draw(ids: number[], faceId: number) {
      current = faceId;
      selected = ids.includes(faceId) ? faceId : 0;
      scroll.clear();
      choices.clear();
      await Promise.all(ids.map(async (id, i) => {
        const tile = at(scroll.content, `avatar_${id}`, (i % 4 + .5) * 615 / 4, -60 - Math.floor(i / 4) * 120, 128, 120);
        const setFace = await buildPlayerHead(tile, false);
        setFace(id);
        const select = picture(tile, "selected", 64, 60);
        select.spriteFrame = selectedFrame;
        const used = picture(tile, "in_use", 85, 30);
        used.spriteFrame = usedFrame;
        choices.set(id, { select: select.node, used: used.node });
        dungeonTap(tile, () => { if (scroll.moved() < 16) { selected = id; mark(); } });
      }));
      scroll.resize(Math.ceil(ids.length / 4) * 120);
      mark();
    },
    finish(id: number) { current = selected = id; mark(); },
  };
}

export async function buildProfileRename(parent: Node, close: () => void, submit: (name: string, sex: number) => void,
  notice: (text: string) => void, chooseSex: boolean) {
  const { root, byName } = await dungeonWindow(parent, chooseSex ? ROLE_INFO + "role_change_view" : "common/common_alert",
    true, close, chooseSex ? [] : ["line"]);
  root.name = "profile_rename";
  const node = (name: string) => byName.get(name)!;
  const panel = node("main_container");
  const input = await socialInput(panel, "profile_name_input", "请输入名字(限制6字)", COMMON, "common_1021",
    chooseSex ? 297 : sizeOf(panel).width / 2, chooseSex ? 125 : 90, chooseSex ? 250 : 270, chooseSex ? 50 : 80, 24, 12);
  const cost = chooseSex ? node("free_tips").getComponent(Label)!
    : textAt(panel, "rename_cost", "", sizeOf(panel).width / 2, 20, 450, 30, 20, new Color(169, 95, 15));
  if (!chooseSex) textAt(panel, "name_key", "名字：", 75, 75, 100, 32, 26, new Color(144, 93, 56));
  dungeonText(node("title_label"), chooseSex ? "更改信息" : "提示", 160);
  let sex = 2;
  const marks: Node[] = [];
  if (chooseSex) {
    const [square, tick] = await Promise.all([atlasFrame(COMMON, "common_1044.png"), atlasFrame(COMMON, "common_1043.png")]);
    ["girl_btn", "boy_btn"].forEach((name, value) => {
      const button = node(name);
      picture(button, "checkbox", 23.5, 23.5, 47, 47).spriteFrame = square;
      const selected = picture(button, "checked", 23.5, 23.5);
      selected.spriteFrame = tick;
      marks[value] = selected.node;
      dungeonTap(button, () => { sex = value; marks.forEach((mark, i) => { mark.active = i === sex; }); });
    });
  }
  caption(node("ok_btn"), "确定");
  caption(node("cancel_btn"), "取消");
  dungeonTap(node("close_btn"), close);
  dungeonTap(node("cancel_btn"), close);
  const confirm = () => {
    const name = input.string.trim();
    if (!name || /\s/.test(name) || Array.from(name).length > 6) { notice("请输入1至6个字符的名字"); return; }
    if (sex === 2) { notice("请选择性别"); return; }
    submit(name, sex);
  };
  dungeonTap(node("ok_btn"), confirm);
  return {
    root,
    show(role: Role) {
      input.string = "";
      sex = role.sex;
      marks.forEach((mark, i) => { mark.active = i === sex; });
      cost.string = role.firstRename ? chooseSex ? "本次免费" : "首次更改免费哦~" : "改名需消耗200钻石";
      root.active = true;
    },
  };
}

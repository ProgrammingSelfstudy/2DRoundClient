import { BlockInputEvents, Color, HorizontalTextAlignment, Label, Node } from "cc";
import { atlasFrame, loadJson } from "./cdn";
import { H, W } from "./design";
import { heroCellMaker, type PartnerTable } from "./herocell";
import { inventoryWindow, picture, place, sizeOf, touch } from "./inventorydialog";
import { at, CHAT_INK, playerHead, socialScroll, textAt } from "./socialstyle";
import { playerKey, type SocialPlayer, type SocialProfile, type SocialSession } from "./shared/social";

interface ProfileActions {
  close(): void;
  friend(player: SocialPlayer): void;
  blacklist(player: SocialPlayer): void;
}

async function digits(parent: Node, name: string, x: number, y: number, type: number) {
  const frames = await Promise.all(Array.from({ length: 10 }, (_, i) => atlasFrame("ui/num/battle_num.json", `type${type}_${i}.png`)));
  const height = frames[0].originalSize.height;
  const group = at(parent, name, x, y - height / 2, 0, 0, 0, .5);
  return {
    group,
    show(value: number) {
      for (const child of group.children.slice()) { child.active = false; child.destroy(); }
      let x = 0;
      for (const digit of String(Math.max(0, Math.floor(value)))) {
        const frame = frames[Number(digit)];
        if (!frame) continue;
        const image = picture(group, name + "_digit", x, 0);
        sizeOf(image.node).setAnchorPoint(0, .5);
        image.spriteFrame = frame;
        x += frame.originalSize.width - 2;
      }
    },
  };
}

export async function buildSocialProfile(parent: Node, social: SocialSession, actions: ProfileActions) {
  const card = await inventoryWindow(parent, "friend/friend_check_info", actions.close);
  card.root.name = "social_profile";
  card.root.active = false;
  const { byName } = card;
  const node = (name: string) => byName.get(name)!;
  const label = (name: string) => node(name).getComponent(Label)!;
  const bg = node("background");
  sizeOf(bg).setContentSize(W * 3, H * 3);
  touch(bg, actions.close);
  // This card has controls above the main_panel's 432px layout bounds.
  const hit = at(node("main_panel"), "profile_body", 350, 264, 686, 540);
  hit.addComponent(BlockInputEvents);
  hit.setSiblingIndex(0);

  for (const name of ["country", "at_btn", "glory_btn", "report_btn", "pk_btn", "elfin_tree_lv", "elfin_skill_panel"]) node(name).active = false;
  const info = node("info_con"), formation = node("main_container");
  const head = await playerHead(info, "profile_avatar", 64, 49, 1, [6, 66], [70, 4]);
  const [vip, power, table] = await Promise.all([
    digits(info, "profile_vip", 145, 85, 19), digits(formation, "profile_power", 420, 280, 20),
    loadJson<PartnerTable>("tables/partners.json"),
  ]);
  const name = label("name"), guild = label("guild");
  sizeOf(name.node).setContentSize(302, 30);
  sizeOf(guild.node).setContentSize(305, 28);
  name.horizontalAlign = guild.horizontalAlign = HorizontalTextAlignment.LEFT;
  label("fight_title").string = "剧情战斗阵容";
  label("fight_title").horizontalAlign = HorizontalTextAlignment.LEFT;
  const titleBox = sizeOf(node("fight_title"));
  titleBox.setAnchorPoint(0, .5);
  titleBox.setContentSize(250, titleBox.height);
  place(node("fight_title"), 20, 270);
  const scrollCon = node("scrollCon"), viewSize = sizeOf(scrollCon);
  const viewport = at(scrollCon, "profile_hero_viewport", 5, 0, viewSize.width - 10, viewSize.height, 0, 0);
  const scroll = socialScroll(viewport, "x");
  const makeCell = heroCellMaker(table, viewport.layer, undefined, true);
  const friend = node("friend_btn"), blacklist = node("black_btn");
  const friendLabel = friend.getChildByName("label")!.getComponent(Label)!;
  const blackLabel = blacklist.getChildByName("label")!.getComponent(Label)!;
  let shown: SocialProfile | undefined;
  touch(friend, () => { if (shown) actions.friend(shown.player); });
  touch(blacklist, () => { if (shown) actions.blacklist(shown.player); });
  function renderActions() {
    if (!shown) return;
    const key = playerKey(shown.player);
    const blocked = social.blocked.has(key);
    friend.active = !blocked;
    friendLabel.string = social.friends.has(key) ? "私聊" : "加为好友";
    blackLabel.string = blocked ? "黑名单" : "加黑名单";
  }
  return {
    root: card.root,
    open(profile: SocialProfile) {
      shown = profile;
      head.show(profile.player);
      name.string = profile.player.name;
      place(name.node, profile.showVip ? 172 : 120, 77);
      guild.string = profile.guild || "暂无";
      label("rank").string = "暂无"; // 10315 currently has no populated elite rank.
      node("Image_2").active = node("vip").active = vip.group.active = profile.showVip;
      vip.show(profile.player.vip ?? 0);
      power.show(profile.player.power ?? 0);
      // A promoted copy retains the same base bid and uses its current star for the art.
      const heroes = profile.heroes.filter(hero => table.base[hero.bid]?.[2] === 5 && hero.star >= 5);
      scroll.clear();
      const stride = 106;
      heroes.forEach((hero, i) => {
        const cell = makeCell(hero);
        cell.setScale(.8, .8, 1);
        cell.setPosition(stride * (i + .5), -viewSize.height / 2, 0);
        scroll.content.addChild(cell);
      });
      scroll.resize(Math.max(viewSize.width - 10, heroes.length * stride));
      scroll.scrollTo(0);
      renderActions();
      card.root.active = true;
    },
    close() { shown = undefined; card.root.active = false; },
    render: renderActions,
  };
}

export async function buildSocialConfirm(parent: Node) {
  let action: (() => void) | undefined;
  const close = () => { action = undefined; alert.root.active = false; };
  const alert = await inventoryWindow(parent, "common/common_alert", close);
  alert.root.name = "social_confirm";
  alert.root.active = false;
  const bg = alert.byName.get("background_panel")!;
  sizeOf(bg).setContentSize(W * 3, H * 3);
  touch(bg, close);
  alert.byName.get("title_label")!.getComponent(Label)!.string = "提示";
  const okay = alert.byName.get("ok_btn")!, cancel = alert.byName.get("cancel_btn")!;
  const confirmLabel = okay.getChildByName("label")!.getComponent(Label)!;
  cancel.getChildByName("label")!.getComponent(Label)!.string = "取消";
  const text = textAt(alert.byName.get("main_container")!, "confirm_message", "", 290, 90, 540, 150, 26, CHAT_INK);
  text.enableWrapText = true;
  touch(okay, () => { const accept = action; close(); accept?.(); });
  touch(cancel, close);
  return {
    root: alert.root, close,
    open(message: string, caption: string, confirm: () => void) {
      text.string = message;
      confirmLabel.string = caption;
      action = confirm;
      alert.root.active = true;
    },
  };
}

import { Label, Node, Sprite } from "cc";
import { attempt, type App } from "./app";
import { atlasFrame } from "./cdn";
import { dungeonText, dungeonWindow } from "./dungeonwidgets";
import { caption, COMMON, picture, sizeOf } from "./inventorydialog";
import { ROLE_INFO } from "./playerprofiledata";
import { knowsProfileAudio, preference, togglePreference } from "./profileprefs";
import { profileTap, unavailableControl } from "./playerprofilewidgets";
import { socialInput } from "./socialstyle";

export function profileSettings(app: App, alive: () => boolean) {
  const { session, store, windows } = app;
  let busy = false, visit = 0;
  const close = () => { visit++; redeem.hide(); main.hide(); };
  const main = windows.define("popup", async parent => {
    const { root, byName } = await dungeonWindow(parent, ROLE_INFO + "role_system_set_panel", true, close,
      ["hide_vip_btn", "share_btn", "invitecode_btn"]);
    const node = (name: string) => byName.get(name)!;
    const [box, tick] = await Promise.all([atlasFrame(COMMON, "common_1044.png"), atlasFrame(COMMON, "common_1043.png")]);
    const checks: (() => void)[] = [];
    function check(name: string, text: string, width: number, value: () => boolean, change?: () => void) {
      const button = node(name + "_btn"), label = button.getChildByName("name")!;
      dungeonText(label, text, width);
      const square = picture(button, "checkbox", 23.5, 23.5);
      square.spriteFrame = box;
      const mark = picture(button, "checked", 23.5, 23.5);
      mark.spriteFrame = tick;
      checks.push(() => { mark.node.active = value(); });
      if (!change) { unavailableControl(square.node, app.toast); return; }
      profileTap(button, change);
      profileTap(label, change);
    }
    const render = () => checks.forEach(update => update());
    const audio = knowsProfileAudio();
    check("music", "音乐", 70, () => audio && preference("music_is_open"), audio ? () => {
      togglePreference("music_is_open"); render();
    } : undefined);
    check("sound", "音效", 70, () => audio && preference("audio_is_open"), audio ? () => {
      togglePreference("audio_is_open"); render();
    } : undefined);
    check("voice", "语音", 70, () => false);
    check("property", "高品质", 85, () => false);
    check("chat_red", "公频聊天红点", 144, () => preference("chat_red_open"), () => {
      togglePreference("chat_red_open"); render();
    });
    check("auto_pk", "切磋无需验证", 145, () => store.role.autoPK, () => attempt(app, changeAutoPK));
    dungeonText(node("win_title"), "系统设置", 160);
    dungeonText(node("page_name_1"), "声音设置", 140);
    dungeonText(node("page_name_2"), "其他设置", 140);
    dungeonText(node("sever_key"), "当前区服：", 130);
    ["quit", "switch", "contact", "exchange"].forEach((key, index) => {
      const button = node(key + "_btn");
      dungeonText(button.getChildByName("label")!, ["退出游戏", "切换账号", "Bug反馈", "礼包兑换"][index], 110);
      if (key === "exchange") profileTap(button, () => attempt(app, openRedeem));
      else if (key === "contact" && app.openFeedback) profileTap(button, app.openFeedback);
      else unavailableControl(button, app.toast);
    });
    profileTap(node("close_btn"), close);
    return { root, render() { render(); dungeonText(node("sever_name"), store.role.srvId, 136); } };
  }, view => { view.root.active = false; });
  const redeem = windows.define("popup", async parent => {
    const { root, byName } = await dungeonWindow(parent, "common/common_alert", true, () => redeem.hide(), ["line"]);
    root.name = "profile_redeem";
    const panel = byName.get("main_container")!;
    const input = await socialInput(panel, "redeem_code", "请输入正确的兑换码", COMMON, "common_1021",
      sizeOf(panel).width / 2, 90, 390, 62, 23, 128);
    dungeonText(byName.get("title_label")!, "礼包兑换", 160);
    caption(byName.get("ok_btn")!, "兑换");
    caption(byName.get("cancel_btn")!, "取消");
    profileTap(byName.get("cancel_btn")!, () => redeem.hide());
    profileTap(byName.get("close_btn")!, () => redeem.hide());
    profileTap(byName.get("ok_btn")!, () => attempt(app, () => submitRedeem(input.string.trim())));
    return { root, show() { input.string = ""; root.active = true; } };
  }, view => { view.root.active = false; });

  const current = (at: number) => at === visit && alive() && !!main.ready()?.root.activeInHierarchy;
  const stop = store.watch("role", () => { if (current(visit)) main.ready()!.render(); });
  windows.layer("popup").once(Node.EventType.NODE_DESTROYED, stop);

  async function changeAutoPK() {
    const at = visit;
    if (!current(at) || busy) return;
    busy = true;
    try {
      await app.ensureConnected();
      if (!current(at)) return;
      const reply = await session.request(10318, { auto_pk: Number(!store.role.autoPK) }, 10318);
      if (current(at) && Number(reply.code) !== 1) app.toast(String(reply.msg || "设置失败"));
    } finally { busy = false; }
  }

  async function openRedeem() {
    const at = visit, dialog = await redeem.front();
    if (current(at) && !dialog.root.active) dialog.show();
  }

  async function submitRedeem(card_id: string) {
    const at = visit;
    if (!current(at) || !redeem.ready()?.root.activeInHierarchy || busy) return;
    if (!card_id) { app.toast("请输入正确的兑换码"); return; }
    busy = true;
    try {
      await app.ensureConnected();
      if (!current(at) || !redeem.ready()?.root.activeInHierarchy) return;
      const reply = await session.request(10945, { card_id }, 10945);
      if (!current(at) || !redeem.ready()?.root.activeInHierarchy) return;
      if (Number(reply.code) === 1) redeem.hide();
      app.toast(String(reply.msg || (Number(reply.code) === 1 ? "兑换成功" : "兑换失败")));
    } finally { busy = false; }
  }

  return {
    close,
    async open() {
      const at = ++visit, view = await main.front();
      if (at !== visit || !alive() || !view.root.isValid) return;
      view.render();
      view.root.active = true;
    },
  };
}

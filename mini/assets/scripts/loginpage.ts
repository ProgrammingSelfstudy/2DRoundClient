// The login page. The panel (account, password, the buttons) is the original's `login/user_panel`, built from its layout in the release;
// background and logo are original images of the release too. 720x1280 portrait like the original.
import { Color, EditBox, HorizontalTextAlignment, Label, Node, Sprite, UITransform, VerticalTextAlignment, view } from "cc";
import { loadJson, spriteFrame } from "./cdn";
import { buildRealmPicker, type RealmChoice } from "./loginrealm";
import { LNode, buildLayout } from "./ui";

import { W, H } from "./design";

const rgba = (r: number, g: number, b: number, a = 255) => new Color(r, g, b, a);

function child(parent: Node, name: string, x = 0, y = 0, w = 0, h = 0): Node {
  const n = new Node(name);
  n.layer = parent.layer;
  parent.addChild(n);
  n.setPosition(x, y, 0);
  n.addComponent(UITransform).setContentSize(w, h);
  return n;
}

function text(parent: Node, s: string, size: number, color: Color, w: number, h: number): Label {
  const n = child(parent, "label", 0, 0, w, h);
  const l = n.addComponent(Label);
  l.string = s;
  l.fontSize = size;
  l.lineHeight = Math.round(size * 1.3);
  l.color = color;
  l.horizontalAlign = HorizontalTextAlignment.CENTER;
  l.verticalAlign = VerticalTextAlignment.CENTER;
  l.overflow = Label.Overflow.CLAMP;
  l.enableOutline = true; // the page text sits on a busy picture
  l.outlineColor = rgba(0, 0, 0, 255);
  l.outlineWidth = 3;
  return l;
}

export interface LoginPage {
  root: Node;
  account: EditBox;
  password: EditBox;
  setStatus(text: string, error?: boolean): void;
  setBusy(busy: boolean): void;
  setRealms(realms: readonly RealmChoice[], selected: string, changed: (realm: string) => void): void;
  onLogin(f: () => void): void;
  onRegister(f: () => void): void;
  readonly remember: boolean;
  onRemember(f: (enabled: boolean) => void): void;
  maskPassword(): void;
  setFooter(text: string): void;
  setNote(text: string): void; // stays on screen: what the player has to write down (the made-up account and password)
  hide(): void;
  relayout(): void; // call after the window size changed
}

export async function buildLoginPage(canvas: Node, account: string, remember = true, rememberSupported = true): Promise<LoginPage> {
  const root = child(canvas, "login", 0, 0, W, H);

  // the background covers the whole visible area (cropped, not stretched), which is taller than the design on a tall phone
  let bgNode: Node | null = null;
  const cover = () => {
    if (!bgNode) return;
    const vs = view.getVisibleSize();
    const k = Math.max(vs.width / W, vs.height / H);
    bgNode.getComponent(UITransform)!.setContentSize(W * k, H * k);
  };
  try {
    const bg = child(root, "bg", 0, 0, W, H);
    bgNode = bg;
    const s = bg.addComponent(Sprite);
    s.sizeMode = Sprite.SizeMode.CUSTOM;
    s.spriteFrame = await spriteFrame("boot/first_loading_bg.webp");
    cover();
  } catch (e) {
    console.error("login background:", e);
    root.destroy();
    throw new Error("无法加载登录背景，请重试。");
  }
  try {
    const logo = child(root, "logo", 0, 330, 560, 376);
    const ls = logo.addComponent(Sprite);
    ls.sizeMode = Sprite.SizeMode.CUSTOM;
    ls.spriteFrame = await spriteFrame("boot/txt_cn_logo.webp");
    logo.getComponent(UITransform)!.setContentSize(560, 376);
  } catch (e) {
    console.error("login logo:", e);
  }

  // the original panel, 500x360, its bottom-left corner placed so the panel sits in the lower middle
  let acct: EditBox | null = null, pass: EditBox | null = null;
  let bLogin: Node | null = null, bRegist: Node | null = null, loginText: Label | null = null;
  try {
    const layout = await loadJson<LNode>("layouts/login/user_panel.json"); // the file is the tree itself
    const built = await buildLayout(layout, root, { hide: ["btn_mail"] });
    built.root.setPosition(-250, -360, 0);
    acct = built.byName.get("user_name_input")!.getComponent(EditBox);
    pass = built.byName.get("password_input")!.getComponent(EditBox);
    bLogin = built.byName.get("btn_login") ?? null;
    bRegist = built.byName.get("btn_regist") ?? null;
    loginText = bLogin?.getChildByName("text")?.getComponent(Label) ?? null;
  } catch (e) {
    console.error("login panel:", e);
  }
  if (!acct || !pass || !bLogin || !bRegist) {
    root.destroy();
    throw new Error("无法加载登录界面，请重试。");
  }
  acct.string = account;

  const note = text(root, "", 26, rgba(255, 230, 120), 680, 70);
  note.node.setPosition(0, -440, 0);
  const status = text(root, "", 28, rgba(255, 255, 255), 640, 80);
  status.node.setPosition(0, -505, 0);
  const footer = text(root, "", 22, rgba(255, 255, 255, 210), 600, 40);
  footer.node.setPosition(0, -560, 0);
  const setStatus = (message: string, error = false) => {
    status.string = message;
    status.color = error ? rgba(255, 110, 110) : rgba(255, 255, 255);
  };
  let realmPicker: Awaited<ReturnType<typeof buildRealmPicker>>;
  try {
    realmPicker = await buildRealmPicker(root, () => setStatus("区服列表加载失败，请重试。", true));
  } catch (e) {
    root.destroy();
    throw e;
  }

  let busy = false;
  let onLogin = () => {}, onRegister = () => {};
  // a button gives feedback by shrinking a little while it is held, as the original's zoom transition does
  const press = (b: Node | null, f: () => void) => {
    if (!b) return;
    b.on(Node.EventType.TOUCH_START, () => b.setScale(0.94, 0.94, 1));
    b.on(Node.EventType.TOUCH_CANCEL, () => b.setScale(1, 1, 1));
    b.on(Node.EventType.TOUCH_END, () => { b.setScale(1, 1, 1); if (!busy) f(); });
  };
  const reveal = text(root, "显示", 21, rgba(84, 54, 24), 82, 48);
  reveal.node.name = "password_visibility";
  reveal.node.setPosition(192, -184, 0);
  reveal.enableOutline = false;
  const maskPassword = () => { pass.inputFlag = EditBox.InputFlag.PASSWORD; reveal.string = "显示"; };
  press(reveal.node, () => {
    if (pass.inputFlag !== EditBox.InputFlag.PASSWORD) return maskPassword();
    pass.inputFlag = EditBox.InputFlag.DEFAULT;
    reveal.string = "隐藏";
  });
  if (!rememberSupported) remember = false;
  const choice = text(root, "", 20, rememberSupported ? rgba(84, 54, 24) : rgba(140, 120, 100), 196, 48);
  choice.node.name = "remember_password";
  choice.node.setPosition(0, -283, 0);
  choice.enableOutline = false;
  const updateChoice = () => {
    choice.string = !rememberSupported ? "☐ 记住密码（需 HTTPS）" : remember ? "☑ 记住密码" : "☐ 记住密码";
  };
  let onRemember = (_enabled: boolean) => {};
  updateChoice();
  press(choice.node, () => {
    if (!rememberSupported) return onRemember(false);
    remember = !remember;
    updateChoice();
    onRemember(remember);
  });
  press(bLogin, () => onLogin());
  press(bRegist, () => onRegister());

  return {
    get remember() { return remember; },
    onRemember: f => { onRemember = f; },
    maskPassword,
    account: acct,
    password: pass,
    setStatus,
    setBusy: b => {
      busy = b;
      realmPicker.setBusy(b);
      if (loginText) loginText.string = b ? "登陆中…" : "登陆";
      for (const n of [bLogin, bRegist]) n?.getComponent(Sprite) && (n.getComponent(Sprite)!.grayscale = b);
    },
    setRealms: realmPicker.setRealms,
    onLogin: f => { onLogin = f; },
    root,
    onRegister: f => { onRegister = f; },
    setFooter: t => { footer.string = t; },
    setNote: t => { note.string = t; },
    hide: () => { realmPicker.close(); root.active = false; },
    relayout: cover
  };
}

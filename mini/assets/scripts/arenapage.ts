import { Color, Graphics, HorizontalTextAlignment, Label, Node, Sprite } from "cc";
import { hasFile, spriteFrame } from "./cdn";
import { H, W } from "./design";
import { heroCellMaker, type PartnerTable } from "./herocell";
import { uiLabel, uiNode } from "./moduleui";
import { blockInput } from "./ui";
import { arenaAttemptCost, type ArenaLobby, type ArenaOpponent } from "./arenadata";

export const ARENA_GOLD = new Color(244, 204, 123);
export const ARENA_LIGHT = new Color(249, 244, 231);
export const ARENA_MUTED = new Color(182, 198, 210);
export const ARENA_GREEN = new Color(152, 222, 171);
export const ARENA_RED = new Color(255, 164, 150);
const NIGHT = new Color(16, 27, 43);
const PANEL = new Color(28, 42, 59);
const ROW = new Color(40, 58, 76);
const LINE = new Color(79, 96, 113);
const DISABLED = new Color(51, 65, 81);
const ACTION = new Color(240, 188, 94);
const format = new Intl.NumberFormat("zh-CN");
const calendar = new Intl.DateTimeFormat("zh-CN", {
  timeZone: "Asia/Shanghai", month: "short", day: "numeric", hour: "2-digit", minute: "2-digit", hourCycle: "h23",
});
export const arenaNumber = (n: number) => format.format(n);
export const arenaDate = (unix: number) => unix > 0 ? calendar.format(unix * 1000) : "—";
export const arenaChange = (n: number) => n > 0 ? `+${arenaNumber(n)}` : arenaNumber(n);

export function arenaLabel(parent: Node, text: string, x: number, y: number, w: number, h: number, size: number,
  color = ARENA_LIGHT, left = false): Label {
  const label = uiLabel(parent, "text", text, x, y, w, h, size, color);
  label.enableWrapText = false;
  if (left) label.horizontalAlign = HorizontalTextAlignment.LEFT;
  return label;
}

export function arenaBlock(parent: Node, name: string, x: number, y: number, w: number, h: number, color = ROW): Node {
  const node = uiNode(parent, name, x, y, w, h);
  const g = node.addComponent(Graphics);
  g.fillColor = color;
  g.rect(-w / 2, -h / 2, w, h);
  g.fill();
  return node;
}

export function arenaButton(parent: Node, text: string, x: number, y: number, w: number, h: number, tap: () => void, primary = false) {
  const node = uiNode(parent, text, x, y, w, h);
  const box = node.addComponent(Graphics);
  const label = arenaLabel(node, text, 0, 0, w - 14, h - 8, 26);
  label.isBold = primary;
  let enabled: boolean | undefined, selected: boolean | undefined;
  function set(on: boolean, title = text, active = primary) {
    label.string = title;
    if (enabled === on && selected === active) return;
    enabled = on;
    selected = active;
    label.color = on && active ? NIGHT : on ? ARENA_LIGHT : ARENA_MUTED;
    box.clear();
    box.fillColor = on ? active ? ACTION : ROW : DISABLED;
    box.roundRect(-w / 2, -h / 2, w, h, 9);
    box.fill();
  }
  node.on(Node.EventType.TOUCH_END, () => { if (enabled) tap(); });
  set(true);
  return { node, set };
}

export function arenaFrame(parent: Node, name: string, title: string, height: number, onClose: () => void) {
  const root = uiNode(parent, name, 0, 0, W, H);
  root.active = false;
  blockInput(root, W, H);
  root.getChildByName("block")!.setPosition(0, 0);
  const full = height === H, width = full ? W : 656, top = height / 2;
  arenaBlock(root, "shade", 0, 0, W * 3, H * 3, full ? NIGHT : new Color(9, 16, 29, 215));
  const body = arenaBlock(root, "body", 0, 0, width, height, PANEL);
  arenaBlock(body, "title_rule", 0, top - 119, width - 44, 2, LINE);
  const heading = arenaLabel(body, title, 40, top - 62, width - 254, 78, 40, ARENA_GOLD);
  heading.isBold = true;
  const back = arenaButton(body, "返回", -width / 2 + 83, top - 62, 110, 84, onClose);
  return { root, body, heading, back, show(on: boolean) { root.active = on; } };
}

export function arenaFace(parent: Node, name: string, face: number, x: number, y: number, size: number) {
  const holder = arenaBlock(parent, "portrait", x, y, size, size, PANEL);
  arenaLabel(holder, Array.from(name)[0] || "?", 0, 0, size - 6, size - 6, 26, ARENA_GOLD);
  const id = face > 10000000 ? Math.floor(face / 10000) : face;
  const path = `icons/head/${id}.webp`;
  if (!hasFile(path)) return;
  const sprite = uiNode(holder, "face", 0, 0, size, size).addComponent(Sprite);
  sprite.sizeMode = Sprite.SizeMode.CUSTOM;
  void spriteFrame(path).then(frame => { if (sprite.isValid) sprite.spriteFrame = frame; }, () => {});
}

export function arenaLineup(parent: Node, table: PartnerTable | null, heroes: ArenaOpponent["heroes"], x: number, y: number, size: number) {
  const pitch = size + 6;
  if (!heroes.length) {
    arenaLabel(parent, "暂无防守阵容", x + 155, y, 310, size, 24, ARENA_MUTED, true);
    return;
  }
  const make = table && heroCellMaker(table, parent.layer);
  heroes.slice(0, 6).forEach((hero, i) => {
    const px = x + size / 2 + i * pitch;
    if (!make) {
      arenaFace(parent, String(hero.bid), hero.bid, px, y, size);
      return;
    }
    const cell = make({ ...hero, partner_id: 0, power: 0 });
    cell.setScale(size / 119, size / 119, 1);
    cell.setPosition(px, y);
    parent.addChild(cell);
  });
}

interface ArenaPageActions {
  close(): void;
  refresh(): void;
  retry(): void;
  defense(): void;
  buy(): void;
  rewards(): void;
  reports(): void;
  rank(): void;
  detail(opponent: ArenaOpponent): void;
}

export function buildArenaPage(parent: Node, heroes: PartnerTable | null, actions: ArenaPageActions) {
  const frame = arenaFrame(parent, "arena", "竞技场", H, actions.close);
  const { body } = frame;
  const season = arenaLabel(body, "", 0, 479, 632, 56, 25, ARENA_MUTED);
  const stats = arenaBlock(body, "standing", 0, 377, 648, 124);
  const numbers = ["积分", "本服排名", "免费次数", "挑战券"].map((name, i) => {
    const x = (i - 1.5) * 162;
    if (i) arenaBlock(stats, "divider", x - 81, 0, 2, 74, LINE);
    arenaLabel(stats, name, x, 29, 151, 38, 22, ARENA_MUTED);
    const l = arenaLabel(stats, "—", x, -19, 146, 58, 40, i === 0 ? ARENA_GOLD : ARENA_LIGHT);
    l.isBold = true;
    return l;
  });
  arenaLabel(body, "挑战对手", -209, 267, 230, 58, 30, ARENA_LIGHT, true).isBold = true;
  const refresh = arenaButton(body, "刷新", 253, 266, 142, 84, actions.refresh);
  const list = uiNode(body, "opponents", 0, 0, 648, 1);
  const retry = arenaButton(body, "重试", 0, -115, 150, 84, actions.retry, true);
  const status = arenaLabel(body, "", 0, -50, 630, 62, 26, ARENA_MUTED);
  const screens = [
    arenaButton(body, "赛季奖励", -222, -371, 200, 86, actions.rewards),
    arenaButton(body, "战报", 0, -371, 200, 86, actions.reports),
    arenaButton(body, "排行榜", 222, -371, 200, 86, actions.rank),
    arenaButton(body, "防守阵容", -166, -477, 312, 86, actions.defense),
    arenaButton(body, "购买挑战券", 166, -477, 312, 86, actions.buy),
  ];
  const note = arenaLabel(body, "", 0, -565, 630, 52, 24, ARENA_MUTED);
  let rows: { opponent: ArenaOpponent; button: ReturnType<typeof arenaButton> }[] = [];
  let interactive = false;
  return {
    ...frame,
    setLobby(lobby: ArenaLobby | null, error: string) {
      for (const child of list.children.slice()) child.destroy();
      rows = [];
      season.string = lobby ? `赛季结束 · ${arenaDate(lobby.standing.seasonEnd)}（北京时间）` : "";
      numbers[0].string = lobby ? arenaNumber(lobby.standing.score) : "—";
      numbers[1].string = lobby ? lobby.standing.rank > 0 ? String(lobby.standing.rank) : "未上榜" : "—";
      numbers[2].string = lobby ? String(lobby.standing.free) : "—";
      status.string = error || (lobby ? lobby.opponents.length ? "" : "暂无对手，刷新后重试" : "正在加载竞技场…");
      retry.node.active = !lobby && !!error;
      rows = (lobby?.opponents ?? []).map((opponent, i) => {
        const row = arenaBlock(list, "opponent", 0, 135 - i * 165, 648, 148);
        arenaFace(row, opponent.name, opponent.face, -266, 10, 80);
        arenaLabel(row, opponent.name, -45, 45, 342, 42, 30, ARENA_LIGHT, true).isBold = true;
        arenaLabel(row, `${arenaNumber(opponent.score)} 分 · 战力 ${arenaNumber(opponent.power)}`, -45, 7, 342, 35, 23, ARENA_MUTED, true);
        arenaLineup(row, heroes, opponent.heroes, -216, -40, 44);
        const target = uiNode(row, "opponent_details", -88, 0, 472, 148);
        target.on(Node.EventType.TOUCH_END, () => { if (interactive) actions.detail(opponent); });
        const button = arenaButton(row, "挑战", 238, -3, 140, 84, () => actions.detail(opponent), true);
        return { opponent, button };
      });
    },
    setControls(lobby: ArenaLobby | null, busy: boolean, tickets: number, cooldown: number) {
      interactive = !!lobby && !busy;
      screens.forEach(button => button.set(interactive));
      retry.set(!busy);
      refresh.set(interactive && cooldown === 0, cooldown ? `刷新 ${cooldown}s` : "刷新");
      numbers[3].string = String(tickets);
      const cost = arenaAttemptCost(lobby?.standing.free ?? 0, tickets);
      for (const { opponent, button } of rows) {
        button.set(interactive && !opponent.fought && cost !== "none", opponent.fought ? "已挑战" : "挑战");
      }
      note.string = !lobby ? "" : cost === "none" ? "免费次数已用完，可购买挑战券继续挑战"
        : cost === "ticket" ? "挑战消耗 1 张挑战券" : "本次挑战消耗 1 次免费次数";
    },
  };
}

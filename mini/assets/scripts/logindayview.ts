import { Color, Graphics, Label, Mask, Node, Sprite, type SpriteFrame } from "cc";
import { atlasFrame, loadJson, spriteFrame } from "./cdn";
import { H, W } from "./design";
import {
  buildInventoryDialog, caption, inventoryWindow, loadInventoryArt, loadInventoryLayout, place, sizeOf, touch,
} from "./inventorydialog";
import { buildRewardTip } from "./inventorytips";
import { uiNode } from "./moduleui";
import { spineNode } from "./spine";
import { buildLayout, setRawSprite } from "./ui";
import { chinaMidnightAfter, type LoginDay, type WelfareArt } from "./mailwelfaredata";

const ATLAS = "ui/actioneightlogin/actioneightlogin.json";
const ART = "bg/action/";
const AVAILABLE_EFFECT = "spine/fx/E31336/action";
const SPECIAL_EFFECT = "spine/fx/E31335/action";

interface LoginDayActions {
  close(): void;
  select(day: number): void;
  retry(): void;
  inspectHero(bid: number, source: Node): void;
}
interface LoginDayViewState {
  days: LoginDay[];
  selected: number;
  loading: boolean;
  failed: boolean;
}

const label = (n: Node) => n.getComponent(Label)!;

function dynamicText(n: Node) {
  const l = label(n);
  l.enableWrapText = false;
  l.overflow = Label.Overflow.NONE;
  return l;
}

function countdown(now: number) {
  const seconds = Math.ceil((chinaMidnightAfter(now) - now) / 1000);
  return [Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60, seconds % 60]
    .map(n => String(n).padStart(2, "0")).join(":");
}

function whitebeardPoster(art: Node, background: Node, portrait: SpriteFrame) {
  const width = 576, height = 424;
  const poster = uiNode(art.parent!, "whitebeard_poster", 0, 0, width + 16, height + 16);
  place(poster, 360, 802);
  poster.setSiblingIndex(art.getSiblingIndex());
  const frame = poster.addComponent(Graphics);
  frame.fillColor = new Color(65, 32, 31);
  frame.roundRect(-width / 2 - 8, -height / 2 - 8, width + 16, height + 16, 8);
  frame.fill();
  frame.strokeColor = new Color(212, 156, 81);
  frame.lineWidth = 2;
  frame.roundRect(-width / 2 - 5, -height / 2 - 5, width + 10, height + 10, 5);
  frame.stroke();

  const picture = uiNode(poster, "picture", 0, 0, width, height);
  picture.addComponent(Mask).type = Mask.Type.GRAPHICS_RECT;
  // Keep the original compass artwork aligned across the frame over an opaque backing.
  const backdrop = uiNode(picture, "compass", background.position.x - poster.position.x,
    background.position.y - poster.position.y, sizeOf(background).width, sizeOf(background).height);
  const compass = backdrop.addComponent(Sprite);
  compass.sizeMode = Sprite.SizeMode.CUSTOM;
  compass.spriteFrame = background.getComponent(Sprite)!.spriteFrame;
  const figure = uiNode(picture, "whitebeard", 0, 36, width, height);
  setRawSprite(figure, portrait);
  const scale = (width + 4) / portrait.originalSize.width;
  figure.setScale(scale, scale, 1);
  return poster;
}

export async function buildLoginDayView(parent: Node, actions: LoginDayActions) {
  const root = uiNode(parent, "login_day_welfare", 0, 0, W, H);
  root.active = false;
  try {
    const [window, config, itemTree, portraits, headlines] = await Promise.all([
      inventoryWindow(root, "action/action_eight_login_window", actions.close),
      loadJson<WelfareArt>("tables/mail_welfare_ui.json"),
      loadInventoryLayout("action/action_eight_login_item"),
      Promise.all([1, 2, 3].map(i => spriteFrame(`${ART}action_eight_bg${i}.webp`))),
      Promise.all([1, 2, 3].map(i => spriteFrame(`${ART}txt_cn_action_eight_login_title${i}.webp`))),
    ]);
    window.root.name = "action_eight_login_window";
    const close = window.byName.get("close_btn")!;
    close.setSiblingIndex(close.parent!.children.length - 1);
    sizeOf(close).setContentSize(56, 56); // Keep the original frame and centre, with a larger target on H5.
    touch(uiNode(close, "close_hit_area", 0, 0, 64, 64), actions.close);
    const art = window.byName.get("model_icon")!;
    const poster = whitebeardPoster(art, window.byName.get("bg")!, portraits[1]);
    const headline = window.byName.get("title_2")!, detail = window.byName.get("day_label")!;
    const description = dynamicText(detail), inspect = window.byName.get("btn")!;
    const inspectPosition = inspect.position.clone();
    caption(inspect, "查看详情");
    let stage = 0, viewState: LoginDayViewState | undefined;
    touch(inspect, () => actions.inspectHero(stage === 2 ? 50508 : 70502, root));
    touch(detail, () => { if (viewState?.failed) actions.retry(); });

    const cells = await Promise.all(config.login.map(async (row, i) => {
      const day = i + 1;
      const holder = window.byName.get(`day${day}`)!;
      const { root: cell, byName } = await buildLayout(itemTree, holder, { panelImages: true });
      cell.name = `login_reward_${day}`;
      const base = byName.get("main_container")!;
      if (day === 1) base.name = "get_btn";
      touch(base, () => actions.select(day));
      const title = dynamicText(byName.get("title")!), when = dynamicText(byName.get("title_day")!);
      const whenBg = byName.get("title_bg")!, claimed = byName.get("get")!;
      const [bid] = row.rewards[0];
      const reward = row.special ? atlasFrame(ATLAS, `action_eight_item_${day}.png`) : spriteFrame(`icons/item/${bid}.webp`);
      const effect = (path: string, name: string, offset: number) => spineNode(path, "action", base).then(({ node }) => {
        place(node, sizeOf(base).width / 2, sizeOf(base).height / 2 + offset);
        node.name = name;
        return node;
      });
      const [frame, glow, special] = await Promise.all([
        reward,
        effect(AVAILABLE_EFFECT, "available_effect", 8),
        row.special ? effect(SPECIAL_EFFECT, "special_effect", 0) : null,
      ]);
      const icon = setRawSprite(byName.get("icon")!, frame);
      const scale = row.special ? 1 : .8;
      icon.node.setScale(scale, scale, 1);
      if (special) special.setSiblingIndex(base.children.length - 1);
      glow.setSiblingIndex(base.children.length - 1);
      for (const node of [title.node, whenBg, when.node]) node.setSiblingIndex(base.children.length - 1);
      let status: LoginDay["status"] | undefined;
      return {
        draw(next: LoginDay["status"] | undefined) {
          status = next;
          claimed.active = status === "claimed";
          glow.active = status === "available";
          title.string = glow.active ? "可领取" : row.title;
        },
        clock(reached: number, now: number) {
          const imminent = status === "locked" && day === reached + 1;
          sizeOf(whenBg).setContentSize(imminent ? 81.69 : 61.69, 23);
          when.string = imminent ? countdown(now) : status === "locked" ? `${day - reached}天后` : `第${day}天`;
        },
      };
    }));
    const rewardTip = await buildInventoryDialog(root);
    let reached = 0;

    function draw(state: LoginDayViewState, now: number) {
      viewState = state;
      const first = config.login[state.selected - 1];
      const nextStage = state.selected <= 2 ? 2 : state.selected === 3 ? 1 : 3;
      if (stage !== nextStage) {
        stage = nextStage;
        poster.active = stage === 2;
        art.active = !poster.active;
        if (art.active) {
          setRawSprite(art, portraits[stage - 1]);
          place(art, 353, stage === 3 ? 783 : 774);
        }
        inspect.setPosition(inspectPosition.x - (poster.active ? 45 : 0),
          inspectPosition.y + (poster.active ? 24 : 0), inspectPosition.z);
        setRawSprite(headline, headlines[stage === 1 ? 1 : stage === 2 ? 0 : 2]);
      }
      inspect.active = stage !== 1;
      description.string = state.failed ? "加载失败，点击重试" : state.loading ? "正在加载…" : first?.description ?? "";
      // This title is auto-sized from the original 1-character placeholder.
      if (state.failed) sizeOf(detail).setContentSize(330, description.lineHeight);
      reached = 0;
      cells.forEach((cell, i) => {
        const day = i + 1;
        const status = state.days.find(entry => entry.day === day)?.status;
        if (status && status !== "locked") reached = day;
        cell.draw(status);
      });
      clock(now);
    }

    function clock(now: number) {
      cells.forEach(cell => cell.clock(reached, now));
    }

    async function preview(day: number) {
      const [bid, count] = config.login[day - 1].rewards[0];
      const scope = rewardTip.open(root);
      await scope.push(async parent => buildRewardTip(parent, scope.back, await loadInventoryArt(), bid, count));
    }

    return { root, draw, clock, preview, hide() { rewardTip.close(); root.active = false; } };
  } catch (error) { root.destroy(); throw error; }
}

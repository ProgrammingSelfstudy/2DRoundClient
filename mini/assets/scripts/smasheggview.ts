import { Color, Node, Sprite, type EventTouch } from "cc";
import { atlasFrame, hasFile } from "./cdn";
import {
  COMMON, dungeonEffect, dungeonImage, dungeonLayout, dungeonTap, dungeonText, dungeonWindow,
} from "./dungeonwidgets";
import type { DungeonReward } from "./dungeonrules";
import { atScrollTop, buttonText, h5Loot, h5Reward, labelIn, nodeAt } from "./explorationui";
import { buildGoodsCell, itemName, loadInventoryArt, place, sizeOf, type InventoryArt } from "./inventorydialog";
import { INK, uiImage, uiNode, WHITE } from "./moduleui";
import { practiseList, practiseLoot } from "./practisetowerpage";
import { EGG_LAYOUT, EGG_UI, eggCountdown, type EggArt, type EggState } from "./smasheggdata";

type RecordRow = { name: string; bid: number; count: number };

export async function buildEggEntry(parent: Node, open: () => void) {
  const { root, byName } = await dungeonLayout(parent, "esercise/esercise_item", ["itemBG", "redPoint", "limitMask", "textLimitLev"]);
  root.name = "training_entry_smashegg";
  const at = nodeAt(byName);
  const caption = at("textTimeStart");
  dungeonText(caption, "砸金蛋", 250);
  caption.active = true;
  const egg = await uiImage(at("main_container"), "smashegg_entry_icon", EGG_UI, "actionsmashegg_1002.png", 0, 0);
  place(egg, 515, 122);
  dungeonTap(root, open);
  return root;
}

async function eggRecords(host: Node, art: InventoryArt, personal: boolean, compact = false) {
  const pitch = compact ? 23 : 30, { width, height } = sizeOf(host);
  const empty = labelIn(host, "egg_empty_record", width / 2, height / 2, width - 12, "暂无记录", compact ? 18 : 24, compact ? WHITE : INK);
  const list = await practiseList<RecordRow>(host, pitch, async content => {
    const row = uiNode(content, "egg_record_row", 0, 0, width - 8, pitch);
    sizeOf(row).setAnchorPoint(0, 1);
    const line = labelIn(row, "egg_record_text", (width - 8) / 2, pitch / 2, width - 12, "", compact ? 18 : 23,
      compact ? new Color(254, 255, 213) : new Color(100, 50, 35));
    line.enableWrapText = false;
    sizeOf(line.node).height = pitch;
    line.lineHeight = Math.min(line.lineHeight, pitch);
    return { root: row, draw(data, index) {
      row.name = `egg_record_${index + 1}`;
      atScrollTop(row, 4, index * pitch);
      line.string = `${personal ? "" : `恭喜 ${data.name} `}获得 ${itemName(art.items, data.bid)} ×${data.count}`;
    } };
  });
  return (rows: RecordRow[], reset = true) => {
    const filtered = rows.filter(row => h5Reward(art, row.bid));
    empty.node.active = !filtered.length;
    list.fill(filtered, reset ? 0 : undefined);
  };
}

export async function buildEggRecords(parent: Node, close: () => void) {
  const [{ root, byName }, art] = await Promise.all([
    dungeonWindow(parent, "action/action_dial_record_window", true, close), loadInventoryArt(),
  ]);
  const at = nodeAt(byName);
  dungeonText(at("win_title"), "获奖记录", 280);
  dungeonText(at("myself_title"), "个人记录", 130);
  dungeonText(at("all_title"), "全服记录", 130);
  dungeonTap(at("close_btn"), close);
  const [mine, publicLog] = await Promise.all([eggRecords(at("my_record_list"), art, true), eggRecords(at("all_record_list"), art, false)]);
  return { root, draw(own: RecordRow[], all: RecordRow[]) { mine(own); publicLog(all); } };
}

export async function buildEggBoard(parent: Node, art: EggArt, now: () => number, actions: {
  close(): void; buy(): void; refresh(): void; smash(position?: number): void;
  rules(button: Node, event: EventTouch): void; records(): void; preview(reward: DungeonReward): void;
}) {
  const [{ root, byName }, items, eggs] = await Promise.all([
    dungeonWindow(parent, EGG_LAYOUT, true), loadInventoryArt(),
    Promise.all([1, 2, 3, 4].map(index => atlasFrame(EGG_UI, `actionsmashegg_100${index}.png`))),
  ]);
  const at = nodeAt(byName), body = at("main_container"), bar = at("progress").getComponent(Sprite)!;
  await dungeonImage(at("image_bg"), "bg/action/txt_cn_action_smash_egg.webp");
  const back = await uiImage(body, "smashegg_close", COMMON, "txt_cn_common_1107.png", 0, 0, 75, 66);
  place(back, 84, -51);
  dungeonTap(back, actions.close);
  dungeonTap(at("add_item_btn"), actions.buy);
  dungeonTap(at("btn_rule"), event => actions.rules(at("btn_rule"), event));
  dungeonTap(at("refresh_btn"), actions.refresh);
  dungeonTap(at("smash_all_btn"), () => actions.smash());
  dungeonTap(at("record_more"), actions.records);
  dungeonTap(at("record_list"), actions.records);
  dungeonText(at("title_award"), "极品奖励展示:", 187);
  dungeonText(at("title_luck"), "幸运值:", 81);
  dungeonText(at("title_record"), "全服记录", 234);
  dungeonText(at("time_title"), "剩余时间:", 102);
  buttonText(at("refresh_btn"), "刷新");
  buttonText(at("smash_all_btn"), "全部砸开");
  labelIn(body, "smashegg_single_cost", 360, 245, 300, "每次砸蛋消耗小金锤 ×1", 21, WHITE);
  const refreshCost = labelIn(body, "smashegg_refresh_cost", 163, 146, 306, "", 20, WHITE);
  const allCost = labelIn(body, "smashegg_all_cost", 564, 146, 280, "", 20, WHITE);
  const [showAward, recordList] = await Promise.all([
    practiseLoot(at("award_list"), art.awards.length, .7, actions.preview, false, 7), eggRecords(at("record_list"), items, false, true),
  ]);
  showAward(h5Loot(items, art.awards));
  const holders = await Promise.all(Array.from({ length: art.const.egg_num }, async (_, index) => {
    const root = uiNode(at(`pos_node_${index + 1}`), `smashegg_slot_${index + 1}`, 62, -7, 124, 150);
    sizeOf(root).setAnchorPoint(.5, 0);
    const sprite = uiNode(root, "egg_sprite", 0, 0, 121, 144).addComponent(Sprite);
    sizeOf(sprite.node).setAnchorPoint(.5, 0);
    place(sprite.node, 62, 0);
    sprite.sizeMode = Sprite.SizeMode.RAW;
    const reward = await buildGoodsCell(root, items, .7);
    reward.move(62, 100);
    reward.root.active = false;
    let revealed: DungeonReward | undefined;
    dungeonTap(reward.root, () => { if (revealed) actions.preview(revealed); });
    dungeonTap(root, () => actions.smash(index + 1));
    return { root, sprite, drawReward(item?: DungeonReward) {
      revealed = item;
      reward.root.active = !!item;
      if (item) reward.show({ base_id: item[0], quantity: item[1], bind: 1 }, { count: true });
    } };
  }));
  let ends = 0;
  const tick = () => {
    if (root.activeInHierarchy) dungeonText(at("refresh_time"), eggCountdown(ends - now()), 126);
  };
  const time = setInterval(tick, 1000);
  root.once(Node.EventType.NODE_DESTROYED, () => clearInterval(time));
  return {
    root, tick, records: recordList,
    hammers(count: number) { dungeonText(at("item_num_txt"), count, 67); },
    draw(state: EggState) {
      ends = state.ends;
      tick();
      bar.fillRange = Math.min(1, Math.max(0, state.lucky / art.const.lucky_max));
      dungeonText(at("progress_value"), `${state.lucky}/${art.const.lucky_max}`, 78);
      const left = state.slots.filter(slot => !slot.opened).length;
      refreshCost.string = state.free ? `免费次数：${state.free}` : `${art.const.refresh_gold.toLocaleString("zh-CN")} 钻石`;
      allCost.string = `消耗小金锤 ×${left}`;
      holders.forEach(({ root, sprite, drawReward }, index) => {
        const slot = state.slots.find(row => row.pos === index + 1);
        root.active = !!slot;
        if (!slot) return;
        sprite.spriteFrame = eggs[Number(slot.best) + (slot.opened ? 2 : 0)];
        const item = slot.opened && slot.reward && h5Reward(items, slot.reward[0]) ? slot.reward : undefined;
        drawReward(item);
      });
    },
    async impact(positions: number[], current: () => boolean) {
      if (!art.effect || !hasFile(`spine/fx/${art.effect}/action.json`)) return;
      await Promise.all(positions.map(async pos => {
        const host = holders[pos - 1]?.root;
        if (!host || !current()) return;
        const effect = await dungeonEffect(host, art.effect!, "action", 67, 65).catch(() => undefined);
        if (!effect) return;
        if (!current()) { effect.node.destroy(); return; }
        await new Promise<void>(resolve => {
          let done = false;
          const finish = () => {
            if (done) return;
            done = true;
            clearTimeout(timer);
            effect.node.destroy();
            resolve();
          };
          const timer = setTimeout(finish, 900);
          if (effect.setCompleteListener) effect.setCompleteListener(finish);
          else finish();
        });
      }));
    },
  };
}

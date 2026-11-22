import assert from "node:assert/strict";
import { test } from "node:test";
import { cocosFixture, findActive } from "./fixtures/cocos.mjs";
import type { BagStorage, Slot } from "../../mini/assets/scripts/inventorymodel.ts";

const options = {
  engineDir: process.env.COCOS_JS_DIR,
  typescriptPath: process.env.COCOS_TYPESCRIPT,
  releaseDir: process.env.BACKPACK_RELEASE,
};

test("backpack tabs align the original five-column grid to the paper and mask", {
  skip: !options.releaseDir && "requires the Cocos 3.8.8 bundle, TypeScript, and dev54 backpack release",
}, async () => {
  assert.ok(options.engineDir && options.typescriptPath, "Set COCOS_JS_DIR and COCOS_TYPESCRIPT");
  const { cc, canvas, load, tapCenter, swipe, wheel, settle } = await cocosFixture(options);
  const { buildBackpackPage } = load("backpackpage");
  const { atlasFrame, spriteFrame } = load("cdn");
  const opened: [number, number, BagStorage][] = [];
  const page = await buildBackpackPage(canvas, {
    openItem(_source, slot: Slot, storage: BagStorage) { opened.push([slot.base_id, slot.quantity, storage]); },
    quickSell() {},
    async readShards() {
      return new Map([29901, 10428].map(bid => [bid, { cost: [{ bid, num: 50 }] }]));
    },
  });
  const slot = (base_id: number, quantity: number, id = base_id): Slot => ({ base_id, quantity, id });
  const bag = [slot(99955, 1), slot(29901, 51), slot(10428, 50), slot(10034, 1), slot(29440, 1)];
  const equips = [slot(40101, 2), slot(1010001, 2)];
  page.setItems(bag, equips);
  page.show(true);
  await settle();

  function active(root, name: string) {
    const node = findActive(root, name);
    assert.ok(node, `Expected visible node ${name}`);
    return node;
  }
  function bounds(node) {
    const ut = node.getComponent(cc.UITransform);
    const x = -ut.width * ut.anchorX, y = -ut.height * ut.anchorY;
    const lower = ut.convertToWorldSpaceAR(new cc.Vec3(x, y));
    const upper = ut.convertToWorldSpaceAR(new cc.Vec3(x + ut.width, y + ut.height));
    return { left: lower.x, bottom: lower.y, right: upper.x, top: upper.y };
  }
  const viewport = active(page.root, "item_scrollview");
  const paper = bounds(active(page.root, "Image_1"));
  const clip = active(viewport, "scroll_clip");
  const content = active(clip, "content");
  const view = bounds(viewport);
  const holder = bounds(viewport.parent);
  const mask = clip.getComponent(cc.Mask);
  assert.equal(mask.type, cc.Mask.Type.GRAPHICS_RECT);
  assert.deepEqual(bounds(clip), view);
  assert.deepEqual([view.left - holder.left, view.bottom - holder.bottom, view.right - view.left, view.top - view.bottom],
    [54, 85, 620, 600]);
  assert.ok(view.left >= paper.left && view.right <= paper.right && view.bottom >= paper.bottom && view.top <= paper.top);
  assert.equal(mask.isHit(new cc.Vec2(view.left - 1, view.top - 1)), false);

  function checkGrid(pitch: number) {
    const cells = content.children.map(bounds).sort((a, b) => b.top - a.top || a.left - b.left);
    assert.equal(cells.length, 30);
    cells.forEach((cell, index) => {
      const left = view.left + index % 5 * 123;
      const top = view.top - Math.floor(index / 5) * pitch;
      assert.deepEqual(cell, { left, bottom: top - 119, right: left + 119, top }, `world bounds of grid cell ${index + 1}`);
      assert.ok(cell.left >= view.left && cell.right <= view.right);
      // Lower rows can extend below the viewport. Every visible part must fit across the mask, including the first column.
      if (cell.top > view.bottom) {
        assert.ok(mask.isHit(new cc.Vec2(cell.left, cell.top)));
        assert.ok(mask.isHit(new cc.Vec2(cell.right, Math.max(cell.bottom, view.bottom))));
      }
    });
  }
  async function checkItem(bid: number, icon: number, text?: string, label = "num") {
    const cell = active(content, `goods_${bid}`);
    assert.equal(active(cell, "icon").getComponent(cc.Sprite).spriteFrame, await spriteFrame(`icons/item/${icon}.webp`));
    if (text) {
      assert.equal(active(cell, label).getComponent(cc.Label).string, text);
      if (label === "num") assert.ok(active(cell, "num_bg"));
    }
    return cell;
  }
  async function tab(sub: number, pitch: number) {
    tapCenter(active(page.root, `tab_btn_${sub}`));
    await settle();
    checkGrid(pitch);
  }

  checkGrid(129);
  const gift = await checkItem(99955, 34013, "1");
  await checkItem(10034, 10034, "1");
  tapCenter(gift);
  assert.deepEqual(opened, [[99955, 1, 1]]);

  await tab(1, 129);
  tapCenter(await checkItem(40101, 40101, "2"));
  assert.deepEqual(opened.at(-1), [40101, 2, 3]);
  await tab(3, 149);
  await checkItem(29901, 29901, "51/50", "progress");
  await checkItem(10428, 10429, "50/50", "progress");
  tapCenter(await checkItem(29440, 29930));
  assert.deepEqual(opened.at(-1), [29440, 1, 1]);

  const shards = Array.from({ length: 30 }, (_, i) => slot(10428, 50, 200_000 + i));
  page.setItems(shards.concat(slot(29901, 51)), equips);
  await settle();
  wheel(viewport, -2000);
  await settle();
  const lastShard = await checkItem(29901, 29901, "51/50", "progress");
  const progress = bounds(active(lastShard, "progress_bg"));
  assert.equal(bounds(lastShard).bottom, view.bottom + 30);
  assert.ok(mask.isHit(new cc.Vec2(progress.left, progress.bottom)));

  page.setItems(bag.concat(slot(10421, 3), slot(100101, 4), slot(11020, 7)), equips);
  await tab(4, 129);
  await checkItem(10421, 10421, "3");
  await tab(6, 129);
  await checkItem(100101, 100101, "4");
  await tab(5, 129);
  await checkItem(1010001, 1010001, "2");
  await tab(2, 129);
  const missing = active(content, "goods_11020");
  const empty = await atlasFrame("ui/common/common.json", "common_1005.png");
  assert.equal(active(missing, "icon").getComponent(cc.Sprite).spriteFrame, null);
  assert.deepEqual(active(missing, "background").getComponent(cc.Sprite).spriteFrame.rect, empty.rect);
  assert.equal(active(missing, "num").getComponent(cc.Label).string, "7");

  const stacks = Array.from({ length: 40 }, (_, i) => slot(10034, 2, 100_000 + i));
  page.setItems(bag.concat(stacks, slot(10003, 3)), equips);
  const top = content.position.y;
  wheel(viewport, -2000);
  await settle();
  assert.equal(content.position.y - top, 551);
  const last = await checkItem(10003, 10003, "3");
  assert.equal(bounds(last).bottom, view.bottom);
  tapCenter(last);
  assert.deepEqual(opened.at(-1), [10003, 3, 1]);
  swipe(viewport, 0, -2000);
  assert.equal(content.position.y, top);
  checkGrid(129);
  await settle();
  await checkItem(99955, 34013, "1");
});

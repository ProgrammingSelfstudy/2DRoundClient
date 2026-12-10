import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import type { ItemTable } from "../../mini/assets/scripts/inventorymodel.ts";
import { cocosFixture, findActive } from "./fixtures/cocos.mjs";

const options = {
  engineDir: process.env.COCOS_JS_DIR,
  typescriptPath: process.env.COCOS_TYPESCRIPT,
  releaseDir: process.env.ITEM_ICONS_RELEASE,
};

const docs = readFileSync(new URL("../../docs/ITEM_ICONS.md", import.meta.url), "utf8");
const section = (title: string) => docs.split(`\n## ${title}\n`)[1].split("\n## ")[0];
const rows = (title: string) => Array.from(
  section(title).matchAll(/^\| (\d+) \| ([^|]+) \| `(\d+\.webp)` \| ([^|]+) \|/gm),
  ([, id, name, filename, detail]) => ({ id: Number(id), name, filename, detail }),
);

test("the release resolves original photo icons and keeps exactly the documented empty slots", {
  skip: !options.releaseDir && "requires the dev54 item icon overlay release (ITEM_ICONS_RELEASE)",
}, async () => {
  assert.ok(options.engineDir && options.typescriptPath, "Set COCOS_JS_DIR and COCOS_TYPESCRIPT");
  const { cc, canvas, load, settle } = await cocosFixture(options);
  const { buildGoodsCell, itemIcon, loadInventoryArt } = load("inventorydialog");
  const { hasFile, spriteFrame } = load("cdn");
  const art = await loadInventoryArt();
  const items: ItemTable = art.items;
  const { version, files } = JSON.parse(readFileSync(join(options.releaseDir!, "manifest.web.json"), "utf8"));
  assert.ok(version, "the fixture has a published resource version");

  const recovered = rows("Recovered");
  assert.deepEqual(recovered.map(({ id }) => id), [100401, 100402, 100403, 100404, 100405]);
  for (const { id, name, filename, detail } of recovered) {
    const path = itemIcon(items, id);
    assert.equal(items[id][0], name);
    assert.equal(path, `icons/item/${filename}`);
    assert.ok(hasFile(path), path);
    const { src, hash, ext, bytes, w: width, h: height, thumbnail } = files[path];
    assert.equal(src, `resource/homepet_item/${id}.jpg`);
    assert.equal(detail, `\`${src}\``);
    assert.deepEqual([ext, width, height, thumbnail], ["webp", 105, 105, true]);
    const blob = readFileSync(join(options.releaseDir!, "f", hash.slice(0, 2), `${hash}.${ext}`));
    assert.equal(blob.length, bytes);
    assert.equal(createHash("sha256").update(blob).digest("hex").slice(0, hash.length), hash);
  }

  const missing = Object.entries(items).flatMap(([bid, [name, icon]]) => {
    const id = Number(bid), logical = itemIcon(items, id);
    return icon && !hasFile(logical) ? [{ id, name, filename: logical.split("/").at(-1) }] : [];
  });
  assert.deepEqual(missing, rows("Still missing").map(({ id, name, filename }) => ({ id, name, filename })));
  const noIcon = section("No icon specified").match(/```text\n([\d\s]+)```/)![1].trim().split(/\s+/).map(Number);
  assert.deepEqual(Object.keys(items).filter(bid => !items[bid][1]).map(Number), noIcon);
  assert.ok(!hasFile("icons/item/0.webp"));

  const cell = await buildGoodsCell(canvas, art);
  const icon = findActive(cell.root, "icon").getComponent(cc.Sprite);
  cell.show({ base_id: 100405, quantity: 1 });
  const photo = await spriteFrame("icons/item/100405.webp");
  await settle();
  assert.equal(icon.spriteFrame, photo);
  assert.equal(cell.frame.spriteFrame, art.frames[3]);
  cell.show({ base_id: 26915, quantity: 1 });
  assert.equal(icon.spriteFrame, null);
  assert.equal(cell.frame.spriteFrame, art.frames[0]);
});

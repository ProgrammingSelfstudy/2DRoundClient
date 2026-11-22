import { test } from "node:test";
import assert from "node:assert/strict";
import { fillPicker, pickerIds, pickerResult, starPreview, type GrowthViewData } from "../../mini/assets/scripts/herogrowthview.ts";

const stars: GrowthViewData["stars"] = {
  "30501_5": [[], [[1, 203001], [2, 203101], [3, 203201]], true],
  "30501_6": [[["等级上限:", "100", "145"], ["所有技能:", "1级", "2级"], ["攻/血成长提升40%/50%"]],
    [[1, 203001], [2, 203102], [3, 203202]], true],
  "30501_7": [[["等级上限:", "145", "165"], ["技能等级:", "2级", "3级"], ["攻击成长提升"], ["额外描述"]],
    [[1, 203002], [4, 203401], [3, 203203], [2, 203103]], true],
  "30501_8": [[["等级上限:", "165", "185"]], [[1, 203003], [2, 203103], [3, 203203]], true],
  "30501_10": [[], [[2, 203104]], false],
  "30501_11": [[], [[2, 203105]], false],
  "30501_12": [[["等级上限:", "300", "310"]], [[2, 203106]], false],
};

test("the star tab keeps the next star's original comparisons and text-only rows", () => {
  const preview = starPreview(stars, 30501, 5, true);
  assert.deepEqual(preview.rows, stars["30501_6"][0]);
  assert.equal(preview.rowX, 340);
  assert.deepEqual(preview.skills, []);
  const next = starPreview(stars, 30501, 6, true);
  assert.deepEqual(next.rows, stars["30501_7"][0].slice(0, 3));
  assert.deepEqual(next.rows[2], ["攻击成长提升"]);
  assert.equal(next.rowX, 485);
});

test("the skill preview compares the first changed matching non-attack slot and shows a single skill at cap", () => {
  assert.deepEqual(starPreview(stars, 30501, 6, true).skills, [203202, 203203]);
  assert.deepEqual(starPreview(stars, 30501, 7, true).skills, []);
  assert.deepEqual(starPreview(stars, 30501, 8, false), { rows: [], skills: [203103], rowX: 485 });
  assert.deepEqual(starPreview(stars, 30501, 8, true), { rows: [], skills: [], rowX: 485 });
  assert.deepEqual(starPreview(stars, 30501, 10, true).skills, [203104, 203105]);
  assert.deepEqual(starPreview(stars, 30501, 11, true), { rows: stars["30501_12"][0], skills: [], rowX: 340 });
});

test("one-key selection fills only the remaining positions and does not alter the caller's draft", () => {
  const choices = [{ id: -1 }, { id: -2 }, { id: 11, locked: true }, { id: 21 }, { id: 22 }, { id: 23 }];
  const initial = pickerIds({ heroes: [21], souls: 1 });
  assert.deepEqual([...initial], [21, -1]);
  const filled = fillPicker(initial, choices, 4);
  assert.deepEqual(pickerResult(filled), { heroes: [21, 22], souls: 2 });
  assert.deepEqual(pickerResult(initial), { heroes: [21], souls: 1 });
  assert.deepEqual(pickerResult(fillPicker(new Set(), [{ id: 11, locked: true }], 1)), { heroes: [], souls: 0 });
});

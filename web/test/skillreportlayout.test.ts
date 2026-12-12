import { test } from "node:test";
import assert from "node:assert/strict";
import { cocosFixture } from "./fixtures/cocos.mjs";

const releaseDir = process.env.BATTLE_RELEASE, engineDir = process.env.COCOS_JS_DIR, typescriptPath = process.env.COCOS_TYPESCRIPT;

test("skill results have one report button, independent team input, and full hit positions in details", {
  skip: releaseDir && engineDir && typescriptPath ? false : "requires the local battle release and Creator",
}, async () => {
  const { cc, canvas, load, tapCenter, settle } = await cocosFixture({ releaseDir, engineDir, typescriptPath });
  for (const palette of [false, true]) {
    const parent = new cc.Node("preview");
    parent.layer = canvas.layer;
    canvas.addChild(parent);
    let teamOpened = 0;
    const hitPositions = [10, 11, 12, 13, 14, 15];
    const statistics = { hitPositions, totalDamage: 120399, totalHpLoss: 32730, damagedTargets: 6,
      totalHealing: 0, livingOpponents: 6, rows: [] };
    const replay = { name: "丛云切 · 六人测试", actions: { skill_plays: [] }, passives: [], statistics };
    const details = load("skillreport").buildSkillDamagePanel(parent, (open: boolean) => trainer.show(!open));
    const trainer = load("skilltrainer").skillTrainer(parent, [{ id: 1, name: replay.name }], 1,
      { estimate: async () => replay, reset: async () => details.hide(),
        cast: async () => { details.show(statistics); return {}; }, openTeam: () => { teamOpened++; }, openReport: details.open }, palette);
    const header = parent.getChildByName("skill_training").getChildByName("training_header");
    const read = (node, key) => node.getChildByName(key).getComponent(cc.Label).string;
    await trainer.cast(1);
    await settle();
    assert.equal(parent.getChildByName("skill_damage_stats"), null);
    assert.equal(read(header, "battle_status"), "命中对方 6 人");
    assert.equal(read(header, "damage_total"), "伤害 120,399");
    assert.equal(read(header, "hp_loss"), "扣血 32,730");
    assert.equal(read(header.getChildByName("report"), "label"), "伤害统计");
    tapCenter(header.getChildByName("team"));
    assert.equal(teamOpened, 1);
    tapCenter(header.getChildByName("report"));
    const overlay = parent.getChildByName("skill_damage_details");
    assert.equal(overlay.activeInHierarchy, true);
    const report = overlay.getChildByName("report");
    assert.equal(read(report, "hit_positions"), "命中号位  10、11、12、13、14、15");
    tapCenter(report.getChildByName("close"));
    assert.equal(overlay.active, false);
    assert.equal(teamOpened, 1);
    statistics.hitPositions = [];
    statistics.damagedTargets = statistics.totalDamage = statistics.totalHpLoss = 0;
    await trainer.cast(1);
    assert.equal(read(header, "battle_status"), "命中对方 0 人");
    assert.equal(read(header, "damage_total"), "伤害 0");
    assert.equal(read(header, "hp_loss"), "扣血 0");
    statistics.livingOpponents = 0;
    await trainer.cast(1);
    assert.equal(read(header, "battle_status"), "敌方已全部阵亡");
    parent.destroy();
    await settle();
  }
});

test("Asura's passive tooltip preserves the documented cooldown and separate first-round timing", {
  skip: releaseDir && engineDir && typescriptPath ? false : "requires the local battle release and Creator",
}, async () => {
  const { cc, canvas, load } = await cocosFixture({ releaseDir, engineDir, typescriptPath });
  const tip = await load("heroskilltip").buildHeroSkillTip(canvas);
  const show = (id: number, description: string, first: number) => {
    tip.open(id, { k: { [id]: ["技能", description, "", 1, ""] },
      t: { [id]: { description, level: 1, cd: 1, first, buffs: [] } } }, false);
    const lines = tip.root.getComponentsInChildren(cc.RichText);
    return lines.find(line => line.node.name === "cooldown" && line.node.activeInHierarchy)?.string.replace(/<[^>]+>/g, "") ?? "";
  };
  assert.equal(show(541401, "该技能冷却4回合", 0), "");
  assert.equal(show(541405, "该技能冷却<color=#14ff32>4</color>回合", 2), "第2回合释放");
  assert.equal(show(541401, "阿修罗形态持续2回合", 0), "冷却1回合");
  assert.equal(show(541201, "另一个被动", 1), "冷却1回合，第1回合释放");
});

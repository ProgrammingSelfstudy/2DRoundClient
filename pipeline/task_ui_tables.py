"""Original task/achievement/trial and campaign-reward display data for the H5 UI.

The first campaign reward follows the existing server's capture-verified payout
(drama_milestones.go), rather than the unused billion-currency test configuration.
"""
import json
import re
from pathlib import Path


def pairs(source):
    return [[int(a), int(b)] for a, b in re.findall(r"\{\s*(\d+),\s*(\d+),?\s*\}", source)]


def rows(source, block):
    source = source.split(block + " = {", 1)[1].split("\n}", 1)[0]
    return [(m.group(1), m.group(2)) for m in re.finditer(r"\n\t\[(\d+)\] = \{\n(.*?)\n\t\},?", source, re.S)]


def field(source, name, default=""):
    m = re.search(r"\t" + name + r' = ("(?:\\.|[^"\\])*"|-?\d+)', source)
    return json.loads(m.group(1)) if m else default


def task_rows(source, block):
    out = {}
    for ident, body in rows(source, block):
        reward = body.split("commit_rewards = {", 1)[1] if "commit_rewards = {" in body else ""
        out[ident] = {k: field(body, k, 0 if k in ("lev", "hide", "type", "target", "target_val") else "")
                      for k in ("name", "desc", "lev", "hide", "type", "cli_label", "target", "target_val")}
        out[ident]["rewards"] = pairs(reward)
    return out


def tables(lua_root):
    root = Path(lua_root)
    read = lambda name: (root / name).read_text(encoding="utf-8")
    quest = task_rows(read("quest_data.lua"), "Config.QuestData.data_get")
    feats = task_rows(read("feat_data.lua"), "Config.FeatData.data_get")
    exp_source = read("room_feat_data.lua")
    trials = task_rows(exp_source, "Config.RoomFeatData.data_exp_info")
    activity = read("activity_data.lua").split("Config.ActivityData.data_get = {", 1)[1].split("\n}", 1)[0]
    boxes = [{"activity": field(b, "activity"), "rewards": pairs(b.split("rewards = {", 1)[1])}
             for b in re.findall(r"\n\t\{\n(.*?)\n\t\},?", activity, re.S)]
    effect = read("effect_data.lua").split("data_effect_info = {", 1)[1].split("\n}", 1)[0]
    effects = re.findall(r'\t(?:"([^"]+)"|nil),', effect)
    for b, ident in zip(boxes, (109, 108, 108, 110)):
        b["model"] = effects[ident - 1]
    dungeon = read("dungeon_data.lua")
    floor_rows = dungeon.split("data_drama_dungeon_info_table = {", 1)[1].split("\n}", 1)[0]
    floors = {}
    for ident, row in re.findall(r'\[(\d+)\] = "(.*)",', floor_rows):
        decoded = row.replace('\\"', '"')
        decoded = re.sub(r",\s*}", "}", decoded).replace("{", "[").replace("}", "]")
        floors[ident] = json.loads(decoded)[19]
    milestones = {}
    block = dungeon.split("Config.DungeonData.data_drama_reward = {", 1)[1].split("\n}", 1)[0]
    for body in re.findall(r"\n\t\{\n(.*?)\n\t\},?", block, re.S):
        ident, limit = field(body, "id"), field(body, "limit_id")
        milestones[str(ident)] = {"limit": limit, "floor": floors[str(limit)], "items": pairs(body.split("items = {", 1)[1])}
    milestones["1"]["items"] = [[5, 200000000]]
    assert len(quest) == 12 and len(feats) == 199 and len(trials) == 116 and len(boxes) == 4
    assert len(milestones) == 75 and all(m["items"] for m in milestones.values())
    return {
        "tables/task_ui.json": {"quests": quest, "feats": feats, "trials": trials, "boxes": boxes,
                                "expOpen": field(exp_source.split("experience_open_limit = {", 1)[1], "val")},
        "tables/milestone_ui.json": {"rewards": milestones, "floors": floors},
    }


if __name__ == "__main__":
    import sys
    print(json.dumps(tables(sys.argv[1]), ensure_ascii=False))

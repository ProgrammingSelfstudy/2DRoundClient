#!/usr/bin/env python3
"""Export the original training menu, material dungeons and hero expedition.

Usage: build_dungeons_ui.py ORIGINAL_ROOT BASE_RELEASE FRAGMENT
Requires Pillow and LuaJIT for the restored unit-data accessors.
"""
import re
import subprocess
import sys
from pathlib import Path

sys.dont_write_bytecode = True
sys.path.insert(0, str(Path(__file__).parent))
from build_campaign_ui import build
from build_formation_ui import formation_inputs
from items_table import table as item_table
from lua_ui_data import table


LUA_UNITS = r'''
Config = {}
function TI18N(s) return s end
for _, file in ipairs({"unit_data1", "unit_data2", "unit_data3", "unit_data", "dungeon_stone_data"}) do
  dofile(arg[1] .. "/" .. file .. ".lua")
end
local seen = {}
for _, kind in pairs(Config.DungeonStoneData.data_award_list) do
  for _, stage in pairs(kind) do
    local group = Config.UnitData.data_unit(stage.unit_id)
    for i = 1, 5 do
      local id = group["monster" .. i]
      if id and id > 0 and not seen[id] then
        seen[id] = true
        local unit = Config.UnitData.data_unit(id)
        print(id, unit.body_id, unit.model_size or 1000)
      end
    end
  end
end
'''


def inputs(lua):
    stone = lua / "dungeon_stone_data.lua"
    expedition = lua / "expedition_data.lua"
    entries = table(lua / "dailyplay_data.lua", "Config.DailyplayData.data_exerciseactivity")
    rules = table(stone, "Config.DungeonStoneData.data_const")
    tabs = table(stone, "Config.DungeonStoneData.data_type_open")
    awards = table(stone, "Config.DungeonStoneData.data_award_list")
    buys = table(stone, "Config.DungeonStoneData.data_buy")
    modes = table(expedition, "Config.ExpeditionData.data_sign_reward")
    points = table(expedition, "Config.ExpeditionData.data_sign_info")
    exp_rules = table(expedition, "Config.ExpeditionData.data_const")
    maps = table(lua / "battle_bg_data.lua", "Config.BattleBgData.data_info")
    colors = {key: [int(channel) for channel in rgba.split(",")]
              for key, rgba in re.findall(r"\[(\d+)\] = cc\.c4b\(([\d, ]+)\)", (lua / "color_data.lua").read_text())}
    output = subprocess.run(["luajit", "-", str(lua)], input=LUA_UNITS, capture_output=True, check=True, text=True)
    units = {unit: [model, int(scale)] for unit, model, scale in (line.split("\t") for line in output.stdout.splitlines())}

    kinds = []
    for kind in rules["dungeon_type"]["val"]:
        tab = tabs[str(kind)]
        stages = sorted(awards[str(kind)].values(), key=lambda row: row["id"])
        kinds.append({
            "id": kind, "name": tab["name"], "level": tab["activate"][0][1],
            "buys": [[row["vip"], row["cost"]] for row in buys[kind - 1]],
            "stages": [{
                "id": row["id"], "level": row["lev_limit"], "previous": row["pre_id"],
                "power": row["power"], "name": row["title_name"], "ribbon": row["pis_str"],
                "color": colors[str(253 + row["difficulty"])], "rewards": row["show_items"],
                "first": row["first_items"],
            } for row in stages],
        })
    art = {
        "entries": [{
            "id": row["id"], "name": row["name"], "target": row["goto_id"], "desc": row["desc"],
            "level": row["activate"][0][1], "lock": row["lock_desc"], "image": row["pic_name"],
            "items": row["val"][0],
        } for row in entries],
        "stone": kinds, "free": rules["free_num"]["val"], "stoneRule": rules["desc_rule"]["desc"],
        "stoneMap": maps["14"]["bid"], "expeditionMap": maps["21"]["bid"], "units": dict(sorted(units.items())),
        "points": [{"id": row["id"], "floor": row["floor"], "pos": row["pos"][0]} for row in points],
        "modes": [{"id": row["id"], "image": row["desc"], "power": row["power"], "items": row["items"]} for row in modes],
        "expeditionRule": exp_rules["game_rule"]["desc"], "hireLimit": exp_rules["num_employees"]["val"],
    }
    formation_layouts, formation_art, _, tables = formation_inputs(lua)
    tables["tables/dungeons_ui.json"] = art
    layouts = [
        "esercise/esercise_window.csb", "esercise/esercise_item.csb",
        "stonedungeon/stone_dungeon_window.csb", "stonedungeon/stone_dungeon_tab.csb", "stonedungeon/stone_dungeon_item.csb",
        "heroexpedit/hero_expedit_window.csb", "heroexpedit/level_message.csb", "heroexpedit/browse_reward_panel.csb",
        "heroexpedit/mode_choose.csb", "heroexpedit/mode_choose_item.csb",
        "heroexpedit/empoly_panel.csb", "heroexpedit/empoly_panel_item.csb",
        "battle/battle_result_view.csb", "battle/battle_result_showinfo.csb",
    ] + formation_layouts
    resources = [
        "resource/bigbg/bigbg_63.jpg", "resource/activity/activity.plist", "resource/activity/activity_big/activity_top.png",
        "resource/heroexpedit/heroexpedit.plist", "resource/bigbg/heroexpedit/heroexpedit_bg.jpg",
        "resource/bigbg/bigbg_97.png", "resource/bigbg/bigbg_98.png",
    ] + formation_art
    resources += [f"resource/activity/activity_big/{row['pic_name']}.png" for row in entries]
    for kind in kinds:
        resources.extend([f"resource/activity/activity_tab/activity_tab_{kind['id']}.png",
                          f"resource/activity/activity_big/txt_cn_activity_banner_{kind['id']}.png"])
    resources += [f"resource/heroexpedit/banner/{row['desc']}.png" for row in modes]
    resources += [f"resource/bigbg/battle_bg/{map_id}/b_bg.jpg" for map_id in (art["stoneMap"], art["expeditionMap"])]
    items = item_table(str(lua))
    reward_ids = {3, 29905}
    reward_ids.update(bid for row in entries for bid in row["val"][0] if bid != 29904)
    reward_ids.update(bid for row in modes for bid, _ in row["items"])
    reward_ids.update(bid for kind in kinds for stage in kind["stages"] for bid, _ in stage["rewards"] + stage["first"]
                      if bid not in (29903, 29904))
    resources += [f"resource/item/{items[str(bid)][1]}.png" for bid in sorted(reward_ids)]
    models = [(name, "action") for name in ("E51087", "E51300", "E51301", "E51020", "E20997")]
    models += [(model, None) for model in sorted({model for model, _ in units.values()})]
    return layouts, resources, models, tables


if __name__ == "__main__":
    build(*(Path(arg).resolve() for arg in sys.argv[1:4]), inputs=inputs, group="dungeons-ui", layout_styles=True)

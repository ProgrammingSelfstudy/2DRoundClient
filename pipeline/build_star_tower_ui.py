#!/usr/bin/env python3
"""Recover the H5 sea prison layout, sprites and tables into a release overlay.

Usage: build_star_tower_ui.py ORIGINAL_ROOT BASE_RELEASE FRAGMENT
Requires LuaJIT for the restored unit-data accessors.
"""

import subprocess
import sys
from pathlib import Path

from build_campaign_ui import build
from lua_ui_data import table


LUA_MODELS = r'''
Config = {}
function TI18N(s) return s end
for _, file in ipairs({"unit_data1", "unit_data2", "unit_data3", "unit_data", "star_tower_data", "battle_act_data"}) do
  dofile(arg[1] .. "/" .. file .. ".lua")
end
local seen = {}
for _, floor in ipairs(Config.StarTowerData.data_tower_base) do
  local group = Config.UnitData.data_unit(floor.unit_id)
  local scale = Config.BattleActData.data_get_model_show_scale[group.body_id] or 1000
  local first = Config.UnitData.data_unit(group.monster1)
  print("floor", floor.lev, group.body_id, scale, first and first.head_icon or 0)
  for i = 1, 5 do
    local id = group["monster" .. i]
    if id and id > 0 and not seen[id] then
      seen[id] = true
      local unit = Config.UnitData.data_unit(id)
      print("unit", id, unit.body_id, unit.model_size or 0, unit.head_icon or "0", unit.star or 0)
    end
  end
end
'''


def ordered(rows):
    if isinstance(rows, dict):
        return [rows[key] for key in sorted(rows, key=int)]
    return rows


def tower_inputs(lua):
    data = lua / "star_tower_data.lua"
    constants = table(data, "Config.StarTowerData.data_tower_const")
    floor_rows = ordered(table(data, "Config.StarTowerData.data_tower_base"))
    milestone_rows = ordered(table(data, "Config.StarTowerData.data_get_floor_award"))
    buy_rows = ordered(table(data, "Config.StarTowerData.data_tower_buy"))
    vip_rows = ordered(table(data, "Config.StarTowerData.data_tower_vip"))
    map_id = table(lua / "battle_bg_data.lua", "Config.BattleBgData.data_info")["7"]["bid"]
    models = subprocess.run(["luajit", "-", str(lua)], input=LUA_MODELS, text=True, check=True, capture_output=True)
    previews, units, heads = {}, {}, {}
    for line in models.stdout.splitlines():
        kind, key, body, scale, *head = line.split('\t')
        if kind == "floor":
            previews[int(key)] = [body, int(scale), head[0]]
        else:
            units[key] = [body, int(scale) or 1000]
            heads[key] = [int(head[0]) if head[0].isdecimal() else 0, int(head[1])]

    config = {
        "level": 0,
        "free": constants["free_times"]["val"],
        "reset": constants["reset"]["val"],
        "map": map_id,
        "floors": [{
            "name": row["name"], "power": row["recommend"], "award": row["award"],
            "first": row["first_show"], "preview": row["item_show"], "model": previews[i],
        } for i, row in enumerate(floor_rows, 1)],
        "milestones": [{key: row[key] for key in ("id", "tower", "award")} for row in milestone_rows],
        "prices": [row["expend"][0][1] for row in buy_rows],
        "vipBuys": [row["buy_count"] for row in vip_rows],
        "units": units,
        "unitHeads": heads,
    }
    layouts = [f"startower/star_tower_{part}.csb" for part in ("window", "item", "main", "award", "award_item", "get", "video")]
    layouts += ["battle/battle_result_view.csb", "battle/battle_result_showinfo.csb",
                "rank/rank_window.csb", "common/common_window.csb", "common/common_alert.csb"]
    resources = ["resource/startower/startower.plist"]
    resources += [f"resource/bigbg/{name}" for name in (
        "bigbg_26.png", "bigbg_36.jpg", "bigbg_71.png", "bigbg_97.png", "bigbg_98.png",
        "rank/rank_2.png", f"battle_bg/{map_id}/b_bg.jpg",
    )]
    # This floor's original monster preview was omitted from the dev54 hero bundle.
    return layouts, resources, [("H32063", "show")], {"tables/star_tower_ui.json": config}


PRISON_ART = {f"ui/startower/{name}.webp": Path(__file__).parent / "art" / "startower" / f"{name}.webp"
              for name in ("exterior", "depths", "submarine")}


if __name__ == "__main__":
    build(*(Path(arg).resolve() for arg in sys.argv[1:4]), inputs=tower_inputs, group="star-tower-ui", artwork=PRISON_ART)

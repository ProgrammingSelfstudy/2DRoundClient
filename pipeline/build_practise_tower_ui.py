#!/usr/bin/env python3
"""Export the original 兔丼监狱 UI: ORIGINAL_ROOT BASE_RELEASE FRAGMENT."""

import subprocess
import sys
from pathlib import Path

from build_campaign_ui import build
from items_table import table as item_table
from lua_ui_data import table


LUA_MODELS = r'''
Config = {}
function TI18N(s) return s end
for _, file in ipairs({"unit_data1", "unit_data2", "unit_data3", "unit_data", "holiday_practise_tower_data"}) do
  dofile(arg[1] .. "/" .. file .. ".lua")
end
for _, floor in ipairs(Config.HolidayPractiseTowerData.data_tower) do
  print("floor", floor.id, Config.UnitData.data_unit(tonumber(floor.mode_id)).body_id)
end
local unit = Config.UnitData.data_unit(502306)
print("unit", 502306, unit.body_id, unit.model_size)
'''


def inputs(lua):
    config = lua / "holiday_practise_tower_data.lua"
    prefix = "Config.HolidayPractiseTowerData."
    constants = table(config, prefix + "data_const")
    floors = table(config, prefix + "data_tower")
    rank_rows = table(config, prefix + "data_rank_reward")
    ranks = sorted(rank_rows.values() if isinstance(rank_rows, dict) else rank_rows, key=lambda row: row["min"])
    output = subprocess.run(["luajit", "-", str(lua)], input=LUA_MODELS, capture_output=True, text=True, check=True)
    previews, units = {}, {}
    for line in output.stdout.splitlines():
        kind, key, model, *scale = line.split("\t")
        if kind == "floor":
            previews[int(key)] = model
        else:
            units[key] = [model, int(scale[0])]
    map_id = table(lua / "battle_bg_data.lua", "Config.BattleBgData.data_info")["43"]["bid"]
    art = {
        "floors": [{"id": row["id"], "power": row["power"], "rewards": row["reward"], "model": previews[row["id"]]} for row in floors],
        "rankRewards": ranks,
        "promo": constants["item_show"]["val"],
        "specialFloors": constants["special_floor"]["val"],
        "free": constants["holiday_practise_tower_free_time"]["val"],
        "maxAttempts": constants["holiday_practise_tower_max_buy_time"]["val"],
        "buy": constants["holiday_practise_tower_buy_loss"]["val"][0],
        "map": map_id,
        "units": units,
    }
    layouts = [f"practisetower/practise_tower_{name}.csb" for name in
               ("window", "item", "rank_window", "rank_panel", "rank_item", "awards_panel", "awards_item")]
    layouts += ["action/action_practise_tower_panel.csb", "battle/battle_result_view.csb", "battle/battle_result_showinfo.csb"]
    resources = [
        "resource/practisetower/practisetower.plist", "resource/practisetower/practisetower_bg_2.png",
        "resource/actionpractisetower/actionpractisetower.plist", "resource/bigbg/action/txt_cn_pt.png",
        "resource/bigbg/bigbg_3.png", "resource/bigbg/bigbg_97.png", "resource/bigbg/bigbg_98.png",
        f"resource/bigbg/battle_bg/{map_id}/b_bg.jpg",
    ]
    items = item_table(str(lua))
    reward_ids = {bid for rewards in [art["promo"], *(row["rewards"] for row in art["floors"]),
                                      *(row["items"] for row in ranks)] for bid, _ in rewards}
    resources += [f"resource/item/{items[str(bid)][1]}.png" for bid in sorted(reward_ids)]
    models = [(name, "show") for name in sorted(set(previews.values()))]
    models += [(name, None) for name, _ in units.values()] + [(name, "action") for name in ("E51300", "E51301")]
    return layouts, resources, models, {"tables/practise_tower_ui.json": art}


if __name__ == "__main__":
    build(*(Path(arg).resolve() for arg in sys.argv[1:4]), inputs=inputs, group="practise-tower-ui", layout_styles=True)

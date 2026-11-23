#!/usr/bin/env python3
"""Export the original escort UI: ORIGINAL_ROOT BASE_RELEASE FRAGMENT."""

import sys
from pathlib import Path

from build_campaign_ui import build
from items_table import table as item_table
from lua_ui_data import Literal, table


def inputs(lua):
    def read(key):
        return table(lua / "escort_data.lua", "Config.EscortData.data_" + key)

    constants = {key: row["val"] for key, row in read("const").items()}
    beasts = read("baseinfo")
    rewards = {key: Literal(value).value()[2:] for key, value in read("rewards_table").items()}
    map_id = table(lua / "battle_bg_data.lua", "Config.BattleBgData.data_info")["13"]["bid"]
    art = {"const": constants, "beasts": beasts, "rewards": rewards, "finish": read("finish"), "map": map_id}
    layouts = [f"escort/escort_{name}.csb" for name in ("main_window", "play", "employ_window", "my_info_window",
               "plunder_window", "challenge_window", "log_window", "log_atk_panel", "log_def_panel")]
    resources = ["resource/escort/escort.plist", "resource/bigbg/bigbg_53.jpg", "resource/bigbg/bigbg_52.png",
                 "resource/functionicon/icon_17.png", f"resource/bigbg/battle_bg/{map_id}/b_bg.jpg"]
    items = item_table(str(lua))
    bids = {bid for pair in rewards.values() for bundle in pair for bid, _ in bundle}
    resources += [f"resource/item/{items[str(bid)][1]}.png" for bid in sorted(bids) if str(bid) in items]
    models = [(beast["res"], None) for beast in beasts.values()]
    return layouts, resources, models, {"tables/escort_ui.json": art}


if __name__ == "__main__":
    build(*(Path(arg).resolve() for arg in sys.argv[1:4]), inputs=inputs, group="escort-ui", layout_styles=True)

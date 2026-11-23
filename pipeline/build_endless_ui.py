#!/usr/bin/env python3
"""Export the original endless trial UI: ORIGINAL_ROOT BASE_RELEASE FRAGMENT."""

import sys
from pathlib import Path

from build_campaign_ui import build
from items_table import table as item_table
from lua_ui_data import table


def inputs(lua):
    def read(name):
        return table(lua / "endless_data.lua", "Config.EndlessData.data_" + name)

    const = {key: row["val"] for key, row in read("const").items()}
    buffs = {str(buff["id"]): {"desc": buff["desc"], "icon": buff["icon"]}
             for group in read("buff_data") for buff in group.values()}
    first, floors, ranks = (read(key) for key in ("first_data", "floor_data", "rank_reward_data"))
    if isinstance(first, list):
        first = {str(index): rows for index, rows in enumerate(first, 1)}
    if isinstance(floors, list):
        floors = {str(index): rows for index, rows in enumerate(floors, 1)}
    if isinstance(ranks, list):
        ranks = {str(index): rows for index, rows in enumerate(ranks, 1)}
    map_id = table(lua / "battle_bg_data.lua", "Config.BattleBgData.data_info")["11"]["bid"]
    art = {"first": first, "daily": floors, "ranks": ranks, "buffs": buffs, "modes": read("new_type"),
           "rotateLevel": const["endless_new_limit_lev"], "rotateFloor": const["endless_new_limit"],
           "showLevel": const["endless_new_show_limit"], "dailyCount": const["dayreward_roundnum"], "map": map_id}
    layouts = [f"endlesstrail/endlesstrail_{name}.csb" for name in (
        "main_window", "window", "camp_panel", "buff_view", "buff_item", "reward_window", "reward_item",
        "rank_panel", "rank_item", "friend_help_window", "help_me_panel", "me_help_panel", "friend_help_item",
        "friend_help_item_2",
    )]
    resources = ["resource/endless/endless.plist", "resource/bigbg/bigbg_51.jpg", "resource/bigbg/bigbg_3.png",
                 f"resource/bigbg/battle_bg/{map_id}/b_bg.jpg"]
    resources += [f"resource/bufficon/{icon}.png" for icon in sorted({row["icon"] for row in buffs.values()} - {""})]
    items = item_table(str(lua))
    bids = {bid for group in (first, floors, ranks) for rows in group.values()
            for row in (rows.values() if isinstance(rows, dict) else rows) for bid, _ in row["items"]}
    resources += [f"resource/item/{items[str(bid)][1]}.png" for bid in sorted(bids) if str(bid) in items]
    return layouts, resources, [], {"tables/endless_ui.json": art}


if __name__ == "__main__":
    build(*(Path(arg).resolve() for arg in sys.argv[1:4]), inputs=inputs, group="endless-ui", layout_styles=True)

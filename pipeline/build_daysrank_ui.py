#!/usr/bin/env python3
"""Export the original opening-rank window, tabs, rewards, and tasks.

Usage: build_daysrank_ui.py ORIGINAL_ROOT BASE_RELEASE FRAGMENT
"""

import sys
from pathlib import Path

sys.dont_write_bytecode = True
from build_campaign_ui import build
from items_table import table as item_table
from lua_ui_data import table


def rows(data):
    return data.values() if isinstance(data, dict) else data


def rank_rows(data, rank_id):
    return rows(data[str(rank_id)] if isinstance(data, dict) else data[rank_id - 1])


def daysrank_inputs(lua):
    def source(name):
        return table(lua / "days_rank_data.lua", f"Config.DaysRankData.data_{name}")

    lists, tiers, quests = (source(name) for name in ("rank_list", "rank_data", "rank_quest"))
    ranks = []
    for rank_id in range(1, 8):
        rank = next(iter(rank_rows(lists, rank_id)))
        ranks.append({"id": rank_id, "name": rank["name"], "icon": rank["ico"],
                      "desc": rank["tips_rule"], "tips": rank["tips_str"],
                      "tiers": [{field: tier[field] for field in ("low", "high", "rewards")}
                                for tier in sorted(rank_rows(tiers, rank_id), key=lambda row: row["low"])],
                      "tasks": [{"id": task["id"], "desc": task["desc"], "progress": task["target_desc"],
                                 "rewards": task["rewards"]} for task in rank_rows(quests, rank_id)]})
    assert sum(len(rank["tasks"]) for rank in ranks) == 14

    layouts = [f"action/action_seven_rank_{part}.csb" for part in ("window", "tab", "item")]
    layouts += ["rank/rank_window.csb", "common/common_alert.csb", "backpack/goods_item.csb"]
    resources = [f"resource/bigbg/welfare/{name}.png" for name in ("welfare_bg", "welfare_bg_1", "welfare_tab")]
    resources += ["resource/bigbg/rank/rank_2.png", "resource/welfaretab/welfaretab.plist"]
    functions = table(lua / "function_data.lua", "Config.FunctionData.data_info")
    resources.append(f"resource/functionicon/{functions['108']['icon_res']}.png")
    resources += [f"resource/welfare/action_icon/welfare_icon_{rank['icon']}.png" for rank in ranks]
    items = item_table(lua)
    reward_ids = {bid for rank in ranks for entry in rank["tiers"] + rank["tasks"] for bid, _ in entry["rewards"]}
    resources += [f"resource/item/{items[str(bid)][1]}.png" for bid in sorted(reward_ids) if str(bid) in items]
    return layouts, resources, [], {"tables/daysrank.json": ranks}


if __name__ == "__main__":
    build(*(Path(arg).resolve() for arg in sys.argv[1:4]), inputs=daysrank_inputs, group="daysrank-ui", layout_styles=True)

#!/usr/bin/env python3
"""Export the lucky treasure wheels, original layouts, and draw and milestone tables."""
import sys
from pathlib import Path

sys.dont_write_bytecode = True
from build_campaign_ui import build
from items_table import table as item_table
from lua_ui_data import table


def rows(value):
    return value.values() if isinstance(value, dict) else value


def inputs(lua):
    def dial(name):
        return table(lua / "dial_data.lua", "Config.DialData.data_" + name)

    const = dial("const")
    items = {str(r["id"]): [r["item_id"], r["item_num"]] for group in rows(dial("get_rand_list")) for r in rows(group)}
    draws = []
    for r in rows(dial("get_limit_open")):
        gates = dict(r["limit_open"])
        draws.append({"wheel": r["type"], "mode": r["type2"], "count": r["count"], "cost": r["expend_item"][0],
                      "level": gates["lev"], "vip": gates.get("vip_lev", 0)})
    gifts = [{"wheel": r["type"], "id": r["id"], "lucky": r["lucky_val"], "reward": r["award"][0]}
             for r in rows(dial("get_lucky_award"))]
    odds = [[{"min": row["min"], "max": row["max"], "items": row["award"]} for row in rows(group)]
            for group in rows(dial("magnificat_list"))]
    config = {"items": items, "draws": draws, "gifts": sorted(gifts, key=lambda r: r["id"]),
              "refresh": const["refreash"]["val"][0], "odds": odds,
              "rules": [const[k]["desc"] for k in ("game_rule1", "game_rule2")]}
    resources = ["resource/welfare/welfare.plist", "resource/bigbg/bigbg_98.png"]
    resources += [f"resource/bigbg/action/action_treasure{suffix}.png" for suffix in ("", "_round_1", "_round_2")]
    ids = {p[0] for p in items.values()} | {r["cost"][0] for r in draws} | {r["reward"][0] for r in gifts} | {18, 3}
    catalog = item_table(lua)
    resources += [f"resource/item/{catalog[str(i)][1]}.png" for i in sorted(ids) if str(i) in catalog]
    return ["action/action_treasure_window.csb", "augury/augury_get_window.csb"], resources, [], {"tables/treasure_ui.json": config}


if __name__ == "__main__":
    build(*(Path(arg).resolve() for arg in sys.argv[1:4]), inputs=inputs, group="treasure-ui", layout_styles=True)

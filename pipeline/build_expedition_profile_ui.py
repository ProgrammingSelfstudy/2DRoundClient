#!/usr/bin/env python3
"""Export the original expedition exchange and personal space resources.

Usage: build_expedition_profile_ui.py ORIGINAL_ROOT BASE_RELEASE FRAGMENT
"""

import sys
from pathlib import Path

sys.dont_write_bytecode = True
from build_campaign_ui import build
from items_table import table as item_table
from lua_ui_data import table


def inputs(lua):
    exchange = lua / "exchange_data.lua"
    shop = table(exchange, "Config.ExchangeData.data_shop_list")["8"]
    goods = table(exchange, "Config.ExchangeData.data_shop_exchage_expediton")
    assert shop["item_bid"] == 25
    assert all(row["type"] == shop["id"] and row["pay_type"] == "expedition_medal" for row in goods)
    catalog = {
        "name": shop["name"],
        "goods": [
            {"id": row["id"], "itemId": row["item_bid"], "bundle": row["item_num"], "price": row["price"],
             "day": row["limit_day"], "week": row["limit_week"], "month": row["limit_month"]}
            for row in sorted(goods, key=lambda row: row["order"])
        ],
    }
    layouts = [
        "roleinfo/role_personal_space_panel.csb", "roleinfo/role_personal_space_tab_info_panel.csb",
        "roleinfo/role_decorate_window.csb", "roleinfo/role_change_view.csb",
    ]
    resources = [
        "resource/bigbg/rolepersonalspace/role_personal_space_bg.png",
        "resource/rolepersonalspace/rolepersonalspace_head/100000.png",
        "resource/rolepersonalspace/rolepersonalspace.plist", "resource/face/face.plist",
    ]
    items = item_table(str(lua))
    item_ids = {shop["item_bid"], *(row["item_bid"] for row in goods)}
    resources += [f"resource/item/{items[str(bid)][1]}.png" for bid in sorted(item_ids)]
    return layouts, resources, [], {"tables/expedition_shop_ui.json": catalog}


if __name__ == "__main__":
    build(*(Path(arg).resolve() for arg in sys.argv[1:4]), inputs=inputs, group="expedition-profile-ui", layout_styles=True)

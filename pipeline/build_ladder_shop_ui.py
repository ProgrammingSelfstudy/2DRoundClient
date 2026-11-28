#!/usr/bin/env python3
"""Export the original ladder points shop window, ordered shelf and item icons."""
import sys
from pathlib import Path

sys.dont_write_bytecode = True
from build_campaign_ui import build
from items_table import table as item_table
from lua_ui_data import table


def inputs(lua):
    raw = table(lua / "exchange_data.lua", "Config.ExchangeData.data_shop_exchage_ladder")
    shelf = []
    for row in sorted(raw.values() if isinstance(raw, dict) else raw, key=lambda r: r["order"]):
        assert row["type"] == 30 and row["pay_type"] == "sky_coin"
        shelf.append(dict(id=row["id"], itemId=row["item_bid"], bundle=row["item_num"], price=row["price"],
                          day=row["limit_day"], week=row["limit_week"], month=row["limit_month"]))
    items = item_table(lua)
    ids = {21} | {offer["itemId"] for offer in shelf}
    icons = [f"resource/item/{items[str(i)][1]}.png" for i in sorted(ids)]
    return ["ladder/ladder_shop_window.csb"], ["resource/mall/mall.plist", *icons], [], {
        "tables/ladder_shop.json": {"name": "积分商城", "goods": shelf},
    }


if __name__ == "__main__":
    build(*(Path(arg).resolve() for arg in sys.argv[1:4]), inputs=inputs, group="ladder-shop-ui", layout_styles=True)

#!/usr/bin/env python3
"""Export the original mall, gold market and prestige shop UI for an H5 release.

Usage: build_shop_ui.py ORIGINAL_ROOT BASE_RELEASE FRAGMENT
"""

import sys
from pathlib import Path

sys.dont_write_bytecode = True
sys.path.insert(0, str(Path(__file__).parent))
from build_campaign_ui import build
from items_table import table as item_table


def inputs(lua):
    layouts = [
        "mall/mall_window_2.csb", "mall/mall_tab_btn_2.csb", "mall/mall_son_panel.csb",
        "mall/mall_item.csb", "mall/mall_buy_panel.csb",
        "market/market_main_window.csb", "market/gold_market_item.csb",
        "seerpalace/seerpalace_shop_window.csb", "backpack/goods_item.csb",
    ]
    resources = ["resource/bigbg/bigbg_2.jpg", "resource/bigbg/bigbg_3.png"]
    items = item_table(str(lua))
    resources.extend(f"resource/item/{items[str(bid)][1]}.png" for bid in (1, 8, 24, 27))
    return layouts, resources, [], {}


if __name__ == "__main__":
    build(*(Path(arg).resolve() for arg in sys.argv[1:4]), inputs=inputs, group="shop-ui", layout_styles=True)

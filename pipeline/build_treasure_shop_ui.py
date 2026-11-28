#!/usr/bin/env python3
"""Export the original points shop shelf, goods cell and treasure currency art."""
import sys
from pathlib import Path

sys.dont_write_bytecode = True
from build_campaign_ui import build
from items_table import table as item_table


def inputs(lua):
    items = item_table(lua)
    resources = ["resource/mall_score/mall_score.plist", "resource/bigbg/mall/score_bg_1.png",
                 "resource/bigbg/mall/skin_bg_1.png", "resource/bigbg/mall/skin_bg_3.png",
                 f"resource/item/{items['18'][1]}.png"]
    return ["mall/score_shop_window.csb", "mall/score_shop_item.csb", "mall/score_shop_btn.csb"], resources, [("E24129", None)], {}


if __name__ == "__main__":
    build(*(Path(arg).resolve() for arg in sys.argv[1:4]), inputs=inputs, group="treasure-shop-ui", layout_styles=True)

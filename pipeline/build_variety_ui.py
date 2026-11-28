#!/usr/bin/env python3
"""Export the original tavern shop (酒吧柜台 / 杂货店, VarietyStoreWindows) UI for an H5 release.

Usage: build_variety_ui.py ORIGINAL_ROOT BASE_RELEASE FRAGMENT
"""

import sys
from pathlib import Path

sys.dont_write_bytecode = True
sys.path.insert(0, str(Path(__file__).parent))
from build_campaign_ui import build
from items_table import table as item_table


def inputs(lua):
    layouts = ["mall/varietystore_window.csb", "mall/varietystore_item.csb"]
    # the window's background (bigbg_72, a jpg) and the four pictures the layout hangs on its shelves
    resources = ["resource/varietystore/varietystore.plist", "resource/bigbg/bigbg_72.jpg"]
    resources += [f"resource/bigbg/bigbg_{n}.png" for n in (73, 74, 75, 76)]
    items = item_table(str(lua))
    resources.extend(f"resource/item/{items[str(bid)][1]}.png" for bid in (1, 3))  # the prices: coins and diamonds
    return layouts, resources, [], {}


if __name__ == "__main__":
    build(*(Path(arg).resolve() for arg in sys.argv[1:4]), inputs=inputs, group="variety-ui", layout_styles=True)

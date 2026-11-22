#!/usr/bin/env python3
"""Export the original backpack and ordinary equipment UI for an H5 release.

Usage: build_backpack_ui.py ORIGINAL_ROOT BASE_RELEASE FRAGMENT
"""

import ast
import re
import sys
from pathlib import Path

sys.dont_write_bytecode = True
sys.path.insert(0, str(Path(__file__).parent))
from build_campaign_ui import build
from items_table import table as item_table
from lua_ui_data import Literal, table


def inputs(lua):
    layouts = [
        "backpack/backpack_window.csb", "backpack/goods_item.csb",
        "tips/backpack_tips.csb", "tips/backpack_comp_tips.csb", "tips/comp_choose_tips.csb",
        "backpack/batchuse_panel_view.csb", "backpack/item_sell_panel.csb",
        "backpack/backpack_sell_equip.csb", "backpack/backpack_sell_confirm_window.csb",
        "backpack/backpack_sell_window.csb", "backpack/backpack_compose_window.csb",
        "hero/hero_main_tab_equip_panel.csb", "hero/equip_tips.csb",
        "hero/equip_cloth_panel.csb", "hero/equip_cloth_item.csb", "common/common_window.csb",
    ]
    resources = [
        "resource/backpack/backpack.plist", "resource/tips/tips.plist", "resource/hero/hero.plist",
        "resource/common/common.plist", "resource/bigbg/bigbg_2.jpg",
        "resource/bigbg/pattern/pattern_3.png", "resource/bigbg/bigbg_3.png",
    ]
    resources.extend(f"resource/item/{icon}.png" for icon in sorted({row[1] for row in item_table(str(lua)).values()}))

    # Each item_data module has its own field order. Read it from the restored getter.
    fields = ("type_desc", "use_desc", "lev", "eqm_jie", "eqm_star", "camp_type")
    items, values = {}, {}
    for path in sorted(lua.glob("item_data[0-9]*.lua")):
        source = path.read_text()
        indexes = {key: int(index) - 1 for key, index in re.findall(r"\b(\w+) = var_[\d_]+\[(\d+)\]", source)}
        for bid, encoded in re.findall(r'^\s*\[(\d+)\] = ("(?:[^"\\]|\\.)*")', source, re.M):
            row = Literal(ast.literal_eval(encoded)).value()
            assert row[0] == int(bid) and bid not in items, (path, bid)
            items[bid] = [row[indexes[field]] if field in indexes else default
                          for field, default in zip(fields, ("", "", 0, 0, 0, 0))]
            value = row[indexes["value"]] if "value" in indexes else None
            if isinstance(value, list):
                currency = [pair for pair in value if isinstance(pair, list) and len(pair) == 2
                            and all(isinstance(number, int) and number > 0 for number in pair)]
                if currency:
                    values[bid] = currency
    assert items
    attrs = lua / "attr_data.lua"
    keys = table(attrs, "Config.AttrData.data_id_to_key")
    power = table(attrs, "Config.AttrData.data_power")
    data = {
        "items": items,
        "values": values,
        "sort": table(lua / "item_data.lua", "Config.ItemData.data_item_sort"),
        "score": {attr: [power[key]["power"], power[key]["not_to_power"]] for attr, key in keys.items() if key in power},
    }
    return layouts, resources, [("E24120", "action")], {"tables/backpack_ui.json": data}


if __name__ == "__main__":
    build(*(Path(arg).resolve() for arg in sys.argv[1:4]), inputs=inputs, group="backpack-ui", layout_styles=True)

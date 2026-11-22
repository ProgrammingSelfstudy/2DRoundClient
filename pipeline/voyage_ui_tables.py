#!/usr/bin/env python3
"""Names, prices and dispatch conditions of the original voyage UI."""
import json
import sys
from pathlib import Path
from lua_ui_data import table


def tables(lua_root):
    source = Path(lua_root) / "shipping_data.lua"
    keys = {"const": "data_const", "orders": "data_order", "conditions": "data_condition", "quick": "data_quick_cost", "refresh": "data_refresh"}
    data = {key: table(source, "Config.ShippingData." + name) for key, name in keys.items()}
    assert len(data["orders"]) == 86 and len(data["conditions"]) == 15
    return {"tables/voyage_ui.json": data}


if __name__ == "__main__":
    json.dump(tables(sys.argv[1])["tables/voyage_ui.json"], open(sys.argv[2], "w", encoding="utf-8"), ensure_ascii=False, separators=(",", ":"))

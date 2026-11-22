#!/usr/bin/env python3
"""Recover the formation UI for a release overlay.

Usage: build_formation_ui.py ORIGINAL_ROOT BASE_RELEASE FRAGMENT
"""

import sys
from pathlib import Path

from build_campaign_ui import build
from lua_ui_data import table


def formation_inputs(lua):
    heroes = table(lua / "partner_data.lua", "Config.PartnerData.data_partner_base")
    data = lua / "combat_halo_data.lua"
    halos = table(data, "Config.CombatHaloData.data_halo")
    icons = table(data, "Config.CombatHaloData.data_halo_icon")
    icon_ids = {1000, *(row["icon"] for row in icons.values())}
    resources = [f"resource/campicon/campicon_{icon}.png" for icon in sorted(icon_ids)]
    layouts = ["hero/formation_select_panel.csb", "hero/form_hallows_select_panel.csb",
               "battle/battle_camp_view.csb", "battle/battle_camp_item.csb"]
    config = {
        "positions": {bid: row["pos_type"] for bid, row in heroes.items() if "pos_type" in row},
        "halos": [{key: row[key] for key in ("id", "condition", "pos_info", "attrs")} for row in halos],
        "icons": {key: [row["icon"], row["nums"]] for key, row in icons.items()},
        "groups": table(data, "Config.CombatHaloData.data_halo_show"),
    }
    return layouts, resources, [], {"tables/formation_ui.json": config}


if __name__ == "__main__":
    build(*(Path(arg).resolve() for arg in sys.argv[1:4]), inputs=formation_inputs, group="formation-ui")

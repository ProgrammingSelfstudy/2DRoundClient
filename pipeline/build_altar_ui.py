#!/usr/bin/env python3
"""Export the original altar's fusion recipes, layouts and artwork as an H5 overlay."""
import json
import sys
from pathlib import Path

sys.dont_write_bytecode = True
sys.path.insert(0, str(Path(__file__).parent))
from build_campaign_ui import build
from hero_growth_table import table as growth_table
from lua_ui_data import table


def inputs(lua, previous_growth):
    source = lua / "partner_data.lua"
    recipes = table(source, "Config.PartnerData.data_partner_fuse_star")
    rules = table(source, "Config.PartnerData.data_partner_const")
    growth = growth_table(str(lua))
    art = {
        "targets": {bid: [row["star"] for row in rows] for bid, rows in recipes.items() if bid in growth["base"]},
        "fusionRule": rules["game_rule2"]["desc"], "offerRule": rules["game_rule1"]["desc"],
    }
    layouts = ["hero/" + name + ".csb" for name in (
        "hero_reset_window", "hero_upgrade_star_fuse_window", "hero_sacrifice_panel", "hero_reset_offer_panel",
        "hero_reset_return_panel",
    )]
    resources = ["resource/hero/hero.plist", "resource/bigbg/hero/hero_reset_bg.jpg"]
    for camp in range(1, 6):
        resources.extend([f"resource/bigbg/hero/hero_info_bg_{camp}.jpg", f"resource/bigbg/hero/hero_camp_{camp}.png"])
    tables = {"tables/altar_ui.json": art, "tables/hero_growth.json": {**previous_growth, "pokedex": growth["pokedex"]}}
    return layouts, resources, [("E24121", None), ("E80182", "action")], tables


if __name__ == "__main__":
    original, base, output = (Path(arg).resolve() for arg in sys.argv[1:4])
    entry = json.loads((base / "manifest.web.json").read_text())["files"]["tables/hero_growth.json"]
    digest = entry["hash"]
    previous_growth = json.loads((base / "f" / digest[:2] / (digest + ".json")).read_bytes())
    build(original, base, output, inputs=lambda lua: inputs(lua, previous_growth), group="altar-ui", layout_styles=True)

#!/usr/bin/env python3
"""Export the original 伟大召唤处 (seer palace, SeerpalaceMainWindow) UI for an H5 release.

Usage: build_seer_ui.py ORIGINAL_ROOT BASE_RELEASE FRAGMENT
"""

import sys
from pathlib import Path

sys.dont_write_bytecode = True
sys.path.insert(0, str(Path(__file__).parent))
from build_campaign_ui import build
from items_table import table as item_table
from lua_ui_data import table


def inputs(lua):
    def seer(name):
        return table(lua / "recruit_high_data.lua", f"Config.RecruitHighData.data_seerpalace_{name}")

    effects = table(lua / "effect_data.lua", "Config.EffectData.data_effect_info")
    layouts = [f"seerpalace/seerpalace_{name}.csb" for name in (
        "main_window", "summon_panel", "summon_item", "change_panel", "summon_score_panel", "summon_score_item", "preview_window",
    )]
    # the summon and change backgrounds (jpg), and the two pictures of the layouts
    resources = ["resource/seerpalace/seerpalace.plist", "resource/bigbg/bigbg_66.jpg", "resource/bigbg/bigbg_67.jpg",
                 "resource/bigbg/bigbg_77.png", "resource/bigbg/bigbg_78.png"]
    const, groups, awards = seer("const"), seer("data"), seer("award")
    item_ids = {14001, 14002, 24, 39}
    for pools in awards.values():
        for pool in pools.values():
            item_ids.update(row[0] for row in pool["items"])
    items = item_table(str(lua))
    resources += [f"resource/item/{items[str(bid)][1]}.png" for bid in sorted(item_ids) if str(bid) in items]
    # the npc (630), the summon (632), the four books (633–636) and the change effects (620–622)
    models = [(effects[str(n)], None) for n in (620, 621, 622, 630, 632, 633, 634, 635, 636)]
    art = {
        "const": {key: row["val"] for key, row in const.items()},
        "rules": [const["game_rule1"]["desc"], const["game_rule2"]["desc"]],
        "groups": {key: {"name": row["name"], "cost": row["item_once"][0], "gain": row["exchange_once_gain"]} for key, row in groups.items()},
        "awards": {key: [{"desc": pool["desc"], "star": pool["star"], "items": pool["items"]}
                         for _, pool in sorted(pools.items(), key=lambda kv: -int(kv[0]))] for key, pools in awards.items()},
        "effects": {str(n): effects[str(n)] for n in (620, 621, 622, 630, 632, 633, 634, 635, 636)},
    }
    return layouts, resources, models, {"tables/seerpalace_ui.json": art}


if __name__ == "__main__":
    build(*(Path(arg).resolve() for arg in sys.argv[1:4]), inputs=inputs, group="seerpalace-ui", layout_styles=True)

#!/usr/bin/env python3
"""Export the original egg board and records: ORIGINAL_ROOT BASE_RELEASE FRAGMENT."""

import re
import sys
from pathlib import Path

from build_campaign_ui import build
from items_table import table as item_table
from lua_ui_data import table


def inputs(lua):
    const = table(lua / "break_egg_data.lua", "Config.BreakEggData.data_const")
    source_awards = table(lua / "break_egg_data.lua", "Config.BreakEggData.data_award")
    awards = [[row["bid"], row["num"]] for row in source_awards]
    effect = table(lua / "effect_data.lua", "Config.EffectData.data_effect_info")
    model = effect.get("532") if isinstance(effect, dict) else effect[531]
    rules = const["holiday_rule"]["desc"].split("<div fontcolor=#e7d499>\n6.", 1)[0]
    rules = re.sub(r"<div fontcolor=(#[A-Fa-f0-9]+)>", r"<color=\1>", rules).replace("</div>", "</color>")
    art = {"const": {key: row["val"] for key, row in const.items()}, "awards": awards, "effect": model, "rules": rules}
    layouts = ["action/action_smash_egg_panel.csb", "action/action_dial_record_window.csb", "mall/mall_buy_panel.csb"]
    resources = ["resource/actionsmashegg/actionsmashegg.plist", "resource/bigbg/action/txt_cn_action_smash_egg.jpg"]
    items = item_table(str(lua))
    bids = {bid for bid, _ in awards}
    bids.update((3, const["item_bid"]["val"], 29, 10450, 1, 22, 10410, 10001, 10003, 10412))
    resources += [f"resource/item/{items[str(bid)][1]}.png" for bid in sorted(bids) if str(bid) in items]
    return layouts, resources, [(model, None)] if model else [], {"tables/smashegg_ui.json": art}


if __name__ == "__main__":
    build(*(Path(arg).resolve() for arg in sys.argv[1:4]), inputs=inputs, group="smashegg-ui", layout_styles=True)

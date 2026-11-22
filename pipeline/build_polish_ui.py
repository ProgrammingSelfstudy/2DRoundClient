#!/usr/bin/env python3
"""Export the original main HUD, guide and shared alert for the H5 overlay.

Usage: build_polish_ui.py ORIGINAL_ROOT BASE_RELEASE FRAGMENT
"""
import sys
from pathlib import Path

sys.dont_write_bytecode = True
sys.path.insert(0, str(Path(__file__).parent))
from build_campaign_ui import build
from lua_ui_data import table


def inputs(lua):
    layouts = [
        "mainui/mainui_view.csb",
        "mainui/function_icon_left.csb",
        "mainui/function_icon_right.csb",
        "battle/battle_button_list.csb",
        "battle/battle_resources_collect.csb",
        "hero/hero_bag_window.csb",
        "common/common_alert.csb",
    ]
    resources = [
        "resource/mainui/mainui.plist",
        "resource/common/common.plist",
        "resource/centerscene/centerscene.plist",
        "resource/bigbg/bigbg_3.png",
    ]
    effects = table(lua / "effect_data.lua", "Config.EffectData.data_effect_info")
    return layouts, resources, [(effects["240"], "action"), (effects["282"], "action")], {}


if __name__ == "__main__":
    build(*(Path(arg).resolve() for arg in sys.argv[1:4]), inputs=inputs, group="polish-ui", layout_styles=True)

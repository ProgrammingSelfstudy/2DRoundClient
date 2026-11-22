#!/usr/bin/env python3
"""Export original ordinary-arena layouts and artwork for the H5 release.

Usage: build_arena_ui.py ORIGINAL_ROOT BASE_RELEASE FRAGMENT
"""

import sys
from pathlib import Path

sys.dont_write_bytecode = True
sys.path.insert(0, str(Path(__file__).parent))
from build_campaign_ui import build
from items_table import table as item_table
from lua_ui_data import table


def inputs(lua):
    config = lua / "arena_data.lua"
    rules = table(config, "Config.ArenaData.data_const")
    chests = table(config, "Config.ArenaData.data_season_num_reward")
    maps = table(lua / "battle_bg_data.lua", "Config.BattleBgData.data_info")
    effects = table(lua / "effect_data.lua", "Config.EffectData.data_effect_info")
    arena_map = maps["2"]["bid"]
    chest_effects = [effects[str(num)] for num in (109, 109, 108, 108, 110, 110, 110)]
    layouts = [f"arena/{name}.csb" for name in (
        "arena_loop_challenge_panel", "arean_loop_challenge_item", "arena_loop_challenge_check_window",
        "arena_loop_my_log_window", "arena_loop_result_window", "arena_loop_rank_panel", "arean_loop_rank_item",
        "arean_loop_challenge_buy",
    )]
    layouts += ["battle/battle_harm_info_view.csb", "battle/battle_harm_info_item.csb",
                "rank/rank_main.csb", "rank/rank_main_item.csb", "rank/rank_window.csb"]
    resources = ["resource/arena/arenaloop.plist", "resource/bigbg/bigbg_4.png",
                 f"resource/bigbg/battle_bg/{arena_map}/b_bg.jpg", "resource/bigbg/rank/rank_2.png"]
    resources += [f"resource/bigbg/rank/txt_cn_rank_{kind}.png" for kind in (2, 3, 5, 6)]
    items = item_table(str(lua))
    reward_ids = {1, 3, 8, 22, rules["arena_ticket"]["val"], rules["score_iocn"]["val"]}
    reward_ids.update(bid for chest in chests for bid, _ in chest["items"])
    resources += [f"resource/item/{items.get(str(bid), ['', bid])[1]}.png" for bid in sorted(reward_ids)]
    models = [(effects["103"], "action"), (effects["104"], "action")]
    models += [(name, "action") for name in dict.fromkeys(chest_effects)]
    ui = {
        "map": arena_map, "skipCount": rules["arena_skip_count"]["val"],
        "chestEffects": chest_effects, "winEffect": effects["103"], "loseEffect": effects["104"],
    }
    return layouts, resources, models, {"tables/arena_ui.json": ui}


if __name__ == "__main__":
    build(*(Path(arg).resolve() for arg in sys.argv[1:4]), inputs=inputs, group="arena-ui", layout_styles=True)

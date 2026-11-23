#!/usr/bin/env python3
"""Export original replay hall, ladder and champion layouts and art.

Usage: build_arena_plus_ui.py ORIGINAL_ROOT BASE_RELEASE FRAGMENT
"""

import sys
from pathlib import Path

sys.dont_write_bytecode = True
sys.path.insert(0, str(Path(__file__).parent))
from build_campaign_ui import build
from items_table import table as item_table
from lua_ui_data import table


def inputs(lua):
    layouts = {
        "vedio": "vedio_main_window vedio_item vedio_collect_window",
        "ladder": """ladder_main_window ladder_role_item ladder_role_info ladder_log_window ladder_my_log_item
            ladder_god_log_item ladder_rank_window ladder_rank_item ladder_battle_result_window
            ladder_award_window ladder_award_item ladder_top_three_window""",
        "arena": """arena_enter_window arena_enter_champion_view arena_champion_match_window
            arena_champion_cur_guess_panel arena_champion_cur_rank_panel arena_champion_my_match_panel
            arena_champion_my_match_ready_panel arena_champion_guess_window arena_champion_my_guess_window
            arena_champion_my_log_window arena_champion_report_window arena_champion_rank_window arena_champion_best_info_window
            arena_champion_rank_awards_window arean_loop_awards_item arena_champion_top_32_panel
            arena_champion_top_32_item arena_champion_top_32_2_view arena_champion_check_fight_info_view""",
        "crosschampion": "crosschampion_main_window",
        "common": "common_alert common_tab_btn",
        "backpack": "goods_item",
    }
    resources = [f"resource/{name}.plist" for name in (
        "vedio/vedio", "ladder/ladder", "arena/arenaenter", "arena/arenachampion", "crosschampion/crosschampion", "form/form",
    )]
    resources += [f"resource/functionicon/icon_{index}.png" for index in (4, 12, 16, 89)]
    resources += [f"resource/bigbg/{file}" for file in (
        "bigbg_2.jpg", "bigbg_3.png", "bigbg_46.png", "bigbg_58.jpg", "bigbg_59.png", "bigbg_60.png",
    )]
    maps = table(lua / "battle_bg_data.lua", "Config.BattleBgData.data_info")
    battle_maps = {cmd: maps[str(cmd)]["bid"] for cmd in (2, 10, 18, 23, 28, 31, 35, 37, 42)}
    resources += [f"resource/bigbg/battle_bg/{bid}/b_bg.jpg" for bid in sorted(set(battle_maps.values()))]
    looks = table(lua / "looks_data.lua", "Config.LooksData.data_data")
    portraits = {key: row["ico_id"] for key, row in looks.items() if row["star"] >= 5 and row["ico_id"]}

    sky = lua / "sky_ladder_data.lua"
    ladder_rules = table(sky, "Config.SkyLadderData.data_const")
    ladder = {key: ladder_rules[key]["val"] for key in ("join_min_lev", "arena_rank", "join_times", "swap_times")}
    ladder["buy"] = table(sky, "Config.SkyLadderData.data_buy_num")
    awards = table(sky, "Config.SkyLadderData.data_award").values()
    ladder["awards"] = [dict(min=row["min"], max=row["max"], items=row["reward"])
                        for row in sorted(awards, key=lambda row: row["min"])]

    champions = []
    for name, config in (("arena_champion", "ArenaChampionData"), ("arena_cluster_champion", "ArenaClusterChampionData")):
        source = lua / f"{name}_data.lua"
        rules = table(source, f"Config.{config}.data_const")
        champions.append(dict(limit=rules["guess_limit"]["val"], increment=rules["guess_coin"]["val"],
                              awards=table(source, f"Config.{config}.data_awards")))

    items = item_table(str(lua))
    rewards = ladder["awards"] + [award for champ in champions for award in champ["awards"]]
    reward_ids = {bid for row in rewards for bid, quantity in row["items"]}
    reward_ids.update(bid for key in ("swap_times", "win_reward", "lose_reward") for bid, quantity in ladder_rules[key]["val"])
    reward_ids.update((3, 33))
    resources += [f"resource/item/{items[str(bid)][1]}.png" for bid in sorted(reward_ids) if str(bid) in items]
    return [f"{folder}/{name}.csb" for folder, names in layouts.items() for name in names.split()], resources, [("E24901", None)], {
        "tables/arena_plus_ui.json": dict(maps=battle_maps, looks=portraits, ladder=ladder, champion=champions),
    }


if __name__ == "__main__":
    build(*(Path(arg).resolve() for arg in sys.argv[1:4]), inputs=inputs, group="arena-plus-ui", layout_styles=True)

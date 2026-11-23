#!/usr/bin/env python3
"""Export the original 长环岛冒险 UI: ORIGINAL_ROOT BASE_RELEASE FRAGMENT."""

import sys
from pathlib import Path

sys.dont_write_bytecode = True
from build_campaign_ui import build
from items_table import table as item_table
from lua_ui_data import table


def rows(data):
    return data.values() if isinstance(data, dict) else data


def inputs(lua):
    def planes(name):
        return table(lua / "planes_data.lua", f"Config.PlanesData.data_{name}")

    events = planes("evt_info")
    buffs = planes("buff")
    maps = planes("customs")
    const = planes("const")
    shop = planes("shop_info")
    rewards = planes("reward_info")
    order = table(lua / "planes_war_order_data.lua", "Config.PlanesWarOrderData.data_lev_reward_list")
    order_const = table(lua / "planes_war_order_data.lua", "Config.PlanesWarOrderData.data_constant")
    effects = table(lua / "effect_data.lua", "Config.EffectData.data_effect_info")
    battle_map = table(lua / "battle_bg_data.lua", "Config.BattleBgData.data_info")["40"]["bid"]

    layouts = [f"planesafk/planesafk_{name}.csb" for name in (
        "main_window", "choose_difficulty_panel", "evt_shop_panel", "evt_shop_item", "orderaction_window",
        "orderaction_reward_item", "result_panel",
    )]
    layouts += [f"planes/planes_{name}.csb" for name in (
        "board_window", "buff_chose", "buff_item", "buff_list", "hero_list_panel", "hire_hero_window", "hire_hero_item", "master_info",
    )]
    layouts += ["guildboss/guildboss_result_window.csb", "battle/battle_fail_view.csb", "battle/battle_result_showinfo.csb"]
    resources = [f"resource/planes/{name}.plist" for name in ("planes_map", "planes_info", "planes_buff", "planes_hard")]
    resources += ["resource/planesafkorderaction/planesafkorderaction.plist", "resource/planes/shop_icon.png",
                  "resource/planes/planes_bg.jpg", "resource/bigbg/bigbg_3.png", "resource/bigbg/bigbg_97.png",
                  "resource/bigbg/bigbg_98.png", f"resource/bigbg/battle_bg/{battle_map}/b_bg.jpg"]
    resources += [f"resource/planes/grid_icon/{key}.png" for key in sorted({row["res_id"] for row in rows(maps)})]
    resources += [f"resource/planes/buff_icon/{key}.png" for key in sorted({row["res_id"] for row in rows(buffs)})]
    resources += [f"resource/planes/evt_icon/{key}.png" for key in sorted({row["res_1"][1] for row in rows(events)
                                                                          if row["res_1"] and row["res_1"][0] == 1})]
    resources += [f"resource/planes/board_img/{name}.png" for name in ("board_img_4", "board_img_7")]
    resources += [f"resource/planes/big_bg_{key}.png" for key in (2, 3)]

    models = {row["res_1"][1] for row in rows(events) if row["res_1"] and row["res_1"][0] == 2}
    models.update(("H60001", "E27531", "E27532", "E27534", "E51026", "E51301", effects["103"], effects["1701"]))
    item_ids = {1, 3, 25} | {row["base_id"] for row in rows(shop)}
    for choices in [*(row["reward"] for row in rows(events)),
                    *(row["reward"] for group in rows(rewards) for row in rows(group)),
                    *(row[key] for period in rows(order) for row in rows(period) for key in ("reward", "rmb_reward"))]:
        item_ids.update(bid for bid, _ in choices)
    items = item_table(str(lua))
    resources += [f"resource/item/{items[str(bid)][1]}.png" for bid in sorted(item_ids) if str(bid) in items]

    art = {
        "battleMap": battle_map,
        "victoryEffect": effects["103"],
        "relicEffect": effects["1701"],
        "maps": maps,
        "events": {str(row["id"]): {key: row[key] for key in ("name", "type", "res_1", "offset", "reversal",
                                                             "is_hide", "reward", "reward_list")} for row in rows(events)},
        "buffs": buffs,
        "shop": {str(row["id"]): row for row in rows(shop)},
        "rewards": rewards,
        "order": {str(i): period for i, period in enumerate(rows(order), 1)},
        "orderRules": order_const["rule_desc"]["desc"],
        "rules": const["planes_rule"]["desc"],
        "recover": const["cure_desc"]["desc"],
        "revive": const["reborn_desc"]["desc"],
        "floorLimit": const["planes_max_floor"]["val"],
        "hardPower": const["planes_difficult_max_power"]["val"],
        "hardTower": const["planes_difficult_limit_lev"]["val"],
        "rewardRates": const["planes_reward_rate"]["val"],
        "challengeRates": const["planes_challenge_rate"]["val"],
    }
    return layouts, resources, [(name, None) for name in sorted(models)], {"tables/planesafk_ui.json": art}


if __name__ == "__main__":
    build(*(Path(arg).resolve() for arg in sys.argv[1:4]), inputs=inputs, group="planesafk-ui", layout_styles=True)

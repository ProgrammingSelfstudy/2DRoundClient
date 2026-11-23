#!/usr/bin/env python3
"""Export the original expedition exchange and personal space resources.

Usage: build_expedition_profile_ui.py ORIGINAL_ROOT BASE_RELEASE FRAGMENT
"""

import sys
from pathlib import Path

sys.dont_write_bytecode = True
from build_campaign_ui import build
from items_table import table as item_table
from lua_ui_data import Literal, table


def profile_inputs(lua, items):
    def config(file, module, name):
        return table(lua / (file + "_data.lua"), f"Config.{module}Data.data_{name}")

    resources = [
        "resource/bigbg/rolepersonalspace/role_honor_wall_bg.png",
        "resource/bigbg/rolepersonalspace/role_growth_way_bg.png",
        "resource/rolehonorwall/rolehonorwall.plist", "resource/rolegrowthway/rolegrowthway.plist",
        "sound/scene/s_002.mp3", "sound/common/c_button1.mp3",
    ]

    def image(folder, basename):
        resources.append(f"resource/{folder}/{basename}.png")
        return f"ui/{folder}/{basename}.webp"

    titles = {
        key: {"id": row["base_id"], "desc": row["desc"], "hidden": row["is_show_title"] == 1,
              "art": image("honor", f"txt_cn_honor_{row['res_id']}"), "attrs": row["attr"],
              "exp": row["add_exp"], "loss": row["loss"]}
        for key, row in config("honor", "Honor", "title").items() if row["is_show"] == 1
    }
    frames = {
        key: {"id": row["base_id"], "name": row["name"], "offset": row["offy"],
              "art": image("headcircle", f"txt_cn_headcircle_{row['res_id']}")}
        for key, row in config("avatar", "Avatar", "avatar").items()
    }
    backdrops = {"0": image("rolepersonalspace/rolepersonalspace_head", 100000)}
    backdrops.update({key: image("rolepersonalspace/rolepersonalspace_head", row[1])
                      for key, row in items.items() if row[2] == 34 and row[4] == 6})
    badges = {
        key: {"id": row["id"], "name": row["name"], "group": row["type_id"], "category": row["type_name"],
              "hidden": row["is_show"] == 1, "art": image("rolehonorwall/honorwarllicon", row["icon_res"])}
        for key, row in config("room_feat", "RoomFeat", "honor_icon_info").items()
    }
    ranks = [{"min": row["min"], "name": row["name"],
              "art": image("rolehonorwall/honorwarllicon", f"honor_level_{row['res_id']}")}
             for row in config("room_feat", "RoomFeat", "honor_title_info")]
    growth = {key: Literal(value).value()[0]
              for key, value in config("room_grow", "RoomGrow", "growth_way_desc_table").items()}
    grow_limits = config("room_grow", "RoomGrow", "const")
    models = [
        {"id": row["id"], "name": row["name"], "bid": row["partner_id"], "star": row["star"],
         "level": row["lev"], "model": row["ico_id"]}
        for row in config("looks", "Looks", "data").values() if row["star"] >= 5 and row["skin_id"] == 0
    ]
    data = {
        "titles": titles, "frames": frames, "backdrops": backdrops, "badges": badges, "ranks": ranks,
        "models": models, "growth": growth, "attrs": config("attr", "Attr", "key_to_name"),
        "percentAttrs": [key for key, kind in config("attr", "Attr", "type").items() if kind == 2],
        "limits": {"honor": config("room_feat", "RoomFeat", "const")["badge_open_limit"],
                   "growth": grow_limits["open_lev_limit"], "board": grow_limits["bbs_open_limit"],
                   "length": grow_limits["bbs_writing_number"]["val"]},
    }
    layouts = ["role_system_set_panel", "role_personal_space_tab_honor_wall_panel", "role_honor_wall_item",
               "role_personal_space_tab_growth_way_panel", "role_growtn_way_item",
               "role_personal_space_tab_message_board_panel", "role_message_board_item",
               "role_message_board_reply_panel", "role_decorate_tab_body_panel"]
    return [f"roleinfo/{name}.csb" for name in layouts], resources, data


def inputs(lua):
    exchange = lua / "exchange_data.lua"
    shop = table(exchange, "Config.ExchangeData.data_shop_list")["8"]
    goods = table(exchange, "Config.ExchangeData.data_shop_exchage_expediton")
    assert shop["item_bid"] == 25
    assert all(row["type"] == shop["id"] and row["pay_type"] == "expedition_medal" for row in goods)
    catalog = {
        "name": shop["name"],
        "goods": [
            {"id": row["id"], "itemId": row["item_bid"], "bundle": row["item_num"], "price": row["price"],
             "day": row["limit_day"], "week": row["limit_week"], "month": row["limit_month"]}
            for row in sorted(goods, key=lambda row: row["order"])
        ],
    }
    layouts = [
        "roleinfo/role_personal_space_panel.csb", "roleinfo/role_personal_space_tab_info_panel.csb",
        "roleinfo/role_decorate_window.csb", "roleinfo/role_change_view.csb",
    ]
    resources = [
        "resource/bigbg/rolepersonalspace/role_personal_space_bg.png",
        "resource/rolepersonalspace/rolepersonalspace_head/100000.png",
        "resource/rolepersonalspace/rolepersonalspace.plist", "resource/face/face.plist",
    ]
    items = item_table(str(lua))
    item_ids = {shop["item_bid"], *(row["item_bid"] for row in goods)}
    resources += [f"resource/item/{items[str(bid)][1]}.png" for bid in sorted(item_ids)]
    profile_layouts, profile_resources, profile = profile_inputs(lua, items)
    return layouts + profile_layouts, resources + profile_resources, [], {
        "tables/expedition_shop_ui.json": catalog, "tables/player_profile_ui.json": profile,
    }


if __name__ == "__main__":
    build(*(Path(arg).resolve() for arg in sys.argv[1:4]), inputs=inputs, group="expedition-profile-ui", layout_styles=True)

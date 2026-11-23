#!/usr/bin/env python3
"""Export the recovered login, festival, return and seasonal activity UI.

Usage: build_festival_activity_ui.py ORIGINAL_ROOT BASE_RELEASE FRAGMENT SERVER_DATA_DIR
"""

import json
import sys
from pathlib import Path

sys.dont_write_bytecode = True
from build_campaign_ui import build
from items_table import table as item_table
from lua_ui_data import table


ICONS = (13, 15, 505, 801, 806, 908, 909, 1101, 1102, *range(609, 617))
LAYOUTS = """
action/action_seven_login_window action/action_seven_login_item
action/action_festval_login_window action/action_festval_item
welfare/welfare_main_view welfare/welfare_tab welfare/luxury_item
action/action_hero_expedit_panel
returnaction/returnaction_main_window returnaction/returnaction_privilege_panel
returnaction/returnaction_task_panel returnaction/returnaction_task_item
returnaction/returnaction_signin_item returnaction/returnaction_summon_panel
orderaction/orderaction_main_window1 orderaction/reward_panel1 orderaction/reward_item1
orderaction/tesk_panel1 orderaction/tesk_item1
common/common_alert backpack/goods_item
""".split()


def inputs(lua, server_data):
    login = table(lua / "login_days_data.lua", "Config.LoginDaysData.data_day")
    assert [row["day"] for row in login] == list(range(1, 8))
    functions = table(lua / "function_data.lua", "Config.FunctionData.data_info")
    returned = json.loads((server_data / "returnaction.json").read_text())
    tabs = table(lua / "holiday_return_new_data.lua", "Config.HolidayReturnNewData.data_action_holiday")[0]
    resources = """
    resource/actionsevenlogin/actionsevenlogin.plist resource/festvallogin/festvallogin.plist
    resource/bigbg/action/action_bigbg_2.png resource/bigbg/action/action_seven_bg1.png
    resource/bigbg/action/action_seven_bg2.png resource/bigbg/action/txt_cn_action_seven_login_title1.png
    resource/bigbg/action/txt_cn_action_seven_login_title2.png
    resource/bigbg/action/txt_cn_action_festval_login_bg.png resource/bigbg/action/txt_cn_action_festval_login_bg1.png
    resource/bigbg/action/txt_cn_action_festval_login_bg2.png
    resource/bigbg/welfare/welfare_bg.png resource/bigbg/welfare/welfare_bg_1.png resource/bigbg/welfare/welfare_tab.png
    resource/returnaction/returnaction.plist resource/bigbg/returnaction/txt_cn_returnaction1.jpg
    resource/bigbg/returnaction/txt_cn_returnaction2.png resource/bigbg/returnaction/txt_cn_returnaction3.png
    resource/bigbg/returnaction/txt_cn_return_summon_1.png resource/timesummon/timesummon.plist
    resource/orderaction/orderaction.plist resource/orderwar/orderwar.plist
    resource/welfare/welfare_banner/txt_cn_welfare_banner11.png
    """.split()
    resources += [f"resource/functionicon/{functions[str(icon)]['icon_res']}.png" for icon in ICONS]
    resources += [f"resource/welfare/action_icon/welfare_icon_{row['ico']}.png" for row in tabs.values()]
    resources += [f"resource/bigbg/orderaction/orderaction_{part}{period}.png"
                  for period in range(3, 11) for part in ("top", "buttom")]
    welfare = table(lua / "holiday_client_data.lua", "Config.HolidayClientData.data_info")
    for row in welfare.values():
        icon = str(row.get("ico", ""))
        if icon.isdecimal() and icon != "0":
            resources.append(f"resource/welfare/action_icon/welfare_icon_{icon}.png")
    items = item_table(lua)
    rewards = {bid for row in login + returned["signin"] for bid, _ in row["rewards"]}
    rewards.update(bid for bid, _ in returned["gift"])
    rewards.update(bid for row in returned["tasks"] for bid, _ in row["award"])
    rewards.update(bid for bid, _ in returned["const"]["draw_item_cost"])
    showcase = {row["type_id"]: row["rewards"] for row in returned["summon"] if row["show"]}
    rewards.update(bid for row in showcase.values() for bid, _ in row)
    resources += [f"resource/item/{items[str(bid)][1]}.png" for bid in sorted(rewards) if str(bid) in items]
    config = {"login": [row["rewards"] for row in login], "returning": {
        "tabs": tabs, "gift": returned["gift"], "signin": returned["signin"], "tasks": returned["tasks"],
        "drawCost": returned["const"]["draw_item_cost"][0], "drawShowcase": list(showcase.values()),
        "drawDiamondRate": returned["const"]["draw_item_value"][0][1],
    }}
    return [f"{layout}.csb" for layout in LAYOUTS], resources, [], {"tables/festival_activities.json": config}


if __name__ == "__main__":
    original, base, output, server_data = (Path(arg).resolve() for arg in sys.argv[1:5])
    build(original, base, output, inputs=lambda lua: inputs(lua, server_data), group="festival-activity-ui", layout_styles=True)

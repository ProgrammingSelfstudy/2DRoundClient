#!/usr/bin/env python3
"""Export the original mail, eight-day login and welfare UI for H5.

Usage: build_mail_welfare_ui.py ORIGINAL_ROOT BASE_RELEASE FRAGMENT
"""

import json
import sys
from pathlib import Path

sys.dont_write_bytecode = True
sys.path.insert(0, str(Path(__file__).parent))
from build_campaign_ui import build
from items_table import table as item_table
from lua_ui_data import table
from task_ui_tables import tables as task_tables


def inputs(lua):
    layouts = [
        "common/common_window_tab.csb", "mail/mail_window.csb", "mail/mail_item.csb",
        "mail/mail_info_window.csb", "backpack/goods_item.csb",
        "action/action_eight_login_window.csb", "action/action_eight_login_item.csb",
        "mainui/function_icon_left.csb", "mainui/function_icon_right.csb",
        "welfare/welfare_main_view.csb", "welfare/welfare_tab.csb",
        "welfare/sign_panel.csb", "welfare/sign_item.csb", "common/common_alert.csb",
    ]
    resources = [
        "resource/bigbg/bigbg_3.png", "resource/mail/mail.plist",
        "resource/actioneightlogin/actioneightlogin.plist",
        "resource/bigbg/welfare/welfare_bg.png", "resource/bigbg/welfare/welfare_bg_1.png",
        "resource/bigbg/welfare/welfare_tab.png", "resource/welfare/welfare_banner/txt_cn_welfare_banner2.png",
        "resource/welfaretab/welfaretab.plist", "resource/welfare/action_icon/welfare_icon_3.png",
        "resource/welfare/action_icon/welfare_icon_83.png",
    ]
    # The original fold menu and the top welfare and eight-day login entries.
    resources.extend(f"resource/functionicon/icon_{index}.png" for index in (1, 2, 3, 4, 5, 48, 108, 133))
    for index in range(1, 4):
        resources += [
            f"resource/bigbg/action/action_eight_bg{index}.png",
            f"resource/bigbg/action/txt_cn_action_eight_login_title{index}.png",
        ]

    login = table(lua / "login_days_new_data.lua", "Config.LoginDaysNewData.data_day")
    assert [row["day"] for row in login] == list(range(1, 9))
    for row in login:
        # EightLoginItem uses getItemRes with the reward's base ID.
        if row["is_spe_day"] == 0:
            resources.append(f"resource/item/{row['rewards'][0][0]}.png")
    months = table(lua / "checkin_data.lua", "Config.CheckinData.data_award")
    items = item_table(str(lua))
    assert len(months) == 12
    for month, days in enumerate(months, 1):
        assert [(row["month"], row["day"]) for row in days] == [(month, day) for day in range(1, len(days) + 1)]
        for row in days:
            resources.extend(f"resource/item/{items[str(bid)][1]}.png" for bid, _ in row["rewards"])
    presentation = {
        "login": [dict(title=row["desc"], description=row["reward_desc"], rewards=row["rewards"],
                       special=bool(row["is_spe_day"])) for row in login],
        "checkin": [[row["rewards"] for row in days] for days in months],
    }
    models = [("E31336", "action"), ("E31314", "action")]  # SignItem's available effect (EffectData 262).
    if any(row["special"] for row in presentation["login"]):
        models.append(("E31335", "action"))

    # The fold menu's daily task comes from the already implemented campaign module.
    daily = json.loads(Path(__file__).with_name("task_ui_resources.json").read_text())
    layouts.extend(path for path in daily["layouts"] if path.startswith(("common/", "task/")))
    resources.extend(path for path in daily["resources"] if path.startswith(("resource/quest/", "resource/task")))
    models.extend((name, "action") for name in daily["models"])
    task = "tables/task_ui.json"
    return layouts, resources, models, {"tables/mail_welfare_ui.json": presentation, task: task_tables(lua)[task]}


if __name__ == "__main__":
    build(*(Path(arg).resolve() for arg in sys.argv[1:4]), inputs=inputs, group="mail-welfare-ui", layout_styles=True)

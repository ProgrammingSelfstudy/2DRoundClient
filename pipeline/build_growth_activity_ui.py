#!/usr/bin/env python3
"""Export the original seven-day goal, diary, magic box and war-order UI.

Usage: build_growth_activity_ui.py ORIGINAL_ROOT BASE_RELEASE FRAGMENT
"""

import sys
from pathlib import Path

sys.dont_write_bytecode = True
from build_campaign_ui import build
from items_table import table as item_table
from lua_ui_data import table


def rows(data):
    return data.values() if isinstance(data, dict) else data


def periods(data):
    return data.items() if isinstance(data, dict) else enumerate(data, 1)


def goal_inputs(lua):
    def goals(name):
        return table(lua / "day_goals_new_data.lua", f"Config.DayGoalsNewData.data_{name}")

    def order(name):
        return table(lua / "holiday_war_order_data.lua", f"Config.HolidayWarOrderData.data_{name}")

    def task(row, **fields):
        return {"title": row.get("title", ""), "desc": row["desc"], "rewards": row["award"],
                "shortcut": row.get("show_icon", 0), **fields}

    def levels(data):
        return [{"level": row["lev"], "exp": row["exp"], "free": row["reward"], "premium": row.get("rmb_reward", [])}
                for row in sorted(rows(data), key=lambda row: row["lev"])]

    seven = {}
    for period, data in periods(goals("group_list")):
        tasks, day = {}, 0
        for row in sorted(rows(data), key=lambda row: row["goal_id"]):
            goal_id = row["goal_id"]
            if goal_id < 9000 and "登录" in row["desc"]:
                day += 1
            tasks[goal_id] = task(row, day=day if goal_id < 9000 else 0)
        seven[int(period)] = {"tasks": tasks}
    for period, data in periods(goals("charge_list")):
        seven[int(period)]["tasks"].update({row["goal_id"]: task(row, charge=True) for row in rows(data)})
    for period, data in periods(goals("make_lev_list")):
        seven[int(period)]["levels"] = levels(data)
    for period, data in periods(goals("circle_exp_item")):
        seven[int(period)]["expItem"] = data["item_id"]

    war = {int(period): {"levels": levels(data), "tasks": {}} for period, data in periods(order("lev_reward_list"))}
    for name in ("day", "week", "period"):
        for period, data in periods(order(f"{name}_task_list")):
            war[int(period)]["tasks"].update({row["goal_id"]: task(row) for row in rows(data)})
    for period, data in periods(order("advance_card_list")):
        card = next(iter(rows(data)), None)
        if card:
            war[int(period)]["card"] = card["reward"]

    old = table(lua / "day_goals_data.lua", "Config.DayGoalsData.data_constant")
    badges = {theme: old["day_item" + (str(theme - 1) if theme > 1 else "")]["val"] for theme in range(1, 5)}
    tips = goals("constant")
    config = {"seven": seven, "order": war, "badges": badges,
              "diaryTip": tips["tips"]["desc"], "secretTip": tips["tips_1"]["desc"]}

    layouts = ["action/action_seven_goal_window.csb", "action/action_seven_goal_item.csb", "backpack/goods_item.csb"]
    layouts += [f"seven_goal/seven_goal_{part}.csb" for part in (
        "adventure_windown", "adventure_item", "secret_window", "secret_item", "adventure_lev_reward", "adventure_lev_reward_item",
    )]
    layouts += [f"neworderaction/{part}.csb" for part in (
        "neworderaction_window", "neworderaction_reward_item", "task_panel", "task_item", "neworderaction_untie_reward_window",
    )]
    resources = ["resource/bigbg/bigbg_99.jpg", "resource/neworderaction/neworderaction_banner_1.png"]
    resources += [f"resource/seven_goals/banner/seven_goals_banner_{number}.png" for number in (1, 3, 4)]
    resources += [f"resource/seven_goals/{theme}/{part}.png" for theme in badges for part in (
        "action_seven_goal_bg1", "seven_goals_1_1", "seven_goals_1_2", "seven_goals_1_3", "seven_goals_1_4",
    )]
    functions = table(lua / "function_data.lua", "Config.FunctionData.data_info")
    for icon in (503, 602, 603, 604, 605, 617, 1503, 2503, 3503, 4503):
        resources.append(f"resource/functionicon/{functions[str(icon)]['icon_res']}.png")
    items = item_table(lua)
    reward_ids = {bid for entries in badges.values() for bid in entries}
    for period in (*seven.values(), *war.values()):
        reward_ids.update(bid for row in period["tasks"].values() for bid, _ in row["rewards"])
        reward_ids.update(bid for row in period["levels"] for track in ("free", "premium") for bid, _ in row[track])
        reward_ids.update(bid for bid, _ in period.get("card", []))
        if period.get("expItem"):
            reward_ids.add(period["expItem"])
    resources += [f"resource/item/{items[str(bid)][1]}.png" for bid in sorted(reward_ids) if str(bid) in items]
    return layouts, list(dict.fromkeys(resources)), [], {"tables/growth_activities.json": config}


if __name__ == "__main__":
    build(*(Path(arg).resolve() for arg in sys.argv[1:4]), inputs=goal_inputs, group="growth-activity-ui", layout_styles=True)

#!/usr/bin/env python3
"""Export the restored recharge, VIP, and paid-activity CSBs and original art.

Usage: build_pay_ui.py ORIGINAL_ROOT BASE_RELEASE FRAGMENT SERVER_DATA_DIR
"""

import json
import sys
from pathlib import Path

sys.dont_write_bytecode = True
sys.path.insert(0, str(Path(__file__).parent))
from build_campaign_ui import build
from items_table import table as items_table
from lua_ui_data import Literal, table


ICONS = (10, 803, 501, 502, 512, 522, 523, 524, 507, 506, 530, 531, 804, 809, 9001)
LAYOUTS = """
vip/vip_main_window vip/vip_tab_btn vip/vip_panel vip/vip_panel_item
vip/charge_panel vip/charge_item vip/klb_panel vip/klb_item
vip/privilege_panel vip/privilege_item vip/daily_gift_panel vip/daily_gift_item
action/action_special_vip_window action/action_day_charge_window action/action_first_charge_window
newfirstcharge/newfirstcharge_window newfirstcharge/newfirstcharge_window1
newfirstcharge/newfirstcharge_window2 newfirstcharge/newfirstcharge_window3
action/action_one_cent_gift_window action/action_one_cent_gift_item
welfare/welfare_main_view welfare/welfare_tab
action/action_fund_panel action/action_fund_item action/action_fund_award_window
action/action_limit_gift_main_panel limit_time/limit_time_gift_window rfmpersonalgift/rfm_personal_gift_window
action/action_hero_expedit_panel action/action_mysterious_store_item common/common_alert backpack/goods_item
""".split()


def inputs(lua, server_data):
    charge = json.loads((server_data / "charge.json").read_text())
    vip = json.loads((server_data / "vip.json").read_text())
    privilege = json.loads((server_data / "privilege.json").read_text())
    stone = json.loads((server_data / "stoneshop.json").read_text())
    partners = json.loads((server_data / "partners.json").read_text())["partners"]
    hero_names = {bid: partners[str(bid)]["name"] for bid in (20501, 30506, 10505, 90527, 70532)}
    vip_lua = table(lua / "vip_data.lua", "Config.VipData.data_get_reward")
    privilege_lua = table(lua / "privilege_data.lua", "Config.PrivilegeData.data_privilege_data")
    gift_lua = table(lua / "star_gift_data.lua", "Config.StarGiftData.data_limit_gift_table")
    fund_lua = table(lua / "month_fund_data.lua", "Config.MonthFundData.data_fund_data")
    timed = table(lua / "holiday_personal_fire_gift_data.lua", "Config.HolidayPersonalFireGiftData.data_gift_info")
    icon_lua = table(lua / "function_data.lua", "Config.FunctionData.data_info")
    items = items_table(str(lua))

    limited = []
    for gift in charge["limit_gifts"]:
        original = Literal(gift_lua[gift["pos"] - 1]).value()
        assert original[5] == gift["charge_id"]
        limited.append(dict(gift, icon=original[7], banner=original[8], level_art=original[9]))

    vip_levels = [dict(level=level, exp=exp, price=vip["price"][level], items=vip["items"][level],
                       desc=vip_lua[str(level)]["desc"], perks=vip_lua[str(level)]["spe_desc"])
                  for level, exp in enumerate(vip["exp"])]
    privileges = []
    for offer in privilege["privileges"]:
        key = str(offer["id"])
        layout_data = privilege_lua[key]
        privileges.append(dict(offer, icon=layout_data["icon_id"], desc=layout_data["desc"],
                               title=layout_data["title_type"], awards=privilege["award"][key]))
    funds = [dict(fund, icon=fund_lua[str(fund["id"])]["icon_id"]) for fund in charge["month_fund"]["funds"]]
    product_ids = {1705, 30014}
    product_ids.update(range(30001, 30021))
    product_ids.update(row["charge_id"] for row in limited + funds + privileges + charge["daily_gift"]["gifts"] + list(timed.values()))
    products = [dict(id=product["id"], name=product["name"], cents=round(product["gold" if product["id"] >= 30001 else "val"] * 100),
                     items=product["items"], order=product["sort"], vipExp=product["vip_exp"])
                for product in charge["products"] if product["id"] in product_ids]

    resources = """
    resource/bigbg/bigbg_23.jpg resource/bigbg/bigbg_24.png
    resource/bigbg/txt_cn_bigbg_23.png resource/bigbg/txt_cn_bigbg_24.png
    resource/bigbg/welfare/welfare_bg.png resource/bigbg/welfare/welfare_bg_1.png resource/bigbg/welfare/welfare_tab.png
    resource/welfare/welfare_banner/txt_cn_welfare_banner24.png resource/welfaretab/welfaretab.plist
    resource/bigbg/specialvip/txt_cn_specialvip_2_bg.png resource/bigbg/specialvip/txt_cn_specialvip_2.png
    resource/onecent/onecent_bg.png resource/onecent/onecent.plist resource/vip/vip.plist
    resource/bigbg/action/txt_cn_action_fund_bg_1.jpg resource/bigbg/action/txt_cn_action_fund_bg_2.jpg resource/actionfund/actionfund.plist
    resource/bigbg/festivalaction/personalgift_bg1.png resource/personalgift/rfmpersonalgift_bg.png
    resource/firstcharge/firstcharge.plist resource/newfirstcharge/newfirstcharge.plist resource/newfirstcharge1/newfirstcharge1.plist
    resource/num/type5.plist resource/num/type21.plist resource/num/type22.plist
    """.split()
    resources.extend(f"resource/bigbg/action/txt_cn_action_bigbg_{index}.png" for index in (1, 2, 3, 4, 6))
    resources.extend(f"resource/bigbg/vip/txt_cn_vip_lev_{level}.png" for level in range(1, len(vip_levels)))
    resources.extend(f"resource/functionicon/{icon_lua[str(index)]['icon_res']}.png" for index in ICONS)
    resources.extend(f"resource/welfare/action_icon/welfare_icon_{gift['icon']}.png" for gift in limited + funds)
    resources.append("resource/welfare/action_icon/welfare_icon_78.png")
    resources.extend(f"resource/bigbg/limit_gift/{gift['banner']}.jpg" for gift in limited if gift["banner"])
    resources.extend(f"resource/bigbg/limit_gift/{gift['level_art']}.png" for gift in limited if gift["level_art"])

    first = {key: charge[key] for key in ("first", "first_new", "first_lwt", "first_3")}
    amounts = [reward["items"] for reward in products + limited + vip_levels + charge["onecent"] + charge["daily"]["rewards"]]
    amounts.extend(reward["items"] for rows in list(first.values()) + list(privilege["award"].values())
                   + list(charge["daily_gift"]["award"].values()) for reward in rows)
    amounts.extend(reward["award"] for reward in timed.values())
    amounts.extend(offer[key] for offer in stone["goods"] for key in ("expend", "award"))
    amounts.extend(day for group in charge["month_fund"]["award"] for day in group)
    reward_ids = {bid for rewards in amounts for bid, _ in rewards}
    resources.extend(f"resource/item/{items.get(str(bid), ['', bid])[1]}.png" for bid in sorted(reward_ids))

    data = dict(products=products, vip=vip_levels, privileges=privileges, first=first, daily=charge["daily"],
                daily_gift=charge["daily_gift"], small=charge["onecent"], limited=limited, funds=funds,
                fund_awards=charge["month_fund"]["award"], stone=stone, timed=timed, hero_names=hero_names)
    return [name + ".csb" for name in LAYOUTS], resources, [("E24130", ""), ("E24131", "")], {"tables/pay_ui.json": data}


if __name__ == "__main__":
    original, base, output, server_data = (Path(arg).resolve() for arg in sys.argv[1:])
    build(original, base, output, inputs=lambda lua: inputs(lua, server_data), group="pay-ui", layout_styles=True)
